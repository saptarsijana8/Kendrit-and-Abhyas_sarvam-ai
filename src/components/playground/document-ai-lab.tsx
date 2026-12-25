"use client";

import { useRef, useState } from "react";
import { Button } from "@/components/ui/button";
import { Card, CardHint, CardTitle } from "@/components/ui/card";
import { CopyButton } from "@/components/ui/copy-button";
import { Label, Select, Textarea } from "@/components/ui/field";
import { EstimateCard } from "@/components/playground/estimate-card";
import { ErrorNotice, ModeBadge, RawResponse, SectionLabel } from "@/components/playground/result-panel";
import { useEstimate } from "@/components/playground/use-estimate";
import { DemoModeToggle, useSarvamStatus } from "@/components/playground/use-sarvam-status";
import { friendlyError } from "@/components/playground/use-playground-call";
import { blocksToMarkdown } from "@/lib/sarvam/rag";
import { DOC_AI_OPERATIONS, SARVAM_LANGUAGES } from "@/lib/sarvam/catalogue";

const TERMINAL = ["completed", "partially_completed", "failed", "rejected", "cancelled"];

const DEFAULT_SCHEMA = JSON.stringify(
  {
    type: "object",
    properties: {
      title: { type: "string", description: "Title of the document" },
      key_points: { type: "array", items: { type: "string" }, description: "Main points as short sentences" },
    },
    required: ["title", "key_points"],
  },
  null,
  2,
);

interface SubmitResponse {
  mode: "real" | "demo";
  jobId: string;
  status: string;
  operation: string;
  estimatedCostInr: number;
  notice?: string;
}

function guessPdfPages(file: File): Promise<number> {
  return new Promise((resolve) => {
    if (!file.name.toLowerCase().endsWith(".pdf")) {
      resolve(1);
      return;
    }
    const reader = new FileReader();
    reader.onload = () => {
      try {
        const text = new TextDecoder("latin1").decode(reader.result as ArrayBuffer);
        const matches = text.match(/\/Type\s*\/Page\b/g);
        resolve(Math.max(1, matches ? matches.length : 1));
      } catch {
        resolve(1);
      }
    };
    reader.onerror = () => resolve(1);
    reader.readAsArrayBuffer(file);
  });
}

