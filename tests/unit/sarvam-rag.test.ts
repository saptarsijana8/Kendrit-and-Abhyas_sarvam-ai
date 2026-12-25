import { describe, expect, it } from "vitest";
import {
  blocksToMarkdown,
  buildGroundedMessages,
  chunkText,
  cosineSimilarity,
  dotProduct,
  findSimilarPairs,
  rankChunks,
  type IndexedChunk,
} from "@/lib/sarvam/rag";
import { demoEmbedding } from "@/lib/sarvam/demo";

describe("chunkText", () => {
  it("returns nothing for empty text", () => {
    expect(chunkText("   \n\n  ")).toEqual([]);
  });

  it("splits long text into overlapping chunks under the size limit", () => {
    const paragraph = "Photosynthesis is how plants make food from sunlight. ".repeat(40);
    const chunks = chunkText(paragraph, { maxChars: 300, overlapChars: 50 });
    expect(chunks.length).toBeGreaterThan(1);
    for (const chunk of chunks) {
      expect(chunk.text.length).toBeLessThanOrEqual(300 + 60);
      expect(chunk.text.length).toBeGreaterThan(0);
    }
    expect(chunks[0]!.id).toBe("c1");
    expect(chunks.map((c) => c.index)).toEqual(chunks.map((_, i) => i));
  });

  it("keeps page markers attached to the chunk that follows them", () => {
    const text = "--- page 1 ---\n\nFirst page text about chlorophyll.\n\n--- page 2 ---\n\nSecond page text about stomata.";
    const chunks = chunkText(text, { maxChars: 200, overlapChars: 0 });
    expect(chunks.length).toBe(2);
    expect(chunks[0]!.page).toBe(1);
    expect(chunks[1]!.page).toBe(2);
    expect(chunks[1]!.text).toContain("stomata");
    expect(chunks[1]!.text).not.toContain("--- page");
  });
});

describe("similarity and ranking", () => {
  it("computes dot product and cosine similarity", () => {
    expect(dotProduct([1, 2, 3], [4, 5, 6])).toBe(32);
    expect(cosineSimilarity([1, 0], [1, 0])).toBeCloseTo(1, 6);
    expect(cosineSimilarity([1, 0], [0, 1])).toBeCloseTo(0, 6);
    expect(cosineSimilarity([0, 0], [1, 1])).toBe(0);
  });

  it("ranks chunks by similarity and returns the top K with scores", () => {
    const chunks: IndexedChunk[] = [
      { id: "c1", text: "about respiration", page: 1, index: 0, vector: [0, 1] },
      { id: "c2", text: "about photosynthesis", page: 2, index: 1, vector: [1, 0] },
      { id: "c3", text: "about chlorophyll", page: 2, index: 2, vector: [0.9, 0.1] },
    ];
    const ranked = rankChunks([1, 0], chunks, 2);
    expect(ranked.map((r) => r.id)).toEqual(["c2", "c3"]);
    expect(ranked[0]!.score).toBeCloseTo(1, 5);
    expect(ranked[1]!.score).toBeGreaterThan(ranked[0]!.score - 1);
    expect(ranked[0]!.page).toBe(2);
  });

  it("finds near-duplicate pairs above the threshold", () => {
    const texts = ["What is photosynthesis?", "Explain photosynthesis", "What is the capital of India?"];
    const vectors = texts.map((text) => demoEmbedding(text));
    const pairs = findSimilarPairs(vectors, texts, 0.3);
    expect(pairs.length).toBeGreaterThan(0);
    expect(pairs[0]!.score).toBeGreaterThanOrEqual(0.3);
    // a pair always has two different indices
    expect(pairs[0]!.a).not.toBe(pairs[0]!.b);
  });
});

describe("blocksToMarkdown", () => {
  it("rebuilds markdown with page markers from Parse JSON blocks", () => {
    const results = {
      documents: [
        {
          pages: [
            {
              page_num: 1,
              blocks: [
                { text: "Photosynthesis", layout_tag: "title", reading_order: 0 },
                { text: "Plants make food.", layout_tag: "text", reading_order: 1 },
              ],
            },
            {
              page_num: 2,
              blocks: [{ text: "Stomata let gases in.", layout_tag: "text", reading_order: 0 }],
            },
          ],
        },
      ],
    };
    const { markdown, pageCount, blockCount } = blocksToMarkdown(results);
    expect(pageCount).toBe(2);
    expect(blockCount).toBe(3);
    expect(markdown).toContain("--- page 1 ---");
    expect(markdown).toContain("## Photosynthesis");
    expect(markdown).toContain("--- page 2 ---");
    expect(markdown).toContain("Stomata let gases in.");
  });

  it("is safe with an unexpected shape", () => {
    expect(blocksToMarkdown(null)).toEqual({ markdown: "", pageCount: 0, blockCount: 0 });
    expect(blocksToMarkdown({ documents: "nope" }).markdown).toBe("");
  });

  it("orders blocks by reading order even when they arrive shuffled", () => {
    const results = {
      documents: [
        {
          pages: [
            {
              page_num: 1,
              blocks: [
                { text: "second", layout_tag: "text", reading_order: 2 },
                { text: "first", layout_tag: "text", reading_order: 1 },
              ],
            },
          ],
        },
      ],
    };
    const { markdown } = blocksToMarkdown(results);
    expect(markdown.indexOf("first")).toBeLessThan(markdown.indexOf("second"));
  });
});

describe("buildGroundedMessages", () => {
  it("includes passages with ids and page numbers and forbids inventing citations", () => {
    const messages = buildGroundedMessages("What is chlorophyll?", [
      { id: "c2", text: "Chlorophyll absorbs light.", page: 1, score: 0.9 },
    ]);
    expect(messages).toHaveLength(2);
    expect(messages[0]!.role).toBe("system");
    expect(messages[0]!.content).toContain("ONLY the numbered passages");
    expect(messages[0]!.content).toContain("Never invent a page number");
    expect(messages[1]!.content).toContain("[c2] (page 1)");
    expect(messages[1]!.content).toContain("QUESTION: What is chlorophyll?");
  });
});
