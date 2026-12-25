import "server-only";

/**
 * Small in-memory rate limiter for the playground routes.
 *
 * The existing rate limiter (src/lib/rate-limit.ts) is database-backed and needs
 * Supabase; the playground must work without it. This guard is per-process and
 * is a cost safety net, not an authentication boundary.
 */

interface Window {
  count: number;
  resetAt: number;
}

const GLOBAL_KEY = "__kendrit_sarvam_rate_limit__";
const MAX_KEYS = 2000;

function getStore(): Map<string, Window> {
  const holder = globalThis as unknown as Record<string, Map<string, Window> | undefined>;
  if (!holder[GLOBAL_KEY]) holder[GLOBAL_KEY] = new Map();
  const store = holder[GLOBAL_KEY] as Map<string, Window>;
  if (store.size > MAX_KEYS) {
    const now = Date.now();
    for (const [key, window] of store) {
      if (window.resetAt <= now) store.delete(key);
    }
  }
  return store;
}

export interface RateLimitRule {
  limit: number;
  windowMs: number;
}

/** The playground allows 20 paid requests per minute per client. */
export const PLAYGROUND_RATE_LIMIT: RateLimitRule = { limit: 20, windowMs: 60_000 };

export function consumeLocalRateLimit(key: string, rule: RateLimitRule = PLAYGROUND_RATE_LIMIT): { allowed: boolean; retryAfterSeconds: number } {
  const store = getStore();
  const now = Date.now();
  const current = store.get(key);
  if (!current || current.resetAt <= now) {
    store.set(key, { count: 1, resetAt: now + rule.windowMs });
    return { allowed: true, retryAfterSeconds: 0 };
  }
  if (current.count >= rule.limit) {
    return { allowed: false, retryAfterSeconds: Math.max(1, Math.ceil((current.resetAt - now) / 1000)) };
  }
  current.count += 1;
  return { allowed: true, retryAfterSeconds: 0 };
}

/** Test helper only. */
export function clearRateLimitForTests(): void {
  const holder = globalThis as unknown as Record<string, Map<string, Window> | undefined>;
  holder[GLOBAL_KEY] = new Map();
}
