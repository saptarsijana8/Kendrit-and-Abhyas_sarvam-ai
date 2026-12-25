import { describe, expect, it } from "vitest";
import {
  estimateChatCostInr,
  estimateDocumentAiCostInr,
  estimateEmbeddingCostInr,
  estimatePrismCostInr,
  estimateSttCostInr,
  estimateTokens,
  estimateTranslationCostInr,
  estimateTtsCostInr,
} from "@/lib/sarvam/pricing";

describe("Sarvam cost estimates (published pay-as-you-go rates)", () => {
  it("estimates tokens from ASCII and Indic text", () => {
    expect(estimateTokens("")).toBe(0);
    expect(estimateTokens("a".repeat(400))).toBe(100);
    // Devanagari is denser per token than Latin text.
    expect(estimateTokens("नमस्ते")).toBeGreaterThan(0);
    expect(estimateTokens("नमस्ते")).toBeLessThan(estimateTokens("नमस्ते".repeat(10)));
  });

  it("prices a sarvam-105b chat call at ₹10 in / ₹25 out per 1M tokens", () => {
    // 1M characters of ASCII ≈ 250k tokens → 0.25M tokens in, 1000 output tokens.
    const cost = estimateChatCostInr("sarvam-105b", "a".repeat(1_000_000), 1000);
    const expected = (250_000 / 1_000_000) * 10 + (1000 / 1_000_000) * 25;
    expect(cost).toBeCloseTo(expected, 3);
  });

  it("prices speech to text per second at ₹0.49 per minute", () => {
    expect(estimateSttCostInr(60)).toBeCloseTo(0.49, 4);
    expect(estimateSttCostInr(30)).toBeCloseTo(0.245, 4);
    expect(estimateSttCostInr(0)).toBe(0);
  });

  it("prices Bulbul v4 Flash at ₹2 per 1,000 characters", () => {
    expect(estimateTtsCostInr(1000)).toBeCloseTo(2, 4);
    expect(estimateTtsCostInr(2500)).toBeCloseTo(5, 4);
  });

  it("prices translation, transliteration and language ID separately", () => {
    expect(estimateTranslationCostInr(1000, "translate")).toBeCloseTo(2, 4);
    expect(estimateTranslationCostInr(1000, "transliterate")).toBeCloseTo(2, 4);
    expect(estimateTranslationCostInr(1000, "lid")).toBeCloseTo(0.35, 4);
  });

  it("prices embeddings and Prism on input tokens only", () => {
    expect(estimateEmbeddingCostInr(["a".repeat(4_000_000)])).toBeCloseTo(2, 3);
    expect(estimatePrismCostInr("a".repeat(1_000_000), "")).toBeCloseTo(1, 3);
  });

  it("prices Document AI per page, including extract advanced", () => {
    expect(estimateDocumentAiCostInr("parse", 2)).toBeCloseTo(1.0, 4);
    expect(estimateDocumentAiCostInr("extract", 2, "basic")).toBeCloseTo(2.0, 4);
    expect(estimateDocumentAiCostInr("extract", 2, "advanced")).toBeCloseTo(5.0, 4);
    expect(estimateDocumentAiCostInr("split", 1)).toBeCloseTo(0.75, 4);
    expect(estimateDocumentAiCostInr("classify", 1)).toBeCloseTo(0.5, 4);
    // at least one page is always charged
    expect(estimateDocumentAiCostInr("parse", 0)).toBeCloseTo(0.5, 4);
  });
});
