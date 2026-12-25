"use client";

import { useRef, useState } from "react";

/** Plays base64 audio returned by /api/sarvam/text-to-speech, with a download link. */
export function AudioPlayer({
  base64,
  mimeType,
  filename = "speech.wav",
  label,
}: {
  base64: string;
  mimeType: string;
  filename?: string;
  label?: string;
}) {
  const src = `data:${mimeType};base64,${base64}`;
  return (
    <div className="space-y-2">
      {label ? <p className="text-xs text-slate">{label}</p> : null}
      <audio controls src={src} className="w-full" preload="none" />
      <a
        href={src}
        download={filename}
        className="inline-flex items-center gap-2 rounded-full border border-line bg-surface px-3.5 py-1.5 text-xs font-medium text-slate transition-colors hover:border-teal/40 hover:text-ink"
      >
        Download audio
      </a>
    </div>
  );
}

/** Small "Listen" button for tutor replies. Fetches speech on first press, then replays. */
export function ListenButton({ text, languageCode = "en-IN", label = "Listen" }: { text: string; languageCode?: string; label?: string }) {
  const [loading, setLoading] = useState(false);
  const [hasAudio, setHasAudio] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const audioRef = useRef<HTMLAudioElement | null>(null);

  async function play() {
    setError(null);
    const existing = audioRef.current;
    if (existing) {
      existing.currentTime = 0;
      void existing.play().catch(() => setError("Your browser blocked audio playback."));
      return;
    }
    setLoading(true);
    try {
      const response = await fetch("/api/sarvam/text-to-speech", {
        method: "POST",
        headers: { "content-type": "application/json" },
        body: JSON.stringify({ text: text.slice(0, 2500), languageCode, speaker: "shubh_enhi_ads", outputCodec: "wav" }),
      });
      const data = (await response.json().catch(() => null)) as
        | { audioBase64?: string; mimeType?: string; message?: string }
        | null;
      if (!response.ok || !data?.audioBase64) {
        setError(data?.message ? `Voice unavailable: ${data.message}` : "Voice is not available right now.");
        return;
      }
      const element = new Audio(`data:${data.mimeType ?? "audio/wav"};base64,${data.audioBase64}`);
      audioRef.current = element;
      setHasAudio(true);
      await element.play().catch(() => setError("Your browser blocked audio playback."));
    } catch {
      setError("Voice is not available right now.");
    } finally {
      setLoading(false);
    }
  }

  return (
    <span className="inline-flex flex-col gap-1">
      <button
        type="button"
        onClick={() => void play()}
        disabled={loading}
        className="rounded-full px-3.5 py-1.5 text-xs text-slate transition-colors hover:bg-ivory hover:text-ink disabled:opacity-50"
      >
        {loading ? "Preparing voice…" : hasAudio ? "Listen again" : label}
      </button>
      {error ? <span className="px-1 text-[11px] text-[#8a5a3c]">{error}</span> : null}
    </span>
  );
}
