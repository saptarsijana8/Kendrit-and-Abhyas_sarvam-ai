"use client";

import { useRouter } from "next/navigation";
import { useMemo, useState } from "react";
import { submitAttemptAction } from "@/app/(app)/practice/actions";
import { Button } from "@/components/ui/button";
import { cn } from "@/lib/utils/cn";

export interface RunnerQuestion {
  id: string;
  prompt: string;
  options: string[];
  difficulty: number;
}

export interface RunnerStrings {
  question: string;
  of: string;
  submit: string;
  confidence: string;
  next: string;
  back: string;
  generic: string;
}

interface Answer {
  index: number | null;
  confidence: number | null;
}

/** One question at a time, clear progress, no countdown and no pressure. */
export function PracticeRunner({
  attemptId,
  questions,
  strings,
}: {
  attemptId: string;
  questions: RunnerQuestion[];
  strings: RunnerStrings;
}) {
  const router = useRouter();
  const [index, setIndex] = useState(0);
  const [answers, setAnswers] = useState<Record<string, Answer>>({});
  const [submitting, setSubmitting] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const question = questions[index];
  const answeredCount = useMemo(
    () => questions.filter((q) => answers[q.id]?.index !== undefined && answers[q.id]?.index !== null).length,
    [questions, answers],
  );

  if (!question) return null;

  const current = answers[question.id] ?? { index: null, confidence: null };
  const isLast = index === questions.length - 1;

  function choose(optionIndex: number) {
    if (!question) return;
    setAnswers((prev) => ({
      ...prev,
      [question.id]: { index: optionIndex, confidence: prev[question.id]?.confidence ?? null },
    }));
  }

  function setConfidence(value: number) {
    if (!question) return;
    setAnswers((prev) => ({
      ...prev,
      [question.id]: { index: prev[question.id]?.index ?? null, confidence: value },
    }));
  }

  async function submit() {
    if (submitting) return;
    setSubmitting(true);
    setError(null);
    try {
      const responses = questions
        .map((q) => ({ q, a: answers[q.id] }))
        .filter((entry) => entry.a?.index !== null && entry.a?.index !== undefined)
        .map((entry) => ({
          questionId: entry.q.id,
          answerIndex: entry.a!.index as number,
          confidence: entry.a?.confidence ?? null,
          hintsUsed: 0,
        }));

      if (responses.length === 0) {
        setError("Answer at least one question first.");
        return;
      }

      const result = await submitAttemptAction({ attemptId, responses });
      if (!result.ok) {
        setError(result.error ?? strings.generic);
        return;
      }
      router.refresh();
    } catch {
      setError(strings.generic);
    } finally {
      setSubmitting(false);
    }
  }

  return (
    <div>
      <div className="mb-4 flex items-center justify-between gap-3">
        <p className="text-sm text-slate">
          {strings.question} {index + 1} {strings.of} {questions.length}
        </p>
        <div className="flex gap-1" aria-hidden="true">
          {questions.map((q, i) => (
            <span
              key={q.id}
              className={cn(
                "h-1.5 w-6 rounded-full",
                i === index ? "bg-teal" : answers[q.id]?.index != null ? "bg-teal/40" : "bg-line",
              )}
            />
          ))}
        </div>
      </div>

      <fieldset className="rounded-4xl border border-line bg-surface p-6 sm:p-8">
        <legend className="sr-only">
          {strings.question} {index + 1}
        </legend>
        <p className="text-lg font-medium leading-snug text-ink sm:text-xl">{question.prompt}</p>

        <div className="mt-6 space-y-2.5">
          {question.options.map((option, optionIndex) => {
            const selected = current.index === optionIndex;
            return (
              <label key={optionIndex} className="block cursor-pointer">
                <input
                  type="radio"
                  name={`question-${question.id}`}
                  value={optionIndex}
                  checked={selected}
                  onChange={() => choose(optionIndex)}
                  className="peer sr-only"
                />
                <span
                  className={cn(
                    "flex items-center gap-3 rounded-2xl border px-4 py-3 text-sm transition-colors peer-focus-visible:outline peer-focus-visible:outline-2 peer-focus-visible:outline-offset-2 peer-focus-visible:outline-teal",
                    selected ? "border-teal bg-teal-soft text-ink" : "border-line bg-surface text-ink hover:border-teal/40",
                  )}
                >
                  <span
                    className={cn(
                      "grid h-6 w-6 shrink-0 place-items-center rounded-full border text-xs",
                      selected ? "border-teal bg-teal text-white" : "border-line text-slate",
                    )}
                    aria-hidden="true"
                  >
                    {String.fromCharCode(65 + optionIndex)}
                  </span>
                  {option}
                </span>
              </label>
            );
          })}
        </div>

        <div className="mt-6 flex flex-wrap items-center gap-2">
          <span className="text-xs text-slate">{strings.confidence}</span>
          {[1, 2, 3, 4, 5].map((value) => (
            <button
              key={value}
              type="button"
              aria-pressed={current.confidence === value}
              onClick={() => setConfidence(value)}
              className={cn(
                "h-8 w-8 rounded-full border text-xs font-medium transition-colors",
                current.confidence === value
                  ? "border-teal bg-teal text-white"
                  : "border-line bg-surface text-slate hover:border-teal/40",
              )}
            >
              {value}
            </button>
          ))}
        </div>
      </fieldset>

      {error ? (
        <p role="alert" className="mt-4 rounded-2xl bg-apricot-soft px-4 py-3 text-sm text-[#8a5a3c]">
          {error}
        </p>
      ) : null}

      <div className="mt-5 flex flex-wrap items-center justify-between gap-3">
        <Button variant="secondary" onClick={() => setIndex((i) => Math.max(0, i - 1))} disabled={index === 0}>
          {strings.back}
        </Button>

        {isLast ? (
          <Button onClick={() => void submit()} disabled={submitting}>
            {submitting ? "Checking…" : `${strings.submit} (${answeredCount}/${questions.length})`}
          </Button>
        ) : (
          <Button onClick={() => setIndex((i) => Math.min(questions.length - 1, i + 1))}>{strings.next}</Button>
        )}
      </div>
    </div>
  );
}
