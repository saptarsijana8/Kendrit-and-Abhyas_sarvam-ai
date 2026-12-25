"use client";

import { useRef, useState } from "react";
import { useRouter } from "next/navigation";
import { Button } from "@/components/ui/button";
import { Card, CardHint, CardTitle } from "@/components/ui/card";
import { CopyButton } from "@/components/ui/copy-button";
import { Label, Select, Textarea } from "@/components/ui/field";
import { useRecorder, MAX_RECORDING_SECONDS } from "@/components/audio/use-recorder";
import { EstimateCard } from "@/components/playground/estimate-card";
import { ErrorNotice, ResultCard, SectionLabel } from "@/components/playground/result-panel";
import { useEstimate } from "@/components/playground/use-estimate";
import { DemoModeToggle, useSarvamStatus } from "@/components/playground/use-sarvam-status";
import { usePlaygroundCall } from "@/components/playground/use-playground-call";
import { SARVAM_LANGUAGES, STT_MODES } from "@/lib/sarvam/catalogue";

interface SttResponse {
  mode: "real" | "demo";
  transcript: string;
  languageCode: string | null;
  languageProbability: number | null;
  latencyMs: number;
  estimatedCostInr: number;
  notice?: string;
}

const MODE_LABELS: Record<string, string> = {
  transcribe: "Transcribe — original language",
  translate: "Translate — speech to English",
  verbatim: "Verbatim — word for word",
  translit: "Transliterate — Roman script",
  codemix: "Code-mix — mixed Hindi/English",
};

