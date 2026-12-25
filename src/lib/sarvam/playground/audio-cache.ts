import "server-only";
import { createHash } from "node:crypto";

/**
 * Small in-memory cache for Bulbul audio, keyed by everything that changes the
 * sound (text, language, speaker, codec, sample rate, pace, pitch, temperature).
 *
 * A repeated request for the same text and voice is served from here, so the
 * same sentence is not paid for twice (for example "Listen" on a flashcard
 * pressed again, or a tutor answer listened to twice). Nothing is written to
 * the database or to disk: the cache is bounded and dies with the process.
 */

export interface CachedAudio {
  audioBase64: string;
  mimeType: string;
  codec: string;
  characters: number;
  requestId: string | null;
  latencyMs: number;
  createdAt: number;
}

const GLOBAL_KEY = "__kendrit_sarvam_audio_cache__";
const MAX_ENTRIES = 16;
const MAX_TOTAL_BASE64_CHARS = 4_000_000;
const TTL_MS = 30 * 60 * 1000;

interface CacheState {
  entries: Map<string, CachedAudio>;
  totalChars: number;
}

function getState(): CacheState {
  const holder = globalThis as unknown as Record<string, CacheState | undefined>;
  if (!holder[GLOBAL_KEY]) holder[GLOBAL_KEY] = { entries: new Map(), totalChars: 0 };
  const state = holder[GLOBAL_KEY] as CacheState;
  const now = Date.now();
  for (const [key, entry] of state.entries) {
    if (entry.createdAt + TTL_MS <= now) {
      state.entries.delete(key);
      state.totalChars -= entry.audioBase64.length;
    }
  }
  return state;
}

export interface AudioCacheKeyParts {
  text: string;
  languageCode: string;
  speaker: string;
  codec: string;
  sampleRate?: number;
  pace?: number;
  pitch?: number;
  temperature?: number;
}

export function audioCacheKey(parts: AudioCacheKeyParts): string {
  const payload = JSON.stringify([
    "bulbul:v4-flash",
    parts.languageCode,
    parts.speaker,
    parts.codec,
    parts.sampleRate ?? null,
    parts.pace ?? null,
    parts.pitch ?? null,
    parts.temperature ?? null,
    parts.text,
  ]);
  return createHash("sha256").update(payload).digest("hex");
}

export function getCachedAudio(key: string): CachedAudio | null {
  const state = getState();
  const entry = state.entries.get(key);
  if (!entry) return null;
  if (entry.createdAt + TTL_MS <= Date.now()) {
    state.entries.delete(key);
    state.totalChars -= entry.audioBase64.length;
    return null;
  }
  // Refresh the entry's position so the most recently used audio is evicted last.
  state.entries.delete(key);
  state.entries.set(key, entry);
  return entry;
}

export function putCachedAudio(key: string, entry: CachedAudio): void {
  const state = getState();
  if (entry.audioBase64.length > MAX_TOTAL_BASE64_CHARS / 2) return; // too big to be worth holding
  const existing = state.entries.get(key);
  if (existing) state.totalChars -= existing.audioBase64.length;
  state.entries.set(key, entry);
  state.totalChars += entry.audioBase64.length;
  while (state.entries.size > MAX_ENTRIES || state.totalChars > MAX_TOTAL_BASE64_CHARS) {
    const oldest = state.entries.keys().next().value;
    if (oldest === undefined) break;
    const dropped = state.entries.get(oldest);
    if (dropped) state.totalChars -= dropped.audioBase64.length;
    state.entries.delete(oldest);
  }
}

/** Test helper only. */
export function clearAudioCacheForTests(): void {
  const holder = globalThis as unknown as Record<string, CacheState | undefined>;
  holder[GLOBAL_KEY] = { entries: new Map(), totalChars: 0 };
}
