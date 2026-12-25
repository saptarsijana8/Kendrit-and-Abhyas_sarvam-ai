import { z } from "zod";
import {
  BULBUL_VOICE_IDS,
  CHAT_MODEL_IDS,
  DOC_AI_OPERATIONS,
  OUTPUT_SCRIPTS,
  SARVAM_LANGUAGE_CODES,
  STT_MODES,
  TRANSLATION_MODES,
} from "@/lib/sarvam/config";

/**
 * Zod schemas for every /api/sarvam/* request body.
 * Nothing the browser sends is trusted beyond these fields.
 */

const languageCode = z.enum(SARVAM_LANGUAGE_CODES as [string, ...string[]]);
const languageCodeOrAuto = z.enum(["auto", ...SARVAM_LANGUAGE_CODES] as [string, ...string[]]);
const languageCodeOrUnknown = z.enum(["unknown", ...SARVAM_LANGUAGE_CODES] as [string, ...string[]]);

export const sarvamChatSchema = z.object({
  model: z.enum(CHAT_MODEL_IDS as [string, ...string[]]).optional(),
  systemPrompt: z.string().max(4000).optional().default(""),
  userPrompt: z.string().trim().min(1, "Write a prompt first.").max(8000),
  temperature: z.number().min(0).max(2).optional(),
  maxTokens: z.number().int().min(1).max(8192).optional(),
  structured: z.enum(["none", "json_object", "json_schema"]).optional().default("none"),
  jsonSchema: z.string().max(4000).optional(),
  stream: z.boolean().optional().default(false),
  demo: z.boolean().optional().default(false),
  confirmed: z.boolean().optional().default(false),
});

export type SarvamChatInput = z.infer<typeof sarvamChatSchema>;

export const sarvamSttFieldsSchema = z.object({
  languageCode: languageCodeOrUnknown.optional().default("unknown"),
  mode: z.enum([...STT_MODES] as [string, ...string[]]).optional().default("transcribe"),
  demo: z.enum(["true", "false"]).optional().default("false"),
  confirmed: z.enum(["true", "false"]).optional().default("false"),
});

export const sarvamTtsSchema = z.object({
  text: z.string().trim().min(1, "Add some text to speak.").max(2500, "Bulbul accepts at most 2,500 characters per request."),
  languageCode,
  speaker: z.enum(BULBUL_VOICE_IDS as [string, ...string[]]).optional().default("shubh_enhi_ads"),
  pace: z.number().min(0.5).max(2).optional(),
  pitch: z.number().min(-0.5).max(0.5).optional(),
  temperature: z.number().min(0.01).max(1).optional(),
  outputCodec: z.enum(["wav", "mp3", "aac", "flac", "opus"]).optional().default("wav"),
  sampleRate: z.number().int().refine((v) => [8000, 16000, 22050, 24000, 32000, 44100, 48000].includes(v), "Unsupported sample rate").optional(),
  demo: z.boolean().optional().default(false),
  confirmed: z.boolean().optional().default(false),
});

export type SarvamTtsInput = z.infer<typeof sarvamTtsSchema>;

export const sarvamTranslateSchema = z
  .object({
    action: z.enum(["translate", "transliterate", "lid"]).optional().default("translate"),
    input: z.string().trim().min(1, "Add some text first.").max(2000, "Send at most 2,000 characters per request."),
    sourceLanguageCode: languageCodeOrAuto.optional().default("auto"),
    targetLanguageCode: languageCode.optional().default("hi-IN"),
    model: z.enum(["mayura:v1", "sarvam-translate:v1"]).optional().default("mayura:v1"),
    mode: z.enum([...TRANSLATION_MODES] as [string, ...string[]]).optional(),
    outputScript: z.enum([...OUTPUT_SCRIPTS] as [string, ...string[]]).optional(),
    numeralsFormat: z.enum(["international", "native"]).optional(),
    speakerGender: z.enum(["Male", "Female"]).optional(),
    demo: z.boolean().optional().default(false),
    confirmed: z.boolean().optional().default(false),
  })
  .superRefine((value, ctx) => {
    if (value.action === "translate") {
      if (value.model === "sarvam-translate:v1" && value.input.length > 2000) {
        ctx.addIssue({ code: "custom", message: "sarvam-translate:v1 accepts at most 2,000 characters." });
      }
      if (value.model === "mayura:v1" && value.input.length > 1000) {
        ctx.addIssue({ code: "custom", message: "mayura:v1 accepts at most 1,000 characters per request." });
      }
    }
    if (value.action === "transliterate" && value.input.length > 1000) {
      ctx.addIssue({ code: "custom", message: "Transliterate accepts at most 1,000 characters." });
    }
    if (value.action === "lid" && value.input.length > 1000) {
      ctx.addIssue({ code: "custom", message: "Language identification accepts at most 1,000 characters." });
    }
  });

export type SarvamTranslateInput = z.infer<typeof sarvamTranslateSchema>;

export const EMBEDDING_TASKS = [
  "search_query",
  "document",
  "question_answering",
  "fact_checking",
  "classification",
  "clustering",
  "sentence_similarity",
  "code_retrieval",
] as const;

