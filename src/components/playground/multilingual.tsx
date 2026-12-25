"use client";

import { useState } from "react";
import { AudioPlayer } from "@/components/audio/audio-player";
import { Button } from "@/components/ui/button";
import { Card, CardHint, CardTitle } from "@/components/ui/card";
import { CopyButton } from "@/components/ui/copy-button";
import { Label, Select, Textarea } from "@/components/ui/field";
import { EstimateCard } from "@/components/playground/estimate-card";
import { ModeBadge, SectionLabel } from "@/components/playground/result-panel";
import { useEstimate } from "@/components/playground/use-estimate";
import { DemoModeToggle, useSarvamStatus } from "@/components/playground/use-sarvam-status";
import { postJson } from "@/components/playground/use-playground-call";

type StepKey = "chat" | "translate" | "audioHi" | "audioBn";

interface StepState {
  status: "idle" | "running" | "done" | "error";
  latencyMs?: number;
  costInr?: number;
  message?: string;
}

const STEP_ORDER: StepKey[] = ["chat", "translate", "audioBn", "audioHi"];

const STEP_META: Record<StepKey, { label: string; api: string; model: string }> = {
  chat: { label: "Ask in Hindi", api: "Token Factory", model: "sarvam-105b" },
  translate: { label: "Translate to Bengali", api: "Mayura", model: "mayura:v1" },
  audioBn: { label: "Listen in Bengali", api: "Bulbul v4 Flash", model: "bulbul:v4-flash" },
  audioHi: { label: "Listen in Hindi", api: "Bulbul v4 Flash", model: "bulbul:v4-flash" },
};

const SYSTEM_PROMPT =
  "You are a patient study tutor for a school student in India. Answer the question in two or three short sentences, in Hindi " +
  "(Devanagari script). Keep it accurate and simple. If you are unsure, say so.";

const LANGUAGE_OPTIONS = [
  { code: "hi-IN", label: "हिन्दी — Hindi" },
  { code: "bn-IN", label: "বাংলা — Bengali" },
  { code: "ta-IN", label: "தமிழ் — Tamil" },
  { code: "mr-IN", label: "मराठी — Marathi" },
  { code: "en-IN", label: "English" },
];

/** Split text into ≤ 900-character pieces at sentence boundaries (Mayura limit: 1,000). */
export function splitForMayura(text: string): string[] {
  const pieces = text.match(/[^.!?।\n]+[.!?।]?/g) ?? [text];
  const groups: string[] = [];
  let current = "";
  for (const piece of pieces) {
    if (current.length + piece.length > 900 && current) {
      groups.push(current);
      current = piece;
    } else {
      current += piece;
    }
  }
  if (current) groups.push(current);
  return groups;
}

