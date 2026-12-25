import { NextResponse } from "next/server";
import { isSarvamKeyConfigured } from "@/lib/sarvam/config";
import { synthesizeSpeech } from "@/lib/sarvam/bulbul";
import { DEMO_NOTICE, demoSynthesis } from "@/lib/sarvam/demo";
import { SarvamError } from "@/lib/sarvam/errors";
import { estimateTtsCostInr } from "@/lib/sarvam/pricing";
import { audioCacheKey, getCachedAudio, putCachedAudio } from "@/lib/sarvam/playground/audio-cache";
import { guardPaidRequest, guardPlayground, jsonError, mapSarvamError, readJsonBody } from "@/lib/sarvam/playground/route-kit";
import { recordUsage } from "@/lib/sarvam/playground/usage-meter";
import { firstSarvamIssue, sarvamTtsSchema } from "@/lib/validation/sarvam-schemas";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

/**
 * POST /api/sarvam/text-to-speech — Bulbul v4 Flash.
 * Returns base64 audio (wav by default). Audio is not stored on the server.
 */
export async function POST(request: Request) {
  // Gated by the playground flag like every other /api/sarvam route. The ASK
  // tutor hides its Listen button when the flag is off.
  const guarded = guardPlayground(request, "speech");
  if (guarded) return guarded;

  const body = await readJsonBody(request);
  if (!body.ok) return body.response;

  const parsed = sarvamTtsSchema.safeParse(body.data);
  if (!parsed.success) return jsonError("INVALID_INPUT", 400, firstSarvamIssue(parsed.error));
  const input = parsed.data;

  const estimatedCostInr = estimateTtsCostInr(input.text.length);

  if (input.demo) {
    return NextResponse.json({ mode: "demo", ...demoSynthesis(input.text, input.languageCode), estimatedCostInr, notice: DEMO_NOTICE });
  }

  // Same text and voice as a recent request? Serve it from the in-memory cache:
  // no API call, no cost, and it is not counted in the ledger.
  const cacheKey = audioCacheKey({
    text: input.text,
    languageCode: input.languageCode,
    speaker: input.speaker,
    codec: input.outputCodec,
    sampleRate: input.sampleRate,
    pace: input.pace,
    pitch: input.pitch,
    temperature: input.temperature,
  });
  const cached = getCachedAudio(cacheKey);
  if (cached) {
    return NextResponse.json({
      mode: "real",
      audioBase64: cached.audioBase64,
      mimeType: cached.mimeType,
      codec: cached.codec,
      requestId: cached.requestId,
      characters: cached.characters,
      latencyMs: 0,
      languageCode: input.languageCode,
      estimatedCostInr: 0,
      cached: true,
    });
  }

  const blocked = guardPaidRequest({ api: "bulbul", model: "bulbul:v4-flash", operation: "synthesize", estimatedCostInr, confirmed: input.confirmed });
  if (blocked) return blocked;
  if (!isSarvamKeyConfigured()) {
    return mapSarvamError(new SarvamError("not_configured", "SARVAM_API_KEY is not set on the server."));
  }

  try {
    const result = await synthesizeSpeech({
      text: input.text,
      languageCode: input.languageCode,
      speaker: input.speaker,
      pace: input.pace,
      pitch: input.pitch,
      temperature: input.temperature,
      outputCodec: input.outputCodec,
      sampleRate: input.sampleRate,
    });
    recordUsage({
      api: "bulbul",
      model: "bulbul:v4-flash",
      operation: "synthesize",
      ok: true,
      estimatedCostInr,
      latencyMs: result.latencyMs,
      status: 200,
      errorKind: null,
    });
    putCachedAudio(cacheKey, {
      audioBase64: result.audioBase64,
      mimeType: result.mimeType,
      codec: result.codec,
      characters: result.characters,
      requestId: result.requestId,
      latencyMs: result.latencyMs,
      createdAt: Date.now(),
    });
    return NextResponse.json({ mode: "real", ...result, languageCode: input.languageCode, estimatedCostInr });
  } catch (error) {
    recordUsage({
      api: "bulbul",
      model: "bulbul:v4-flash",
      operation: "synthesize",
      ok: false,
      estimatedCostInr: 0,
      latencyMs: null,
      status: error instanceof SarvamError ? error.status : null,
      errorKind: error instanceof SarvamError ? error.kind : "unknown",
    });
    return mapSarvamError(error);
  }
}
