import "server-only";
import { sarvamCall } from "@/lib/sarvam/client";
import type { DocAiOperation } from "@/lib/sarvam/config";
import { SarvamError } from "@/lib/sarvam/errors";

/**
 * Sarvam Vision / Document AI adapter.
 *
 * Verified against docs.sarvam.ai on 2026-12-25 (doc-ai reference pages):
 *   POST /doc-ai/v1/job/{parse|extract|split|classify}   (multipart)
 *   GET  /doc-ai/v1/job/{job_id}/status
 *   GET  /doc-ai/v1/job/{job_id}/results[?format=md|json|…]
 *   GET  /doc-ai/v1/job/{job_id}/download-url
 * Parse and Extract: pending → running → completed | partially_completed | failed | rejected.
 * Split and Classify start at `accepted`. Results before a terminal status return 409.
 * The default model is sarvam-vision-v1 — leave `model` out and the API uses it.
 */

export const DOC_AI_MAX_BYTES = 15 * 1024 * 1024; // local guard before uploading
export const DOC_AI_MAX_PAGES = 10; // local guard for the playground
export const DOC_AI_ALLOWED_TYPES = [
  "application/pdf",
  "image/png",
  "image/jpeg",
  "image/tiff",
  "image/webp",
  // Some browsers and clients send a generic type.
  "application/octet-stream",
];

export const TERMINAL_STATUSES = ["completed", "partially_completed", "failed", "rejected", "cancelled"] as const;

export function isTerminalStatus(status: string): boolean {
  return (TERMINAL_STATUSES as readonly string[]).includes(status);
}

export interface SubmitDocOptions {
  file: Blob;
  filename?: string;
  operation: DocAiOperation;
  language?: string;
  outputFormat?: "md" | "html" | "json";
  extractMode?: "basic" | "advanced";
  /** JSON schema string for Extract. */
  schema?: string;
  instructions?: string;
  contentType?: "printed" | "handwritten" | "mixed";
  idempotencyKey?: string;
  /** Classify/Split categories (names only) for the demonstration. */
  categories?: string[];
}

export interface SubmitDocResult {
  jobId: string;
  status: string;
  operation: DocAiOperation;
  latencyMs: number;
}

interface RawSubmitResponse {
  job_id?: string;
  status?: string;
  run_id?: string;
}

export async function submitDocumentJob(options: SubmitDocOptions): Promise<SubmitDocResult> {
  if (!options.file || options.file.size === 0) throw new SarvamError("invalid_response", "The uploaded file is empty.");
  if (options.file.size > DOC_AI_MAX_BYTES) throw new SarvamError("invalid_response", "The file is larger than the 15 MB playground limit.");

  const form = new FormData();
  form.append("file", options.file, options.filename ?? "document.pdf");
  if (options.language) form.append("language", options.language);

  if (options.operation === "parse") {
    form.append("output_format", options.outputFormat ?? "md");
    if (options.contentType) form.append("content_type", options.contentType);
  } else if (options.operation === "extract") {
    if (options.schema) form.append("schema", options.schema);
    if (options.instructions) form.append("instructions", options.instructions);
    form.append("mode", options.extractMode ?? "basic");
    form.append("output_format", "json");
  } else {
    // Split and Classify take a JSON `request` with a `config` object.
    const config: Record<string, unknown> = {};
    if (options.categories && options.categories.length > 0) {
      config.categories = options.categories.map((type) => ({ type }));
    }
    form.append("request", JSON.stringify({ config }));
  }

  const { data, latencyMs } = await sarvamCall<RawSubmitResponse>({
    path: `/doc-ai/v1/job/${options.operation}`,
    formData: form,
    headers: options.idempotencyKey ? { "Idempotency-Key": options.idempotencyKey } : undefined,
    timeoutMs: 120_000,
  });

  if (!data?.job_id) throw new SarvamError("invalid_response", "Sarvam returned no job id.");

  return {
    jobId: data.job_id,
    status: data.status ?? "pending",
    operation: options.operation,
    latencyMs,
  };
}

export interface DocJobStatus {
  jobId: string;
  status: string;
  usage: Record<string, unknown> | null;
  error: unknown;
  latencyMs: number;
}

export async function getDocumentJobStatus(jobId: string): Promise<DocJobStatus> {
  const { data, latencyMs } = await sarvamCall<{
    job_id?: string;
    status?: string;
    usage?: Record<string, unknown>;
    error?: unknown;
  }>({ path: `/doc-ai/v1/job/${encodeURIComponent(jobId)}/status`, method: "GET" });

  if (!data?.status) throw new SarvamError("invalid_response", "Sarvam returned no job status.");

  return {
    jobId: data.job_id ?? jobId,
    status: data.status,
    usage: data.usage ?? null,
    error: data.error ?? null,
    latencyMs,
  };
}

export interface DocJobResults {
  results: unknown;
  latencyMs: number;
}

export async function getDocumentJobResults(jobId: string, format?: "md" | "html" | "json"): Promise<DocJobResults> {
  const query = format && format !== "json" ? `?format=${format}` : "";
  const { data, latencyMs } = await sarvamCall<unknown>({
    path: `/doc-ai/v1/job/${encodeURIComponent(jobId)}/results${query}`,
    method: "GET",
  });
  return { results: data, latencyMs };
}

/** Shape of a Parse result document block that we read in blocksToMarkdown(). */
export interface DocAiTextBlock {
  text?: string;
  layout_tag?: string;
  layoutTag?: string;
  reading_order?: number;
  readingOrder?: number;
  page_num?: number;
}

export function extractParseDocuments(results: unknown): Array<Record<string, unknown>> {
  if (!results || typeof results !== "object") return [];
  const documents = (results as { documents?: unknown }).documents;
  if (!Array.isArray(documents)) return [];
  return documents.filter((d): d is Record<string, unknown> => d !== null && typeof d === "object");
}
