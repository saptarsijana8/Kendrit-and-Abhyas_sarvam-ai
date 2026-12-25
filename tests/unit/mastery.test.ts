import { describe, expect, it } from "vitest";
import {
  applyMasteryObservation,
  bandFromScore,
  clampScore,
  emptyMastery,
  masteryFromRow,
  SCORE_MAX,
  SCORE_MIN,
} from "@/lib/learning/mastery";

describe("topic mastery rules", () => {
  it("starts at getting_started with no evidence", () => {
    expect(emptyMastery()).toEqual({
      evidenceCount: 0,
      band: "getting_started",
      summary: { score: 0, correct: 0, incorrect: 0 },
    });
  });

  it("adds +1 for a correct answer with no hints", () => {
    const next = applyMasteryObservation(emptyMastery(), { correct: true });
    expect(next.summary.score).toBe(1);
    expect(next.summary.correct).toBe(1);
    expect(next.evidenceCount).toBe(1);
    expect(next.band).toBe("building");
  });

  it("adds only +0.5 when hints were used", () => {
    const next = applyMasteryObservation(emptyMastery(), { correct: true, hintsUsed: 2 });
    expect(next.summary.score).toBe(0.5);
    expect(next.band).toBe("getting_started");
  });

  it("subtracts 1 for a wrong answer and never goes below the floor", () => {
    let state = emptyMastery();
    for (let i = 0; i < 20; i += 1) state = applyMasteryObservation(state, { correct: false });
    expect(state.summary.score).toBe(SCORE_MIN);
    expect(state.summary.incorrect).toBe(20);
    expect(state.band).toBe("getting_started");
  });

  it("caps the score at the ceiling", () => {
    let state = emptyMastery();
    for (let i = 0; i < 20; i += 1) state = applyMasteryObservation(state, { correct: true });
    expect(state.summary.score).toBe(SCORE_MAX);
    expect(state.band).toBe("strong");
  });

  it("maps score to band at the documented thresholds", () => {
    expect(bandFromScore(0, 0)).toBe("getting_started");
    expect(bandFromScore(0.9, 3)).toBe("getting_started");
    expect(bandFromScore(1, 1)).toBe("building");
    expect(bandFromScore(2.9, 3)).toBe("building");
    expect(bandFromScore(3, 3)).toBe("comfortable");
    expect(bandFromScore(5.9, 5)).toBe("comfortable");
    expect(bandFromScore(6, 6)).toBe("strong");
  });

  it("clamps scores to [-10, 10]", () => {
    expect(clampScore(99)).toBe(10);
    expect(clampScore(-99)).toBe(-10);
    expect(clampScore(2.5)).toBe(2.5);
  });

  it("rebuilds state from a topic_mastery row", () => {
    const state = masteryFromRow({
      evidence_count: 4,
      mastery_band: "comfortable",
      evidence_summary: { score: 3.5, correct: 4, incorrect: 1 },
    });
    expect(state.evidenceCount).toBe(4);
    expect(state.band).toBe("comfortable");
    expect(state.summary.score).toBe(3.5);
  });
});
