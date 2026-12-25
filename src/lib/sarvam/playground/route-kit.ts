import "server-only";
import { NextResponse } from "next/server";
import { isPlaygroundEnabled } from "@/lib/sarvam/config";
import { SarvamError } from "@/lib/sarvam/errors";
import type { SpendCategory } from "@/lib/sarvam/pricing";
import type { BudgetDecision } from "@/lib/sarvam/playground/budget-guard";
import { consumeLocalRateLimit } from "@/lib/sarvam/playground/rate-limit";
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

/** In-memory rate limit only — for routes the student app also uses (speech). */
export function guardRateOnly(request: Request, bucket = "playground"): NextResponse | null {
  const { allowed, retryAfterSeconds } = consumeLocalRateLimit(`${bucket}:${clientKey(request)}`);
  if (!allowed) {
    return jsonError("RATE_LIMITED", 429, "Too many requests. Try again in a moment.", { retryAfterSeconds });
  }
  return null;
}

/** Feature flag + in-memory rate limit. Returns a response when the request must stop. */
export function guardPlayground(request: Request): NextResponse | null {
  if (!isPlaygroundEnabled()) {
    return jsonError("PLAYGROUND_DISABLED", 403, "The Sarvam Playground is turned off (SARVAM_ENABLE_PLAYGROUND=false).");
  }
  return guardRateOnly(request);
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
