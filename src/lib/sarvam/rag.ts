/**
 * Retrieval helpers for the personal knowledge engine (Study Scanner + embeddings playground).
 * Pure functions — no network, no storage — so they are unit-testable.
 */

export interface TextChunk {
  id: string;
  text: string;
  /** 1-based page number when the source came from a parsed document. */
  page: number | null;
  index: number;
}

export interface ChunkOptions {
  maxChars?: number;
  overlapChars?: number;
}

/**
 * Split text into overlapping chunks at sentence / paragraph boundaries.
 * Never returns an empty chunk. Overlap keeps a sentence that straddles a
 * boundary retrievable from both sides.
 */
export function chunkText(input: string, options: ChunkOptions = {}): TextChunk[] {
  const maxChars = Math.max(120, options.maxChars ?? 900);
  const overlapChars = Math.min(Math.max(0, options.overlapChars ?? 120), Math.floor(maxChars / 2));

  const text = input.replace(/\r\n/g, "\n").trim();
  if (!text) return [];

  // Keep page markers such as "--- page 2 ---" attached to the chunk that follows.
  const paragraphs = text.split(/\n{2,}/);
  const chunks: TextChunk[] = [];
  let buffer = "";
  let bufferPage: number | null = null;
  let currentPage: number | null = null;

  const push = () => {
    const trimmed = buffer.trim();
    if (!trimmed) return;
    chunks.push({ id: `c${chunks.length + 1}`, text: trimmed, page: bufferPage ?? currentPage, index: chunks.length });
    const tail = overlapChars > 0 ? trimmed.slice(-overlapChars) : "";
    buffer = tail;
    bufferPage = bufferPage ?? currentPage;
  };

  for (const rawParagraph of paragraphs) {
    const pageMatch = rawParagraph.match(/^---\s*page\s+(\d+)\s*---$/i);
    if (pageMatch) {
      if (buffer.trim()) push();
      currentPage = Number(pageMatch[1]);
      bufferPage = currentPage;
      buffer = "";
      continue;
    }

    const paragraph = rawParagraph.trim();
    if (!paragraph) continue;

    if (paragraph.length > maxChars) {
      // Very long paragraph: split on sentence ends.
      const sentences = paragraph.match(/[^.!?।]+[.!?।]?/g) ?? [paragraph];
      for (const sentence of sentences) {
        const piece = sentence.trim();
        if (!piece) continue;
        if (buffer.length + piece.length + 1 > maxChars && buffer.trim()) push();
        buffer = buffer ? `${buffer} ${piece}` : piece;
        if (bufferPage === null) bufferPage = currentPage;
      }
      continue;
    }

    if (buffer.length + paragraph.length + 2 > maxChars && buffer.trim()) push();
    buffer = buffer ? `${buffer}\n\n${paragraph}` : paragraph;
    if (bufferPage === null) bufferPage = currentPage;
  }

  push();
  return chunks;
}

export function dotProduct(a: number[], b: number[]): number {
  const length = Math.min(a.length, b.length);
  let sum = 0;
  for (let i = 0; i < length; i += 1) sum += (a[i] ?? 0) * (b[i] ?? 0);
  return sum;
}

export function vectorNorm(a: number[]): number {
  let sum = 0;
  for (const value of a) sum += value * value;
  return Math.sqrt(sum);
}

/** Cosine similarity that also works for non-unit vectors. */
export function cosineSimilarity(a: number[], b: number[]): number {
  const na = vectorNorm(a);
  const nb = vectorNorm(b);
  if (na === 0 || nb === 0) return 0;
  return dotProduct(a, b) / (na * nb);
}

export interface IndexedChunk extends TextChunk {
  vector: number[];
}

export interface RankedChunk extends IndexedChunk {
  score: number;
}

/** Rank indexed chunks by cosine similarity to the query vector. */
export function rankChunks(queryVector: number[], chunks: IndexedChunk[], topK = 4): RankedChunk[] {
  return chunks
    .map((chunk) => ({ ...chunk, score: cosineSimilarity(queryVector, chunk.vector) }))
    .sort((a, b) => b.score - a.score)
    .slice(0, Math.max(1, topK));
}

