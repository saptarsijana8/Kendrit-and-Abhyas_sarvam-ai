import { describe, expect, it } from "vitest";
import {
  sarvamChatSchema,
  sarvamDecisionsSchema,
  sarvamEmbeddingsSchema,
  sarvamTranslateSchema,
  sarvamTtsSchema,
} from "@/lib/validation/sarvam-schemas";
import { demoChat, demoDecision, demoEmbedding, demoEmbeddings, demoParseResults, demoTranscript } from "@/lib/sarvam/demo";
import { blocksToMarkdown } from "@/lib/sarvam/rag";

describe("playground request schemas", () => {
  it("accepts a valid chat request and defaults the flags", () => {
    const parsed = sarvamChatSchema.safeParse({ userPrompt: "Explain photosynthesis" });
    expect(parsed.success).toBe(true);
    if (parsed.success) {
      expect(parsed.data.stream).toBe(false);
      expect(parsed.data.demo).toBe(false);
      expect(parsed.data.confirmed).toBe(false);
      expect(parsed.data.structured).toBe("none");
    }
  });

  it("rejects an empty prompt, an unknown model and out-of-range temperature", () => {
    expect(sarvamChatSchema.safeParse({ userPrompt: "   " }).success).toBe(false);
    expect(sarvamChatSchema.safeParse({ userPrompt: "hi", model: "gpt-4o" }).success).toBe(false);
    expect(sarvamChatSchema.safeParse({ userPrompt: "hi", temperature: 3 }).success).toBe(false);
    expect(sarvamChatSchema.safeParse({ userPrompt: "hi", maxTokens: 0 }).success).toBe(false);
  });

  it("enforces the Bulbul 2,500 character limit and the v4 voice list", () => {
    expect(sarvamTtsSchema.safeParse({ text: "a".repeat(2500), languageCode: "hi-IN" }).success).toBe(true);
    expect(sarvamTtsSchema.safeParse({ text: "a".repeat(2501), languageCode: "hi-IN" }).success).toBe(false);
    expect(sarvamTtsSchema.safeParse({ text: "hi", languageCode: "hi-IN", speaker: "shubh" }).success).toBe(false); // v3 name
    expect(sarvamTtsSchema.safeParse({ text: "hi", languageCode: "hi-IN", speaker: "shubh_enhi_ads" }).success).toBe(true);
  });

  it("enforces the per-model translation character limits", () => {
    const ok = sarvamTranslateSchema.safeParse({ input: "a".repeat(1000), model: "mayura:v1" });
    expect(ok.success).toBe(true);
    const tooLongMayura = sarvamTranslateSchema.safeParse({ input: "a".repeat(1001), model: "mayura:v1" });
    expect(tooLongMayura.success).toBe(false);
    const okAll = sarvamTranslateSchema.safeParse({ input: "a".repeat(1900), model: "sarvam-translate:v1" });
    expect(okAll.success).toBe(true);
  });

  it("caps embedding batch size and count", () => {
    expect(sarvamEmbeddingsSchema.safeParse({ texts: [] }).success).toBe(false);
    expect(sarvamEmbeddingsSchema.safeParse({ texts: Array.from({ length: 65 }, () => "x") }).success).toBe(false);
    expect(sarvamEmbeddingsSchema.safeParse({ texts: ["a", "b"] }).success).toBe(true);
  });

  it("validates Prism question shapes", () => {
    expect(
      sarvamDecisionsSchema.safeParse({ state: "some text", questions: { q: { type: "noul", instructions: "Is it?" } } }).success,
    ).toBe(true);
    expect(
      sarvamDecisionsSchema.safeParse({ state: "some text", questions: { q: { type: "score", criteria: ["only one"] } } }).success,
    ).toBe(false);
    expect(
      sarvamDecisionsSchema.safeParse({ state: "some text", questions: { q: { type: "choice", criteria: { a: "x", b: "y" } } } }).success,
    ).toBe(true);
  });
});

describe("demo mode responses", () => {
  it("labels every demo chat answer as demo", () => {
    const chat = demoChat("hello", "sarvam-105b");
    expect(chat.content).toContain("[DEMO]");
    expect(chat.model).toContain("(demo)");
    expect(chat.usage.totalTokens).toBeNull();
  });

  it("returns a transcript for every STT mode", () => {
    for (const mode of ["transcribe", "translate", "verbatim", "translit", "codemix"]) {
      expect(demoTranscript(mode).transcript).toContain("[DEMO]");
    }
  });

  it("produces deterministic unit vectors that are similar for similar text", () => {
    const a = demoEmbedding("photosynthesis in plants");
    const b = demoEmbedding("photosynthesis in plants");
    const c = demoEmbedding("the capital of France");
    expect(a).toHaveLength(768);
    expect(a).toEqual(b);
    const norm = Math.sqrt(a.reduce((sum, v) => sum + v * v, 0));
    expect(norm).toBeCloseTo(1, 5);
    const dot = (x: number[], y: number[]) => x.reduce((sum, v, i) => sum + v * (y[i] ?? 0), 0);
    expect(dot(a, b)).toBeGreaterThan(dot(a, c));
    expect(demoEmbeddings(["x"]).dimensions).toBe(768);
  });

  it("returns an answer for each Prism question type with probabilities summing to 1", () => {
    const answers = demoDecision({
      urgent: { type: "noul" },
      kind: { type: "choice", criteria: { a: "first", b: "second" } },
      level: { type: "score", criteria: ["low", "mid", "high"] },
    }) as { answers: Record<string, { type: string; probabilities?: Record<string, number> }> };
    expect(answers.answers.urgent?.type).toBe("noul");
    for (const key of ["kind", "level"]) {
      const probabilities = Object.values(answers.answers[key]?.probabilities ?? {});
      expect(probabilities.reduce((sum, p) => sum + p, 0)).toBeCloseTo(1, 5);
    }
  });

  it("demo Parse results convert to markdown with two pages", () => {
    const { markdown, pageCount, blockCount } = blocksToMarkdown(demoParseResults());
    expect(pageCount).toBe(2);
    expect(blockCount).toBeGreaterThan(0);
    expect(markdown).toContain("--- page 1 ---");
    expect(markdown).toContain("Photosynthesis");
  });
});