export function SaarasLab() {
  const status = useSarvamStatus();
  const router = useRouter();
  const recorder = useRecorder();
  const fileInputRef = useRef<HTMLInputElement | null>(null);

  const [demoChoice, setDemoChoice] = useState<boolean | null>(null);
  const demo = demoChoice ?? status?.configured === false;
  const [languageCode, setLanguageCode] = useState("hi-IN");
  const [mode, setMode] = useState("transcribe");
  const [upload, setUpload] = useState<File | null>(null);
  const [transcript, setTranscript] = useState("");
  const { loading, result, run } = usePlaygroundCall<SttResponse>();
  const est = useEstimate();

  const audioBlob = upload ?? recorder.recording?.blob ?? null;
  const audioName = upload ? upload.name : (recorder.recording?.filename ?? "recording.webm");
  const durationSeconds = upload ? 0 : (recorder.recording?.durationSeconds ?? 0);

  function askEstimate() {
    void est.request({ operation: "stt", durationSeconds: Math.min(30, durationSeconds) });
  }

  async function transcribe(confirmed = false) {
    if (!audioBlob) return;
    const form = new FormData();
    form.append("file", audioBlob, audioName);
    form.append("languageCode", languageCode);
    form.append("mode", mode);
    form.append("durationSeconds", String(Math.min(30, durationSeconds)));
    form.append("demo", String(demo));
    form.append("confirmed", String(confirmed));

    const response = await run("/api/sarvam/speech-to-text", { method: "POST", body: form });
    if (response.ok && response.data?.transcript) setTranscript(response.data.transcript);
  }

  function sendToTutor() {
    try {
      window.sessionStorage.setItem("sarvam:tutorPrompt", transcript.trim());
    } catch {
      // ignore
    }
    router.push("/playground/token-factory");
  }

  return (
    <div className="space-y-6">
      <Card>
        <div className="flex flex-wrap items-start justify-between gap-4">
          <div>
            <CardTitle>Speech to text</CardTitle>
            <CardHint className="mt-1">
              POST /speech-to-text with model saaras:v4. Record up to {MAX_RECORDING_SECONDS} seconds (the REST API limit) or upload a
              clip. Nothing is sent until you press Transcribe.
            </CardHint>
          </div>
          <DemoModeToggle demo={demo} onChange={setDemoChoice} />
        </div>

        <div className="mt-5 grid gap-4 sm:grid-cols-2">
          <div>
            <Label htmlFor="saaras-lang">Language of the audio</Label>
            <Select id="saaras-lang" value={languageCode} onChange={(event) => setLanguageCode(event.target.value)}>
              <option value="unknown">Auto-detect</option>
              {SARVAM_LANGUAGES.map((language) => (
                <option key={language.code} value={language.code}>
                  {language.label}
                </option>
              ))}
            </Select>
          </div>
          <div>
            <Label htmlFor="saaras-mode">Output mode</Label>
            <Select id="saaras-mode" value={mode} onChange={(event) => setMode(event.target.value)}>
              {STT_MODES.map((option) => (
                <option key={option} value={option}>
                  {MODE_LABELS[option] ?? option}
                </option>
              ))}
            </Select>
          </div>
        </div>

        <div className="mt-5 space-y-3">
          <SectionLabel>Recording</SectionLabel>
          <div className="flex flex-wrap items-center gap-2">
            {recorder.isRecording ? (
              <Button variant="secondary" onClick={recorder.stop}>
                Stop · {recorder.seconds.toFixed(1)}s
              </Button>
            ) : (
              <Button onClick={() => void recorder.start()} disabled={loading}>
                Record with microphone
              </Button>
            )}
            {recorder.recording ? (
              <Button variant="ghost" onClick={recorder.clear} disabled={loading}>
                Remove recording
              </Button>
            ) : null}
          </div>
          {recorder.error ? <p className="text-sm text-[#8a5a3c]">{recorder.error}</p> : null}
          {recorder.recording ? (
            <div className="space-y-1">
              <audio controls src={recorder.recording.url} className="w-full" />
              <p className="text-xs text-slate">
                {recorder.recording.durationSeconds.toFixed(1)} seconds · {Math.round(recorder.recording.blob.size / 1024)} KB
              </p>
            </div>
          ) : null}

          <SectionLabel>Or upload a file</SectionLabel>
          <div className="flex flex-wrap items-center gap-2">
            <input
              ref={fileInputRef}
              type="file"
              accept="audio/*"
              className="sr-only"
              id="saaras-upload"
              onChange={(event) => {
                const next = event.target.files?.[0] ?? null;
                setUpload(next);
              }}
            />
            <label
              htmlFor="saaras-upload"
              className="inline-flex cursor-pointer items-center rounded-full border border-line bg-surface px-5 py-2.5 text-sm font-medium text-ink transition-colors hover:border-teal/40"
            >
              Choose audio file
            </label>
            {upload ? <span className="text-xs text-slate">{upload.name} · {Math.round(upload.size / 1024)} KB</span> : null}
          </div>
        </div>

        <div className="mt-5 flex flex-wrap items-center gap-2">
          <Button
            onClick={() => (demo ? void transcribe() : askEstimate())}
            disabled={loading || est.loading || !audioBlob}
          >
            {loading ? "Transcribing…" : est.loading ? "Estimating…" : "Transcribe"}
          </Button>
          <Button
            variant="ghost"
            onClick={() => {
              est.clear();
              setTranscript("");
              recorder.clear();
              setUpload(null);
            }}
          >
            Clear
          </Button>
        </div>

        <div className="mt-4">
          <EstimateCard
            estimate={est.estimate}
            error={est.error}
            busy={loading}
            onConfirm={() => {
              est.clear();
              void transcribe(true);
            }}
            onCancel={est.clear}
          />
        </div>
      </Card>

      {result ? (
        <Card>
          <div className="flex flex-wrap items-center justify-between gap-3">
            <CardTitle>Transcript</CardTitle>
            {transcript ? <CopyButton value={transcript} label="Copy transcript" /> : null}
          </div>
          <div className="mt-3">
            <ResultCard result={result} showRaw={false}>
              {result.ok ? (
                <div className="space-y-3">
                  <Textarea rows={4} value={transcript} onChange={(event) => setTranscript(event.target.value)} aria-label="Editable transcript" />
                  <p className="text-xs text-slate">
                    Detected language: {result.data?.languageCode ?? "—"}
                    {typeof result.data?.languageProbability === "number"
                      ? ` (confidence ${(result.data.languageProbability * 100).toFixed(0)}%)`
                      : ""}
                  </p>
                  <div className="flex flex-wrap gap-2">
                    <Button variant="soft" size="sm" onClick={sendToTutor} disabled={transcript.trim().length === 0}>
                      Send transcript to AI Tutor
                    </Button>
                  </div>
                </div>
              ) : null}
            </ResultCard>
          </div>
          {!result.ok ? <div className="mt-3"><ErrorNotice error={result.error} /></div> : null}
        </Card>
      ) : null}
    </div>
  );
}
