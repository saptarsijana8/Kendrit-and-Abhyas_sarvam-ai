"use client";

import { useState } from "react";
import { Button } from "@/components/ui/button";
import { Card, CardHint, CardTitle } from "@/components/ui/card";
import { CopyButton } from "@/components/ui/copy-button";
import { Input, Label, Select, Textarea } from "@/components/ui/field";
import { EstimateCard } from "@/components/playground/estimate-card";
import { ErrorNotice, ModeBadge, SectionLabel } from "@/components/playground/result-panel";
import { useEstimate } from "@/components/playground/use-estimate";
import { DemoModeToggle, useSarvamStatus } from "@/components/playground/use-sarvam-status";
import { friendlyError } from "@/components/playground/use-playground-call";

type QuestionType = "noul" | "choice" | "score";

interface BuiltQuestion {
  id: string;
  type: QuestionType;
  instructions: string;
  /** choice: id → description. score: level list. noul: [trueDesc, falseDesc]. */
  criteria: Record<string, string> | string[];
}

interface PrismAnswer {
  type: "noul" | "choice" | "score";
  noul?: number;
  choice?: string;
  score?: number;
  confidence?: number;
  legend?: Record<string, string>;
  probabilities?: Record<string, number>;
}

const MISTAKE_PRESET: { state: string; question: BuiltQuestion } = {
  state: "The student wrote: 2/3 + 1/4 = 3/7. They added the numerators and the denominators.",
  question: {
    id: "mistake_type",
    type: "choice",
    instructions: "Which kind of mistake is this?",
    criteria: {
      concept_gap: "The student does not understand the concept",
      calculation_slip: "The method was right but the arithmetic went wrong",
      misread: "The student misread the question",
      uncertain_guess: "A guess with no working",
    },
  },
};

