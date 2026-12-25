import { z } from "zod";

/**
 * Validation for multiple-choice questions produced by Token Factory in the
 * Study Scanner's "Generate practice test". Pure: no I/O, so both the server
 * action and the unit tests use exactly the same rules.
 */

export const generatedQuestionSchema = z
  .object({
    prompt: z.string().trim().min(5, "A question is too short.").max(1000),
    options: z.array(z.string().trim().min(1).max(300)).min(2, "A question needs at least two options.").max(6),
    correctIndex: z.number().int().min(0).max(5),
    explanation: z.string().trim().min(1).max(2000),
  })
  .refine((question) => question.correctIndex < question.options.length, {
    message: "The correct answer must be one of the options.",
  });

export const generatedQuizSchema = z.object({
  questions: z.array(generatedQuestionSchema).min(1, "There are no questions to save.").max(20),
  difficulty: z.number().int().min(1).max(5).optional(),
  language: z.string().trim().min(2).max(8).optional(),
});

export interface GeneratedQuestion {
  prompt: string;
  options: string[];
  correctIndex: number;
  explanation: string;
}

/**
 * Pull the questions out of a model reply (JSON, optionally fenced) and drop
 * anything that would not validate: a question with fewer than two options, a
 * correct index outside the options, or a missing explanation.
 * Returns null when nothing usable is left.
 */
export function parseGeneratedQuestions(text: string): GeneratedQuestion[] | null {
  try {
    const trimmed = text.trim().replace(/^```(?:json)?/i, "").replace(/```$/, "").trim();
    const start = trimmed.indexOf("{");
    const end = trimmed.lastIndexOf("}");
    if (start === -1 || end === -1) return null;
    const parsed = JSON.parse(trimmed.slice(start, end + 1)) as { questions?: Array<Record<string, unknown>> };
    if (!Array.isArray(parsed.questions)) return null;
    const questions: GeneratedQuestion[] = [];
    for (const raw of parsed.questions) {
      const prompt = typeof raw.prompt === "string" ? raw.prompt.trim() : "";
      const options = Array.isArray(raw.options) ? raw.options.filter((o): o is string => typeof o === "string").map((o) => o.trim()) : [];
      const correctIndex = typeof raw.correct_index === "number" ? raw.correct_index : typeof raw.correctIndex === "number" ? raw.correctIndex : -1;
      const explanation = typeof raw.explanation === "string" ? raw.explanation.trim() : "";
      const candidate = { prompt, options, correctIndex, explanation };
      if (!generatedQuestionSchema.safeParse(candidate).success) continue;
      questions.push(candidate);
    }
    return questions.length > 0 ? questions : null;
  } catch {
    return null;
  }
}
