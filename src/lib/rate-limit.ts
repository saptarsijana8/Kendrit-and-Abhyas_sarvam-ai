import "server-only";
import type { SupabaseClient } from "@supabase/supabase-js";

/**
 * PostgreSQL-backed rate limiting (migration 0002, section 12).
 * `consume_rate_limit` is a single atomic upsert, so concurrent requests
 * cannot both slip through on the last slot.
 */

export interface RateLimitRule {
  limit: number;
  windowSeconds: number;
}

export const RATE_LIMITS = {
  /** Tutor calls per learner per hour. */
  tutor: { limit: 40, windowSeconds: 3600 } satisfies RateLimitRule,
  /** Tutor calls per learner per minute (burst guard). */
  tutorBurst: { limit: 6, windowSeconds: 60 } satisfies RateLimitRule,
  /** Quiz submissions per learner per hour. */
  quizSubmit: { limit: 30, windowSeconds: 3600 } satisfies RateLimitRule,
  /** Flashcard reviews per learner per hour (generous: a long session). */
  cardReview: { limit: 600, windowSeconds: 3600 } satisfies RateLimitRule,
  /** Class join attempts per learner per 10 minutes. */
  joinClass: { limit: 10, windowSeconds: 600 } satisfies RateLimitRule,
  /** New tutor conversations per learner per hour. */
  createConversation: { limit: 30, windowSeconds: 3600 } satisfies RateLimitRule,
  /** New flashcards per learner per hour. */
  createCard: { limit: 120, windowSeconds: 3600 } satisfies RateLimitRule,
  /** Practice attempts started per learner per hour. */
  startPractice: { limit: 60, windowSeconds: 3600 } satisfies RateLimitRule,
  /** Reports filed per learner per hour. */
  report: { limit: 20, windowSeconds: 3600 } satisfies RateLimitRule,
} as const;

export type RateLimitName = keyof typeof RATE_LIMITS;

export class RateLimitUnavailableError extends Error {
  constructor(cause?: unknown) {
    super("Rate limiting is unavailable. Has migration 0002 been applied?");
    this.name = "RateLimitUnavailableError";
    this.cause = cause;
  }
}

/**
 * Consume one slot. Returns true when the request is allowed.
 * Throws RateLimitUnavailableError if the database function cannot be reached —
 * callers should treat that as "not allowed" for expensive routes.
 */
export async function consumeRateLimit(
  admin: SupabaseClient,
  name: RateLimitName,
  subject: string,
): Promise<boolean> {
  const rule = RATE_LIMITS[name];
  const bucket = `${name}:${subject}`.slice(0, 200);
  const { data, error } = await admin.rpc("consume_rate_limit", {
    p_bucket: bucket,
    p_limit: rule.limit,
    p_window_seconds: rule.windowSeconds,
  });
  if (error) throw new RateLimitUnavailableError(error);
  return data === true;
}
