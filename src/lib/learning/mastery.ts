import type { MasteryBand } from "@/lib/types";

/**
 * Topic mastery: a transparent, rule-based estimate from repeated evidence.
 * It is deliberately separate from FSRS (architecture section 8).
 *
 * Rule: every quiz answer contributes
 *   +1.0 when correct with no hints,
 *   +0.5 when correct after using hints,
 *   -1.0 when incorrect.
 * The running score is clamped to [-10, 10]. The band comes from the score:
 *   score < 1  → getting_started
 *   score < 3  → building
 *   score < 6  → comfortable
 *   otherwise  → strong
 */

export interface MasterySummary {
  score: number;
  correct: number;
  incorrect: number;
}

export interface MasteryState {
  evidenceCount: number;
  band: MasteryBand;
  summary: MasterySummary;
}

export const SCORE_MIN = -10;
export const SCORE_MAX = 10;

export function emptyMastery(): MasteryState {
  return { evidenceCount: 0, band: "getting_started", summary: { score: 0, correct: 0, incorrect: 0 } };
}

export function readMasterySummary(raw: unknown): MasterySummary {
  if (!raw || typeof raw !== "object") return { score: 0, correct: 0, incorrect: 0 };
  const r = raw as Record<string, unknown>;
  return {
    score: typeof r.score === "number" ? r.score : 0,
    correct: typeof r.correct === "number" ? r.correct : 0,
    incorrect: typeof r.incorrect === "number" ? r.incorrect : 0,
  };
}

export function bandFromScore(score: number, evidenceCount: number): MasteryBand {
  if (evidenceCount <= 0) return "getting_started";
  if (score < 1) return "getting_started";
  if (score < 3) return "building";
  if (score < 6) return "comfortable";
  return "strong";
}

export function clampScore(score: number): number {
  return Math.max(SCORE_MIN, Math.min(SCORE_MAX, score));
}

export interface MasteryObservation {
  correct: boolean;
  hintsUsed?: number;
}

export function applyMasteryObservation(state: MasteryState, observation: MasteryObservation): MasteryState {
  const hintsUsed = observation.hintsUsed ?? 0;
  let weight = observation.correct ? 1 : -1;
  if (observation.correct && hintsUsed > 0) weight = 0.5;

  const summary: MasterySummary = {
    score: clampScore(state.summary.score + weight),
    correct: state.summary.correct + (observation.correct ? 1 : 0),
    incorrect: state.summary.incorrect + (observation.correct ? 0 : 1),
  };
  const evidenceCount = state.evidenceCount + 1;

  return { evidenceCount, band: bandFromScore(summary.score, evidenceCount), summary };
}

/** Build a state from a topic_mastery row. */
export function masteryFromRow(row: { evidence_count: number; mastery_band: string; evidence_summary: unknown }): MasteryState {
  const summary = readMasterySummary(row.evidence_summary);
  const band = (["getting_started", "building", "comfortable", "strong"] as const).includes(row.mastery_band as MasteryBand)
    ? (row.mastery_band as MasteryBand)
    : bandFromScore(summary.score, row.evidence_count);
  return { evidenceCount: row.evidence_count, band, summary };
}