export function DocumentAiLab() {
  const status = useSarvamStatus();
  const inputRef = useRef<HTMLInputElement | null>(null);
  const [demoChoice, setDemoChoice] = useState<boolean | null>(null);
  const demo = demoChoice ?? status?.configured === false;
  const [file, setFile] = useState<File | null>(null);
  const [pages, setPages] = useState(1);
  const [operation, setOperation] = useState("parse");
  const [language, setLanguage] = useState("en-IN");
  const [outputFormat, setOutputFormat] = useState("md");
  const [extractMode, setExtractMode] = useState("basic");
  const [schema, setSchema] = useState(DEFAULT_SCHEMA);
  const [instructions, setInstructions] = useState("");
  const [categories, setCategories] = useState("study_notes, question_paper, worksheet");

  const [busy, setBusy] = useState(false);
  const [phase, setPhase] = useState<string | null>(null);
  const [jobId, setJobId] = useState<string | null>(null);
  const [jobStatus, setJobStatus] = useState<string | null>(null);
  const [usage, setUsage] = useState<Record<string, unknown> | null>(null);
  const [results, setResults] = useState<unknown>(null);
  const [markdown, setMarkdown] = useState("");
  const [mode, setMode] = useState<"real" | "demo" | null>(null);
  const [cost, setCost] = useState<number | null>(null);
  const [elapsed, setElapsed] = useState<number | null>(null);
  const [notice, setNotice] = useState<string | null>(null);
  const [error, setError] = useState<{ code: string; message: string } | null>(null);
  const est = useEstimate();

  function askEstimate() {
    void est.request({
      operation: "document_ai",
      docOperation: operation,
      pages,
      extractMode: extractMode === "advanced" ? "advanced" : "basic",
    });
  }

  async function chooseFile(next: File | null) {
    setFile(next);
    if (next) setPages(await guessPdfPages(next));
  }

  function reset() {
    setBusy(false);
    setPhase(null);
    setJobId(null);
    setJobStatus(null);
    setUsage(null);
    setResults(null);
    setMarkdown("");
    setMode(null);
    setCost(null);
    setElapsed(null);
    setNotice(null);
    setError(null);
  }

  async function submit(confirmed = false) {
    if (!file) return;
    reset();
    setBusy(true);
    setPhase("Uploading the document…");
    const startedAt = Date.now();

    try {
      const form = new FormData();
      form.append("file", file, file.name);
      form.append("operation", operation);
      form.append("language", language);
      form.append("outputFormat", outputFormat);
      form.append("extractMode", extractMode);
      form.append("pages", String(pages));
      if (operation === "extract") {
        form.append("schema", schema);
        if (instructions.trim()) form.append("instructions", instructions);
      }
      if (operation === "classify" || operation === "split") form.append("categories", categories);
      form.append("demo", String(demo));
      form.append("confirmed", String(confirmed));

      const response = await fetch("/api/sarvam/document-ai", { method: "POST", body: form });
      const data = (await response.json().catch(() => null)) as (SubmitResponse & { error?: string; message?: string }) | null;
      if (!response.ok || !data?.jobId) {
        setError({ code: data?.error ?? `HTTP_${response.status}`, message: data?.message ?? "Could not submit the job." });
        return;
      }
      setJobId(data.jobId);
      setMode(data.mode);
      setCost(data.estimatedCostInr ?? null);
      setNotice(data.notice ?? null);
      setPhase("Waiting for Sarvam Vision…");

      // Poll status until a terminal state (no extra cost — the job was charged at submit).
      let finalStatus = data.status;
      for (let attempt = 0; attempt < 30; attempt += 1) {
        await new Promise((resolve) => setTimeout(resolve, attempt === 0 ? 1200 : 2000));
        const poll = await fetch("/api/sarvam/document-ai/job", {
          method: "POST",
          headers: { "content-type": "application/json" },
          body: JSON.stringify({ jobId: data.jobId, action: "status", operation }),
        });
        const pollData = (await poll.json().catch(() => null)) as { status?: string; usage?: Record<string, unknown>; error?: string; message?: string } | null;
        if (!poll.ok) {
          setError({ code: pollData?.error ?? `HTTP_${poll.status}`, message: pollData?.message ?? "Status check failed." });
          return;
        }
        finalStatus = pollData?.status ?? finalStatus;
        setJobStatus(finalStatus);
        if (pollData?.usage) setUsage(pollData.usage);
        if (TERMINAL.includes(finalStatus)) break;
      }

      if (!finalStatus || !TERMINAL.includes(finalStatus)) {
        setError({ code: "JOB_STILL_RUNNING", message: `The job is still ${finalStatus ?? "running"}. Check again in a minute.` });
        return;
      }
      if (finalStatus === "failed" || finalStatus === "rejected") {
        setError({ code: "JOB_FAILED", message: `Sarvam reported the job as ${finalStatus}.` });
        return;
      }

      setPhase("Fetching results…");
      const resultResponse = await fetch("/api/sarvam/document-ai/job", {
        method: "POST",
        headers: { "content-type": "application/json" },
        body: JSON.stringify({ jobId: data.jobId, action: "results", operation, format: "json" }),
      });
      const resultData = (await resultResponse.json().catch(() => null)) as { results?: unknown; error?: string; message?: string } | null;
      if (!resultResponse.ok) {
        setError({ code: resultData?.error ?? `HTTP_${resultResponse.status}`, message: resultData?.message ?? "Could not fetch results." });
        return;
      }
      setResults(resultData?.results ?? null);
      if (operation === "parse") {
        const parsed = blocksToMarkdown(resultData?.results);
        setMarkdown(parsed.markdown);
      }
    } catch {
      setError({ code: "NETWORK", message: "Could not reach the playground route." });
    } finally {
      setElapsed(Date.now() - startedAt);
      setBusy(false);
      setPhase(null);
    }
  }

  function downloadResults() {
    if (results === null) return;
    const blob = new Blob([JSON.stringify(results, null, 2)], { type: "application/json" });
    const url = URL.createObjectURL(blob);
    const link = document.createElement("a");
    link.href = url;
    link.download = `${operation}-results.json`;
    link.click();
    URL.revokeObjectURL(url);
  }

  const parsedStats = operation === "parse" && markdown ? blocksToMarkdown(results) : null;

  return (
    <div className="space-y-6">
      <Card>
        <div className="flex flex-wrap items-start justify-between gap-4">
          <div>
            <CardTitle>Document AI job</CardTitle>
            <CardHint className="mt-1">
              Upload a PDF or an image and pick an operation. Parse returns the text with layout; Extract pulls fields you define;
              Split finds document boundaries; Classify labels the whole document. Jobs are asynchronous: this page polls the status.
            </CardHint>
          </div>
          <DemoModeToggle demo={demo} onChange={setDemoChoice} />
        </div>

        <div className="mt-5 space-y-3">
          <Label htmlFor="doc-file">Document (PDF, PNG, JPEG or TIFF, up to 15 MB)</Label>
          <input
            ref={inputRef}
            id="doc-file"
            type="file"
            accept="application/pdf,image/png,image/jpeg,image/tiff,image/webp"
            className="block w-full cursor-pointer rounded-2xl border border-line bg-surface px-4 py-2.5 text-sm text-ink file:mr-3 file:rounded-full file:border-0 file:bg-teal-soft file:px-4 file:py-1.5 file:text-xs file:font-medium file:text-teal-ink"
            onChange={(event) => void chooseFile(event.target.files?.[0] ?? null)}
          />
          {file ? (
            <p className="text-xs text-slate">
              {file.name} · {Math.round(file.size / 1024)} KB · about {pages} page{pages === 1 ? "" : "s"}
            </p>
          ) : null}
        </div>

        <div className="mt-4 grid gap-4 sm:grid-cols-2">
          <div>
            <Label htmlFor="doc-operation">Operation</Label>
            <Select id="doc-operation" value={operation} onChange={(event) => setOperation(event.target.value)}>
              {DOC_AI_OPERATIONS.map((op) => (
                <option key={op} value={op}>
                  {op}
                </option>
              ))}
            </Select>
          </div>
          <div>
            <Label htmlFor="doc-language">Document language</Label>
            <Select id="doc-language" value={language} onChange={(event) => setLanguage(event.target.value)}>
              {SARVAM_LANGUAGES.map((option) => (
                <option key={option.code} value={option.code}>
                  {option.label}
                </option>
              ))}
            </Select>
          </div>
          <div>
            <Label htmlFor="doc-pages">Pages (estimate, max 10 in the playground)</Label>
            <input
              id="doc-pages"
              type="number"
              min={1}
              max={10}
              value={pages}
              onChange={(event) => setPages(Math.min(10, Math.max(1, Number(event.target.value) || 1)))}
              className="w-full rounded-2xl border border-line bg-surface px-4 py-2.5 text-sm text-ink"
            />
          </div>
          {operation === "parse" ? (
            <div>
              <Label htmlFor="doc-format">Output format</Label>
              <Select id="doc-format" value={outputFormat} onChange={(event) => setOutputFormat(event.target.value)}>
                <option value="md">Markdown</option>
                <option value="html">HTML</option>
                <option value="json">JSON</option>
              </Select>
            </div>
          ) : null}
          {operation === "extract" ? (
            <div>
              <Label htmlFor="doc-extract-mode">Extract mode</Label>
              <Select id="doc-extract-mode" value={extractMode} onChange={(event) => setExtractMode(event.target.value)}>
                <option value="basic">basic — ₹1.00 / page</option>
                <option value="advanced">advanced — ₹2.50 / page</option>
              </Select>
            </div>
          ) : null}
        </div>

        {operation === "extract" ? (
          <div className="mt-4 space-y-4">
            <div>
              <Label htmlFor="doc-schema">Extraction schema (JSON)</Label>
              <Textarea id="doc-schema" rows={7} value={schema} onChange={(event) => setSchema(event.target.value)} className="font-mono text-xs" />
            </div>
            <div>
              <Label htmlFor="doc-instructions">Instructions (optional)</Label>
              <Textarea id="doc-instructions" rows={2} value={instructions} onChange={(event) => setInstructions(event.target.value)} />
            </div>
          </div>
        ) : null}

        {operation === "classify" || operation === "split" ? (
          <div className="mt-4">
            <Label htmlFor="doc-categories">Categories (comma-separated)</Label>
            <Textarea id="doc-categories" rows={2} value={categories} onChange={(event) => setCategories(event.target.value)} />
          </div>
        ) : null}

        <div className="mt-5 flex flex-wrap items-center gap-2">
          <Button
            onClick={() => (demo ? void submit() : askEstimate())}
            disabled={busy || est.loading || !file}
          >
            {busy ? (phase ?? "Working…") : est.loading ? "Estimating…" : "Submit job"}
          </Button>
          <Button
            variant="ghost"
            onClick={() => {
              est.clear();
              reset();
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
              void submit(true);
            }}
            onCancel={est.clear}
          />
        </div>
      </Card>

      {error ? <ErrorNotice error={error} onConfirm={() => void submit(true)} /> : null}

      {jobId ? (
        <Card>
          <div className="flex flex-wrap items-center justify-between gap-3">
            <CardTitle>Job result</CardTitle>
            <div className="flex items-center gap-3">
              <ModeBadge mode={mode} />
              {results !== null ? (
                <button
                  type="button"
                  onClick={downloadResults}
                  className="rounded-full border border-line bg-surface px-3.5 py-1.5 text-xs font-medium text-slate transition-colors hover:border-teal/40 hover:text-ink"
                >
                  Download JSON
                </button>
              ) : null}
            </div>
          </div>

          <div className="mt-3 space-y-1 text-xs text-slate">
            <p>
              Job {jobId} · status: {jobStatus ?? "pending"} · operation: {operation}
              {typeof elapsed === "number" ? ` · ${elapsed} ms` : ""}
              {cost !== null ? ` · estimated ₹${cost.toFixed(2)}` : ""}
            </p>
            {usage ? <p>Pages: {JSON.stringify(usage)}</p> : null}
            {notice ? <p className="text-[#8a5a3c]">{notice}</p> : null}
          </div>

          {operation === "parse" && markdown ? (
            <div className="mt-4 space-y-2">
              <div className="flex items-center justify-between">
                <SectionLabel>Extracted content</SectionLabel>
                <CopyButton value={markdown} label="Copy Markdown" />
              </div>
              <pre className="max-h-96 overflow-auto whitespace-pre-wrap break-words rounded-2xl bg-ivory/60 p-4 text-sm leading-relaxed text-ink">
                {markdown}
              </pre>
              {parsedStats ? (
                <p className="text-xs text-slate">
                  {parsedStats.pageCount} page{parsedStats.pageCount === 1 ? "" : "s"} · {parsedStats.blockCount} text blocks
                </p>
              ) : null}
            </div>
          ) : null}

          {results !== null && !(operation === "parse" && markdown) ? (
            <div className="mt-4">
              <SectionLabel>Structured result</SectionLabel>
              <pre className="mt-2 max-h-96 overflow-auto whitespace-pre-wrap break-words rounded-2xl bg-ivory/60 p-4 text-xs leading-relaxed text-ink">
                {JSON.stringify(results, null, 2)}
              </pre>
            </div>
          ) : null}

          {results !== null ? (
            <div className="mt-4">
              <RawResponse data={results} />
            </div>
          ) : null}
        </Card>
      ) : null}

      {error ? <p className="text-xs text-slate">{friendlyError(error)}</p> : null}
    </div>
  );
}
