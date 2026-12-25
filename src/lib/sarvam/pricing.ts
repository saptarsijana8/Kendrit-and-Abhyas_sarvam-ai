/**
 * Cost estimation from the published Sarvam pay-as-you-go rates
 * (docs.sarvam.ai/api/getting-started/pricing, read 2026-12-25, prices in INR, excl. GST).
 *
 * These are ESTIMATES for the local budget guard only. The provider's own usage
 * fields (when returned) are reported separately; no account balance is invented.
 */

export type SpendCategory =
  | "token_factory"
  | "saaras"
  | "bulbul"
  | "document_ai"
  | "translation"
  | "embeddings"
  | "prism";

/** ₹ per 1M tokens for chat models (input / output). */
export const CHAT_RATES_PER_MILLION: Record<string, { input: number; output: number }> = {
  "sarvam-105b": { input: 10, output: 25 },
  "sarvam-105b-conversations": { input: 10, output: 25 },
  "glm5.3": { input: 126, output: 390 },
  "glm5.3-flash": { input: 13.5, output: 45 },
  gemma4: { input: 35, output: 90 },
  "deepseekv4.1-flash-1017": { input: 14, output: 55 },
  "deepseekv4.1-flash-1017-interactive": { input: 25, output: 105 },
  "deepseekv4.1-flash-1214": { input: 14, output: 55 },
  "qwen38-27b": { input: 18, output: 230 },
  // Models without a public per-token rate: fall back to the highest listed rate
  // so the budget guard errs on the side of caution.
  "deepseekv4-pro": { input: 115, output: 350 },
  "kimi-k3.1-pro": { input: 200, output: 950 },
};

export const PRICING = {
  speechToTextPerMinute: 0.49, // billed per second
  textToSpeechV4FlashPerThousandChars: 2.0,
  translatePerThousandChars: 2.0,
  transliteratePerThousandChars: 2.0,
  languageIdPerThousandChars: 0.35,
  embeddingsPerMillionTokens: 2.0,
  prismPerMillionTokens: 4.0,
  documentAiPerPage: {
    parse: 0.5,
    extractBasic: 1.0,
    extractAdvanced: 2.5,
    split: 0.75,
    classify: 0.5,
  },
} as const;

/**
 * Rough token estimate used before a request exists. English text is about
 * 4 characters per token; Indic scripts are denser per token, so non-ASCII
 * characters count as ~1.5 characters per token. Deliberately conservative.
 */
export function estimateTokens(text: string): number {
  if (!text) return 0;
  let ascii = 0;
  let nonAscii = 0;
  for (const char of text) {
    if (char.charCodeAt(0) < 128) ascii += 1;
    else nonAscii += 1;
  }
  return Math.max(1, Math.ceil(ascii / 4 + nonAscii / 1.5));
}

export function roundInr(value: number): number {
  return Math.round(value * 10000) / 10000;
}

export function estimateChatCostInr(model: string, promptText: string, maxOutputTokens: number): number {
  const rates = CHAT_RATES_PER_MILLION[model] ?? CHAT_RATES_PER_MILLION["sarvam-105b"] ?? { input: 10, output: 25 };
  const promptTokens = estimateTokens(promptText);
  const input = (promptTokens / 1_000_000) * rates.input;
  const output = (maxOutputTokens / 1_000_000) * rates.output;
  return roundInr(input + output);
}

export function estimateSttCostInr(durationSeconds: number): number {
  const seconds = Math.max(0, durationSeconds);
  return roundInr((seconds / 60) * PRICING.speechToTextPerMinute);
}

export function estimateTtsCostInr(characters: number): number {
  return roundInr((Math.max(0, characters) / 1000) * PRICING.textToSpeechV4FlashPerThousandChars);
}

export function estimateTranslationCostInr(characters: number, kind: "translate" | "transliterate" | "lid" = "translate"): number {
  const perThousand =
    kind === "lid"
      ? PRICING.languageIdPerThousandChars
      : kind === "transliterate"
        ? PRICING.transliteratePerThousandChars
        : PRICING.translatePerThousandChars;
  return roundInr((Math.max(0, characters) / 1000) * perThousand);
}

export function estimateEmbeddingCostInr(texts: string[]): number {
  const tokens = texts.reduce((sum, text) => sum + estimateTokens(text), 0);
  return roundInr((tokens / 1_000_000) * PRICING.embeddingsPerMillionTokens);
}

export function estimatePrismCostInr(state: string, questionsJson: string): number {
  const tokens = estimateTokens(state) + estimateTokens(questionsJson);
  return roundInr((tokens / 1_000_000) * PRICING.prismPerMillionTokens);
}

export function estimateDocumentAiCostInr(
  operation: "parse" | "extract" | "split" | "classify",
  pages: number,
  extractMode: "basic" | "advanced" = "basic",
): number {
  const safePages = Math.max(1, Math.ceil(pages));
  const perPage =
    operation === "parse"
      ? PRICING.documentAiPerPage.parse
      : operation === "extract"
        ? extractMode === "advanced"
          ? PRICING.documentAiPerPage.extractAdvanced
          : PRICING.documentAiPerPage.extractBasic
        : operation === "split"
          ? PRICING.documentAiPerPage.split
          : PRICING.documentAiPerPage.classify;
  return roundInr(safePages * perPage);
}

export const SPEND_CATEGORY_LABELS: Record<SpendCategory, string> = {
  token_factory: "Token Factory",
  saaras: "Saaras (speech to text)",
  bulbul: "Bulbul (text to speech)",
  document_ai: "Document AI",
  translation: "Translation",
  embeddings: "Embeddings",
  prism: "Prism (decisions)",
};
