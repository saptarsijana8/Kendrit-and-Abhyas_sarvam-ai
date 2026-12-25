import "server-only";
import type { DocAiOperation } from "@/lib/sarvam/catalogue";
import {
  estimateChatCostInr,
  estimateDocumentAiCostInr,
  estimateEmbeddingCostInr,
  estimatePrismCostInr,
  estimateSttCostInr,
  estimateTranslationCostInr,
  estimateTtsCostInr,
  SPEND_CATEGORY_LABELS,
  type SpendCategory,
} from "@/lib/sarvam/pricing";
import { checkBudget, getBudgetSnapshot, type BudgetBlockCode } from "@/lib/sarvam/playground/budget-guard";

/**
 * Pre-request cost estimate for every paid Sarvam operation.
 *
 * PURE: it reads the published rates and the server's own ledger and returns
 * numbers. It never imports the HTTP client, never calls Sarvam and never
 * records usage — so asking for an estimate costs nothing and cannot spend.
 *
 * The same numbers feed the paid routes: the estimate shown to the user before
 * they confirm is computed by this module, and the route re-computes it on the
 * server from the validated body (a client cannot send its own figure).
 */

export type EstimateInput =
  | { operation: "chat"; model: string; systemPrompt?: string; userPrompt: string; maxTokens?: number }
  | { operation: "stt"; durationSeconds?: number }
  | { operation: "tts"; characters: number }
  | { operation: "document_ai"; docOperation: DocAiOperation; pages: number; extractMode?: "basic" | "advanced" }
  | { operation: "translate"; action?: "translate" | "transliterate" | "lid"; input: string; model?: string }
  | { operation: "embeddings"; texts: string[] }
  | { operation: "prism"; state: string; questions: Record<string, unknown> };

export interface EstimateResult {
  /** Human name of the API, e.g. "Token Factory". */
  api: string;
  category: SpendCategory;
  model: string;
  operation: string;
  /** Short, human summary of what is being sent (characters, pages, tokens…). */
  inputSummary: string;
  estimatedCostInr: number;
  budget: {
    dailyBudgetInr: number | null;
    spentTodayInr: number;
    remainingTodayInr: number | null;
    /** Remaining after this request would be charged. */
    afterThisInr: number | null;
    categorySpentInr: number;
    categoryCeilingInr: number | null;
  };
  decision: { allowed: boolean; code?: BudgetBlockCode; message?: string };
  /** True when the estimate is above SARVAM_MAX_REQUEST_COST_INR: confirm explicitly. */
  requiresConfirmation: boolean;
  maxRequestCostInr: number | null;
}

function snapshotFor(category: SpendCategory, estimatedCostInr: number) {
  const snapshot = getBudgetSnapshot();
  const categorySpent = snapshot.spentByCategory[category] ?? 0;
  return {
    dailyBudgetInr: snapshot.dailyBudgetInr,
    spentTodayInr: snapshot.spentTodayInr,
    remainingTodayInr: snapshot.remainingTodayInr,
    afterThisInr:
      snapshot.dailyBudgetInr === null ? null : Math.max(0, Math.round((snapshot.dailyBudgetInr - snapshot.spentTodayInr - estimatedCostInr) * 10000) / 10000),
    categorySpentInr: categorySpent,
    categoryCeilingInr: snapshot.ceilingByCategory[category] ?? null,
  };
}

export function estimateRequest(input: EstimateInput): EstimateResult {
  let category: SpendCategory;
  let model: string;
  let operation: string;
  let inputSummary: string;
  let estimatedCostInr: number;

  switch (input.operation) {
    case "chat": {
      category = "token_factory";
      model = input.model;
      operation = "chat";
      const promptChars = (input.systemPrompt ?? "").length + input.userPrompt.length;
      const maxTokens = input.maxTokens ?? 1024;
      estimatedCostInr = estimateChatCostInr(model, `${input.systemPrompt ?? ""}\n${input.userPrompt}`, maxTokens);
      inputSummary = `${promptChars} characters in the prompt · up to ${maxTokens} output tokens`;
      break;
    }
    case "stt": {
      category = "saaras";
      model = "saaras:v4";
      operation = "transcribe";
      const seconds = input.durationSeconds && input.durationSeconds > 0 ? input.durationSeconds : 30;
      estimatedCostInr = estimateSttCostInr(seconds);
      inputSummary = `${seconds} second${seconds === 1 ? "" : "s"} of audio${input.durationSeconds ? "" : " (worst case: the 30 s REST limit)"}`;
      break;
    }
    case "tts": {
      category = "bulbul";
      model = "bulbul:v4-flash";
      operation = "synthesize";
      estimatedCostInr = estimateTtsCostInr(input.characters);
      inputSummary = `${input.characters} character${input.characters === 1 ? "" : "s"} of text`;
      break;
    }
    case "document_ai": {
      category = "document_ai";
      model = "sarvam-vision-v1";
      operation = input.docOperation;
      estimatedCostInr = estimateDocumentAiCostInr(input.docOperation, input.pages, input.extractMode ?? "basic");
      inputSummary = `${input.pages} page${input.pages === 1 ? "" : "s"}${input.docOperation === "extract" ? ` · ${input.extractMode ?? "basic"} mode` : ""}`;
      break;
    }
    case "translate": {
      category = "translation";
      const action = input.action ?? "translate";
      model = action === "translate" ? (input.model ?? "mayura:v1") : action === "lid" ? "text-lid" : "transliterate";
      operation = action;
      const kind = action === "lid" ? "lid" : action === "transliterate" ? "transliterate" : "translate";
      estimatedCostInr = estimateTranslationCostInr(input.input.length, kind);
      inputSummary = `${input.input.length} character${input.input.length === 1 ? "" : "s"} of text`;
      break;
    }
    case "embeddings": {
      category = "embeddings";
      model = "embeddinggemma-2";
      operation = "embed";
      estimatedCostInr = estimateEmbeddingCostInr(input.texts);
      const characters = input.texts.reduce((sum, text) => sum + text.length, 0);
      inputSummary = `${input.texts.length} text${input.texts.length === 1 ? "" : "s"} · ${characters} characters`;
      break;
    }
    case "prism": {
      category = "prism";
      model = "sarvam-prism";
      operation = "decide";
      estimatedCostInr = estimatePrismCostInr(input.state, JSON.stringify(input.questions));
      const questions = Object.keys(input.questions).length;
      inputSummary = `${input.state.length} characters of state · ${questions} question${questions === 1 ? "" : "s"}`;
      break;
    }
  }

  const decision = checkBudget({ category, estimatedCostInr, confirmed: false });
  const snapshot = getBudgetSnapshot();

  return {
    api: SPEND_CATEGORY_LABELS[category],
    category,
    model,
    operation,
    inputSummary,
    estimatedCostInr,
    budget: snapshotFor(category, estimatedCostInr),
    decision: decision.allowed
      ? { allowed: true }
      : { allowed: false, code: decision.code, message: decision.message },
    requiresConfirmation: decision.code === "CONFIRMATION_REQUIRED",
    maxRequestCostInr: snapshot.maxRequestCostInr,
  };
}
