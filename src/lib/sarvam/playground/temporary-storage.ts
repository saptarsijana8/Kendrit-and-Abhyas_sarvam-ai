import "server-only";

/**
 * Bounded, short-lived in-memory store for the playground.
 *
 * Used for demo Document AI jobs so that "submit → poll status → fetch results"
 * behaves the same in demo mode. Nothing here is persisted: entries expire
 * (TTL) and the store is capped, so memory cannot grow without limit.
 * Real API mode keeps jobs at Sarvam — the job id is passed straight through.
 */

interface TempEntry {
  kind: string;
  createdAt: number;
  expiresAt: number;
  data: unknown;
}

interface TempState {
  entries: Map<string, TempEntry>;
}

const GLOBAL_KEY = "__kendrit_sarvam_temp_store__";
const MAX_ENTRIES = 50;
const TTL_MS = 30 * 60 * 1000;

function getState(): TempState {
  const holder = globalThis as unknown as Record<string, TempState | undefined>;
  if (!holder[GLOBAL_KEY]) holder[GLOBAL_KEY] = { entries: new Map() };
  const state = holder[GLOBAL_KEY] as TempState;
  const now = Date.now();
  for (const [key, entry] of state.entries) {
    if (entry.expiresAt <= now) state.entries.delete(key);
  }
  while (state.entries.size > MAX_ENTRIES) {
    const oldest = state.entries.keys().next().value;
    if (oldest === undefined) break;
    state.entries.delete(oldest);
  }
  return state;
}

export function putTemp(kind: string, data: unknown, id?: string): string {
  const state = getState();
  const key = id ?? `${kind}-${Math.random().toString(36).slice(2, 10)}`;
  state.entries.set(key, { kind, createdAt: Date.now(), expiresAt: Date.now() + TTL_MS, data });
  return key;
}

export function getTemp<T = unknown>(kind: string, id: string): T | null {
  const state = getState();
  const entry = state.entries.get(id);
  if (!entry || entry.kind !== kind) return null;
  if (entry.expiresAt <= Date.now()) {
    state.entries.delete(id);
    return null;
  }
  return entry.data as T;
}

export function deleteTemp(id: string): void {
  getState().entries.delete(id);
}

/** Test helper only. */
export function clearTempForTests(): void {
  const holder = globalThis as unknown as Record<string, TempState | undefined>;
  holder[GLOBAL_KEY] = { entries: new Map() };
}