export function PrismLab() {
  const status = useSarvamStatus();
  const [demoChoice, setDemoChoice] = useState<boolean | null>(null);
  const demo = demoChoice ?? status?.configured === false;
  const [state, setState] = useState(MISTAKE_PRESET.state);
  const [questions, setQuestions] = useState<BuiltQuestion[]>([MISTAKE_PRESET.question]);

  const [type, setType] = useState<QuestionType>("choice");
  const [instructions, setInstructions] = useState("Rate the difficulty of this question for a class 8 student.");
  const [options, setOptions] = useState("easy: Solvable in one step\nmedium: Needs two steps\nhard: Needs several steps");

  const [busy, setBusy] = useState(false);
  const [mode, setMode] = useState<"real" | "demo" | null>(null);
  const [answers, setAnswers] = useState<Record<string, PrismAnswer> | null>(null);
  const [latency, setLatency] = useState<number | null>(null);
  const [cost, setCost] = useState<number | null>(null);
  const [error, setError] = useState<{ code: string; message: string } | null>(null);
  const est = useEstimate();

  function addQuestion() {
    const lines = options
      .split("\n")
      .map((line) => line.trim())
      .filter(Boolean);
    let criteria: Record<string, string> | string[];
    if (type === "choice") {
      criteria = {};
      lines.forEach((line, index) => {
        const parts = line.split(":");
        const id = parts[0] ?? "";
        const rest = parts.slice(1);
        const key = (rest.length > 0 ? id : `option_${index + 1}`).trim();
        const description = (rest.length > 0 ? rest.join(":") : line).trim();
        (criteria as Record<string, string>)[key] = description;
      });
      if (Object.keys(criteria).length < 2) {
        setError({ code: "INVALID_INPUT", message: "A choice question needs at least two options (one per line)." });
        return;
      }
    } else if (type === "score") {
      if (lines.length < 2) {
        setError({ code: "INVALID_INPUT", message: "A score question needs 2 to 10 levels (one per line, lowest first)." });
        return;
      }
      criteria = lines;
    } else {
      criteria = lines.length >= 2 ? [lines[0] ?? "", lines[1] ?? ""] : [];
    }
    setError(null);
    setQuestions((previous) => [...previous, { id: `q${previous.length + 1}`, type, instructions, criteria }]);
  }

  function buildPayload(): Record<string, unknown> {
    const payload: Record<string, unknown> = {};
    for (const question of questions) {
      if (question.type === "noul") {
        payload[question.id] = {
          type: "noul",
          instructions: question.instructions,
          ...(Array.isArray(question.criteria) && question.criteria.length === 2
            ? { criteria: { true: question.criteria[0], false: question.criteria[1] } }
            : {}),
        };
      } else if (question.type === "choice") {
        payload[question.id] = { type: "choice", instructions: question.instructions, criteria: question.criteria };
      } else {
        payload[question.id] = { type: "score", instructions: question.instructions, criteria: question.criteria };
      }
    }
    return payload;
  }

  function askEstimate() {
    if (questions.length === 0 || state.trim().length === 0) return;
    if (demo) {
      void run(false);
      return;
    }
    void est.request({ operation: "prism", state, questions: buildPayload() });
  }

  async function run(confirmed = false) {
    if (questions.length === 0 || state.trim().length === 0) return;
    setBusy(true);
    setError(null);
    setAnswers(null);
    const payload = buildPayload();
    try {
      const response = await fetch("/api/sarvam/decisions", {
        method: "POST",
        headers: { "content-type": "application/json" },
        body: JSON.stringify({ state, questions: payload, demo, confirmed }),
      });
      const data = (await response.json().catch(() => null)) as
        | { mode?: "real" | "demo"; answers?: Record<string, PrismAnswer>; latencyMs?: number; estimatedCostInr?: number; error?: string; message?: string }
        | null;
      if (!response.ok || !data?.answers) {
        setError({ code: data?.error ?? `HTTP_${response.status}`, message: data?.message ?? "Decision request failed." });
        return;
      }
      setMode(data.mode ?? null);
      setAnswers(data.answers);
      setLatency(data.latencyMs ?? null);
      setCost(data.estimatedCostInr ?? null);
    } catch {
      setError({ code: "NETWORK", message: "Could not reach the playground route." });
    } finally {
      setBusy(false);
    }
  }

  return (
    <div className="space-y-6">
      <Card>
        <div className="flex flex-wrap items-start justify-between gap-4">
          <div>
            <CardTitle>Sarvam Prism — decisions</CardTitle>
            <CardHint className="mt-1">
              POST /v2/systemone answers typed questions about one input and returns a probability for every allowed option. It does not
              generate text. These probabilities are model estimates, not guaranteed truth, and Prism is not the quiz grading engine.
            </CardHint>
          </div>
          <DemoModeToggle demo={demo} onChange={setDemoChoice} />
        </div>

        <div className="mt-5">
          <Label htmlFor="prism-state">State (the text to decide on)</Label>
          <Textarea id="prism-state" rows={4} value={state} onChange={(event) => setState(event.target.value)} />
        </div>

        <div className="mt-5 space-y-3">
          <SectionLabel>Questions in this request</SectionLabel>
          {questions.length === 0 ? <p className="text-sm text-slate">No questions yet. Add one below.</p> : null}
          <ul className="space-y-2">
            {questions.map((question) => (
              <li key={question.id} className="rounded-2xl border border-line bg-ivory/60 p-3 text-sm">
                <div className="flex items-center justify-between gap-3">
                  <span className="font-medium text-ink">
                    {question.id} · {question.type}
                  </span>
                  <button
                    type="button"
                    className="text-xs text-slate hover:text-ink"
                    onClick={() => setQuestions((previous) => previous.filter((q) => q.id !== question.id))}
                  >
                    Remove
                  </button>
                </div>
                <p className="mt-1 text-xs text-slate">{question.instructions}</p>
                <p className="mt-1 break-words text-xs text-slate">
                  {Array.isArray(question.criteria)
                    ? question.criteria.join(" → ")
                    : Object.entries(question.criteria)
                        .map(([key, value]) => `${key}: ${value}`)
                        .join(" · ")}
                </p>
              </li>
            ))}
          </ul>
        </div>

        <div className="mt-5 space-y-4 rounded-2xl border border-line p-4">
          <SectionLabel>Add a question</SectionLabel>
          <div className="grid gap-4 sm:grid-cols-2">
            <div>
              <Label htmlFor="prism-type">Type</Label>
              <Select id="prism-type" value={type} onChange={(event) => setType(event.target.value as QuestionType)}>
                <option value="noul">noul — yes / no</option>
                <option value="choice">choice — pick one option</option>
                <option value="score">score — ordered scale</option>
              </Select>
            </div>
            <div>
              <Label htmlFor="prism-instructions">Instructions</Label>
              <Input id="prism-instructions" value={instructions} onChange={(event) => setInstructions(event.target.value)} />
            </div>
          </div>
          <div>
            <Label htmlFor="prism-options">
              {type === "choice" ? "Options — one per line as id: description" : type === "score" ? "Levels — one per line, lowest first" : "Criteria — line 1 means yes, line 2 means no (optional)"}
            </Label>
            <Textarea id="prism-options" rows={3} value={options} onChange={(event) => setOptions(event.target.value)} />
          </div>
          <Button variant="secondary" size="sm" onClick={addQuestion}>
            Add question
          </Button>
        </div>

        <div className="mt-5 flex flex-wrap items-center gap-2">
          <Button onClick={askEstimate} disabled={busy || est.loading || questions.length === 0 || state.trim().length === 0}>
            {busy ? "Deciding…" : est.loading ? "Estimating…" : "Run decision"}
          </Button>
          <Button
            variant="ghost"
            onClick={() => {
              est.clear();
              setState(MISTAKE_PRESET.state);
              setQuestions([MISTAKE_PRESET.question]);
              setAnswers(null);
            }}
            disabled={busy}
          >
            Load example
          </Button>
          <Button
            variant="ghost"
            onClick={() => {
              est.clear();
              setState("");
              setQuestions([]);
              setAnswers(null);
              setError(null);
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
              void run(true);
            }}
            onCancel={est.clear}
          />
        </div>
      </Card>

      {error ? <ErrorNotice error={error} onConfirm={() => void run(true)} /> : null}
      {error ? <p className="text-xs text-slate">{friendlyError(error)}</p> : null}

      {answers ? (
        <Card>
          <div className="flex flex-wrap items-center justify-between gap-3">
            <CardTitle>Answers</CardTitle>
            <div className="flex flex-wrap items-center gap-3 text-xs text-slate">
              <CopyButton value={JSON.stringify(answers, null, 2)} label="Copy answers" />
              <ModeBadge mode={mode} />
              {latency !== null ? <span>Processing time: {latency} ms</span> : null}
              {cost !== null ? <span>Estimated cost: ₹{cost.toFixed(4)}</span> : null}
            </div>
          </div>
          <div className="mt-4 space-y-4">
            {Object.entries(answers).map(([id, answer]) => (
              <div key={id} className="rounded-2xl bg-ivory/60 p-4">
                <p className="text-xs font-medium uppercase tracking-[0.14em] text-slate/70">{id}</p>
                {answer.type === "noul" && typeof answer.noul === "number" ? (
                  <div className="mt-2">
                    <p className="text-lg font-semibold text-ink">Yes: {(answer.noul * 100).toFixed(0)}%</p>
                    <p className="text-xs text-slate">Probability that the answer is yes.</p>
                  </div>
                ) : null}
                {answer.type === "choice" && answer.probabilities ? (
                  <div className="mt-2 space-y-2">
                    <p className="text-lg font-semibold text-ink">
                      {answer.choice}
                      {typeof answer.confidence === "number" ? (
                        <span className="ml-2 text-xs font-normal text-slate">confidence {(answer.confidence * 100).toFixed(0)}%</span>
                      ) : null}
                    </p>
                    <ProbabilityBars probabilities={answer.probabilities} />
                  </div>
                ) : null}
                {answer.type === "score" && answer.probabilities ? (
                  <div className="mt-2 space-y-2">
                    <p className="text-lg font-semibold text-ink">
                      Expected level: {typeof answer.score === "number" ? answer.score.toFixed(2) : "—"}
                      {typeof answer.confidence === "number" ? (
                        <span className="ml-2 text-xs font-normal text-slate">confidence {(answer.confidence * 100).toFixed(0)}%</span>
                      ) : null}
                    </p>
                    <ProbabilityBars probabilities={answer.probabilities} legend={answer.legend} />
                  </div>
                ) : null}
              </div>
            ))}
          </div>
          <p className="mt-3 text-xs text-slate">Probabilities are the model&apos;s estimate for this input. Do not treat them as a grade.</p>
        </Card>
      ) : null}
    </div>
  );
}

function ProbabilityBars({ probabilities, legend }: { probabilities: Record<string, number>; legend?: Record<string, string> }) {
  return (
    <ul className="space-y-1.5">
      {Object.entries(probabilities).map(([key, value]) => (
        <li key={key} className="text-xs">
          <div className="flex items-center justify-between gap-3">
            <span className="text-ink">{legend?.[key] ?? key}</span>
            <span className="text-slate">{(value * 100).toFixed(1)}%</span>
          </div>
          <div className="mt-0.5 h-1.5 w-full overflow-hidden rounded-full bg-line">
            <div className="h-full rounded-full bg-teal" style={{ width: `${Math.min(100, Math.max(0, value * 100))}%` }} />
          </div>
        </li>
      ))}
    </ul>
  );
}
