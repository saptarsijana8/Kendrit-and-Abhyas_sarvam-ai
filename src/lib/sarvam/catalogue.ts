/**
 * Sarvam catalogue constants shared by server adapters and browser components.
 * No "server-only" import here: this file holds model ids, voice ids and
 * language codes only — no secrets, no endpoints that need a key.
 *
 * Sources: docs.sarvam.ai model catalogue and /v2/models (read 2026-12-25).
 */

export const SARVAM_MODEL_IDS = {
  chat: "sarvam-105b",
  chatConversations: "sarvam-105b-conversations",
  speechToText: "saaras:v4",
  textToSpeech: "bulbul:v4-flash",
  translation: "mayura:v1",
  translationAllLanguages: "sarvam-translate:v1",
  embeddings: "embeddinggemma-2",
  prism: "sarvam-prism",
} as const;

export const PLAYGROUND_CHAT_MODELS = [
  { id: "sarvam-105b", label: "Sarvam 105B", note: "Default · ₹10 in / ₹25 out per 1M tokens" },
  { id: "sarvam-105b-conversations", label: "Sarvam 105B Conversations", note: "32K context, tuned for dialogue" },
  { id: "glm5.3-flash", label: "GLM-5.3 Flash", note: "Lowest cost" },
  { id: "gemma4", label: "Gemma 4 31B", note: "Fast answers, image input" },
  { id: "deepseekv4.1-flash-1017", label: "DeepSeek V4.1 Flash", note: "Long context" },
] as const;

export const CHAT_MODEL_IDS = PLAYGROUND_CHAT_MODELS.map((m) => m.id) as string[];

/**
 * Bulbul v4 Flash persona IDs named in the official docs.
 * The language tag inside a persona ID is NOT a restriction: any supported
 * language_code works with any persona (docs: "Choose a speaker").
 */
export const BULBUL_VOICES = [
  { id: "shubh_enhi_ads", label: "Shubh — English/Hindi, ads (default)" },
  { id: "simran_en_customer", label: "Simran — English, customer care" },
  { id: "aparna_hi_customer", label: "Aparna — Hindi, customer care" },
  { id: "shubh_hi_ecomm", label: "Shubh — Hindi, e-commerce" },
  { id: "ishita_hi_devotional", label: "Ishita — Hindi, devotional" },
  { id: "shubh_hi_devotional", label: "Shubh — Hindi, devotional" },
] as const;

export const BULBUL_VOICE_IDS = BULBUL_VOICES.map((v) => v.id) as string[];

export const SARVAM_LANGUAGES = [
  { code: "en-IN", label: "English" },
  { code: "hi-IN", label: "हिन्दी — Hindi" },
  { code: "bn-IN", label: "বাংলা — Bengali" },
  { code: "ta-IN", label: "தமிழ் — Tamil" },
  { code: "mr-IN", label: "मराठी — Marathi" },
  { code: "te-IN", label: "తెలుగు — Telugu" },
  { code: "gu-IN", label: "ગુજરાતી — Gujarati" },
  { code: "kn-IN", label: "ಕನ್ನಡ — Kannada" },
  { code: "ml-IN", label: "മലയാളം — Malayalam" },
  { code: "pa-IN", label: "ਪੰਜਾਬੀ — Punjabi" },
  { code: "od-IN", label: "ଓଡ଼ିଆ — Odia" },
] as const;

export const SARVAM_LANGUAGE_CODES = SARVAM_LANGUAGES.map((l) => l.code) as string[];

export const STT_MODES = ["transcribe", "translate", "verbatim", "translit", "codemix"] as const;
export type SttMode = (typeof STT_MODES)[number];

export const TRANSLATION_MODES = ["formal", "modern-colloquial", "classic-colloquial", "code-mixed"] as const;
export const OUTPUT_SCRIPTS = ["roman", "fully-native", "spoken-form-in-native"] as const;

export const DOC_AI_OPERATIONS = ["parse", "extract", "split", "classify"] as const;
export type DocAiOperation = (typeof DOC_AI_OPERATIONS)[number];

/** Map the app's LanguageCode ("en"|"hi"|"bn"|"ta") to a Sarvam BCP-47 code. */
export function toSarvamLanguageCode(language: string): string {
  switch (language) {
    case "hi":
      return "hi-IN";
    case "bn":
      return "bn-IN";
    case "ta":
      return "ta-IN";
    default:
      return "en-IN";
  }
}
