import { MISTAKE_CATEGORIES, type MistakeCategory } from "@/lib/types";

export function isMistakeCategory(value: string): value is MistakeCategory {
  return (MISTAKE_CATEGORIES as readonly string[]).includes(value);
}

export const MISTAKE_CATEGORY_LABELS: Record<MistakeCategory, string> = {
  concept_gap: "Concept gap",
  calculation_slip: "Calculation slip",
  misread: "Misread the question",
  uncertain_guess: "Uncertain guess",
  other: "Other",
};

/**
 * A transparent first guess at why an answer went wrong. The learner can
 * always change it — this is a suggestion, not a verdict.
 *
 *  - low confidence (1–2)            → uncertain_guess
 *  - two or more hints were used     → concept_gap
 *  - took four minutes or longer     → misread
 *  - otherwise                       → concept_gap
 */
export function suggestMistakeCategory(input: {
  confidence?: number | null;
  hintsUsed?: number;
  durationSeconds?: number | null;
}): MistakeCategory {
  const { confidence, hintsUsed = 0, durationSeconds } = input;
  if (typeof confidence === "number" && confidence <= 2) return "uncertain_guess";
  if (hintsUsed >= 2) return "concept_gap";
  if (typeof durationSeconds === "number" && durationSeconds >= 240) return "misread";
  return "concept_gap";
}

/**
 * Confidence for a repeated-mistake inference (mistake_patterns.confidence).
 * One observation → 0.4 (tentative). Each extra observation adds 0.2, up to 0.9.
 * The pattern is only "confirmed" from three observations upward.
 */
export function mistakeConfidence(observationCount: number): number {
  if (observationCount <= 0) return 0;
  return Math.min(0.9, Number((0.2 + observationCount * 0.2).toFixed(2)));
}

export function mistakeStatusFor(observationCount: number): "tentative" | "confirmed" {
  return observationCount >= 3 ? "confirmed" : "tentative";
}
