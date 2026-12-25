import "server-only";
import { NextResponse } from "next/server";
import { isPlaygroundEnabled } from "@/lib/sarvam/config";
import { SarvamError } from "@/lib/sarvam/errors";
import type { SpendCategory } from "@/lib/sarvam/pricing";
import { checkBudget, type BudgetDecision } from "@/lib/sarvam/playground/budget-guard";
import { consumeLocalRateLimit, type RateLimitRule } from "@/lib/sarvam/playground/rate-limit";
import { recordUsage } from "@/lib/sarvam/playground/usage-meter";

/**
 * Shared plumbing for the /api/sarvam/* route handlers:
 * feature flag, rate limit, body size limit, error mapping and usage recording.
 * Raw provider messages are passed through as a short message; the API key and
 * request bodies are never logged or returned.
 */

export const MAX_JSON_BYTES = 200_000;

export function jsonError(code: string, status: number, message?: string, extra: Record<string, unknown> = {}): NextResponse {
  return NextResponse.json({ error: code, ...(message ? { message } : {}), ...extra }, { status });
}

export function clientKey(request: Request): string {
  const forwarded = request.headers.get("x-forwarded-for");
  if (forwarded) return forwarded.split(",")[0]?.trim() || "unknown";
  return request.headers.get("x-real-ip") ?? "local";
}

/** The estimate route is free, so it gets a larger bucket than the paid routes. */
export const ESTIMATE_RATE_LIMIT: RateLimitRule = { limit: 120, windowMs: 60_000 };

/** In-memory rate limit only — for routes the student app also uses (speech). */
export function guardRateOnly(request: Request, bucket = "playground", rule?: RateLimitRule): NextResponse | null {
  const { allowed, retryAfterSeconds } = consumeLocalRateLimit(`${bucket}:${clientKey(request)}`, rule);
  if (!allowed) {
    return jsonError("RATE_LIMITED", 429, "Too many requests. Try again in a moment.", { retryAfterSeconds });
  }
  return null;
}

/** Feature flag + in-memory rate limit. Returns a response when the request must stop. */
export function guardPlayground(request: Request, bucket = "playground", rule?: RateLimitRule): NextResponse | null {
  if (!isPlaygroundEnabled()) {
    return jsonError("PLAYGROUND_DISABLED", 403, "The Sarvam Playground is turned off (SARVAM_ENABLE_PLAYGROUND=false).");
  }
  return guardRateOnly(request, bucket, rule);
}

export async function readJsonBody(request: Request): Promise<{ ok: true; data: unknown } | { ok: false; response: NextResponse }> {
  const text = await request.text().catch(() => "");
  if (text.length > MAX_JSON_BYTES) {
    return { ok: false, response: jsonError("PAYLOAD_TOO_LARGE", 413, "The request body is too large.") };
  }
  if (!text) return { ok: true, data: null };
  try {
    return { ok: true, data: JSON.parse(text) as unknown };
  } catch {
    return { ok: false, response: jsonError("INVALID_JSON", 400, "The request body is not valid JSON.") };
  }
}

export function mapSarvamError(error: unknown): NextResponse {
  if (error instanceof SarvamError) {
    switch (error.kind) {
      case "not_configured":
        return jsonError("SARVAM_NOT_CONFIGURED", 503, "SARVAM_API_KEY is not set on the server. Use Demo mode to explore the UI.");
      case "timeout":
        return jsonError("SARVAM_TIMEOUT", 504, error.message);
      case "insufficient_quota":
        return jsonError("SARVAM_INSUFFICIENT_QUOTA", 402, "Sarvam credits are exhausted. Add credits in the Sarvam dashboard; retrying will not help.");
      case "rate_limited":
        return jsonError("SARVAM_RATE_LIMITED", 429, error.message, { retryAfterSeconds: error.retryAfterSeconds });
      case "invalid_response":
        return jsonError("SARVAM_INVALID_RESPONSE", 502, error.message);
      case "network":
        return jsonError("SARVAM_NETWORK", 502, error.message);
      default:
        return jsonError("SARVAM_ERROR", 502, error.message);
    }
  }
  return jsonError("INTERNAL_ERROR", 500, "Something went wrong in the playground route.");
}

export interface BudgetBlocked {
  blocked: true;
  response: NextResponse;
}

/** Turn a blocked budget decision into a response and record the refusal. */
export function budgetBlocked(
  decision: BudgetDecision,
  context: { api: SpendCategory; model: string | null; operation: string | null },
): BudgetBlocked {
  const code = decision.code ?? "BUDGET_EXCEEDED";
  const status = code === "CONFIRMATION_REQUIRED" ? 428 : 429;
  recordUsage({
    api: context.api,
    model: context.model,
    operation: context.operation,
    ok: false,
    estimatedCostInr: 0,
    latencyMs: null,
    status,
    errorKind: code,
  });
  return {
    blocked: true,
    response: jsonError(code, status, decision.message, {
      estimatedCostInr: decision.estimatedCostInr,
      remainingTodayInr: decision.remainingTodayInr,
    }),
  };
}

export interface PaidRequestInput {
  /** The budget category this call is charged to. */
  api: SpendCategory;
  model: string | null;
  operation: string | null;
  estimatedCostInr: number;
  /** true only after the user pressed the confirm button in the estimate panel. */
  confirmed: boolean;
}

/**
 * The single budget check every paid /api/sarvam/* route calls, right after it
 * has computed the estimate on the server from the validated body.
 *
 * Same rules for every route: daily ceiling, per-category ceiling, and an
 * explicit confirmation when the estimate is above SARVAM_MAX_REQUEST_COST_INR.
 * Returns null when the request may proceed.
 */
export function guardPaidRequest(input: PaidRequestInput): NextResponse | null {
  const decision = checkBudget({ category: input.api, estimatedCostInr: input.estimatedCostInr, confirmed: input.confirmed });
  if (decision.allowed) return null;
  return budgetBlocked(decision, { api: input.api, model: input.model, operation: input.operation }).response;
}
