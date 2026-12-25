import "server-only";
import type { SpendCategory } from "@/lib/sarvam/pricing";

/**
 * In-memory usage ledger for the playground.
 *
 * It records what THIS server process has sent today (estimated cost, latency,
 * errors). It is not an account balance: Sarvam does not expose a documented
 * balance endpoint, so the dashboard says "locally estimated" and never
 * claims to know the real remaining credits.
 *
 * Stored on globalThis so it survives Next.js hot reloads in development.
 */

export interface UsageEntry {
  at: number;
  api: SpendCategory;
  model: string | null;
  operation: string | null;
  ok: boolean;
  estimatedCostInr: number;
  latencyMs: number | null;
  status: number | null;
  errorKind: string | null;
}

interface LedgerState {
  day: string;
  requestsToday: number;
  totalEstimatedCostInr: number;
  spentByCategory: Record<SpendCategory, number>;
  recent: UsageEntry[];
  lastSuccess: { at: number; api: SpendCategory; model: string | null; latencyMs: number | null } | null;
}

const MAX_RECENT = 50;
const MAX_RECENT_ERRORS = 5;

const EMPTY_CATEGORIES: Record<SpendCategory, number> = {
  token_factory: 0,
  saaras: 0,
  bulbul: 0,
  document_ai: 0,
  translation: 0,
  embeddings: 0,
  prism: 0,
};

/** Calendar day in IST (Asia/Kolkata) so "today" matches the user's clock. */
export function todayKey(now: Date = new Date()): string {
  const ist = new Date(now.getTime() + 5.5 * 60 * 60 * 1000);
  return ist.toISOString().slice(0, 10);
}

const GLOBAL_KEY = "__kendrit_sarvam_usage_ledger__";

function freshState(day: string): LedgerState {
  return {
    day,
    requestsToday: 0,
    totalEstimatedCostInr: 0,
    spentByCategory: { ...EMPTY_CATEGORIES },
    recent: [],
    lastSuccess: null,
  };
}

function getState(): LedgerState {
  const holder = globalThis as unknown as Record<string, LedgerState | undefined>;
  const today = todayKey();
  const existing = holder[GLOBAL_KEY];
  if (!existing || existing.day !== today) {
    const state = freshState(today);
    holder[GLOBAL_KEY] = state;
    return state;
  }
  return existing;
}

export function recordUsage(entry: Omit<UsageEntry, "at"> & { at?: number }): void {
  const state = getState();
  const full: UsageEntry = { ...entry, at: entry.at ?? Date.now() };
  state.requestsToday += 1;
  state.totalEstimatedCostInr = Math.round((state.totalEstimatedCostInr + Math.max(0, full.estimatedCostInr)) * 10000) / 10000;
  state.spentByCategory[full.api] = Math.round(((state.spentByCategory[full.api] ?? 0) + Math.max(0, full.estimatedCostInr)) * 10000) / 10000;
  state.recent.push(full);
  if (state.recent.length > MAX_RECENT) state.recent.splice(0, state.recent.length - MAX_RECENT);
  if (full.ok) {
    state.lastSuccess = { at: full.at, api: full.api, model: full.model, latencyMs: full.latencyMs };
  }
}

export interface UsageSummary {
  day: string;
  requestsToday: number;
  totalEstimatedCostInr: number;
  spentByCategory: Record<SpendCategory, number>;
  lastSuccess: LedgerState["lastSuccess"];
  recentErrors: UsageEntry[];
  recent: UsageEntry[];
}

export function getUsageSummary(): UsageSummary {
  const state = getState();
  return {
    day: state.day,
    requestsToday: state.requestsToday,
    totalEstimatedCostInr: state.totalEstimatedCostInr,
    spentByCategory: { ...state.spentByCategory },
    lastSuccess: state.lastSuccess,
    recentErrors: state.recent.filter((entry) => !entry.ok).slice(-MAX_RECENT_ERRORS).reverse(),
    recent: [...state.recent].reverse().slice(0, 10),
  };
}

/** Test helper only. */
export function resetUsageForTests(): void {
  const holder = globalThis as unknown as Record<string, LedgerState | undefined>;
  delete holder[GLOBAL_KEY];
}
