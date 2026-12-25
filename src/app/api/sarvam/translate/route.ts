import { NextResponse } from "next/server";
import { isSarvamKeyConfigured } from "@/lib/sarvam/config";
import { DEMO_NOTICE, demoLanguageId, demoTranslation, demoTransliteration } from "@/lib/sarvam/demo";
import { SarvamError } from "@/lib/sarvam/errors";
import { estimateTranslationCostInr } from "@/lib/sarvam/pricing";
import { checkBudget } from "@/lib/sarvam/playground/budget-guard";
import { budgetBlocked, guardPlayground, jsonError, mapSarvamError, readJsonBody } from "@/lib/sarvam/playground/route-kit";
import { recordUsage } from "@/lib/sarvam/playground/usage-meter";
import { identifyLanguage, transliterateText, translateText } from "@/lib/sarvam/translation";
import { firstSarvamIssue, sarvamTranslateSchema } from "@/lib/validation/sarvam-schemas";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

/**
 * POST /api/sarvam/translate — Mayura / Sarvam-Translate, transliteration and language ID.
 * `action`: "translate" (default) | "transliterate" | "lid".
 */
export async function POST(request: Request) {
  const guarded = guardPlayground(request);
  if (guarded) return guarded;

  const body = await readJsonBody(request);
  if (!body.ok) return body.response;

  const parsed = sarvamTranslateSchema.safeParse(body.data);
  if (!parsed.success) return jsonError("INVALID_INPUT", 400, firstSarvamIssue(parsed.error));
  const input = parsed.data;

  const kind = input.action === "lid" ? "lid" : input.action === "transliterate" ? "transliterate" : "translate";
  const estimatedCostInr = estimateTranslationCostInr(input.input.length, kind);
  const operation = input.action === "translate" ? `${input.model}` : input.action;

  if (input.demo) {
    const sample =
      input.action === "transliterate"
        ? demoTransliteration(input.input, input.targetLanguageCode)
        : input.action === "lid"
          ? demoLanguageId(input.input)
          : demoTranslation(input.input, input.targetLanguageCode);
    return NextResponse.json({ mode: "demo", action: input.action, ...sample, estimatedCostInr, notice: DEMO_NOTICE });
  }

  const decision = checkBudget({ category: "translation", estimatedCostInr, confirmed: input.confirmed });
  if (!decision.allowed) {
    return budgetBlocked(decision, { api: "translation", model: input.model, operation }).response;
  }
  if (!isSarvamKeyConfigured()) {
    return mapSarvamError(new SarvamError("not_configured", "SARVAM_API_KEY is not set on the server."));
  }

  try {
    let payload: Record<string, unknown>;
    if (input.action === "transliterate") {
      const result = await transliterateText({
        input: input.input,
        sourceLanguageCode: input.sourceLanguageCode,
        targetLanguageCode: input.targetLanguageCode,
        numeralsFormat: input.numeralsFormat,
      });
      payload = { ...result };
    } else if (input.action === "lid") {
      const result = await identifyLanguage(input.input);
      payload = { ...result };
    } else {
      const result = await translateText({
        input: input.input,
        sourceLanguageCode: input.sourceLanguageCode,
        targetLanguageCode: input.targetLanguageCode,
        model: input.model,
        mode: input.mode as "formal" | "modern-colloquial" | "classic-colloquial" | "code-mixed" | undefined,
        outputScript: input.outputScript as "roman" | "fully-native" | "spoken-form-in-native" | undefined,
        numeralsFormat: input.numeralsFormat,
        speakerGender: input.speakerGender,
      });
      payload = { ...result };
    }

    recordUsage({
      api: "translation",
      model: input.action === "translate" ? input.model : input.action,
      operation,
      ok: true,
      estimatedCostInr,
      latencyMs: typeof payload.latencyMs === "number" ? payload.latencyMs : null,
      status: 200,
      errorKind: null,
    });

    return NextResponse.json({ mode: "real", action: input.action, ...payload, estimatedCostInr });
  } catch (error) {
    recordUsage({
      api: "translation",
      model: input.action === "translate" ? input.model : input.action,
      operation,
      ok: false,
      estimatedCostInr: 0,
      latencyMs: null,
      status: error instanceof SarvamError ? error.status : null,
      errorKind: error instanceof SarvamError ? error.kind : "unknown",
    });
    return mapSarvamError(error);
  }
}
