import { NextResponse } from "next/server";
import { isSarvamKeyConfigured } from "@/lib/sarvam/config";
import { synthesizeSpeech } from "@/lib/sarvam/bulbul";
import { DEMO_NOTICE, demoSynthesis } from "@/lib/sarvam/demo";
import { SarvamError } from "@/lib/sarvam/errors";
import { estimateTtsCostInr } from "@/lib/sarvam/pricing";
import { checkBudget } from "@/lib/sarvam/playground/budget-guard";
import { budgetBlocked, guardRateOnly, jsonError, mapSarvamError, readJsonBody } from "@/lib/sarvam/playground/route-kit";
import { recordUsage } from "@/lib/sarvam/playground/usage-meter";
import { firstSarvamIssue, sarvamTtsSchema } from "@/lib/validation/sarvam-schemas";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

/**
 * POST /api/sarvam/text-to-speech — Bulbul v4 Flash.
 * Returns base64 audio (wav by default). Audio is not stored on the server.
 */
export async function POST(request: Request) {
  // Shared with the student app (Listen button), so the playground flag does not gate it.
  const guarded = guardRateOnly(request, "speech");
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

  const decision = checkBudget({ category: "bulbul", estimatedCostInr, confirmed: input.confirmed });
  if (!decision.allowed) {
    return budgetBlocked(decision, { api: "bulbul", model: "bulbul:v4-flash", operation: "synthesize" }).response;
  }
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
