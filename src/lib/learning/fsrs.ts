import { createEmptyCard, fsrs, State, type Card, type Grade } from "ts-fsrs";

/**
 * Spaced repetition. `ts-fsrs` owns the algorithm; this module is the only
 * place the app touches it. The complete card state is stored as jsonb in
 * flashcards.fsrs_state, and due_at mirrors card.due for fast queries.
 */

export type ReviewRating = 1 | 2 | 3 | 4;

export const RATING_LABELS: Record<ReviewRating, string> = {
  1: "again",
  2: "hard",
  3: "good",
  4: "easy",
};

/** Fuzzing is disabled so that a rating always produces the same schedule (testable). */
const scheduler = fsrs({ enable_fuzz: false });

export function createNewCardState(now: Date = new Date()): Card {
  return createEmptyCard(now);
}

/** jsonb stores dates as ISO strings; turn them back into a ts-fsrs Card. */
export function parseCardState(raw: unknown, now: Date = new Date()): Card {
  const base = createEmptyCard(now);
  if (!raw || typeof raw !== "object") return base;

  const r = raw as Record<string, unknown>;
  const dueRaw = typeof r.due === "string" || typeof r.due === "number" ? new Date(r.due) : null;
  const lastRaw = typeof r.last_review === "string" || typeof r.last_review === "number" ? new Date(r.last_review) : null;

  const stateValue = typeof r.state === "number" && r.state in State ? (r.state as State) : base.state;

  return {
    due: dueRaw && !Number.isNaN(dueRaw.getTime()) ? dueRaw : base.due,
    stability: typeof r.stability === "number" ? r.stability : base.stability,
    difficulty: typeof r.difficulty === "number" ? r.difficulty : base.difficulty,
    scheduled_days: typeof r.scheduled_days === "number" ? r.scheduled_days : base.scheduled_days,
    learning_steps: typeof r.learning_steps === "number" ? r.learning_steps : base.learning_steps,
    reps: typeof r.reps === "number" ? r.reps : base.reps,
    lapses: typeof r.lapses === "number" ? r.lapses : base.lapses,
    state: stateValue,
    ...(lastRaw && !Number.isNaN(lastRaw.getTime()) ? { last_review: lastRaw } : {}),
  };
}

export function serializeCardState(card: Card): Record<string, unknown> {
  return JSON.parse(JSON.stringify(card)) as Record<string, unknown>;
}

export interface ReviewResult {
  card: Card;
  /** Full scheduler log for review_logs.scheduler_result. */
  log: Record<string, unknown>;
}

/** Apply one review rating and return the next card state plus the log. */
export function applyReview(current: unknown, rating: ReviewRating, now: Date = new Date()): ReviewResult {
  const card = parseCardState(current, now);
  const result = scheduler.next(card, now, rating as Grade);
  return {
    card: result.card,
    log: JSON.parse(JSON.stringify(result.log)) as Record<string, unknown>,
  };
}

/** A card with no due date is new and ready immediately. */
export function isDue(dueAt: string | null | undefined, now: Date = new Date()): boolean {
  if (!dueAt) return true;
  const due = new Date(dueAt);
  if (Number.isNaN(due.getTime())) return true;
  return due.getTime() <= now.getTime();
}

/** Human-friendly gap until the next review, for the "Next review" line. */
export function describeNextReview(dueAt: Date, now: Date = new Date()): string {
  const ms = dueAt.getTime() - now.getTime();
  if (ms <= 60_000) return "in under a minute";
  const minutes = Math.round(ms / 60_000);
  if (minutes < 60) return `in ${minutes} minute${minutes === 1 ? "" : "s"}`;
  const hours = Math.round(minutes / 60);
  if (hours < 24) return `in ${hours} hour${hours === 1 ? "" : "s"}`;
  const days = Math.round(hours / 24);
  return `in ${days} day${days === 1 ? "" : "s"}`;
}
