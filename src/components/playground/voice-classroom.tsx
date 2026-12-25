"use client";

import { useRef, useState } from "react";
import { AudioPlayer } from "@/components/audio/audio-player";
import { useRecorder, MAX_RECORDING_SECONDS } from "@/components/audio/use-recorder";
import { Button } from "@/components/ui/button";
import { Card, CardHint, CardTitle } from "@/components/ui/card";
import { CopyButton } from "@/components/ui/copy-button";
import { Label, Select, Textarea } from "@/components/ui/field";
import { EstimateCard } from "@/components/playground/estimate-card";
import { ModeBadge, SectionLabel } from "@/components/playground/result-panel";
import { useEstimate } from "@/components/playground/use-estimate";
import { DemoModeToggle, useSarvamStatus } from "@/components/playground/use-sarvam-status";
import { postJson } from "@/components/playground/use-playground-call";
import { SARVAM_LANGUAGES } from "@/lib/sarvam/catalogue";

type StepKey = "stt" | "chat" | "tts";

interface StepState {
  status: "idle" | "running" | "done" | "error";
  latencyMs?: number;
  costInr?: number;
  message?: string;
}

const STEP_META: Record<StepKey, { title: string; api: string; model: string }> = {
  stt: { title: "Transcribe the question", api: "Saaras v4 — speech to text", model: "saaras:v4" },
  chat: { title: "Ask the AI tutor", api: "Token Factory — chat", model: "sarvam-105b" },
  tts: { title: "Speak the answer", api: "Bulbul v4 Flash — text to speech", model: "bulbul:v4-flash" },
};

const TUTOR_SYSTEM_PROMPT =
  "You are a patient study tutor for a school student in India. Answer the learner's question in two or three short sentences, " +
  "in the same language as the question. Keep it accurate and simple. If you are unsure, say so.";

const STEP_ORDER: StepKey[] = ["stt", "chat", "tts"];