export function MultilingualDemo() {
  const status = useSarvamStatus();
  const [demoChoice, setDemoChoice] = useState<boolean | null>(null);
  const demo = demoChoice ?? status?.configured === false;

  const [question, setQuestion] = useState("प्रकाश संश्लेषण क्या है? दो वाक्यों में बताइए।");
  const [sourceLanguage, setSourceLanguage] = useState("hi-IN");
  const [targetLanguage, setTargetLanguage] = useState("bn-IN");

  const [answerOriginal, setAnswerOriginal] = useState("");
  const [answerTranslated, setAnswerTranslated] = useState("");
  const [audioOriginal, setAudioOriginal] = useState<{ base64: string; mimeType: string } | null>(null);
  const [audioTranslated, setAudioTranslated] = useState<{ base64: string; mimeType: string } | null>(null);
  const [mode, setMode] = useState<"real" | "demo" | null>(null);

  const [steps, setSteps] = useState<Record<StepKey, StepState>>({
    chat: { status: "idle" },
    translate: { status: "idle" },
    audioBn: { status: "idle" },
    audioHi: { status: "idle" },
  });

  const est = useEstimate();
  const [pendingStep, setPendingStep] = useState<StepKey | null>(null);

  function setStep(key: StepKey, patch: StepState) {
    setSteps((previous) => ({ ...previous, [key]: patch }));
  }

  function ask(step: StepKey) {
    if (demo) {
      void runStep(step, false);
      return;
    }
    setPendingStep(step);
    if (step === "chat") {
      void est.request({ operation: "chat", model: "sarvam-105b", systemPrompt: SYSTEM_PROMPT, userPrompt: question, maxTokens: 400 });
    } else if (step === "translate") {
      void est.request({ operation: "translate", action: "translate", input: answerOriginal.slice(0, 2000), model: "mayura:v1" });
    } else if (step === "audioBn") {
      void est.request({ operation: "tts", characters: Math.max(1, Math.min(2500, answerTranslated.length)) });
    } else {
      void est.request({ operation: "tts", characters: Math.max(1, Math.min(2500, answerOriginal.length)) });
    }
  }

  async function translateChunks(text: string, confirmed: boolean): Promise<{ text: string; latencyMs: number; costInr: number } | { error: string }> {
    const groups = splitForMayura(text).slice(0, 6);
    const out: string[] = [];
    let latencyMs = 0;
    let costInr = 0;
    for (const group of groups) {
      const response = await fetch(
        "/api/sarvam/translate",
        postJson({
          action: "translate",
          input: group.trim(),
          sourceLanguageCode: sourceLanguage,
          targetLanguageCode: targetLanguage,
          model: "mayura:v1",
          mode: "formal",
          demo,
          confirmed,
        }),
      );
      const data = (await response.json().catch(() => null)) as
        | { translatedText?: string; latencyMs?: number; estimatedCostInr?: number; mode?: "real" | "demo"; error?: string; message?: string }
        | null;
      if (!response.ok || !data?.translatedText) return { error: data?.message ?? "Translation failed." };
      out.push(data.translatedText);
      latencyMs += data.latencyMs ?? 0;
      costInr += data.estimatedCostInr ?? 0;
      setMode(data.mode ?? null);
    }
    return { text: out.join(" "), latencyMs, costInr };
  }

  async function speak(text: string, languageCode: string, confirmed: boolean) {
    const response = await fetch(
      "/api/sarvam/text-to-speech",
      postJson({ text: text.slice(0, 2500), languageCode, speaker: "shubh_enhi_ads", outputCodec: "wav", demo, confirmed }),
    );
    const data = (await response.json().catch(() => null)) as
      | { audioBase64?: string; mimeType?: string; latencyMs?: number; estimatedCostInr?: number; mode?: "real" | "demo"; message?: string }
      | null;
    if (!response.ok || !data?.audioBase64) return { error: data?.message ?? "Speech generation failed." };
    setMode(data.mode ?? null);
    return { base64: data.audioBase64, mimeType: data.mimeType ?? "audio/wav", latencyMs: data.latencyMs ?? 0, costInr: data.estimatedCostInr ?? 0 };
  }

  async function runStep(step: StepKey, confirmed: boolean) {
    setStep(step, { status: "running" });
    try {
      if (step === "chat") {
        if (question.trim().length === 0) return;
        const response = await fetch(
          "/api/sarvam/chat",
          postJson({ model: "sarvam-105b", systemPrompt: SYSTEM_PROMPT, userPrompt: question, temperature: 0.3, maxTokens: 400, demo, confirmed }),
        );
        const data = (await response.json().catch(() => null)) as
          | { content?: string; latencyMs?: number; estimatedCostInr?: number; mode?: "real" | "demo"; message?: string }
          | null;
        if (!response.ok || !data?.content) {
          setStep("chat", { status: "error", message: data?.message ?? "The answer failed." });
          return;
        }
        setAnswerOriginal(data.content);
        setAnswerTranslated("");
        setAudioOriginal(null);
        setAudioTranslated(null);
        setMode(data.mode ?? null);
        setStep("chat", { status: "done", latencyMs: data.latencyMs, costInr: data.estimatedCostInr });
        return;
      }

      if (step === "translate") {
        if (answerOriginal.trim().length === 0) return;
        const result = await translateChunks(answerOriginal, confirmed);
        if ("error" in result) {
          setStep("translate", { status: "error", message: result.error });
          return;
        }
        setAnswerTranslated(result.text);
        setStep("translate", { status: "done", latencyMs: result.latencyMs, costInr: result.costInr });
        return;
      }

      if (step === "audioBn") {
        if (answerTranslated.trim().length === 0) return;
        const result = await speak(answerTranslated, targetLanguage, confirmed);
        if ("error" in result) {
          setStep("audioBn", { status: "error", message: result.error });
          return;
        }
        setAudioTranslated({ base64: result.base64, mimeType: result.mimeType });
        setStep("audioBn", { status: "done", latencyMs: result.latencyMs, costInr: result.costInr });
        return;
      }

      if (answerOriginal.trim().length === 0) return;
      const result = await speak(answerOriginal, sourceLanguage, confirmed);
      if ("error" in result) {
        setStep("audioHi", { status: "error", message: result.error });
        return;
      }
      setAudioOriginal({ base64: result.base64, mimeType: result.mimeType });
      setStep("audioHi", { status: "done", latencyMs: result.latencyMs, costInr: result.costInr });
    } catch {
      setStep(step, { status: "error", message: "Could not reach the playground route." });
    }
  }

  function resetAll() {
    est.clear();
    setPendingStep(null);
    setAnswerOriginal("");
    setAnswerTranslated("");
    setAudioOriginal(null);
    setAudioTranslated(null);
    setMode(null);
    setSteps({ chat: { status: "idle" }, translate: { status: "idle" }, audioBn: { status: "idle" }, audioHi: { status: "idle" } });
  }

  function badge(state: StepState) {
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

  function stepLine(key: StepKey) {
    const state = steps[key];
    if (state.status === "idle") return null;
    if (state.status === "error") return <p className="mt-2 text-sm text-[#8a5a3c]">{state.message}</p>;
    return (
      <p className="mt-2 text-xs text-slate">
        {state.latencyMs ?? "—"} ms · estimated ₹{(state.costInr ?? 0).toFixed(4)}
      </p>
    );
  }

  function estimateFor(step: StepKey) {
    if (pendingStep !== step) return null;
    return (
      <div className="mt-3">
        <EstimateCard
          estimate={est.estimate}
          error={est.error}
          busy={steps[step].status === "running"}
          onConfirm={() => {
            est.clear();
            setPendingStep(null);
            void runStep(step, true);
          }}
          onCancel={() => {
            est.clear();
            setPendingStep(null);
          }}
        />
      </div>
    );
  }

  return (
    <div className="space-y-6">
      <Card>
        <div className="flex flex-wrap items-start justify-between gap-4">
          <div>
            <CardTitle>Multilingual learning — ask in Hindi, read and hear it in Bengali</CardTitle>
            <CardHint className="mt-1">
              Ask a question in Hindi, get the answer from Sarvam 105B, translate it with Mayura into Bengali, then hear both versions
              from Bulbul v4 Flash. The original is never replaced — both are shown side by side.
            </CardHint>
          </div>
          <DemoModeToggle demo={demo} onChange={setDemoChoice} />
        </div>

        <ol className="mt-5 grid gap-2 sm:grid-cols-4" aria-label="API pipeline">
          {STEP_ORDER.map((key, index) => (
            <li key={key} className="rounded-2xl border border-line bg-ivory/60 px-3 py-2 text-xs">
              <p className="text-[11px] text-slate">Step {index + 1}</p>
              <p className="font-medium text-ink">{STEP_META[key].api}</p>
              <p className="text-slate">
                {STEP_META[key].model} · {STEP_META[key].label}
              </p>
            </li>
          ))}
        </ol>
      </Card>

      <Card>
        <div className="flex flex-wrap items-center justify-between gap-2">
          <SectionLabel>Step 1 · Ask a question in Hindi — Sarvam 105B</SectionLabel>
          {badge(steps.chat)}
        </div>

        <div className="mt-3">
          <Label htmlFor="ml-question">Question</Label>
          <Textarea id="ml-question" rows={3} value={question} onChange={(event) => setQuestion(event.target.value)} />
        </div>

        <div className="mt-3 grid gap-4 sm:grid-cols-2">
          <div>
            <Label htmlFor="ml-source">Language of the question</Label>
            <Select id="ml-source" value={sourceLanguage} onChange={(event) => setSourceLanguage(event.target.value)}>
              {LANGUAGE_OPTIONS.map((language) => (
                <option key={language.code} value={language.code}>
                  {language.label}
                </option>
              ))}
            </Select>
          </div>
          <div>
            <Label htmlFor="ml-target">Translate the answer to</Label>
            <Select id="ml-target" value={targetLanguage} onChange={(event) => setTargetLanguage(event.target.value)}>
              {LANGUAGE_OPTIONS.filter((language) => language.code !== sourceLanguage).map((language) => (
                <option key={language.code} value={language.code}>
                  {language.label}
                </option>
              ))}
            </Select>
          </div>
        </div>

        <div className="mt-4 flex flex-wrap items-center gap-2">
          <Button onClick={() => ask("chat")} disabled={question.trim().length === 0 || steps.chat.status === "running" || est.loading}>
            {steps.chat.status === "running" ? "Thinking…" : est.loading && pendingStep === "chat" ? "Estimating…" : "Ask Sarvam 105B"}
          </Button>
        </div>
        {estimateFor("chat")}
        {stepLine("chat")}
      </Card>

      {answerOriginal ? (
        <Card>
          <div className="flex flex-wrap items-center justify-between gap-2">
            <CardTitle>Original and translation</CardTitle>
            <div className="flex flex-wrap items-center gap-2">
              <CopyButton value={answerOriginal} label="Copy original" />
              {answerTranslated ? <CopyButton value={answerTranslated} label="Copy translation" /> : null}
            </div>
          </div>

          <div className="mt-4 grid gap-4 sm:grid-cols-2">
            <div className="rounded-2xl bg-ivory/60 p-4">
              <SectionLabel>Original ({sourceLanguage})</SectionLabel>
              <p className="mt-2 whitespace-pre-wrap text-sm leading-relaxed text-ink">{answerOriginal}</p>
              <div className="mt-3 flex flex-wrap items-center gap-2">
                <Button
                  variant="soft"
                  size="sm"
                  onClick={() => ask("audioHi")}
                  disabled={steps.audioHi.status === "running" || est.loading}
                >
                  {steps.audioHi.status === "running" ? "Generating…" : est.loading && pendingStep === "audioHi" ? "Estimating…" : "Listen in the original language"}
                </Button>
                {badge(steps.audioHi)}
              </div>
              {estimateFor("audioHi")}
              {stepLine("audioHi")}
              {audioOriginal ? (
                <div className="mt-3">
                  <AudioPlayer base64={audioOriginal.base64} mimeType={audioOriginal.mimeType} filename={`answer-${sourceLanguage}.wav`} label="Original audio" />
                </div>
              ) : null}
            </div>

            <div className="rounded-2xl bg-teal-soft/50 p-4">
              <SectionLabel>Translation ({targetLanguage})</SectionLabel>
              {answerTranslated ? (
                <p className="mt-2 whitespace-pre-wrap text-sm leading-relaxed text-ink">{answerTranslated}</p>
              ) : (
                <p className="mt-2 text-sm text-slate">Press “Translate the answer” to see the {targetLanguage} version here.</p>
              )}
              <div className="mt-3 flex flex-wrap items-center gap-2">
                <Button
                  variant="soft"
                  size="sm"
                  onClick={() => ask("translate")}
                  disabled={steps.translate.status === "running" || est.loading || answerOriginal.trim().length === 0}
                >
                  {steps.translate.status === "running" ? "Translating…" : est.loading && pendingStep === "translate" ? "Estimating…" : "Translate the answer"}
                </Button>
                <Button
                  variant="soft"
                  size="sm"
                  onClick={() => ask("audioBn")}
                  disabled={!answerTranslated || steps.audioBn.status === "running" || est.loading}
                >
                  {steps.audioBn.status === "running" ? "Generating…" : est.loading && pendingStep === "audioBn" ? "Estimating…" : "Listen in the translated language"}
                </Button>
                {badge(steps.translate)}
                {badge(steps.audioBn)}
              </div>
              {estimateFor("translate")}
              {stepLine("translate")}
              {estimateFor("audioBn")}
              {stepLine("audioBn")}
              {audioTranslated ? (
                <div className="mt-3">
                  <AudioPlayer base64={audioTranslated.base64} mimeType={audioTranslated.mimeType} filename={`answer-${targetLanguage}.wav`} label="Translated audio" />
                </div>
              ) : null}
            </div>
          </div>

          {answerOriginal.length > 1000 ? (
            <p className="mt-3 text-xs text-slate">
              The answer is {answerOriginal.length} characters; Mayura accepts 1,000 per request, so it is translated in pieces.
            </p>
          ) : null}
        </Card>
      ) : null}

      <div className="flex flex-wrap items-center gap-3">
        <Button variant="ghost" onClick={resetAll}>
          Reset the demo
        </Button>
        <ModeBadge mode={mode} />
      </div>
    </div>
  );
}
