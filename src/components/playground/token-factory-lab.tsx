"use client";

import { useEffect, useState } from "react";
import { Button } from "@/components/ui/button";
import { Card, CardHint, CardTitle } from "@/components/ui/card";
import { CopyButton } from "@/components/ui/copy-button";
import { Input, Label, Select, Textarea } from "@/components/ui/field";
import { EstimateCard } from "@/components/playground/estimate-card";
import { ErrorNotice, ResultCard, SectionLabel } from "@/components/playground/result-panel";
import { useEstimate } from "@/components/playground/use-estimate";
import { DemoModeToggle, useSarvamStatus } from "@/components/playground/use-sarvam-status";
import { friendlyError, postJson, readSse, usePlaygroundCall } from "@/components/playground/use-playground-call";
import { PLAYGROUND_CHAT_MODELS } from "@/lib/sarvam/catalogue";

interface ChatResponse {
  mode: "real" | "demo";
  content: string;
  model: string;
  finishReason: string | null;
  usage: { promptTokens: number | null; completionTokens: number | null; totalTokens: number | null };
  latencyMs: number;
  estimatedCostInr: number;
  notice?: string;
}

const DEFAULT_SCHEMA = JSON.stringify(
  {
    type: "object",
    properties: {
      answer: { type: "string" },
      key_points: { type: "array", items: { type: "string" } },
    },
    required: ["answer", "key_points"],
  },
  null,
  2,
);

