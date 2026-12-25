import { NextResponse } from "next/server";
import { isSarvamKeyConfigured } from "@/lib/sarvam/config";
import { DEMO_NOTICE, demoTranscript } from "@/lib/sarvam/demo";
import { SarvamError } from "@/lib/sarvam/errors";
import { estimateSttCostInr } from "@/lib/sarvam/pricing";
import { checkBudget } from "@/lib/sarvam/playground/budget-guard";
import { budgetBlocked, guardRateOnly, jsonError, mapSarvamError } from "@/lib/sarvam/playground/route-kit";
import { recordUsage } from "@/lib/sarvam/playground/usage-meter";
import { STT_ALLOWED_TYPES, STT_MAX_BYTES, transcribeAudio } from "@/lib/sarvam/saaras";
import type { SttMode } from "@/lib/sarvam/config";
import { firstSarvamIssue, sarvamSttFieldsSchema } from "@/lib/validation/sarvam-schemas";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

/**
 * POST /api/sarvam/speech-to-text — Saaras v4 (multipart/form-data).
 * Fields: file (audio, ≤ 30 s), languageCode, mode, durationSeconds, demo.
 */
export async function POST(request: Request) {
  // Shared with the student app (ASK voice input), so the playground flag does not gate it.
  const guarded = guardRateOnly(request, "speech");
  if (guarded) return guarded;

  let form: FormData;
  try {
    form = await request.formData();
  } catch {
    return jsonError("INVALID_INPUT", 400, "Send multipart/form-data with an audio file.");
  }

  const file = form.get("file");
  if (!file || typeof file === "string") return jsonError("INVALID_INPUT", 400, "Attach an audio file.");
  if (file.size === 0) return jsonError("INVALID_INPUT", 400, "The audio file is empty.");
  if (file.size > STT_MAX_BYTES) return jsonError("PAYLOAD_TOO_LARGE", 413, "The audio file is larger than the 10 MB limit.");
  if (file.type && !STT_ALLOWED_TYPES.includes(file.type)) {
    return jsonError("UNSUPPORTED_MEDIA_TYPE", 415, "Use WAV, MP3, M4A, OGG, FLAC, AAC or WebM audio.");
  }

  const fields = sarvamSttFieldsSchema.safeParse({
    languageCode: (form.get("languageCode") as string | null) ?? undefined,
    mode: (form.get("mode") as string | null) ?? undefined,
    demo: (form.get("demo") as string | null) ?? "false",
  });
  if (!fields.success) return jsonError("INVALID_INPUT", 400, firstSarvamIssue(fields.error));

  const rawDuration = Number(form.get("durationSeconds") ?? 0);
  const durationSeconds = Number.isFinite(rawDuration) ? Math.min(Math.max(rawDuration, 0), 30) : 0;
  if (durationSeconds > 30) {
    return jsonError("INVALID_INPUT", 400, "The REST API accepts up to 30 seconds of audio per request.");
  }
  // Unknown duration: budget for the worst case the endpoint allows.
  const estimatedCostInr = estimateSttCostInr(durationSeconds > 0 ? durationSeconds : 30);

  if (fields.data.demo === "true") {
    const sample = demoTranscript(fields.data.mode);
    return NextResponse.json({ mode: "demo", ...sample, estimatedCostInr, notice: DEMO_NOTICE });
  }

  const decision = checkBudget({ category: "saaras", estimatedCostInr, confirmed: true });
  if (!decision.allowed) {
    return budgetBlocked(decision, { api: "saaras", model: "saaras:v4", operation: fields.data.mode }).response;
  }
  if (!isSarvamKeyConfigured()) {
    return mapSarvamError(new SarvamError("not_configured", "SARVAM_API_KEY is not set on the server."));
  }

  try {
    const result = await transcribeAudio({
      file,
      filename: file.name || "recording.webm",
      languageCode: fields.data.languageCode,
      mode: fields.data.mode as SttMode,
    });
    recordUsage({
      api: "saaras",
      model: "saaras:v4",
      operation: fields.data.mode,
      ok: true,
      estimatedCostInr,
      latencyMs: result.latencyMs,
      status: 200,
      errorKind: null,
    });
    return NextResponse.json({ mode: "real", ...result, durationSeconds, estimatedCostInr });
  } catch (error) {
    recordUsage({
      api: "saaras",
      model: "saaras:v4",
      operation: fields.data.mode,
      ok: false,
      estimatedCostInr: 0,
      latencyMs: null,
      status: error instanceof SarvamError ? error.status : null,
      errorKind: error instanceof SarvamError ? error.kind : "unknown",
    });
    return mapSarvamError(error);
  }
}
