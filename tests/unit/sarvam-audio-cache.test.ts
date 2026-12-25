import { beforeEach, describe, expect, it } from "vitest";
import { audioCacheKey, clearAudioCacheForTests, getCachedAudio, putCachedAudio } from "@/lib/sarvam/playground/audio-cache";

const base = { text: "नमस्ते", languageCode: "hi-IN", speaker: "shubh_enhi_ads", codec: "wav" };

function entry(chars: number) {
  return { audioBase64: "A".repeat(chars), mimeType: "audio/wav", codec: "wav", characters: 6, requestId: "r1", latencyMs: 100, createdAt: Date.now() };
}

describe("Bulbul audio cache (in memory)", () => {
  beforeEach(() => clearAudioCacheForTests());

  it("keys by text, language, speaker, codec and voice parameters", () => {
    const key = audioCacheKey(base);
    expect(key).toBe(audioCacheKey({ ...base }));
    expect(key).not.toBe(audioCacheKey({ ...base, text: "नमस्ते!" }));
    expect(key).not.toBe(audioCacheKey({ ...base, languageCode: "bn-IN" }));
    expect(key).not.toBe(audioCacheKey({ ...base, speaker: "aparna_hi_customer" }));
    expect(key).not.toBe(audioCacheKey({ ...base, codec: "mp3" }));
    expect(key).not.toBe(audioCacheKey({ ...base, pace: 1.25 }));
    expect(key).toHaveLength(64);
  });

  it("returns what was stored and nothing for an unknown key", () => {
    const key = audioCacheKey(base);
    expect(getCachedAudio(key)).toBeNull();
    putCachedAudio(key, entry(1000));
    expect(getCachedAudio(key)?.audioBase64).toHaveLength(1000);
  });

  it("evicts the least recently used entry when the cache is full", () => {
    for (let i = 0; i < 16; i += 1) {
      putCachedAudio(audioCacheKey({ ...base, text: `text ${i}` }), entry(1000));
    }
    // touch the oldest so it becomes the most recently used
    expect(getCachedAudio(audioCacheKey({ ...base, text: "text 0" }))).not.toBeNull();
    putCachedAudio(audioCacheKey({ ...base, text: "text 16" }), entry(1000));
    expect(getCachedAudio(audioCacheKey({ ...base, text: "text 0" }))).not.toBeNull();
    expect(getCachedAudio(audioCacheKey({ ...base, text: "text 1" }))).toBeNull();
  });
});
