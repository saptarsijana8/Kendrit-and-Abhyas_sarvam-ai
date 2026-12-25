"use client";

import { useMemo, useState } from "react";
import { Button } from "@/components/ui/button";
import { Card, CardHint, CardTitle } from "@/components/ui/card";
import { CopyButton } from "@/components/ui/copy-button";
import { Label, Select, Textarea } from "@/components/ui/field";
import { EstimateCard } from "@/components/playground/estimate-card";
import { ErrorNotice, ModeBadge, SectionLabel } from "@/components/playground/result-panel";
import { useEstimate } from "@/components/playground/use-estimate";
import { DemoModeToggle, useSarvamStatus } from "@/components/playground/use-sarvam-status";
import { friendlyError } from "@/components/playground/use-playground-call";
import { chunkText, cosineSimilarity, findSimilarPairs, rankChunks, type IndexedChunk } from "@/lib/sarvam/rag";

type Task = "document" | "search_query" | "sentence_similarity" | "question_answering" | "clustering" | "classification";

interface EmbedApiResponse {
  mode: "real" | "demo";
  vectors?: number[][];
  dimensions?: number;
  latencyMs?: number;
  estimatedCostInr?: number;
  notice?: string;
  error?: string;
  message?: string;
}

const TABS = [
  { id: "embed", label: "Generate embeddings" },
  { id: "similarity", label: "Compare two texts" },
  { id: "search", label: "Search passages" },
  { id: "duplicates", label: "Find duplicates" },
] as const;

type TabId = (typeof TABS)[number]["id"];