export function VoiceClassroom() {
  const status = useSarvamStatus();
  const [demoChoice, setDemoChoice] = useState<boolean | null>(null);
  const demo = demoChoice ?? status?.configured === false;

  const recorder = useRecorder();
  const fileInputRef = useRef<HTMLInputElement | null>(null);
  const [upload, setUpload] = useState<File | null>(null);
  const [languageCode, setLanguageCode] = useState("en-IN");

  const [steps, setSteps] = useState<Record<StepKey, StepState>>({
    stt: { status: "idle" },
    chat: { status: "idle" },
    tts: { status: "idle" },
  });
  const [transcript, setTranscript] = useState("");
  const [answer, setAnswer] = useState("");
  const [audio, setAudio] = useState<{ base64: string; mimeType: string } | null>(null);
  const [mode, setMode] = useState<"real" | "demo" | null>(null);

  const est = useEstimate();
  const [pendingStep, setPendingStep] = useState<StepKey | null>(null);

  const audioBlob = upload ?? recorder.recording?.blob ?? null;
  const audioName = upload ? upload.name : (recorder.recording?.filename ?? "recording.webm");
  const durationSeconds = upload ? 0 : (recorder.recording?.durationSeconds ?? 0);

  function setStep(key: StepKey, patch: StepState) {
    setSteps((previous) => ({ ...previous, [key]: patch }));
  }

  function ask(step: StepKey) {
    if (demo) {
      void runStep(step, false);
      return;
    }
    setPendingStep(step);
    if (step === "stt") void est.request({ operation: "stt", durationSeconds: Math.min(30, durationSeconds) });
    else if (step === "chat") void est.request({ operation: "chat", model: "sarvam-105b", systemPrompt: TUTOR_SYSTEM_PROMPT, userPrompt: transcript, maxTokens: 400 });
    else void est.request({ operation: "tts", characters: Math.max(1, Math.min(2500, answer.length)) });
  }

  async function runStep(step: StepKey, confirmed: boolean) {
    setStep(step, { status: "running" });
    setMode(null);
    try {
      if (step === "stt") {
        if (!audioBlob) return;
        const form = new FormData();
        form.append("file", audioBlob, audioName);
        form.append("languageCode", languageCode);
        form.append("mode", "transcribe");
        form.append("durationSeconds", String(Math.min(30, durationSeconds)));
        form.append("demo", String(demo));
        form.append("confirmed", String(confirmed));
        const response = await fetch("/api/sarvam/speech-to-text", { method: "POST", body: form });
        const data = (await response.json().catch(() => null)) as
          | { transcript?: string; latencyMs?: number; estimatedCostInr?: number; mode?: "real" | "demo"; error?: string; message?: string }
          | null;
        if (!response.ok || !data?.transcript) {
          setStep("stt", { status: "error", message: data?.message ?? "Transcription failed." });
          return;
        }
        setTranscript(data.transcript);
        setMode(data.mode ?? null);
        setStep("stt", { status: "done", latencyMs: data.latencyMs, costInr: data.estimatedCostInr });
        return;
      }

      if (step === "chat") {
        if (transcript.trim().length === 0) return;
        const response = await fetch(
          "/api/sarvam/chat",
          postJson({
            model: "sarvam-105b",
            systemPrompt: TUTOR_SYSTEM_PROMPT,
            userPrompt: transcript,
            temperature: 0.3,
            maxTokens: 400,
            demo,
            confirmed,
          }),
        );
        const data = (await response.json().catch(() => null)) as
          | { content?: string; latencyMs?: number; estimatedCostInr?: number; mode?: "real" | "demo"; error?: string; message?: string }
          | null;
        if (!response.ok || !data?.content) {
          setStep("chat", { status: "error", message: data?.message ?? "The answer failed." });
          return;
        }
        setAnswer(data.content);
        setMode(data.mode ?? null);
        setStep("chat", { status: "done", latencyMs: data.latencyMs, costInr: data.estimatedCostInr });
        return;
      }

      if (answer.trim().length === 0) return;
      const response = await fetch(
        "/api/sarvam/text-to-speech",
        postJson({
          text: answer.slice(0, 2500),
          languageCode,
          speaker: "shubh_enhi_ads",
          outputCodec: "wav",
          demo,
          confirmed,
        }),
      );
      const data = (await response.json().catch(() => null)) as
        | { audioBase64?: string; mimeType?: string; latencyMs?: number; estimatedCostInr?: number; mode?: "real" | "demo"; error?: string; message?: string }
        | null;
      if (!response.ok || !data?.audioBase64) {
        setStep("tts", { status: "error", message: data?.message ?? "Speech generation failed." });
        return;
      }
      setAudio({ base64: data.audioBase64, mimeType: data.mimeType ?? "audio/wav" });
      setMode(data.mode ?? null);
      setStep("tts", { status: "done", latencyMs: data.latencyMs, costInr: data.estimatedCostInr });
    } catch {
      setStep(step, { status: "error", message: "Could not reach the playground route." });
    }
  }

  function resetAll() {
    est.clear();
    setPendingStep(null);
    setTranscript("");
    setAnswer("");
    setAudio(null);
    setMode(null);
    setSteps({ stt: { status: "idle" }, chat: { status: "idle" }, tts: { status: "idle" } });
    recorder.clear();
    setUpload(null);
  }

  function stepBadge(state: StepState) {
    const label = state.status === "done" ? "Done" : state.status === "running" ? "Running…" : state.status === "error" ? "Error" : "Not started";
    const tone =
      state.status === "done"
        ? "bg-teal-soft text-teal-ink"
        : state.status === "error"
          ? "bg-apricot-soft text-[#8a5a3c]"
          : state.status === "running"
            ? "bg-lavender-soft text-[#5b5280]"
            : "bg-ivory text-slate";
    return <span className={`rounded-full px-2.5 py-0.5 text-[11px] font-medium ${tone}`}>{label}</span>;
  }

  return (
    <div className="space-y-6">
      <Card>
        <div className="flex flex-wrap items-start justify-between gap-4">
          <div>
            <CardTitle>Voice Classroom — speak, understand, listen</CardTitle>
            <CardHint className="mt-1">
              One loop across three APIs: Saaras v4 transcribes what you say, Sarvam 105B answers it, Bulbul v4 Flash speaks the answer.
              Every step has its own button, its own cost estimate and its own status.
            </CardHint>
          </div>
          <DemoModeToggle demo={demo} onChange={setDemoChoice} />
        </div>

        <div className="mt-5 grid gap-3 sm:grid-cols-3" aria-label="API pipeline">
          {STEP_ORDER.map((key) => (
            <div key={key} className="rounded-2xl border border-line bg-ivory/60 px-3 py-2 text-xs">
              <p className="font-medium text-ink">{STEP_META[key].api}</p>
              <p className="text-slate">{STEP_META[key].model}</p>
            </div>
          ))}
        </div>
      </Card>

      {/* ── Step 1 ─────────────────────────────────────────────────────────── */}
      <Card>
        <div className="flex flex-wrap items-center justify-between gap-2">
          <SectionLabel>Step 1 · {STEP_META.stt.title}</SectionLabel>
          {stepBadge(steps.stt)}
        </div>
        <CardHint className="mt-1">Record up to {MAX_RECORDING_SECONDS} seconds, or upload a clip. Nothing is sent until you press the button.</CardHint>

        <div className="mt-4 grid gap-4 sm:grid-cols-2">
          <div>
            <Label htmlFor="vc-lang">Language you will speak</Label>
            <Select id="vc-lang" value={languageCode} onChange={(event) => setLanguageCode(event.target.value)} disabled={steps.stt.status === "done"}>
              {SARVAM_LANGUAGES.map((language) => (
                <option key={language.code} value={language.code}>
                  {language.label}
                </option>
              ))}
            </Select>
          </div>
          <div className="flex flex-wrap items-end gap-2">
            {recorder.isRecording ? (
              <Button variant="secondary" onClick={recorder.stop}>
                Stop · {recorder.seconds.toFixed(1)}s
              </Button>
            ) : (
              <Button variant="secondary" onClick={() => void recorder.start()} disabled={steps.stt.status === "running"}>
                Record with microphone
              </Button>
            )}
            <input
              ref={fileInputRef}
              id="vc-file"
              type="file"
              accept="audio/*"
              className="sr-only"
              onChange={(event) => setUpload(event.target.files?.[0] ?? null)}
            />
            <label
              htmlFor="vc-file"
              className="inline-flex cursor-pointer items-center rounded-full border border-line bg-surface px-4 py-2 text-xs font-medium text-ink transition-colors hover:border-teal/40"
            >
              Choose audio file
            </label>
          </div>
        </div>

        {recorder.error ? <p className="mt-2 text-sm text-[#8a5a3c]">{recorder.error}</p> : null}
        {recorder.recording ? (
          <div className="mt-3 space-y-1">
            <audio controls src={recorder.recording.url} className="w-full" />
            <p className="text-xs text-slate">
              {recorder.recording.durationSeconds.toFixed(1)} seconds · {Math.round(recorder.recording.blob.size / 1024)} KB
            </p>
          </div>
        ) : null}
        {upload ? <p className="mt-2 text-xs text-slate">{upload.name} · {Math.round(upload.size / 1024)} KB</p> : null}

        <div className="mt-4 flex flex-wrap items-center gap-2">
          <Button onClick={() => ask("stt")} disabled={!audioBlob || steps.stt.status === "running" || est.loading}>
            {steps.stt.status === "running" ? "Transcribing…" : est.loading && pendingStep === "stt" ? "Estimating…" : "Transcribe with Saaras v4"}
          </Button>
        </div>

        {pendingStep === "stt" ? (
          <div className="mt-4">
            <EstimateCard
              estimate={est.estimate}
              error={est.error}
              busy={steps.stt.status === "running"}
              onConfirm={() => {
                est.clear();
                setPendingStep(null);
                void runStep("stt", true);
              }}
              onCancel={() => {
                est.clear();
                setPendingStep(null);
              }}
            />
          </div>
        ) : null}

        {steps.stt.status === "done" ? (
          <div className="mt-4 space-y-2">
            <div className="flex items-center justify-between gap-3">
              <Label htmlFor="vc-transcript">Transcript (you can edit it before the next step)</Label>
              <CopyButton value={transcript} label="Copy transcript" />
            </div>
            <Textarea id="vc-transcript" rows={3} value={transcript} onChange={(event) => setTranscript(event.target.value)} />
            <p className="text-xs text-slate">
              {steps.stt.latencyMs ?? "—"} ms · estimated ₹{(steps.stt.costInr ?? 0).toFixed(4)}
            </p>
          </div>
        ) : null}
        {steps.stt.status === "error" ? <p className="mt-3 text-sm text-[#8a5a3c]">{steps.stt.message}</p> : null}
      </Card>

      {/* ── Step 2 ─────────────────────────────────────────────────────────── */}
      <Card>
        <div className="flex flex-wrap items-center justify-between gap-2">
          <SectionLabel>Step 2 · {STEP_META.chat.title}</SectionLabel>
          {stepBadge(steps.chat)}
        </div>
        <CardHint className="mt-1">The transcript goes to Sarvam 105B with a short tutor prompt. You see the answer before it is spoken.</CardHint>

        <div className="mt-4 flex flex-wrap items-center gap-2">
          <Button
            onClick={() => ask("chat")}
            disabled={steps.stt.status !== "done" || transcript.trim().length === 0 || steps.chat.status === "running" || est.loading}
          >
            {steps.chat.status === "running" ? "Thinking…" : est.loading && pendingStep === "chat" ? "Estimating…" : "Ask Sarvam 105B"}
          </Button>
        </div>

        {pendingStep === "chat" ? (
          <div className="mt-4">
            <EstimateCard
              estimate={est.estimate}
              error={est.error}
              busy={steps.chat.status === "running"}
              onConfirm={() => {
                est.clear();
                setPendingStep(null);
                void runStep("chat", true);
              }}
              onCancel={() => {
                est.clear();
                setPendingStep(null);
              }}
            />
          </div>
        ) : null}

        {steps.chat.status === "done" ? (
          <div className="mt-4 space-y-2">
            <div className="flex items-center justify-between gap-3">
              <SectionLabel>Answer</SectionLabel>
              <CopyButton value={answer} label="Copy answer" />
            </div>
            <p className="whitespace-pre-wrap rounded-2xl bg-ivory/60 p-4 text-sm leading-relaxed text-ink">{answer}</p>
            <p className="text-xs text-slate">
              {steps.chat.latencyMs ?? "—"} ms · estimated ₹{(steps.chat.costInr ?? 0).toFixed(4)}
            </p>
          </div>
        ) : null}
        {steps.chat.status === "error" ? <p className="mt-3 text-sm text-[#8a5a3c]">{steps.chat.message}</p> : null}
      </Card>

      {/* ── Step 3 ─────────────────────────────────────────────────────────── */}
      <Card>
        <div className="flex flex-wrap items-center justify-between gap-2">
          <SectionLabel>Step 3 · {STEP_META.tts.title}</SectionLabel>
          {stepBadge(steps.tts)}
        </div>
        <CardHint className="mt-1">Bulbul v4 Flash reads the answer aloud in the language you chose in step 1.</CardHint>

        <div className="mt-4 flex flex-wrap items-center gap-2">
          <Button
            onClick={() => ask("tts")}
            disabled={steps.chat.status !== "done" || answer.trim().length === 0 || steps.tts.status === "running" || est.loading}
          >
            {steps.tts.status === "running" ? "Generating audio…" : est.loading && pendingStep === "tts" ? "Estimating…" : "Speak the answer with Bulbul v4 Flash"}
          </Button>
        </div>

        {pendingStep === "tts" ? (
          <div className="mt-4">
            <EstimateCard
              estimate={est.estimate}
              error={est.error}
              busy={steps.tts.status === "running"}
              onConfirm={() => {
                est.clear();
                setPendingStep(null);
                void runStep("tts", true);
              }}
              onCancel={() => {
                est.clear();
                setPendingStep(null);
              }}
            />
          </div>
        ) : null}

        {steps.tts.status === "done" && audio ? (
          <div className="mt-4 space-y-2">
            <AudioPlayer base64={audio.base64} mimeType={audio.mimeType} filename="voice-classroom-answer.wav" label="Generated speech" />
            <p className="text-xs text-slate">
              {steps.tts.latencyMs ?? "—"} ms · estimated ₹{(steps.tts.costInr ?? 0).toFixed(4)}
            </p>
          </div>
        ) : null}
        {steps.tts.status === "error" ? <p className="mt-3 text-sm text-[#8a5a3c]">{steps.tts.message}</p> : null}
      </Card>

      <div className="flex flex-wrap items-center gap-3">
        <Button variant="ghost" onClick={resetAll}>
          Reset the demo
        </Button>
        <ModeBadge mode={mode} />
      </div>
    </div>
  );
}