/** Pairs of texts that are near-duplicates (similarity ≥ threshold), best first. */
export function findSimilarPairs(vectors: number[][], texts: string[], threshold = 0.9): Array<{ a: number; b: number; score: number; textA: string; textB: string }> {
  const pairs: Array<{ a: number; b: number; score: number; textA: string; textB: string }> = [];
  for (let i = 0; i < vectors.length; i += 1) {
    const vectorA = vectors[i];
    const textA = texts[i] ?? "";
    if (!vectorA) continue;
    for (let j = i + 1; j < vectors.length; j += 1) {
      const vectorB = vectors[j];
      if (!vectorB) continue;
      const score = cosineSimilarity(vectorA, vectorB);
      if (score >= threshold) pairs.push({ a: i, b: j, score, textA, textB: texts[j] ?? "" });
    }
  }
  return pairs.sort((x, y) => y.score - x.score);
}

interface RawBlock {
  text?: unknown;
  layout_tag?: unknown;
  layoutTag?: unknown;
  reading_order?: unknown;
  readingOrder?: unknown;
}

interface RawPage {
  page_num?: unknown;
  page?: unknown;
  page_number?: unknown;
  blocks?: unknown;
}

function blockText(block: unknown): string {
  if (typeof block === "string") return block;
  if (!block || typeof block !== "object") return "";
  const raw = block as RawBlock;
  return typeof raw.text === "string" ? raw.text : "";
}

function blockOrder(block: unknown): number {
  if (!block || typeof block !== "object") return 0;
  const raw = block as RawBlock;
  const order = raw.reading_order ?? raw.readingOrder;
  return typeof order === "number" ? order : 0;
}

/**
 * Turn a Document AI Parse result (JSON blocks) into readable Markdown with
 * "--- page N ---" markers, so page references survive into the Study Scanner.
 */
export function blocksToMarkdown(results: unknown): { markdown: string; pageCount: number; blockCount: number } {
  const documents = (results as { documents?: unknown })?.documents;
  const parts: string[] = [];
  let pageCount = 0;
  let blockCount = 0;

  if (Array.isArray(documents)) {
    for (const document of documents) {
      const pages = (document as { pages?: unknown })?.pages;
      if (!Array.isArray(pages)) continue;
      pages.forEach((page: RawPage, pageIndex: number) => {
        const blocks = Array.isArray(page?.blocks) ? page.blocks : [];
        const pageNumber =
          typeof page?.page_num === "number"
            ? page.page_num
            : typeof page?.page === "number"
              ? page.page
              : typeof page?.page_number === "number"
                ? page.page_number
                : pageIndex + 1;
        pageCount += 1;

        const ordered = blocks
          .map((block, index) => ({ block, index }))
          .sort((a, b) => blockOrder(a.block) - blockOrder(b.block) || a.index - b.index);

        const lines: string[] = [];
        for (const { block } of ordered) {
          const text = blockText(block).trim();
          if (!text) continue;
          blockCount += 1;
          const tag = (block as RawBlock).layout_tag ?? (block as RawBlock).layoutTag;
          const tagName = typeof tag === "string" ? tag.toLowerCase() : "";
          if (tagName.includes("title") || tagName.includes("heading")) lines.push(`## ${text}`);
          else if (tagName.includes("table")) lines.push(text);
          else lines.push(text);
        }

        if (lines.length > 0) parts.push(`--- page ${pageNumber} ---\n\n${lines.join("\n\n")}`);
      });
    }
  }

  return { markdown: parts.join("\n\n").trim(), pageCount, blockCount };
}

export interface GroundedPassage {
  id: string;
  text: string;
  page: number | null;
  score: number;
}

/** Prompt for a grounded answer. The model is told to admit when the context lacks the answer. */
export function buildGroundedMessages(question: string, passages: GroundedPassage[], languageName = "English") {
  const context = passages
    .map((p) => `[${p.id}]${p.page ? ` (page ${p.page})` : ""}\n${p.text}`)
    .join("\n\n");

  return [
    {
      role: "system" as const,
      content: [
        "You are a study assistant inside Kendrit & Abhyas.",
        "Answer the learner's question using ONLY the numbered passages supplied below.",
        "Cite the passage id in square brackets after every claim that uses it, for example [c2].",
        "If the passages do not contain the answer, say plainly that the uploaded material does not cover it. Do not guess.",
        "Never invent a page number or a citation that is not in the passages.",
        `Write the answer in ${languageName}.`,
      ].join(" "),
    },
    {
      role: "user" as const,
      content: `PASSAGES:\n${context}\n\nQUESTION: ${question}`,
    },
  ];
}
