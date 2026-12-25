import "server-only";
import { sarvamCall } from "@/lib/sarvam/client";
import { SARVAM_MODEL_IDS } from "@/lib/sarvam/config";
import { SarvamError } from "@/lib/sarvam/errors";

/**
 * EmbeddingGemma 2 adapter.
 *
 * Verified against docs.sarvam.ai on 2026-12-25:
 *   POST https://api.sarvam.ai/v2/embeddings   (OpenAI-compatible)
 *   body: { model: "embeddinggemma-2", input: string | string[] }
 *   response: { data: [{ index, embedding: number[] }], usage: { prompt_tokens, total_tokens } }
 * Vectors are 768-dimension and unit length, so the dot product is cosine similarity.
 * The task prefix is NOT added by the API — use the helpers below.
 */

export const EMBEDDING_DIMENSIONS = 768;
export const EMBEDDING_MAX_INPUT_CHARS = 20_000; // conservative local guard (8,192-token limit)

export type EmbeddingTask =
  | "search_query"
  | "document"
  | "question_answering"
  | "fact_checking"
  | "classification"
  | "clustering"
  | "sentence_similarity"
  | "code_retrieval";

const PREFIXES: Record<EmbeddingTask, string> = {
  search_query: "task: search result | query: ",
  document: "title: none | text: ",
  question_answering: "task: question answering | query: ",
  fact_checking: "task: fact checking | query: ",
  classification: "task: classification | query: ",
  clustering: "task: clustering | query: ",
  sentence_similarity: "task: sentence similarity | query: ",
  code_retrieval: "task: code retrieval | query: ",
};

export function applyTaskPrefix(text: string, task: EmbeddingTask, title?: string): string {
  if (task === "document" && title) return `title: ${title} | text: ${text}`;
  return `${PREFIXES[task]}${text}`;
}

export interface EmbedOptions {
  texts: string[];
  task?: EmbeddingTask;
  title?: string;
  /** Set false when the caller already applied the prefix. */
  addPrefix?: boolean;
}

export interface EmbedResult {
  vectors: number[][];
  dimensions: number;
  usage: { promptTokens: number | null; totalTokens: number | null };
  latencyMs: number;
}

export async function createEmbeddings(options: EmbedOptions): Promise<EmbedResult> {
  const texts = options.texts.filter((t) => typeof t === "string" && t.trim().length > 0);
  if (texts.length === 0) throw new SarvamError("invalid_response", "Send at least one non-empty text.");
  if (texts.length > 64) throw new SarvamError("invalid_response", "Send at most 64 texts per request in the playground.");
  const tooLong = texts.find((t) => t.length > EMBEDDING_MAX_INPUT_CHARS);
  if (tooLong) throw new SarvamError("invalid_response", "One of the texts is too long to embed in one piece. Split it into chunks.");

  const task = options.task ?? "document";
  const inputs = options.addPrefix === false ? texts : texts.map((t) => applyTaskPrefix(t, task, options.title));

  const { data, latencyMs } = await sarvamCall<{
    data?: Array<{ index?: number; embedding?: number[] }>;
    usage?: { prompt_tokens?: number; total_tokens?: number };
  }>({ path: "/v2/embeddings", json: { model: SARVAM_MODEL_IDS.embeddings, input: inputs } });

  const rows = data?.data;
  if (!Array.isArray(rows) || rows.length !== inputs.length) {
    throw new SarvamError("invalid_response", "Sarvam returned an unexpected number of vectors.");
  }

  const ordered = [...rows].sort((a, b) => (a.index ?? 0) - (b.index ?? 0));
  const vectors = ordered.map((row) => {
    if (!Array.isArray(row.embedding) || row.embedding.length === 0) {
      throw new SarvamError("invalid_response", "Sarvam returned an empty vector.");
    }
    return row.embedding;
  });

  return {
    vectors,
    dimensions: vectors[0]?.length ?? 0,
    usage: {
      promptTokens: data?.usage?.prompt_tokens ?? null,
      totalTokens: data?.usage?.total_tokens ?? null,
    },
    latencyMs,
  };
}
