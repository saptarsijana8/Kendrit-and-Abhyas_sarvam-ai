import { NextResponse } from "next/server";
import { isSarvamKeyConfigured } from "@/lib/sarvam/config";
import { DEMO_NOTICE, demoEmbeddings } from "@/lib/sarvam/demo";
import { createEmbeddings } from "@/lib/sarvam/embeddings";
import { SarvamError } from "@/lib/sarvam/errors";
import { estimateEmbeddingCostInr } from "@/lib/sarvam/pricing";
import { checkBudget } from "@/lib/sarvam/playground/budget-guard";
import { budgetBlocked, guardPlayground, jsonError, mapSarvamError, readJsonBody } from "@/lib/sarvam/playground/route-kit";
import { recordUsage } from "@/lib/sarvam/playground/usage-meter";
import { firstSarvamIssue, sarvamEmbeddingsSchema } from "@/lib/validation/sarvam-schemas";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

/**
 * POST /api/sarvam/embeddings — EmbeddingGemma 2 (POST /v2/embeddings).
 * Returns 768-dimension unit vectors, in the same order as `texts`.
 * The task prefix is applied server-side based on `task`.
 */
export async function POST(request: Request) {
  const guarded = guardPlayground(request);
  if (guarded) return guarded;

  const body = await readJsonBody(request);
  if (!body.ok) return body.response;

  const parsed = sarvamEmbeddingsSchema.safeParse(body.data);
  if (!parsed.success) return jsonError("INVALID_INPUT", 400, firstSarvamIssue(parsed.error));
  const input = parsed.data;

  const estimatedCostInr = estimateEmbeddingCostInr(input.texts);

  if (input.demo) {
    return NextResponse.json({
      mode: "demo",
      ...demoEmbeddings(input.texts),
      task: input.task,
      estimatedCostInr,
      notice: `${DEMO_NOTICE} Demo vectors come from a hashing toy, not EmbeddingGemma 2.`,
    });
  }

  const decision = checkBudget({ category: "embeddings", estimatedCostInr, confirmed: true });
  if (!decision.allowed) {
    return budgetBlocked(decision, { api: "embeddings", model: "embeddinggemma-2", operation: "embed" }).response;
  }
  if (!isSarvamKeyConfigured()) {
    return mapSarvamError(new SarvamError("not_configured", "SARVAM_API_KEY is not set on the server."));
  }

  try {
    const result = await createEmbeddings({ texts: input.texts, task: input.task, title: input.title });
    recordUsage({
      api: "embeddings",
      model: "embeddinggemma-2",
      operation: "embed",
      ok: true,
      estimatedCostInr,
      latencyMs: result.latencyMs,
      status: 200,
      errorKind: null,
    });
    return NextResponse.json({ mode: "real", ...result, task: input.task, estimatedCostInr });
  } catch (error) {
    recordUsage({
      api: "embeddings",
      model: "embeddinggemma-2",
      operation: "embed",
      ok: false,
      estimatedCostInr: 0,
      latencyMs: null,
      status: error instanceof SarvamError ? error.status : null,
      errorKind: error instanceof SarvamError ? error.kind : "unknown",
    });
    return mapSarvamError(error);
  }
}
