import { NextResponse } from "next/server";
import { isSarvamKeyConfigured, type DocAiOperation } from "@/lib/sarvam/config";
import { DEMO_NOTICE, demoClassifyResults, demoExtractResults, demoParseResults, demoSplitResults } from "@/lib/sarvam/demo";
import {
  DOC_AI_ALLOWED_TYPES,
  DOC_AI_MAX_BYTES,
  DOC_AI_MAX_PAGES,
  submitDocumentJob,
} from "@/lib/sarvam/document-ai";
import { SarvamError } from "@/lib/sarvam/errors";
import { estimateDocumentAiCostInr } from "@/lib/sarvam/pricing";
import { checkBudget } from "@/lib/sarvam/playground/budget-guard";
import { budgetBlocked, guardPlayground, jsonError, mapSarvamError } from "@/lib/sarvam/playground/route-kit";
import { putTemp } from "@/lib/sarvam/playground/temporary-storage";
import { recordUsage } from "@/lib/sarvam/playground/usage-meter";
import { DOC_AI_SUBMIT_FIELDS, firstSarvamIssue } from "@/lib/validation/sarvam-schemas";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

function demoResultsFor(operation: DocAiOperation) {
  if (operation === "extract") return demoExtractResults();
  if (operation === "classify") return demoClassifyResults();
  if (operation === "split") return demoSplitResults();
  return demoParseResults();
}

/**
 * POST /api/sarvam/document-ai — submit a Document AI job (multipart/form-data).
 * Fields: file, operation (parse|extract|split|classify), language, outputFormat,
 * extractMode, schema, instructions, contentType, categories, pages, demo, confirmed.
 * Returns a job id; poll /api/sarvam/document-ai/job for status and results.
 */
export async function POST(request: Request) {
  const guarded = guardPlayground(request);
  if (guarded) return guarded;

  let form: FormData;
  try {
    form = await request.formData();
  } catch {
    return jsonError("INVALID_INPUT", 400, "Send multipart/form-data with a document file.");
  }

  const file = form.get("file");
  if (!file || typeof file === "string") return jsonError("INVALID_INPUT", 400, "Attach a PDF or an image.");
  if (file.size === 0) return jsonError("INVALID_INPUT", 400, "The uploaded file is empty.");
  if (file.size > DOC_AI_MAX_BYTES) return jsonError("PAYLOAD_TOO_LARGE", 413, "The file is larger than the 15 MB playground limit.");
  if (file.type && !DOC_AI_ALLOWED_TYPES.includes(file.type)) {
    return jsonError("UNSUPPORTED_MEDIA_TYPE", 415, "Use a PDF, PNG, JPEG or TIFF file.");
  }

  const fields = DOC_AI_SUBMIT_FIELDS.safeParse({
    operation: form.get("operation") ?? undefined,
    language: (form.get("language") as string | null) ?? undefined,
    outputFormat: (form.get("outputFormat") as string | null) ?? undefined,
    extractMode: (form.get("extractMode") as string | null) ?? undefined,
    schema: (form.get("schema") as string | null) || undefined,
    instructions: (form.get("instructions") as string | null) || undefined,
    contentType: (form.get("contentType") as string | null) || undefined,
    categories: (form.get("categories") as string | null) || undefined,
    pages: (form.get("pages") as string | null) || undefined,
    demo: (form.get("demo") as string | null) ?? "false",
    confirmed: (form.get("confirmed") as string | null) ?? "false",
  });
  if (!fields.success) return jsonError("INVALID_INPUT", 400, firstSarvamIssue(fields.error));

  const input = fields.data;
  if (input.pages > DOC_AI_MAX_PAGES) {
    return jsonError("INVALID_INPUT", 400, `The playground accepts documents up to ${DOC_AI_MAX_PAGES} pages.`);
  }

  const operation = input.operation as DocAiOperation;
  const estimatedCostInr = estimateDocumentAiCostInr(operation, input.pages, input.extractMode);
  const categories = input.categories
    ? input.categories
        .split(",")
        .map((value) => value.trim())
        .filter(Boolean)
        .slice(0, 20)
    : undefined;

  if (input.demo === "true") {
    const jobId = `demo-${operation}-${Math.random().toString(36).slice(2, 8)}`;
    putTemp("docai-demo", { operation, results: demoResultsFor(operation), pages: input.pages }, jobId);
    return NextResponse.json({
      mode: "demo",
      jobId,
      status: "pending",
      operation,
      pages: input.pages,
      estimatedCostInr,
      notice: DEMO_NOTICE,
    });
  }

  const decision = checkBudget({ category: "document_ai", estimatedCostInr, confirmed: input.confirmed === "true" });
  if (!decision.allowed) {
    return budgetBlocked(decision, { api: "document_ai", model: "sarvam-vision-v1", operation }).response;
  }
  if (!isSarvamKeyConfigured()) {
    return mapSarvamError(new SarvamError("not_configured", "SARVAM_API_KEY is not set on the server."));
  }

  try {
    const result = await submitDocumentJob({
      file,
      filename: file.name || "document.pdf",
      operation,
      language: input.language,
      outputFormat: input.outputFormat,
      extractMode: input.extractMode,
      schema: input.schema,
      instructions: input.instructions,
      contentType: input.contentType,
      categories,
      idempotencyKey: typeof form.get("idempotencyKey") === "string" ? (form.get("idempotencyKey") as string).slice(0, 200) : undefined,
    });
    recordUsage({
      api: "document_ai",
      model: "sarvam-vision-v1",
      operation,
      ok: true,
      estimatedCostInr,
      latencyMs: result.latencyMs,
      status: 200,
      errorKind: null,
    });
    return NextResponse.json({ mode: "real", ...result, pages: input.pages, estimatedCostInr });
  } catch (error) {
    recordUsage({
      api: "document_ai",
      model: "sarvam-vision-v1",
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
