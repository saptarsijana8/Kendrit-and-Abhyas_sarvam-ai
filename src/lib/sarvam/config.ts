import "server-only";
import { getSarvamConfig } from "@/lib/env";

/**
 * Sarvam playground configuration (server-only). The catalogue constants
 * (model ids, voice ids, language codes) live in ./catalogue so that browser
 * components can use the same lists without importing this server module.
 *
 * Verified against docs.sarvam.ai on 2026-12-25:
 *   chat:         POST /v2/chat/completions        (sarvam-105b, …)
 *   STT:          POST /speech-to-text             (saaras:v4)
 *   TTS:          POST /text-to-speech             (bulbul:v4-flash)
 *   Document AI:  POST /doc-ai/v1/job/{parse|extract|split|classify}
 *   translate:    POST /translate                  (mayura:v1, sarvam-translate:v1)
 *   transliterate POST /transliterate · language ID POST /text-lid
 *   embeddings:   POST /v2/embeddings              (embeddinggemma-2)
 *   decisions:    POST /v2/systemone               (sarvam-prism)
 */

export {
  BULBUL_VOICE_IDS,
  BULBUL_VOICES,
  CHAT_MODEL_IDS,
  DOC_AI_OPERATIONS,
  OUTPUT_SCRIPTS,
  PLAYGROUND_CHAT_MODELS,
  SARVAM_LANGUAGE_CODES,
  SARVAM_LANGUAGES,
  SARVAM_MODEL_IDS,
  STT_MODES,
  TRANSLATION_MODES,
  toSarvamLanguageCode,
} from "@/lib/sarvam/catalogue";
export type { DocAiOperation, SttMode } from "@/lib/sarvam/catalogue";

/** Feature flag: the playground is on unless explicitly turned off. */
export function isPlaygroundEnabled(): boolean {
  const raw = process.env.SARVAM_ENABLE_PLAYGROUND?.trim().toLowerCase();
  if (raw === "false" || raw === "0" || raw === "off") return false;
  return true;
}

export function isSarvamKeyConfigured(): boolean {
  return getSarvamConfig() !== null;
}

function positiveNumber(raw: string | undefined): number | null {
  const value = raw?.trim();
  if (!value) return null;
  const parsed = Number(value);
  if (!Number.isFinite(parsed) || parsed <= 0) return null;
  return parsed;
}

export interface BudgetConfig {
  /** Total development budget in INR for one day. Defaults to DEFAULT_DAILY_BUDGET_INR (₹20). */
  dailyBudgetInr: number | null;
  /** A single request above this estimate needs `confirmed: true`. null = never ask. */
  maxRequestCostInr: number | null;
}

/**
 * Daily ceiling used when SARVAM_DAILY_BUDGET_INR is not set.
 * The project owner confirmed ₹20 as the initial daily limit on 2026-12-25.
 */
export const DEFAULT_DAILY_BUDGET_INR = 20;

export function getBudgetConfig(): BudgetConfig {
  return {
    dailyBudgetInr: positiveNumber(process.env.SARVAM_DAILY_BUDGET_INR) ?? DEFAULT_DAILY_BUDGET_INR,
    // Default guard: ₹5 per request unless overridden.
    maxRequestCostInr: positiveNumber(process.env.SARVAM_MAX_REQUEST_COST_INR) ?? 5,
  };
}

export function getDefaultChatModel(): string {
  return getSarvamConfig()?.model ?? "sarvam-105b";
}
