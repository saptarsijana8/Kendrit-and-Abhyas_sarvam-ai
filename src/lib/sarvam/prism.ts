import "server-only";
import { sarvamCall } from "@/lib/sarvam/client";
import { SARVAM_MODEL_IDS } from "@/lib/sarvam/config";
import { SarvamError } from "@/lib/sarvam/errors";

/**
 * Sarvam Prism — Decisions API adapter.
 *
 * Verified against docs.sarvam.ai on 2026-12-25:
 *   POST https://api.sarvam.ai/v2/systemone
 *   body: { model: "sarvam-prism", state: string|object|array, questions: { id: question } }
 *   question types: noul (yes/no) · choice (2–255 options) · score (2–10 levels)
 *   answer: noul → probability; choice → { choice, confidence, probabilities };
 *           score → { score, confidence, legend, probabilities }
 * Not supported on sarvam-prism: temperature, max_tokens, stream, images (422).
 * Output is a model estimate, not a guaranteed truth.
 */

export type PrismQuestion =
  | { type: "noul"; instructions?: string; criteria?: { true?: string; false?: string } }
  | { type: "choice"; instructions?: string; criteria: Record<string, string> }
  | { type: "score"; instructions?: string; criteria: string[] };

export interface PrismAnswerNoul {
  type: "noul";
  noul: number;
}
export interface PrismAnswerChoice {
  type: "choice";
  choice: string;
  confidence: number;
  probabilities: Record<string, number>;
}
export interface PrismAnswerScore {
  type: "score";
  score: number;
  confidence: number;
  legend: Record<string, string>;
  probabilities: Record<string, number>;
}
export type PrismAnswer = PrismAnswerNoul | PrismAnswerChoice | PrismAnswerScore;

export interface PrismResult {
  answers: Record<string, PrismAnswer>;
  latencyMs: number;
}

const MAX_QUESTIONS = 10;

export async function createDecision(state: string | Record<string, unknown>, questions: Record<string, PrismQuestion>): Promise<PrismResult> {
  const ids = Object.keys(questions);
  if (ids.length === 0) throw new SarvamError("invalid_response", "Ask at least one question.");
  if (ids.length > MAX_QUESTIONS) throw new SarvamError("invalid_response", `Send at most ${MAX_QUESTIONS} questions per request in the playground.`);

  for (const id of ids) {
    const question = questions[id];
    if (!question) continue;
    if (question.type === "choice" && Object.keys(question.criteria).length < 2) {
      throw new SarvamError("invalid_response", `Choice question "${id}" needs at least two options.`);
    }
    if (question.type === "score" && (question.criteria.length < 2 || question.criteria.length > 10)) {
      throw new SarvamError("invalid_response", `Score question "${id}" needs 2 to 10 levels.`);
    }
  }

  const { data, latencyMs } = await sarvamCall<{ answers?: Record<string, PrismAnswer> }>({
    path: "/v2/systemone",
    json: { model: SARVAM_MODEL_IDS.prism, state, questions },
  });

  if (!data?.answers || typeof data.answers !== "object") {
    throw new SarvamError("invalid_response", "Sarvam returned no decision.");
  }

  return { answers: data.answers, latencyMs };
}