export function EmbeddingsLab() {
  const status = useSarvamStatus();
  const [demoChoice, setDemoChoice] = useState<boolean | null>(null);
  const demo = demoChoice ?? status?.configured === false;
  const [tab, setTab] = useState<TabId>("embed");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<{ code: string; message: string } | null>(null);
  const [mode, setMode] = useState<"real" | "demo" | null>(null);
  const [latency, setLatency] = useState<number | null>(null);
  const [cost, setCost] = useState<number | null>(null);

  // Tab: embed
  const [batch, setBatch] = useState("Photosynthesis happens in the chloroplast.\nChlorophyll absorbs sunlight.\nWater travels up through the roots.");
  const [task, setTask] = useState<Task>("document");
  const [embedResult, setEmbedResult] = useState<{ vectors: number[][]; dimensions: number; texts: string[] } | null>(null);

  // Tab: similarity
  const [textA, setTextA] = useState("Photosynthesis makes food for the plant.");
  const [textB, setTextB] = useState("Plants prepare their own food using sunlight.");
  const [similarity, setSimilarity] = useState<number | null>(null);

  // Tab: search
  const [passagesText, setPassagesText] = useState(
    "Photosynthesis is the process by which green plants make their own food using sunlight, water and carbon dioxide.\nChlorophyll is the green pigment that absorbs light energy.\nRespiration releases energy from glucose inside every living cell.\nThe stomata are tiny pores on a leaf that let gases in and out.",
  );
  const [index, setIndex] = useState<IndexedChunk[]>([]);
  const [query, setQuery] = useState("how do plants make food");
  const [hits, setHits] = useState<Array<{ id: string; text: string; page: number | null; score: number }>>([]);

  // Tab: duplicates
  const [duplicateText, setDuplicateText] = useState(
    "What is photosynthesis?\nExplain the process of photosynthesis.\nWhat is the capital of India?",
  );
  const [pairs, setPairs] = useState<Array<{ score: number; textA: string; textB: string }>>([]);

  type ActionKey = "embed" | "similarity" | "index" | "search" | "duplicates";
  const est = useEstimate();
  const [pendingAction, setPendingAction] = useState<ActionKey | null>(null);

  /** Texts each action would send — used for the estimate only. */
  function textsFor(action: ActionKey): string[] {
    if (action === "embed") return batch.split("\n").map((line) => line.trim()).filter(Boolean);
    if (action === "similarity") return [textA, textB];
    if (action === "index") return chunkText(passagesText, { maxChars: 400, overlapChars: 60 }).map((chunk) => chunk.text);
    if (action === "search") return [query];
    return duplicateText.split("\n").map((line) => line.trim()).filter(Boolean);
  }

  /** Ask the server for the estimate; the paid call runs only after Confirm. */
  function askEstimate(action: ActionKey) {
    const texts = textsFor(action);
    if (texts.length === 0) return;
    if (demo) {
      void runAction(action, false);
      return;
    }
    setPendingAction(action);
    void est.request({ operation: "embeddings", texts });
  }

  async function runAction(action: ActionKey, confirmed: boolean) {
    if (action === "embed") await runEmbed(confirmed);
    else if (action === "similarity") await runSimilarity(confirmed);
    else if (action === "index") await indexPassages(confirmed);
    else if (action === "search") await searchPassages(confirmed);
    else await runDuplicates(confirmed);
  }

  function clearResults() {
    est.clear();
    setPendingAction(null);
    setEmbedResult(null);
    setSimilarity(null);
    setIndex([]);
    setHits([]);
    setPairs([]);
    setError(null);
    setMode(null);
    setLatency(null);
    setCost(null);
  }

  const copyValue = useMemo(() => {
    if (tab === "embed") return embedResult ? JSON.stringify(embedResult) : null;
    if (tab === "similarity") return similarity === null ? null : JSON.stringify({ similarity });
    if (tab === "search") return hits.length > 0 ? JSON.stringify(hits, null, 2) : null;
    return pairs.length > 0 ? JSON.stringify(pairs, null, 2) : null;
  }, [tab, embedResult, similarity, hits, pairs]);

  async function embed(texts: string[], embedTask: Task, confirmed = false) {
    setBusy(true);
    setError(null);
    setLatency(null);
    setCost(null);
    try {
      const response = await fetch("/api/sarvam/embeddings", {
        method: "POST",
        headers: { "content-type": "application/json" },
        body: JSON.stringify({ texts, task: embedTask, demo, confirmed }),
      });
      const data = (await response.json().catch(() => null)) as EmbedApiResponse | null;
      if (!response.ok || !data?.vectors) {
        setError({ code: data?.error ?? `HTTP_${response.status}`, message: data?.message ?? "Embedding request failed." });
        return null;
      }
      setMode(data.mode ?? null);
      setLatency(data.latencyMs ?? null);
      setCost(data.estimatedCostInr ?? null);
      return data.vectors;
    } catch {
      setError({ code: "NETWORK", message: "Could not reach the playground route." });
      return null;
    } finally {
      setBusy(false);
    }
  }

  async function runEmbed(confirmed = false) {
    const texts = batch
      .split("\n")
      .map((line) => line.trim())
      .filter(Boolean);
    if (texts.length === 0) return;
    const vectors = await embed(texts, task, confirmed);
    if (vectors) setEmbedResult({ vectors, dimensions: vectors[0]?.length ?? 0, texts });
  }

  async function runSimilarity(confirmed = false) {
    const vectors = await embed([textA, textB], "sentence_similarity", confirmed);
    if (!vectors) return;
    const first = vectors[0];
    const second = vectors[1];
    if (first && second) setSimilarity(cosineSimilarity(first, second));
  }

  async function indexPassages(confirmed = false) {
    const chunks = chunkText(passagesText, { maxChars: 400, overlapChars: 60 });
    if (chunks.length === 0) return;
    const vectors = await embed(chunks.map((chunk) => chunk.text), "document", confirmed);
    if (!vectors) return;
    setIndex(chunks.map((chunk, i) => ({ ...chunk, vector: vectors[i] ?? [] })));
    setHits([]);
  }

  async function searchPassages(confirmed = false) {
    if (index.length === 0 || query.trim().length === 0) return;
    const vectors = await embed([query], "search_query", confirmed);
    if (!vectors) return;
    const queryVector = vectors[0];
    if (!queryVector) return;
    setHits(rankChunks(queryVector, index, 4).map((hit) => ({ id: hit.id, text: hit.text, page: hit.page, score: hit.score })));
  }

  async function runDuplicates(confirmed = false) {
    const lines = duplicateText
      .split("\n")
      .map((line) => line.trim())
      .filter(Boolean);
    if (lines.length < 2) return;
    const vectors = await embed(lines, "sentence_similarity", confirmed);
    if (!vectors) return;
    setPairs(findSimilarPairs(vectors, lines, 0.85).map((pair) => ({ score: pair.score, textA: pair.textA, textB: pair.textB })));
  }

  const preview = useMemo(() => {
    if (!embedResult || embedResult.vectors.length === 0) return null;
    return embedResult.vectors[0]?.slice(0, 8) ?? null;
  }, [embedResult]);

  return (
    <div className="space-y-6">
      <Card>
        <div className="flex flex-wrap items-start justify-between gap-4">
          <div>
            <CardTitle>EmbeddingGemma 2</CardTitle>
            <CardHint className="mt-1">
              POST /v2/embeddings returns a 768-dimension unit vector per text. The task prefix (for example
              <code className="mx-1 rounded bg-ivory px-1.5 py-0.5 text-[11px]">task: search result | query:</code>) is added by the server,
              because the API does not add it.
            </CardHint>
          </div>
          <DemoModeToggle demo={demo} onChange={setDemoChoice} />
        </div>

        <div className="mt-5 flex flex-wrap gap-1.5" role="tablist" aria-label="Embeddings tools">
          {TABS.map((option) => (
            <button
              key={option.id}
              type="button"
              role="tab"
              aria-selected={tab === option.id}
              onClick={() => setTab(option.id)}
              className={`rounded-full px-3.5 py-1.5 text-xs font-medium transition-colors ${
                tab === option.id ? "bg-teal-soft text-teal-ink" : "text-slate hover:bg-ivory hover:text-ink"
              }`}
            >
              {option.label}
            </button>
          ))}
        </div>

        <div className="mt-5 space-y-4">
          {tab === "embed" ? (
            <>
              <div>
                <Label htmlFor="emb-batch">Texts — one per line (up to 64)</Label>
                <Textarea id="emb-batch" rows={4} value={batch} onChange={(event) => setBatch(event.target.value)} />
              </div>
              <div>
                <Label htmlFor="emb-task">Task prefix</Label>
                <Select id="emb-task" value={task} onChange={(event) => setTask(event.target.value as Task)}>
                  <option value="document">Document / passage (title: none | text:)</option>
                  <option value="search_query">Search query (task: search result | query:)</option>
                  <option value="sentence_similarity">Sentence similarity</option>
                  <option value="clustering">Clustering</option>
                  <option value="classification">Classification</option>
                  <option value="question_answering">Question answering</option>
                </Select>
              </div>
              <Button onClick={() => askEstimate("embed")} disabled={busy || est.loading}>
                {busy ? "Embedding…" : "Generate embeddings"}
              </Button>
            </>
          ) : null}

          {tab === "similarity" ? (
            <>
              <div className="grid gap-4 sm:grid-cols-2">
                <div>
                  <Label htmlFor="emb-a">Text A</Label>
                  <Textarea id="emb-a" rows={3} value={textA} onChange={(event) => setTextA(event.target.value)} />
                </div>
                <div>
                  <Label htmlFor="emb-b">Text B</Label>
                  <Textarea id="emb-b" rows={3} value={textB} onChange={(event) => setTextB(event.target.value)} />
                </div>
              </div>
              <Button onClick={() => askEstimate("similarity")} disabled={busy || est.loading}>
                {busy ? "Comparing…" : "Compare similarity"}
              </Button>
              {similarity !== null ? (
                <div className="rounded-2xl bg-teal-soft/60 p-4">
                  <SectionLabel>Cosine similarity</SectionLabel>
                  <p className="mt-1 text-2xl font-semibold text-teal-ink">{similarity.toFixed(3)}</p>
                  <p className="mt-1 text-xs text-slate">1.0 means identical meaning; values near 0 mean unrelated.</p>
                </div>
              ) : null}
            </>
          ) : null}

          {tab === "search" ? (
            <>
              <div>
                <Label htmlFor="emb-passages">Passages to index (one per line)</Label>
                <Textarea id="emb-passages" rows={5} value={passagesText} onChange={(event) => setPassagesText(event.target.value)} />
              </div>
              <Button variant="secondary" onClick={() => askEstimate("index")} disabled={busy || est.loading}>
                {busy ? "Indexing…" : index.length > 0 ? "Re-index passages" : "Index passages"}
              </Button>
              <p className="text-xs text-slate">
                {index.length > 0
                  ? `${index.length} chunk(s) indexed in browser memory — temporary, cleared on reload, never saved.`
                  : "Nothing indexed yet. Indexing embeds each chunk once, so searching does not pay for the documents again."}
              </p>
              <div>
                <Label htmlFor="emb-query">Search question</Label>
                <Textarea id="emb-query" rows={2} value={query} onChange={(event) => setQuery(event.target.value)} />
              </div>
              <Button onClick={() => askEstimate("search")} disabled={busy || est.loading || index.length === 0}>
                {busy ? "Searching…" : "Search passages"}
              </Button>
              {hits.length > 0 ? (
                <ol className="space-y-2">
                  {hits.map((hit) => (
                    <li key={hit.id} className="rounded-2xl border border-line bg-ivory/60 p-3">
                      <div className="flex items-center justify-between gap-3 text-xs text-slate">
                        <span>{hit.id}</span>
                        <span>similarity {hit.score.toFixed(3)}</span>
                      </div>
                      <p className="mt-1 text-sm leading-relaxed text-ink">{hit.text}</p>
                    </li>
                  ))}
                </ol>
              ) : null}
            </>
          ) : null}

          {tab === "duplicates" ? (
            <>
              <div>
                <Label htmlFor="emb-dupes">Questions or lines — one per line</Label>
                <Textarea id="emb-dupes" rows={4} value={duplicateText} onChange={(event) => setDuplicateText(event.target.value)} />
              </div>
              <Button onClick={() => askEstimate("duplicates")} disabled={busy || est.loading}>
                {busy ? "Checking…" : "Find near-duplicates"}
              </Button>
              {pairs.length > 0 ? (
                <ul className="space-y-2">
                  {pairs.map((pair, index2) => (
                    <li key={index2} className="rounded-2xl border border-line bg-ivory/60 p-3 text-sm">
                      <p className="text-xs text-slate">similarity {pair.score.toFixed(3)}</p>
                      <p className="mt-1 text-ink">“{pair.textA}”</p>
                      <p className="text-ink">“{pair.textB}”</p>
                    </li>
                  ))}
                </ul>
              ) : null}
            </>
          ) : null}
        </div>

        <div className="mt-4">
          <EstimateCard
            estimate={est.estimate}
            error={est.error}
            busy={busy}
            onConfirm={() => {
              const action = pendingAction;
              est.clear();
              setPendingAction(null);
              if (action) void runAction(action, true);
            }}
            onCancel={() => {
              est.clear();
              setPendingAction(null);
            }}
          />
        </div>

        <div className="mt-4 flex flex-wrap items-center gap-2">
          {copyValue ? <CopyButton value={copyValue} label="Copy result" /> : null}
          <Button variant="ghost" size="sm" onClick={clearResults} disabled={busy}>
            Clear results
          </Button>
        </div>

        <div className="mt-5 flex flex-wrap items-center gap-3 text-xs text-slate">
          <ModeBadge mode={mode} />
          {latency !== null ? <span>Processing time: {latency} ms</span> : null}
          {cost !== null ? <span>Estimated cost: ₹{cost.toFixed(4)}</span> : null}
        </div>
      </Card>

      {error ? <ErrorNotice error={error} /> : null}
      {error ? <p className="text-xs text-slate">{friendlyError(error)}</p> : null}

      {tab === "embed" && embedResult ? (
        <Card>
          <CardTitle>Vectors</CardTitle>
          <dl className="mt-3 grid grid-cols-3 gap-3 text-sm">
            <div>
              <dt className="text-xs text-slate">Texts embedded</dt>
              <dd className="font-medium text-ink">{embedResult.vectors.length}</dd>
            </div>
            <div>
              <dt className="text-xs text-slate">Dimensions</dt>
              <dd className="font-medium text-ink">{embedResult.dimensions}</dd>
            </div>
            <div>
              <dt className="text-xs text-slate">First vector (first 8 values)</dt>
              <dd className="font-mono text-xs text-ink">[{preview?.map((value) => value.toFixed(4)).join(", ")}…]</dd>
            </div>
          </dl>
        </Card>
      ) : null}
    </div>
  );
}
