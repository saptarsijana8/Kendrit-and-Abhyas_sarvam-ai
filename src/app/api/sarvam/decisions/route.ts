import { NextResponse } from "next/server";
import { isSarvamKeyConfigured } from "@/lib/sarvam/config";
import { DEMO_NOTICE, demoDecision } from "@/lib/sarvam/demo";
import { SarvamError } from "@/lib/sarvam/errors";
import { estimatePrismCostInr } from "@/lib/sarvam/pricing";
import { checkBudget } from "@/lib/sarvam/playground/budget-guard";
import { budgetBlocked, guardPlayground, jsonError, mapSarvamError, readJsonBody } from "@/lib/sarvam/playground/route-kit";
import { recordUsage } from "@/lib/sarvam/playground/usage-meter";
import { createDecision, type PrismQuestion } from "@/lib/sarvam/prism";
import { firstSarvamIssue, sarvamDecisionsSchema } from "@/lib/validation/sarvam-schemas";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

/**
 * POST /api/sarvam/decisions — Sarvam Prism (POST /v2/systemone).
 * Returns probabilities per question. These are model estimates, not truth.
 */
export async function POST(request: Request) {
  const guarded = guardPlayground(request);
  if (guarded) return guarded;

  const body = await readJsonBody(request);
  if (!body.ok) return body.response;

  const parsed = sarvamDecisionsSchema.safeParse(body.data);
  if (!parsed.success) return jsonError("INVALID_INPUT", 400, firstSarvamIssue(parsed.error));
  const input = parsed.data;

  const estimatedCostInr = estimatePrismCostInr(input.state, JSON.stringify(input.questions));

  if (input.demo) {
    return NextResponse.json({
      mode: "demo",
      ...demoDecision(input.questions as unknown as Record<string, { type: string; criteria?: unknown }>),
      estimatedCostInr,
      notice: `${DEMO_NOTICE} Demo probabilities are evenly split placeholders.`,
    });
  }

  const decision = checkBudget({ category: "prism", estimatedCostInr, confirmed: true });
  if (!decision.allowed) {
    return budgetBlocked(decision, { api: "prism", model: "sarvam-prism", operation: "decide" }).response;
  }
  if (!isSarvamKeyConfigured()) {
    return mapSarvamError(new SarvamError("not_configured", "SARVAM_API_KEY is not set on the server."));
  }

  try {
    const result = await createDecision(input.state, input.questions as Record<string, PrismQuestion>);
    recordUsage({
      api: "prism",
      model: "sarvam-prism",
      operation: "decide",
      ok: true,
      estimatedCostInr,
      latencyMs: result.latencyMs,
      status: 200,
      errorKind: null,
    });
    return NextResponse.json({ mode: "real", ...result, estimatedCostInr });
  } catch (error) {
    recordUsage({
      api: "prism",
      model: "sarvam-prism",
      operation: "decide",
      ok: false,
      estimatedCostInr: 0,
      latencyMs: null,
      status: error instanceof SarvamError ? error.status : null,
      errorKind: error instanceof SarvamError ? error.kind : "unknown",
    });
    return mapSarvamError(error);
  }
}
