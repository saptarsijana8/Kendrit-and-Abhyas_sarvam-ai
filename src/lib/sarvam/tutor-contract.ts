import { z } from "zod";
import type { TutorMode } from "@/lib/types";

/**
 * The tutor prompt contract (docs/ai-and-sarvam-integrations.md, section 6).
 * The model must answer with ONE JSON object matching this schema. Anything
 * else is rejected and the caller falls back safely — never shown raw.
 */
export const tutorOutputSchema = z.object({
  restatement: z.string().min(1).max(600),
  concept: z.string().min(1).max(1500),
  hint: z.string().max(800).nullable(),
  steps: z.array(z.string().min(1).max(700)).max(12),
  answer: z.string().max(800).nullable(),
  language: z.string().min(2).max(8),
  topic_tags: z.array(z.string().min(1).max(60)).max(8),
  uncertainty_note: z.string().max(500).nullable(),
  suggested_next_action: z.string().max(300).nullable(),
});

export type TutorOutput = z.infer<typeof tutorOutputSchema>;

export type TutorValidation =
  | { ok: true; value: TutorOutput }
  | { ok: false; reason: string };

/** Pull the first JSON object out of a model reply (fenced or bare). */
export function extractJsonObject(text: string): unknown {
  const trimmed = text.trim();

  const fenced = trimmed.match(/```(?:json)?\s*([\s\S]*?)```/i);
  const candidate = fenced?.[1]?.trim() ?? trimmed;

  const start = candidate.indexOf("{");
  const end = candidate.lastIndexOf("}");
  if (start === -1 || end === -1 || end <= start) return null;

  try {
    return JSON.parse(candidate.slice(start, end + 1));
  } catch {
    return null;
  }
}

/**
 * Validate a model reply against the contract and the mode rules:
 *  - hint mode MUST NOT reveal the final answer;
 *  - explain / solution modes must carry at least one step.
 */
export function validateTutorOutput(rawText: string, mode: TutorMode): TutorValidation {
  const json = extractJsonObject(rawText);
  if (json === null) return { ok: false, reason: "reply was not valid JSON" };

  const parsed = tutorOutputSchema.safeParse(json);
  if (!parsed.success) return { ok: false, reason: `reply did not match the contract: ${parsed.error.issues[0]?.message ?? "invalid"}` };

  const value = parsed.data;

  if (mode === "hint") {
    if (value.answer !== null && value.answer.trim().length > 0) {
      return { ok: false, reason: "hint mode must not reveal the final answer" };
    }
    if (value.hint === null || value.hint.trim().length === 0) {
      return { ok: false, reason: "hint mode needs a hint" };
    }
  }

  if (mode !== "hint" && value.steps.length === 0) {
    return { ok: false, reason: "explain and solution modes need at least one step" };
  }

  return { ok: true, value };
}
