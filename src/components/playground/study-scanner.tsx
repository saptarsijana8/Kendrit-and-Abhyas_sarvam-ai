"use client";

import { useCallback, useMemo, useState } from "react";
import { useRouter } from "next/navigation";
import { createPracticeTestAction, saveStudyPackAction } from "@/app/(app)/study-scanner/actions";
import { AudioPlayer } from "@/components/audio/audio-player";
import { Button } from "@/components/ui/button";
import { Card, CardHint, CardTitle } from "@/components/ui/card";
import { CopyButton } from "@/components/ui/copy-button";
import { Label, Select, Textarea } from "@/components/ui/field";
import { EstimateCard } from "@/components/playground/estimate-card";
import { ErrorNotice, ModeBadge, SectionLabel } from "@/components/playground/result-panel";
import { useEstimate } from "@/components/playground/use-estimate";
import { DemoModeToggle, useSarvamStatus } from "@/components/playground/use-sarvam-status";
import { friendlyError, postJson } from "@/components/playground/use-playground-call";
import { SARVAM_LANGUAGES } from "@/lib/sarvam/catalogue";
import { blocksToMarkdown, buildGroundedMessages, chunkText, rankChunks, type IndexedChunk } from "@/lib/sarvam/rag";
import { parseGeneratedQuestions } from "@/lib/study-pack/questions";

const TERMINAL = ["completed", "partially_completed", "failed", "rejected", "cancelled"];

interface StudyPack {
  summary: string;
  key_concepts: string[];
  definitions: Array<{ term: string; meaning: string }>;
  revision_notes: string[];
  faqs: Array<{ question: string; answer: string }>;
  practice_questions: string[];
  quiz: Array<{ question: string; options: string[]; answer_index: number }>;
  flashcards: Array<{ front: string; back: string }>;
}

const PACK_SCHEMA = {
  type: "object",
  properties: {
    summary: { type: "string" },
    key_concepts: { type: "array", items: { type: "string" } },
    definitions: {
      type: "array",
      items: { type: "object", properties: { term: { type: "string" }, meaning: { type: "string" } }, required: ["term", "meaning"] },
    },
    revision_notes: { type: "array", items: { type: "string" } },
    faqs: {
      type: "array",
      items: { type: "object", properties: { question: { type: "string" }, answer: { type: "string" } }, required: ["question", "answer"] },
    },
    practice_questions: { type: "array", items: { type: "string" } },
    quiz: {
      type: "array",
      items: {
        type: "object",
        properties: {
          question: { type: "string" },
          options: { type: "array", items: { type: "string" } },
          answer_index: { type: "integer" },
        },
        required: ["question", "options", "answer_index"],
      },
    },
    flashcards: {
      type: "array",
      items: { type: "object", properties: { front: { type: "string" }, back: { type: "string" } }, required: ["front", "back"] },
    },
  },
  required: ["summary", "key_concepts", "definitions", "revision_notes", "faqs", "practice_questions", "quiz", "flashcards"],
};

const DEMO_PACK: StudyPack = {
  summary:
    "[DEMO] Photosynthesis is the process by which green plants make their own food using sunlight, water and carbon dioxide. It happens in the chloroplasts of leaf cells and releases oxygen.",
  key_concepts: ["Chlorophyll absorbs sunlight", "Chloroplasts are the site of photosynthesis", "Oxygen is released as a by-product"],
  definitions: [
    { term: "Photosynthesis", meaning: "The process green plants use to make food from sunlight, water and carbon dioxide." },
    { term: "Chlorophyll", meaning: "The green pigment that absorbs light energy." },
  ],
  revision_notes: ["Word equation: carbon dioxide + water → glucose + oxygen", "Light intensity, carbon dioxide and temperature affect the rate."],
  faqs: [{ question: "Which gas is released during photosynthesis?", answer: "Oxygen." }],
  practice_questions: ["Name the pigment that absorbs sunlight.", "Which gas is released during photosynthesis?"],
  quiz: [
    {
      question: "Which pigment absorbs sunlight in plants?",
      options: ["Haemoglobin", "Chlorophyll", "Melanin"],
      answer_index: 1,
    },
  ],
  flashcards: [
    { front: "Where does photosynthesis happen?", back: "In the chloroplasts of leaf cells." },
    { front: "What is released as a by-product?", back: "Oxygen." },
  ],
};

type StepState = "idle" | "working" | "done" | "error";