export const sarvamEmbeddingsSchema = z.object({
  texts: z.array(z.string().trim().min(1).max(20000)).min(1, "Send at least one text.").max(64, "Send at most 64 texts per request."),
  task: z.enum(EMBEDDING_TASKS).optional().default("document"),
  title: z.string().trim().max(200).optional(),
  demo: z.boolean().optional().default(false),
  confirmed: z.boolean().optional().default(false),
});

export type SarvamEmbeddingsInput = z.infer<typeof sarvamEmbeddingsSchema>;

const prismQuestionSchema = z.discriminatedUnion("type", [
  z.object({
    type: z.literal("noul"),
    instructions: z.string().max(2000).optional(),
    criteria: z.object({ true: z.string().max(2000).optional(), false: z.string().max(2000).optional() }).optional(),
  }),
  z.object({
    type: z.literal("choice"),
    instructions: z.string().max(2000).optional(),
    criteria: z.record(z.string().min(1).max(120), z.string().max(2000)),
  }),
  z.object({
    type: z.literal("score"),
    instructions: z.string().max(2000).optional(),
    criteria: z.array(z.string().min(1).max(200)).min(2).max(10),
  }),
]);

export const sarvamDecisionsSchema = z.object({
  state: z.string().trim().min(1, "Add the text to decide on.").max(20000),
  questions: z
    .record(z.string().min(1).max(60), prismQuestionSchema)
    .refine((questions) => Object.keys(questions).length > 0, "Ask at least one question."),
  demo: z.boolean().optional().default(false),
  confirmed: z.boolean().optional().default(false),
});

export type SarvamDecisionsInput = z.infer<typeof sarvamDecisionsSchema>;

export const sarvamDocAiJobSchema = z.object({
  jobId: z.string().trim().min(1).max(200),
  action: z.enum(["status", "results"]),
  operation: z.enum(DOC_AI_OPERATIONS as unknown as [string, ...string[]]).optional().default("parse"),
  format: z.enum(["md", "html", "json"]).optional().default("json"),
  demo: z.boolean().optional().default(false),
});

export type SarvamDocAiJobInput = z.infer<typeof sarvamDocAiJobSchema>;

export const DOC_AI_SUBMIT_FIELDS = z.object({
  operation: z.enum(DOC_AI_OPERATIONS as unknown as [string, ...string[]]),
  language: languageCode.optional().default("en-IN"),
  outputFormat: z.enum(["md", "html", "json"]).optional().default("md"),
  extractMode: z.enum(["basic", "advanced"]).optional().default("basic"),
  schema: z.string().max(20000).optional(),
  instructions: z.string().max(8000).optional(),
  contentType: z.enum(["printed", "handwritten", "mixed"]).optional(),
  categories: z.string().max(2000).optional(),
  pages: z.coerce.number().int().min(1).max(200).optional().default(1),
  demo: z.enum(["true", "false"]).optional().default("false"),
  confirmed: z.enum(["true", "false"]).optional().default("false"),
});

/** First zod issue as a short message, matching firstIssue() in schemas.ts. */
export function firstSarvamIssue(error: z.ZodError): string {
  const issue = error.issues[0];
  return issue?.message ?? "Please check the form and try again.";
}

/**
 * POST /api/sarvam/estimate — pre-request cost estimate.
 * A discriminated union on `operation`; every field the estimator needs and
 * nothing else. Validated before it reaches estimateRequest().
 */
export const sarvamEstimateSchema = z.discriminatedUnion("operation", [
  z.object({
    operation: z.literal("chat"),
    model: z.enum(CHAT_MODEL_IDS as [string, ...string[]]),
    systemPrompt: z.string().max(4000).optional().default(""),
    userPrompt: z.string().trim().min(1).max(8000),
    maxTokens: z.number().int().min(1).max(8192).optional().default(1024),
  }),
  z.object({
    operation: z.literal("stt"),
    durationSeconds: z.number().min(0).max(30).optional().default(0),
  }),
  z.object({
    operation: z.literal("tts"),
    characters: z.number().int().min(1).max(2500),
  }),
  z.object({
    operation: z.literal("document_ai"),
    docOperation: z.enum(DOC_AI_OPERATIONS),
    pages: z.number().int().min(1).max(10),
    extractMode: z.enum(["basic", "advanced"]).optional().default("basic"),
  }),
  z.object({
    operation: z.literal("translate"),
    action: z.enum(["translate", "transliterate", "lid"]).optional().default("translate"),
    input: z.string().trim().min(1).max(2000),
    model: z.enum(["mayura:v1", "sarvam-translate:v1"]).optional().default("mayura:v1"),
  }),
  z.object({
    operation: z.literal("embeddings"),
    texts: z.array(z.string().trim().min(1).max(20000)).min(1).max(64),
  }),
  z.object({
    operation: z.literal("prism"),
    state: z.string().trim().min(1).max(20000),
    questions: z
      .record(z.string().min(1).max(60), z.unknown())
      .refine((questions) => Object.keys(questions).length > 0, "Ask at least one question."),
  }),
]);

export type SarvamEstimateInput = z.infer<typeof sarvamEstimateSchema>;
