import "server-only";
import { sarvamCall } from "@/lib/sarvam/client";
import { SARVAM_MODEL_IDS } from "@/lib/sarvam/config";
import { SarvamError } from "@/lib/sarvam/errors";

/**
 * Translation adapters (Mayura + Sarvam-Translate), transliteration and language ID.
 *
 * Verified against docs.sarvam.ai on 2026-12-25:
 *   POST /translate        { input, source_language_code, target_language_code, model, mode?, output_script?, numerals_format?, speaker_gender? }
 *   POST /transliterate    { input, source_language_code, target_language_code, numerals_format?, spoken_form? }
 *   POST /text-lid         { input } → { language_code, script_code }
 * Limits: mayura:v1 1,000 chars and 11 languages, all modes; sarvam-translate:v1 2,000 chars,
 * all 22 scheduled languages, formal mode only.
 */

export const MAYURA_MAX_CHARS = 1000;
export const SARVAM_TRANSLATE_MAX_CHARS = 2000;
export const TRANSLITERATE_MAX_CHARS = 1000;
export const LID_MAX_CHARS = 1000;

export interface TranslateOptions {
  input: string;
  sourceLanguageCode: string; // BCP-47 or "auto" (mayura only)
  targetLanguageCode: string;
  model?: "mayura:v1" | "sarvam-translate:v1";
  mode?: "formal" | "modern-colloquial" | "classic-colloquial" | "code-mixed";
  outputScript?: "roman" | "fully-native" | "spoken-form-in-native";
  numeralsFormat?: "international" | "native";
  speakerGender?: "Male" | "Female";
}

export interface TranslateResult {
  translatedText: string;
  sourceLanguageCode: string | null;
  requestId: string | null;
  characters: number;
  latencyMs: number;
}

export function translateMaxChars(model: string): number {
  return model === SARVAM_MODEL_IDS.translationAllLanguages ? SARVAM_TRANSLATE_MAX_CHARS : MAYURA_MAX_CHARS;
}

export async function translateText(options: TranslateOptions): Promise<TranslateResult> {
  const model = options.model ?? SARVAM_MODEL_IDS.translation;
  const max = translateMaxChars(model);

  if (!options.input.trim()) throw new SarvamError("invalid_response", "Add some text to translate.");
  if (options.input.length > max) {
    throw new SarvamError("invalid_response", `${model} accepts at most ${max} characters per request.`);
  }

  const body: Record<string, unknown> = {
    input: options.input,
    source_language_code: options.sourceLanguageCode,
    target_language_code: options.targetLanguageCode,
    model,
  };
  if (options.mode) body.mode = options.mode;
  if (options.outputScript) body.output_script = options.outputScript;
  if (options.numeralsFormat) body.numerals_format = options.numeralsFormat;
  if (options.speakerGender) body.speaker_gender = options.speakerGender;

  const { data, latencyMs } = await sarvamCall<{
    request_id?: string | null;
    translated_text?: string;
    source_language_code?: string | null;
  }>({ path: "/translate", json: body });

  if (typeof data?.translated_text !== "string") {
    throw new SarvamError("invalid_response", "Sarvam returned no translated text.");
  }

  return {
    translatedText: data.translated_text,
    sourceLanguageCode: data.source_language_code ?? null,
    requestId: data.request_id ?? null,
    characters: options.input.length,
    latencyMs,
  };
}

export interface TransliterateOptions {
  input: string;
  sourceLanguageCode: string;
  targetLanguageCode: string;
  numeralsFormat?: "international" | "native";
  spokenForm?: boolean;
}

export interface TransliterateResult {
  transliteratedText: string;
  sourceLanguageCode: string | null;
  requestId: string | null;
  characters: number;
  latencyMs: number;
}

export async function transliterateText(options: TransliterateOptions): Promise<TransliterateResult> {
  if (!options.input.trim()) throw new SarvamError("invalid_response", "Add some text to transliterate.");
  if (options.input.length > TRANSLITERATE_MAX_CHARS) {
    throw new SarvamError("invalid_response", `Transliterate accepts at most ${TRANSLITERATE_MAX_CHARS} characters.`);
  }

  const body: Record<string, unknown> = {
    input: options.input,
    source_language_code: options.sourceLanguageCode,
    target_language_code: options.targetLanguageCode,
  };
  if (options.numeralsFormat) body.numerals_format = options.numeralsFormat;
  if (options.spokenForm !== undefined) body.spoken_form = options.spokenForm;

  const { data, latencyMs } = await sarvamCall<{
    request_id?: string | null;
    transliterated_text?: string;
    source_language_code?: string | null;
  }>({ path: "/transliterate", json: body });

  if (typeof data?.transliterated_text !== "string") {
    throw new SarvamError("invalid_response", "Sarvam returned no transliterated text.");
  }

  return {
    transliteratedText: data.transliterated_text,
    sourceLanguageCode: data.source_language_code ?? null,
    requestId: data.request_id ?? null,
    characters: options.input.length,
    latencyMs,
  };
}

export interface LanguageIdResult {
  languageCode: string | null;
  scriptCode: string | null;
  requestId: string | null;
  latencyMs: number;
}

export async function identifyLanguage(input: string): Promise<LanguageIdResult> {
  if (!input.trim()) throw new SarvamError("invalid_response", "Add some text to identify.");
  if (input.length > LID_MAX_CHARS) throw new SarvamError("invalid_response", `Language identification accepts at most ${LID_MAX_CHARS} characters.`);

  const { data, latencyMs } = await sarvamCall<{
    request_id?: string | null;
    language_code?: string | null;
    script_code?: string | null;
  }>({ path: "/text-lid", json: { input } });

  return {
    languageCode: data?.language_code ?? null,
    scriptCode: data?.script_code ?? null,
    requestId: data?.request_id ?? null,
    latencyMs,
  };
}