function parsePack(text: string): StudyPack | null {
  try {
    const trimmed = text.trim().replace(/^```(?:json)?/i, "").replace(/```$/, "").trim();
    const start = trimmed.indexOf("{");
    const end = trimmed.lastIndexOf("}");
    if (start === -1 || end === -1) return null;
    const parsed = JSON.parse(trimmed.slice(start, end + 1)) as Partial<StudyPack>;
    if (typeof parsed.summary !== "string" || !Array.isArray(parsed.key_concepts)) return null;
    return {
      summary: parsed.summary,
      key_concepts: parsed.key_concepts ?? [],
      definitions: parsed.definitions ?? [],
      revision_notes: parsed.revision_notes ?? [],
      faqs: parsed.faqs ?? [],
      practice_questions: parsed.practice_questions ?? [],
      quiz: parsed.quiz ?? [],
      flashcards: parsed.flashcards ?? [],
    };
  } catch {
    return null;
  }
}

const TEST_SCHEMA = {
  type: "object",
  properties: {
    questions: {
      type: "array",
      items: {
        type: "object",
        properties: {
          prompt: { type: "string" },
          options: { type: "array", items: { type: "string" } },
          correct_index: { type: "integer" },
          explanation: { type: "string" },
        },
        required: ["prompt", "options", "correct_index", "explanation"],
      },
    },
  },
  required: ["questions"],
};

