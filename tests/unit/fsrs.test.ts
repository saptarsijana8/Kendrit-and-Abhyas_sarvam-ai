import { describe, expect, it } from "vitest";
import {
  applyReview,
  createNewCardState,
  describeNextReview,
  isDue,
  parseCardState,
  serializeCardState,
} from "@/lib/learning/fsrs";

const NOW = new Date("2026-01-01T00:00:00.000Z");

describe("fsrs scheduling", () => {
  it("starts a new card with an immediate due date", () => {
    const card = createNewCardState(NOW);
    expect(card.due.getTime()).toBe(NOW.getTime());
    expect(card.reps).toBe(0);
  });

  it("records a review and moves the due date forward", () => {
    const result = applyReview({}, 3, NOW);
    expect(result.card.reps).toBe(1);
    expect(result.card.due.getTime()).toBeGreaterThan(NOW.getTime());
    expect(result.log).toHaveProperty("rating", 3);
  });

  it("orders the ratings: again is sooner than good, easy is latest", () => {
    const again = applyReview({}, 1, NOW).card.due.getTime();
    const good = applyReview({}, 3, NOW).card.due.getTime();
    const easy = applyReview({}, 4, NOW).card.due.getTime();
    expect(again).toBeLessThanOrEqual(good);
    expect(easy).toBeGreaterThanOrEqual(good);
  });

  it("round-trips through jsonb (dates become ISO strings)", () => {
    const first = applyReview({}, 3, NOW);
    const stored = JSON.parse(JSON.stringify(serializeCardState(first.card))) as unknown;
    const parsed = parseCardState(stored, NOW);
    expect(parsed.due.toISOString()).toBe(first.card.due.toISOString());
    expect(parsed.reps).toBe(1);

    const second = applyReview(stored, 3, first.card.due);
    expect(second.card.reps).toBe(2);
  });

  it("falls back to a new card for missing or corrupt state", () => {
    for (const raw of [null, undefined, "nonsense", 42, {}, { due: "not-a-date" }]) {
      const card = parseCardState(raw, NOW);
      expect(card.reps).toBe(0);
      expect(Number.isNaN(card.due.getTime())).toBe(false);
    }
  });

  it("treats a card with no due date as due now", () => {
    expect(isDue(null, NOW)).toBe(true);
    expect(isDue("2025-12-31T00:00:00.000Z", NOW)).toBe(true);
    expect(isDue("2026-01-02T00:00:00.000Z", NOW)).toBe(false);
  });

  it("describes the next interval in plain words", () => {
    expect(describeNextReview(new Date(NOW.getTime() + 30_000), NOW)).toBe("in under a minute");
    expect(describeNextReview(new Date(NOW.getTime() + 5 * 60_000), NOW)).toBe("in 5 minutes");
    expect(describeNextReview(new Date(NOW.getTime() + 2 * 3_600_000), NOW)).toBe("in 2 hours");
    expect(describeNextReview(new Date(NOW.getTime() + 3 * 86_400_000), NOW)).toBe("in 3 days");
  });
});
