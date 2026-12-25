"use client";

import { useState } from "react";
import { useRecorder } from "@/components/audio/use-recorder";

/**
 * "Speak" button for the ASK composer. Records, then waits for the learner to
 * press Transcribe — the recording is never uploaded on its own.
 */
export function VoiceInputButton({
  languageCode,
  onTranscript,
  disabled,
}: {
  languageCode: string;
  onTranscript: (text: string) => void;
  disabled?: boolean;
}) {
  const recorder = useRecorder();
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);

  async function transcribe() {
    if (!recorder.recording) return;
    setBusy(true);
    setError(null);
    try {
      const form = new FormData();
      form.append("file", recorder.recording.blob, recorder.recording.filename);
      form.append("languageCode", languageCode);
      form.append("mode", "transcribe");
      form.append("durationSeconds", String(Math.min(30, recorder.recording.durationSeconds)));
      const response = await fetch("/api/sarvam/speech-to-text", { method: "POST", body: form });
      const data = (await response.json().catch(() => null)) as { transcript?: string } | null;
      if (!response.ok || !data?.transcript) {
        setError("Voice input is not available right now. You can type your question.");
        return;
      }
      onTranscript(data.transcript);
      recorder.clear();
    } catch {
      setError("Voice input is not available right now. You can type your question.");
    } finally {
      setBusy(false);
    }
  }

  return (
    <div className="flex flex-wrap items-center gap-2">
      {recorder.isRecording ? (
        <button
          type="button"
          onClick={recorder.stop}
          className="rounded-full bg-apricot-soft px-3.5 py-1.5 text-xs font-medium text-[#8a5a3c]"
        >
          Stop · {recorder.seconds.toFixed(1)}s
        </button>
      ) : recorder.recording ? (
        <>
          <button
            type="button"
            onClick={() => void transcribe()}
            disabled={busy}
            className="rounded-full bg-teal-soft px-3.5 py-1.5 text-xs font-medium text-teal-ink disabled:opacity-50"
          >
            {busy ? "Transcribing…" : "Transcribe"}
          </button>
          <button type="button" onClick={recorder.clear} disabled={busy} className="text-xs text-slate hover:text-ink">
            Discard
          </button>
        </>
      ) : (
        <button
          type="button"
          onClick={() => void recorder.start()}
          disabled={disabled || busy}
          className="rounded-full px-3.5 py-1.5 text-xs text-slate transition-colors hover:bg-ivory hover:text-ink disabled:opacity-50"
        >
          Speak
        </button>
      )}
      {recorder.error ? <span className="text-[11px] text-[#8a5a3c]">{recorder.error}</span> : null}
      {error ? <span className="text-[11px] text-[#8a5a3c]">{error}</span> : null}
    </div>
  );
}
