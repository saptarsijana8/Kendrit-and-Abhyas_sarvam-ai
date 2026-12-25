import { NextResponse } from "next/server";
import { estimateRequest } from "@/lib/sarvam/playground/estimate";
import { ESTIMATE_RATE_LIMIT, guardPlayground, jsonError, readJsonBody } from "@/lib/sarvam/playground/route-kit";
import { firstSarvamIssue, sarvamEstimateSchema } from "@/lib/validation/sarvam-schemas";
import type { SarvamEstimateInput } from "@/lib/validation/sarvam-schemas";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

/**
 * POST /api/sarvam/estimate — pre-request cost estimate.
 *
 * Pure computation: the published rates plus this server's own usage ledger.
 * It NEVER calls Sarvam, never records usage and costs nothing — the UI calls
 * it before the user confirms a paid request and shows the result:
 * API, model, operation, input size, estimated ₹, remaining daily budget.
 */
export async function POST(request: Request) {
  const guarded = guardPlayground(request, "estimate", ESTIMATE_RATE_LIMIT);
  if (guarded) return guarded;

  const body = await readJsonBody(request);
  if (!body.ok) return body.response;

  const parsed = sarvamEstimateSchema.safeParse(body.data);
  if (!parsed.success) return jsonError("INVALID_INPUT", 400, firstSarvamIssue(parsed.error));

  const estimate = estimateRequest(parsed.data as SarvamEstimateInput);
  return NextResponse.json({ mode: "estimate", ...estimate }, { headers: { "cache-control": "no-store" } });
}