export function TokenFactoryLab() {
  const status = useSarvamStatus();
  const [demoChoice, setDemoChoice] = useState<boolean | null>(null);
  const demo = demoChoice ?? status?.configured === false;
  const [model, setModel] = useState<string>(PLAYGROUND_CHAT_MODELS[0].id);
  const [systemPrompt, setSystemPrompt] = useState(
    "You are a patient study tutor for a school student in India. Explain in short, clear steps. Reply in the language of the question.",
  );
  const [userPrompt, setUserPrompt] = useState("Explain photosynthesis in two sentences.");
  const [temperature, setTemperature] = useState("0.5");
  const [maxTokens, setMaxTokens] = useState("512");
  const [structured, setStructured] = useState<"none" | "json_object" | "json_schema">("none");
  const [jsonSchema, setJsonSchema] = useState(DEFAULT_SCHEMA);
  const [stream, setStream] = useState(false);

  const [streamText, setStreamText] = useState("");
  const [streaming, setStreaming] = useState(false);
  const [streamMeta, setStreamMeta] = useState<Record<string, unknown> | null>(null);
  const [streamError, setStreamError] = useState<{ code: string; message: string } | null>(null);
  const { loading, result, run, reset } = usePlaygroundCall<ChatResponse>();
  const est = useEstimate();

  // "Send to AI Tutor" from the Saaras page hands the transcript over here.
  useEffect(() => {
    try {
      const handoff = window.sessionStorage.getItem("sarvam:tutorPrompt");
      if (handoff) {
        // One-time hand-off from the Saaras page (external browser storage).
        // eslint-disable-next-line react-hooks/set-state-in-effect
        setUserPrompt(handoff);
        window.sessionStorage.removeItem("sarvam:tutorPrompt");
      }
    } catch {
      // sessionStorage unavailable — nothing to hand over
    }
  }, []);

  function askEstimate() {
    void est.request({
      operation: "chat",
      model,
      systemPrompt,
      userPrompt,
      maxTokens: Math.min(8192, Math.max(1, Math.round(Number(maxTokens) || 512))),
    });
  }

  async function send(confirmed = false) {
    setStreamText("");
    setStreamMeta(null);
    setStreamError(null);

    const body = {
      model,
      systemPrompt,
      userPrompt,
      temperature: Number(temperature),
      maxTokens: Number(maxTokens),
      structured,
      jsonSchema: structured === "json_schema" ? jsonSchema : undefined,
      demo,
      confirmed,
    };

    if (!stream) {
      await run("/api/sarvam/chat", postJson({ ...body, stream: false }));
      return;
    }

    setStreaming(true);
    try {
      const response = await fetch("/api/sarvam/chat", postJson({ ...body, stream: true }));
      if (!response.ok) {
        const data = (await response.json().catch(() => null)) as { error?: string; message?: string } | null;
        setStreamError({ code: data?.error ?? `HTTP_${response.status}`, message: data?.message ?? "Stream failed." });
        return;
      }
      await readSse(response, (event) => {
        if (event.type === "delta" && typeof event.text === "string") {
          setStreamText((previous) => previous + event.text);
        } else if (event.type === "done") {
          setStreamMeta(event);
        } else if (event.type === "error") {
          setStreamError({ code: String(event.error ?? "SARVAM_ERROR"), message: String(event.message ?? "Stream failed.") });
        }
      });
    } catch {
      setStreamError({ code: "NETWORK", message: "Could not reach the playground route." });
    } finally {
      setStreaming(false);
    }
  }

  function clearAll() {
    reset();
    setStreamText("");
    setStreamMeta(null);
    setStreamError(null);
  }

  const busy = loading || streaming;
  const content = result?.ok ? result.data?.content : null;

  return (
    <div className="space-y-6">
      <Card>
        <div className="flex flex-wrap items-start justify-between gap-4">
          <div>
            <CardTitle>Token Factory chat completion</CardTitle>
            <CardHint className="mt-1">
              POST /v2/chat/completions — the same OpenAI-compatible endpoint the ASK tutor uses. The request never carries your API
              key to the browser: the server adds it.
            </CardHint>
          </div>
          <DemoModeToggle demo={demo} onChange={setDemoChoice} />
        </div>

        <div className="mt-5 grid gap-4 sm:grid-cols-2">
          <div>
            <Label htmlFor="tf-model">Model</Label>
            <Select id="tf-model" value={model} onChange={(event) => setModel(event.target.value)}>
              {PLAYGROUND_CHAT_MODELS.map((option) => (
                <option key={option.id} value={option.id}>
                  {option.label} — {option.id}
                </option>
              ))}
            </Select>
            <p className="mt-1 text-xs text-slate">{PLAYGROUND_CHAT_MODELS.find((m) => m.id === model)?.note}</p>
          </div>
          <div className="grid grid-cols-2 gap-4">
            <div>
              <Label htmlFor="tf-temperature">Temperature</Label>
              <Input
                id="tf-temperature"
                type="number"
                min={0}
                max={2}
                step={0.1}
                value={temperature}
                onChange={(event) => setTemperature(event.target.value)}
              />
            </div>
            <div>
              <Label htmlFor="tf-max-tokens">Max tokens</Label>
              <Input
                id="tf-max-tokens"
                type="number"
                min={1}
                max={8192}
                value={maxTokens}
                onChange={(event) => setMaxTokens(event.target.value)}
              />
              <p className="mt-1 text-xs text-slate">sarvam-105b also spends this budget on reasoning — 200+ for a short answer.</p>
            </div>
          </div>
        </div>

        <div className="mt-4">
          <Label htmlFor="tf-system">System prompt</Label>
          <Textarea id="tf-system" rows={3} value={systemPrompt} maxLength={4000} onChange={(event) => setSystemPrompt(event.target.value)} />
        </div>

        <div className="mt-4">
          <Label htmlFor="tf-user">User prompt</Label>
          <Textarea id="tf-user" rows={4} value={userPrompt} maxLength={8000} onChange={(event) => setUserPrompt(event.target.value)} />
        </div>

        <div className="mt-4 flex flex-wrap items-end gap-4">
          <div>
            <Label htmlFor="tf-structured">Structured output</Label>
            <Select
              id="tf-structured"
              value={structured}
              onChange={(event) => setStructured(event.target.value as "none" | "json_object" | "json_schema")}
            >
              <option value="none">Plain text</option>
              <option value="json_object">JSON object (json mode)</option>
              <option value="json_schema">JSON schema (structured outputs)</option>
            </Select>
          </div>
          <label className="inline-flex cursor-pointer items-center gap-2 text-sm text-ink">
            <input type="checkbox" checked={stream} onChange={(event) => setStream(event.target.checked)} className="h-4 w-4 accent-[#3e8278]" />
            Stream the answer
          </label>
        </div>

        {structured === "json_schema" ? (
          <div className="mt-4">
            <Label htmlFor="tf-schema">JSON schema</Label>
            <Textarea id="tf-schema" rows={6} value={jsonSchema} onChange={(event) => setJsonSchema(event.target.value)} className="font-mono text-xs" />
          </div>
        ) : null}

        <div className="mt-5 flex flex-wrap items-center gap-2">
          <Button
            onClick={() => (demo ? void send() : askEstimate())}
            disabled={busy || est.loading || userPrompt.trim().length === 0}
          >
            {busy ? "Sending…" : est.loading ? "Estimating…" : "Send request"}
          </Button>
          <Button
            variant="ghost"
            onClick={() => {
              est.clear();
              clearAll();
            }}
            disabled={busy}
          >
            Clear
          </Button>
        </div>

        <div className="mt-4">
          <EstimateCard
            estimate={est.estimate}
            error={est.error}
            busy={busy}
            onConfirm={() => {
              est.clear();
              void send(true);
            }}
            onCancel={est.clear}
          />
        </div>

        <details className="mt-4 rounded-2xl border border-line bg-ivory/60 px-4 py-3">
          <summary className="cursor-pointer text-xs font-medium text-slate">Request body — what this page will send</summary>
          <pre className="mt-3 max-h-72 overflow-auto whitespace-pre-wrap break-words text-xs leading-relaxed text-ink">
            {JSON.stringify(
              {
                model,
                systemPrompt,
                userPrompt,
                temperature: Number(temperature),
                maxTokens: Number(maxTokens),
                structured,
                ...(structured === "json_schema" ? { jsonSchema } : {}),
                stream,
                demo,
              },
              null,
              2,
            )}
          </pre>
          <p className="mt-2 text-[11px] text-slate">
            Sent to <code>POST /api/sarvam/chat</code>; the server adds the API key and calls /v2/chat/completions.
          </p>
        </details>
      </Card>

      {stream ? (
        <Card>
          <SectionLabel>Streamed answer</SectionLabel>
          {streamText ? (
            <pre className="mt-2 whitespace-pre-wrap break-words text-sm leading-relaxed text-ink">{streamText}</pre>
          ) : (
            <CardHint className="mt-2">{streaming ? "Waiting for the first token…" : "Press Send request to stream an answer."}</CardHint>
          )}
          {streamMeta ? (
            <p className="mt-3 text-xs text-slate">
              Mode: {String(streamMeta.mode ?? "real")} · model: {String(streamMeta.model ?? "—")} · finish: {String(streamMeta.finishReason ?? "—")}
            </p>
          ) : null}
          {streamError ? <div className="mt-3"><ErrorNotice error={streamError} onConfirm={() => void send(true)} /></div> : null}
          {streamError ? <p className="mt-2 text-xs text-slate">{friendlyError(streamError)}</p> : null}
        </Card>
      ) : null}

      {result ? (
        <Card>
          <div className="flex flex-wrap items-center justify-between gap-3">
            <CardTitle>Response</CardTitle>
            {content ? <CopyButton value={content} label="Copy answer" /> : null}
          </div>
          <div className="mt-3">
            <ResultCard result={result} showRaw={!result.ok}>
              {result.ok && content ? (
                <div className="space-y-3">
                  <pre className="whitespace-pre-wrap break-words rounded-2xl bg-ivory/60 p-4 text-sm leading-relaxed text-ink">{content}</pre>
                  <dl className="grid grid-cols-2 gap-2 text-xs text-slate sm:grid-cols-4">
                    <div>
                      <dt>Model</dt>
                      <dd className="text-ink">{result.data?.model}</dd>
                    </div>
                    <div>
                      <dt>Finish reason</dt>
                      <dd className="text-ink">{result.data?.finishReason ?? "—"}</dd>
                    </div>
                    <div>
                      <dt>Prompt tokens</dt>
                      <dd className="text-ink">{result.data?.usage?.promptTokens ?? "—"}</dd>
                    </div>
                    <div>
                      <dt>Completion tokens</dt>
                      <dd className="text-ink">{result.data?.usage?.completionTokens ?? "—"}</dd>
                    </div>
                  </dl>
                </div>
              ) : null}
            </ResultCard>
          </div>
          {!result.ok ? <div className="mt-3"><ErrorNotice error={result.error} onConfirm={() => void send(true)} /></div> : null}
        </Card>
      ) : null}
    </div>
  );
}