export function StudyScanner() {
  const router = useRouter();
  const status = useSarvamStatus();
  const [demoChoice, setDemoChoice] = useState<boolean | null>(null);
  const demo = demoChoice ?? status?.configured === false;
  const [file, setFile] = useState<File | null>(null);
  const [pages, setPages] = useState(1);
  const [docLanguage, setDocLanguage] = useState("en-IN");
  const [targetLanguage, setTargetLanguage] = useState("hi-IN");

  const [scanState, setScanState] = useState<StepState>("idle");
  const [scannedPages, setScannedPages] = useState(0);
  const [extracted, setExtracted] = useState("");
  const [mode, setMode] = useState<"real" | "demo" | null>(null);
  const [notice, setNotice] = useState<string | null>(null);

  const [packState, setPackState] = useState<StepState>("idle");
  const [pack, setPack] = useState<StudyPack | null>(null);

  const [indexState, setIndexState] = useState<StepState>("idle");
  const [index, setIndex] = useState<IndexedChunk[]>([]);
  const [query, setQuery] = useState("What is chlorophyll?");
  const [hits, setHits] = useState<Array<{ id: string; text: string; page: number | null; score: number }>>([]);
  const [searching, setSearching] = useState(false);
  const [answer, setAnswer] = useState<string | null>(null);

  const [translated, setTranslated] = useState<string | null>(null);
  const [translating, setTranslating] = useState(false);

  const [audio, setAudio] = useState<{ base64: string; mimeType: string } | null>(null);
  const [speaking, setSpeaking] = useState(false);

  const [saveState, setSaveState] = useState<{ status: "idle" | "saving" | "done" | "error"; message?: string }>({ status: "idle" });

  const testEst = useEstimate();
  const [testDifficulty, setTestDifficulty] = useState(2);
  const [testCount, setTestCount] = useState(5);
  const [testPending, setTestPending] = useState(false);
  const [testState, setTestState] = useState<{ status: "idle" | "generating" | "saving" | "error"; message?: string }>({ status: "idle" });

  const [error, setError] = useState<{ code: string; message: string } | null>(null);

  const chunks = useMemo(() => chunkText(extracted, { maxChars: 700, overlapChars: 100 }), [extracted]);

  // ── Step 1–3: upload → Document AI Parse → editable text ──────────────────
  async function scan(confirmed = false) {
    if (!file) return;
    setError(null);
    setPack(null);
    setIndex([]);
    setHits([]);
    setAnswer(null);
    setTranslated(null);
    setAudio(null);
    setScanState("working");
    setMode(null);
    setNotice(null);

    try {
      const form = new FormData();
      form.append("file", file, file.name);
      form.append("operation", "parse");
      form.append("language", docLanguage);
      form.append("outputFormat", "md");
      form.append("pages", String(pages));
      form.append("demo", String(demo));
      form.append("confirmed", String(confirmed));

      const submit = await fetch("/api/sarvam/document-ai", { method: "POST", body: form });
      const submitData = (await submit.json().catch(() => null)) as
        | { jobId?: string; mode?: "real" | "demo"; notice?: string; error?: string; message?: string }
        | null;
      if (!submit.ok || !submitData?.jobId) {
        setError({ code: submitData?.error ?? `HTTP_${submit.status}`, message: submitData?.message ?? "Could not submit the parse job." });
        setScanState("error");
        return;
      }
      setMode(submitData.mode ?? null);
      setNotice(submitData.notice ?? null);

      let finalStatus = "pending";
      for (let attempt = 0; attempt < 30; attempt += 1) {
        await new Promise((resolve) => setTimeout(resolve, attempt === 0 ? 1200 : 2000));
        const poll = await fetch("/api/sarvam/document-ai/job", {
          method: "POST",
          headers: { "content-type": "application/json" },
          body: JSON.stringify({ jobId: submitData.jobId, action: "status", operation: "parse" }),
        });
        const pollData = (await poll.json().catch(() => null)) as { status?: string; error?: string; message?: string } | null;
        if (!poll.ok) {
          setError({ code: pollData?.error ?? `HTTP_${poll.status}`, message: pollData?.message ?? "Status check failed." });
          setScanState("error");
          return;
        }
        finalStatus = pollData?.status ?? finalStatus;
        if (TERMINAL.includes(finalStatus)) break;
      }
      if (finalStatus === "failed" || finalStatus === "rejected") {
        setError({ code: "JOB_FAILED", message: `Sarvam reported the parse job as ${finalStatus}.` });
        setScanState("error");
        return;
      }

      const resultResponse = await fetch("/api/sarvam/document-ai/job", {
        method: "POST",
        headers: { "content-type": "application/json" },
        body: JSON.stringify({ jobId: submitData.jobId, action: "results", operation: "parse", format: "json" }),
      });
      const resultData = (await resultResponse.json().catch(() => null)) as { results?: unknown; error?: string; message?: string } | null;
      if (!resultResponse.ok) {
        setError({ code: resultData?.error ?? `HTTP_${resultResponse.status}`, message: resultData?.message ?? "Could not fetch results." });
        setScanState("error");
        return;
      }
      const parsed = blocksToMarkdown(resultData?.results);
      setExtracted(parsed.markdown);
      setScannedPages(parsed.pageCount);
      setScanState("done");
    } catch {
      setError({ code: "NETWORK", message: "Could not reach the playground route." });
      setScanState("error");
    }
  }

  // ── Step 5–6: editable text → Token Factory → structured revision pack ────
  async function generatePack(confirmed = false) {
    if (extracted.trim().length === 0) return;
    setError(null);
    setPackState("working");
    setPack(null);

    if (demo) {
      setPack(DEMO_PACK);
      setPackState("done");
      return;
    }

    // Only the first chunks are sent: keep the prompt bounded and cheap.
    const context = chunks.slice(0, 4).map((chunk) => chunk.text).join("\n\n").slice(0, 8000);
    const systemPrompt = [
      "You are a study assistant for school students in India.",
      "Use ONLY the study material supplied. If it is missing something, leave that list empty rather than inventing facts.",
      "Write in clear, simple English. Keep every item short.",
      "Return exactly one JSON object matching the schema.",
    ].join(" ");

    try {
      const response = await fetch("/api/sarvam/chat", {
        method: "POST",
        headers: { "content-type": "application/json" },
        body: JSON.stringify({
          model: "sarvam-105b",
          systemPrompt,
          userPrompt: `STUDY MATERIAL:\n"""\n${context}\n"""\n\nCreate the revision pack.`,
          temperature: 0.3,
          maxTokens: 2048,
          structured: "json_schema",
          jsonSchema: JSON.stringify(PACK_SCHEMA),
          demo: false,
          confirmed,
        }),
      });
      const data = (await response.json().catch(() => null)) as
        | { content?: string; mode?: "real" | "demo"; error?: string; message?: string }
        | null;
      if (!response.ok || !data?.content) {
        setError({ code: data?.error ?? `HTTP_${response.status}`, message: data?.message ?? "The revision pack request failed." });
        setPackState("error");
        return;
      }
      const parsed = parsePack(data.content);
      if (!parsed) {
        setError({ code: "INVALID_PACK", message: "The model reply was not the expected JSON. Try again." });
        setPackState("error");
        return;
      }
      setPack(parsed);
      setPackState("done");
    } catch {
      setError({ code: "NETWORK", message: "Could not reach the playground route." });
      setPackState("error");
    }
  }

  // ── Step 7: index chunks with EmbeddingGemma 2 (temporary, browser memory) ─
  async function buildIndex() {
    if (chunks.length === 0) return;
    setError(null);
    setIndexState("working");
    try {
      const toEmbed = chunks.slice(0, 32);
      const response = await fetch("/api/sarvam/embeddings", {
        method: "POST",
        headers: { "content-type": "application/json" },
        body: JSON.stringify({ texts: toEmbed.map((chunk) => chunk.text), task: "document", demo }),
      });
      const data = (await response.json().catch(() => null)) as
        | { vectors?: number[][]; error?: string; message?: string }
        | null;
      if (!response.ok || !data?.vectors) {
        setError({ code: data?.error ?? `HTTP_${response.status}`, message: data?.message ?? "Indexing failed." });
        setIndexState("error");
        return;
      }
      setIndex(toEmbed.map((chunk, i) => ({ ...chunk, vector: data.vectors?.[i] ?? [] })));
      setIndexState("done");
    } catch {
      setError({ code: "NETWORK", message: "Could not reach the playground route." });
      setIndexState("error");
    }
  }

  async function searchPassages() {
    if (index.length === 0 || query.trim().length === 0) return;
    setError(null);
    setSearching(true);
    setAnswer(null);
    try {
      const embedResponse = await fetch("/api/sarvam/embeddings", {
        method: "POST",
        headers: { "content-type": "application/json" },
        body: JSON.stringify({ texts: [query], task: "search_query", demo }),
      });
      const embedData = (await embedResponse.json().catch(() => null)) as { vectors?: number[][]; error?: string; message?: string } | null;
      if (!embedResponse.ok || !embedData?.vectors?.[0]) {
        setError({ code: embedData?.error ?? `HTTP_${embedResponse.status}`, message: embedData?.message ?? "Search failed." });
        return;
      }
      const ranked = rankChunks(embedData.vectors[0], index, 4);
      setHits(ranked.map((hit) => ({ id: hit.id, text: hit.text, page: hit.page, score: hit.score })));
    } catch {
      setError({ code: "NETWORK", message: "Could not reach the playground route." });
    } finally {
      setSearching(false);
    }
  }

  /** Grounded answer: only the retrieved passages go to Token Factory. */
  async function answerWithSources() {
    if (hits.length === 0) return;
    setError(null);
    setSearching(true);
    setAnswer(null);
    try {
      const messages = buildGroundedMessages(query, hits);
      const response = await fetch("/api/sarvam/chat", {
        method: "POST",
        headers: { "content-type": "application/json" },
        body: JSON.stringify({
          model: "sarvam-105b",
          systemPrompt: messages[0]?.content ?? "",
          userPrompt: messages[1]?.content ?? "",
          temperature: 0.2,
          maxTokens: 600,
          demo,
        }),
      });
      const data = (await response.json().catch(() => null)) as { content?: string; error?: string; message?: string } | null;
      if (!response.ok || !data?.content) {
        setError({ code: data?.error ?? `HTTP_${response.status}`, message: data?.message ?? "The grounded answer failed." });
        return;
      }
      setAnswer(data.content);
    } catch {
      setError({ code: "NETWORK", message: "Could not reach the playground route." });
    } finally {
      setSearching(false);
    }
  }

  // ── Step 7: translate the summary (Mayura, ≤ 1,000 chars per call) ────────
  async function translateSummary() {
    if (!pack?.summary) return;
    setError(null);
    setTranslating(true);
    setTranslated(null);
    try {
      const pieces = pack.summary.match(/[^.!?।\n]+[.!?।]?/g) ?? [pack.summary];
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

      const out: string[] = [];
      for (const group of groups.slice(0, 4)) {
        const response = await fetch("/api/sarvam/translate", {
          method: "POST",
          headers: { "content-type": "application/json" },
          body: JSON.stringify({
            action: "translate",
            input: group.trim(),
            sourceLanguageCode: "auto",
            targetLanguageCode: targetLanguage,
            model: "mayura:v1",
            mode: "formal",
            demo,
          }),
        });
        const data = (await response.json().catch(() => null)) as { translatedText?: string; error?: string; message?: string } | null;
        if (!response.ok || !data?.translatedText) {
          setError({ code: data?.error ?? `HTTP_${response.status}`, message: data?.message ?? "Translation failed." });
          return;
        }
        out.push(data.translatedText);
      }
      setTranslated(out.join(" "));
    } catch {
      setError({ code: "NETWORK", message: "Could not reach the playground route." });
    } finally {
      setTranslating(false);
    }
  }

  // ── Step 8: spoken explanation (Bulbul) ───────────────────────────────────
  async function speakSummary() {
    if (!pack?.summary) return;
    setError(null);
    setSpeaking(true);
    setAudio(null);
    try {
      const text = (translated ?? pack.summary).slice(0, 2500);
      const response = await fetch("/api/sarvam/text-to-speech", {
        method: "POST",
        headers: { "content-type": "application/json" },
        body: JSON.stringify({
          text,
          languageCode: translated ? targetLanguage : "en-IN",
          speaker: "shubh_enhi_ads",
          outputCodec: "wav",
          demo,
        }),
      });
      const data = (await response.json().catch(() => null)) as
        | { audioBase64?: string; mimeType?: string; error?: string; message?: string }
        | null;
      if (!response.ok || !data?.audioBase64) {
        setError({ code: data?.error ?? `HTTP_${response.status}`, message: data?.message ?? "Could not generate audio." });
        return;
      }
      setAudio({ base64: data.audioBase64, mimeType: data.mimeType ?? "audio/wav" });
    } catch {
      setError({ code: "NETWORK", message: "Could not reach the playground route." });
    } finally {
      setSpeaking(false);
    }
  }

  function testPrompt(): string {
    const context = chunks.slice(0, 4).map((chunk) => chunk.text).join("\n\n").slice(0, 6000);
    return (
      `STUDY MATERIAL:\n"""\n${context}\n"""\n\n` +
      `Write ${testCount} multiple-choice questions about this material for difficulty ${testDifficulty} on a 1-5 scale ` +
      `(1 = recall, 5 = multi-step reasoning). Each question has 4 options, exactly one correct answer, and a short explanation. ` +
      `Write in English. Return only the JSON object.`
    );
  }

  const TEST_SYSTEM_PROMPT =
    "You are a careful exam writer for school students in India. Base every question only on the study material supplied. " +
    "Return exactly one JSON object matching the schema.";

  function askTestEstimate() {
    if (testState.status === "generating" || testState.status === "saving") return;
    if (demo) {
      void generateTest(false);
      return;
    }
    setTestPending(true);
    void testEst.request({
      operation: "chat",
      model: "sarvam-105b",
      systemPrompt: TEST_SYSTEM_PROMPT,
      userPrompt: testPrompt(),
      maxTokens: 2048,
    });
  }

  async function generateTest(confirmed: boolean) {
    setTestState({ status: "generating" });
    try {
      const response = await fetch(
        "/api/sarvam/chat",
        postJson({
          model: "sarvam-105b",
          systemPrompt: TEST_SYSTEM_PROMPT,
          userPrompt: testPrompt(),
          temperature: 0.4,
          maxTokens: 2048,
          structured: "json_schema",
          jsonSchema: JSON.stringify(TEST_SCHEMA),
          demo,
          confirmed,
        }),
      );
      const data = (await response.json().catch(() => null)) as { content?: string; message?: string } | null;
      if (!response.ok || !data?.content) {
        setTestState({ status: "error", message: data?.message ?? "The practice test could not be generated." });
        return;
      }
      const questions = parseGeneratedQuestions(data.content);
      if (!questions) {
        setTestState({ status: "error", message: "The model reply was not a valid set of questions. Try again." });
        return;
      }
      if (demo) {
        setTestState({ status: "error", message: "Demo mode does not save a test. Switch to Real API mode and sign in to start the practice test." });
        return;
      }
      setTestState({ status: "saving" });
      const saved = await createPracticeTestAction({ questions: questions.slice(0, testCount), difficulty: testDifficulty, language: "en" });
      if (!saved.attemptId) {
        setTestState({ status: "error", message: saved.error ?? "Could not start the practice test." });
        return;
      }
      router.push(`/practice/${saved.attemptId}`);
    } catch {
      setTestState({ status: "error", message: "Could not reach the playground route." });
    }
  }

  const resetAll = useCallback(() => {
    setExtracted("");
    setPack(null);
    setIndex([]);
    setHits([]);
    setAnswer(null);
    setTranslated(null);
    setAudio(null);
    setError(null);
    setScanState("idle");
    setPackState("idle");
    setIndexState("idle");
  }, []);

  return (
    <div className="space-y-6">
      <Card>
        <div className="flex flex-wrap items-start justify-between gap-4">
          <div>
            <CardTitle>1 · Upload study material</CardTitle>
            <CardHint className="mt-1">
              A PDF or an image. Document AI (Parse) reads the text with its layout; nothing is uploaded until you press Scan. The
              extracted text is shown for you to check and edit before any AI reasoning happens.
            </CardHint>
          </div>
          <DemoModeToggle demo={demo} onChange={setDemoChoice} />
        </div>

        <div className="mt-4 space-y-3">
          <Label htmlFor="scanner-file">Study material (PDF, PNG, JPEG or TIFF)</Label>
          <input
            id="scanner-file"
            type="file"
            accept="application/pdf,image/png,image/jpeg,image/tiff,image/webp"
            className="block w-full cursor-pointer rounded-2xl border border-line bg-surface px-4 py-2.5 text-sm text-ink file:mr-3 file:rounded-full file:border-0 file:bg-teal-soft file:px-4 file:py-1.5 file:text-xs file:font-medium file:text-teal-ink"
            onChange={(event) => setFile(event.target.files?.[0] ?? null)}
          />
        </div>

        <div className="mt-4 grid gap-4 sm:grid-cols-3">
          <div>
            <Label htmlFor="scanner-lang">Document language</Label>
            <Select id="scanner-lang" value={docLanguage} onChange={(event) => setDocLanguage(event.target.value)}>
              {SARVAM_LANGUAGES.map((language) => (
                <option key={language.code} value={language.code}>
                  {language.label}
                </option>
              ))}
            </Select>
          </div>
          <div>
            <Label htmlFor="scanner-pages">Pages (estimate, max 10)</Label>
            <input
              id="scanner-pages"
              type="number"
              min={1}
              max={10}
              value={pages}
              onChange={(event) => setPages(Math.min(10, Math.max(1, Number(event.target.value) || 1)))}
              className="w-full rounded-2xl border border-line bg-surface px-4 py-2.5 text-sm text-ink"
            />
          </div>
          <div className="flex items-end">
            <Button onClick={() => void scan()} disabled={!file || scanState === "working"}>
              {scanState === "working" ? "Scanning…" : "Scan document"}
            </Button>
          </div>
        </div>

        {scanState === "done" ? (
          <p className="mt-3 text-xs text-slate">
            Extracted {scannedPages} page{scannedPages === 1 ? "" : "s"} · {extracted.length} characters
            {mode === "demo" ? " · demo content" : ""}
            {notice ? ` · ${notice}` : ""}
          </p>
        ) : null}
      </Card>

      {extracted ? (
        <Card>
          <div className="flex flex-wrap items-center justify-between gap-3">
            <CardTitle>2 · Extracted content (check and edit)</CardTitle>
            <CopyButton value={extracted} label="Copy text" />
          </div>
          <CardHint className="mt-1">
            OCR extracts text — it does not understand the answer. Edit anything that was read wrongly; the next step uses exactly this
            text.
          </CardHint>
          <Textarea
            className="mt-3 font-mono text-xs"
            rows={10}
            value={extracted}
            onChange={(event) => setExtracted(event.target.value)}
            aria-label="Editable extracted text"
          />
          <div className="mt-3 flex flex-wrap items-center gap-2">
            <Button onClick={() => void generatePack()} disabled={packState === "working" || extracted.trim().length === 0}>
              {packState === "working" ? "Generating…" : "Generate revision pack"}
            </Button>
            <Button variant="secondary" onClick={() => void buildIndex()} disabled={indexState === "working" || chunks.length === 0}>
              {indexState === "working" ? "Indexing…" : indexState === "done" ? `Re-index (${index.length} chunks)` : "Index for search"}
            </Button>
            <Button variant="ghost" onClick={resetAll}>
              Start over
            </Button>
          </div>
          <p className="mt-2 text-xs text-slate">
            {chunks.length} chunk(s) of about 700 characters. The revision pack uses the first few chunks only, to keep the prompt small
            and the cost low.
          </p>
        </Card>
      ) : null}

      {pack ? (
        <Card>
          <div className="flex flex-wrap items-center justify-between gap-3">
            <CardTitle>3 · Revision pack</CardTitle>
            <ModeBadge mode={demo ? "demo" : "real"} />
          </div>
          <div className="mt-4 space-y-5">
            <div>
              <SectionLabel>Summary</SectionLabel>
              <p className="mt-1 whitespace-pre-wrap text-sm leading-relaxed text-ink">{pack.summary}</p>
            </div>
            {pack.key_concepts.length > 0 ? (
              <div>
                <SectionLabel>Key concepts</SectionLabel>
                <ul className="mt-1 list-disc space-y-1 pl-5 text-sm text-ink">
                  {pack.key_concepts.map((concept, i) => (
                    <li key={i}>{concept}</li>
                  ))}
                </ul>
              </div>
            ) : null}
            {pack.definitions.length > 0 ? (
              <div>
                <SectionLabel>Key definitions</SectionLabel>
                <dl className="mt-1 space-y-1.5 text-sm">
                  {pack.definitions.map((definition, i) => (
                    <div key={i}>
                      <dt className="font-medium text-ink">{definition.term}</dt>
                      <dd className="text-slate">{definition.meaning}</dd>
                    </div>
                  ))}
                </dl>
              </div>
            ) : null}
            {pack.revision_notes.length > 0 ? (
              <div>
                <SectionLabel>Revision notes</SectionLabel>
                <ul className="mt-1 list-disc space-y-1 pl-5 text-sm text-ink">
                  {pack.revision_notes.map((note, i) => (
                    <li key={i}>{note}</li>
                  ))}
                </ul>
              </div>
            ) : null}
            {pack.faqs.length > 0 ? (
              <div>
                <SectionLabel>Frequently asked questions</SectionLabel>
                <div className="mt-1 space-y-2 text-sm">
                  {pack.faqs.map((faq, i) => (
                    <div key={i}>
                      <p className="font-medium text-ink">{faq.question}</p>
                      <p className="text-slate">{faq.answer}</p>
                    </div>
                  ))}
                </div>
              </div>
            ) : null}
            {pack.practice_questions.length > 0 ? (
              <div>
                <SectionLabel>Practice questions</SectionLabel>
                <ol className="mt-1 list-decimal space-y-1 pl-5 text-sm text-ink">
                  {pack.practice_questions.map((question, i) => (
                    <li key={i}>{question}</li>
                  ))}
                </ol>
              </div>
            ) : null}
            {pack.quiz.length > 0 ? (
              <div>
                <SectionLabel>Quick quiz (answers shown after the options)</SectionLabel>
                <ol className="mt-2 space-y-3 text-sm">
                  {pack.quiz.map((item, i) => (
                    <li key={i} className="rounded-2xl bg-ivory/60 p-3">
                      <p className="font-medium text-ink">
                        {i + 1}. {item.question}
                      </p>
                      <ul className="mt-1.5 space-y-0.5">
                        {item.options.map((option, j) => (
                          <li key={j} className={j === item.answer_index ? "text-teal-ink" : "text-slate"}>
                            {String.fromCharCode(65 + j)}. {option}
                            {j === item.answer_index ? " ✓" : ""}
                          </li>
                        ))}
                      </ul>
                    </li>
                  ))}
                </ol>
              </div>
            ) : null}
            {pack.flashcards.length > 0 ? (
              <div>
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <SectionLabel>Flashcards</SectionLabel>
                  <Button
                    variant="soft"
                    size="sm"
                    disabled={saveState.status === "saving"}
                    onClick={() => {
                      setSaveState({ status: "saving" });
                      void saveStudyPackAction({ cards: pack.flashcards }).then((result) => {
                        if (result.saved) setSaveState({ status: "done", message: `Saved ${result.saved} card${result.saved === 1 ? "" : "s"} to RECALL. They are due now and join your FSRS schedule.` });
                        else setSaveState({ status: "error", message: result.error ?? "Could not save the cards." });
                      });
                    }}
                  >
                    {saveState.status === "saving" ? "Saving…" : "Save to RECALL"}
                  </Button>
                </div>
                <ul className="mt-2 grid gap-2 sm:grid-cols-2">
                  {pack.flashcards.map((card, i) => (
                    <li key={i} className="rounded-2xl border border-line p-3 text-sm">
                      <p className="font-medium text-ink">{card.front}</p>
                      <p className="mt-1 text-slate">{card.back}</p>
                    </li>
                  ))}
                </ul>
                {saveState.status === "done" ? (
                  <p role="status" className="mt-2 text-sm text-teal-ink">
                    {saveState.message}{" "}
                    <a href="/recall" className="font-medium underline underline-offset-2">
                      Open RECALL
                    </a>
                  </p>
                ) : null}
                {saveState.status === "error" ? (
                  <p role="alert" className="mt-2 text-sm text-[#8a5a3c]">
                    {saveState.message}
                  </p>
                ) : null}
              </div>
            ) : null}

            <div className="border-t border-line pt-4">
              <SectionLabel>Practice test (TEST)</SectionLabel>
              <p className="mt-1 text-xs leading-relaxed text-slate">
                Ask Token Factory for multiple-choice questions about this material, then open them as a normal practice attempt. Grading
                stays on the server (the existing quiz grading), so the model never decides your score.
              </p>
              <div className="mt-3 flex flex-wrap items-end gap-3">
                <div>
                  <Label htmlFor="scanner-test-difficulty">Difficulty</Label>
                  <Select
                    id="scanner-test-difficulty"
                    value={String(testDifficulty)}
                    onChange={(event) => setTestDifficulty(Number(event.target.value))}
                  >
                    <option value="1">1 — recall</option>
                    <option value="2">2 — easy</option>
                    <option value="3">3 — medium</option>
                    <option value="4">4 — hard</option>
                    <option value="5">5 — multi-step</option>
                  </Select>
                </div>
                <div>
                  <Label htmlFor="scanner-test-count">Questions</Label>
                  <Select id="scanner-test-count" value={String(testCount)} onChange={(event) => setTestCount(Number(event.target.value))}>
                    <option value="3">3</option>
                    <option value="5">5</option>
                    <option value="10">10</option>
                  </Select>
                </div>
                <Button
                  onClick={askTestEstimate}
                  disabled={testState.status === "generating" || testState.status === "saving" || testEst.loading}
                >
                  {testState.status === "generating"
                    ? "Generating…"
                    : testState.status === "saving"
                      ? "Saving…"
                      : testEst.loading
                        ? "Estimating…"
                        : "Generate practice test"}
                </Button>
              </div>
              {testPending ? (
                <div className="mt-3">
                  <EstimateCard
                    estimate={testEst.estimate}
                    error={testEst.error}
                    busy={testState.status === "generating" || testState.status === "saving"}
                    onConfirm={() => {
                      testEst.clear();
                      setTestPending(false);
                      void generateTest(true);
                    }}
                    onCancel={() => {
                      testEst.clear();
                      setTestPending(false);
                    }}
                  />
                </div>
              ) : null}
              {testState.status === "error" ? (
                <p role="alert" className="mt-2 text-sm text-[#8a5a3c]">
                  {testState.message}
                </p>
              ) : null}
            </div>

            <div className="flex flex-wrap items-end gap-3 border-t border-line pt-4">
              <div>
                <Label htmlFor="scanner-target">Translate the summary to</Label>
                <Select id="scanner-target" value={targetLanguage} onChange={(event) => setTargetLanguage(event.target.value)}>
                  {SARVAM_LANGUAGES.map((language) => (
                    <option key={language.code} value={language.code}>
                      {language.label}
                    </option>
                  ))}
                </Select>
              </div>
              <Button variant="secondary" onClick={() => void translateSummary()} disabled={translating}>
                {translating ? "Translating…" : "Translate summary"}
              </Button>
              <Button variant="soft" onClick={() => void speakSummary()} disabled={speaking}>
                {speaking ? "Preparing voice…" : "Listen to summary"}
              </Button>
            </div>
            {translated ? (
              <div className="grid gap-4 sm:grid-cols-2">
                <div>
                  <SectionLabel>Original (English)</SectionLabel>
                  <p className="mt-1 rounded-2xl bg-ivory/60 p-3 text-sm leading-relaxed text-ink">{pack.summary}</p>
                </div>
                <div>
                  <SectionLabel>Translation ({targetLanguage})</SectionLabel>
                  <p className="mt-1 rounded-2xl bg-teal-soft/60 p-3 text-sm leading-relaxed text-ink">{translated}</p>
                </div>
              </div>
            ) : null}
            {audio ? <AudioPlayer base64={audio.base64} mimeType={audio.mimeType} filename="summary.wav" label="Spoken summary" /> : null}
          </div>
        </Card>
      ) : null}

      {index.length > 0 ? (
        <Card>
          <CardTitle>4 · Ask the material</CardTitle>
          <CardHint className="mt-1">
            {index.length} chunk(s) indexed in browser memory only (temporary — cleared on reload). The question is embedded, the closest
            passages are retrieved, and only those passages go to Token Factory.
          </CardHint>
          <div className="mt-4 flex flex-wrap items-end gap-3">
            <div className="min-w-[240px] flex-1">
              <Label htmlFor="scanner-query">Your question</Label>
              <Textarea id="scanner-query" rows={2} value={query} onChange={(event) => setQuery(event.target.value)} />
            </div>
            <Button onClick={() => void searchPassages()} disabled={searching}>
              {searching ? "Searching…" : "Search passages"}
            </Button>
            <Button variant="secondary" onClick={() => void answerWithSources()} disabled={searching || hits.length === 0}>
              Answer with sources
            </Button>
          </div>

          {hits.length > 0 ? (
            <ol className="mt-4 space-y-2">
              {hits.map((hit) => (
                <li key={hit.id} className="rounded-2xl border border-line bg-ivory/60 p-3">
                  <div className="flex items-center justify-between gap-3 text-xs text-slate">
                    <span>
                      [{hit.id}]{hit.page ? ` · page ${hit.page}` : ""}
                    </span>
                    <span>similarity {hit.score.toFixed(3)}</span>
                  </div>
                  <p className="mt-1 text-sm leading-relaxed text-ink">{hit.text}</p>
                </li>
              ))}
            </ol>
          ) : null}

          {answer ? (
            <div className="mt-4 rounded-2xl bg-teal-soft/60 p-4">
              <div className="flex items-center justify-between gap-3">
                <SectionLabel>Grounded answer</SectionLabel>
                <CopyButton value={answer} label="Copy answer" />
              </div>
              <p className="mt-2 whitespace-pre-wrap text-sm leading-relaxed text-ink">{answer}</p>
              <p className="mt-2 text-xs text-slate">
                Citations in square brackets refer to the passages above. If the material does not cover the question, the answer says
                so.
              </p>
            </div>
          ) : null}
        </Card>
      ) : null}

      {error ? <ErrorNotice error={error} onConfirm={() => void scan(true)} /> : null}
      {error ? <p className="text-xs text-slate">{friendlyError(error)}</p> : null}
    </div>
  );
}
