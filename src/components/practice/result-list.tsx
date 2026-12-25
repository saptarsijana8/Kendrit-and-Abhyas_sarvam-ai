"use client";

import { useRouter } from "next/navigation";
import { useState } from "react";
import { classifyMistakeAction, createCardFromMistakeAction } from "@/app/(app)/practice/actions";
import { Button } from "@/components/ui/button";
import { Badge } from "@/components/ui/misc";
import { MISTAKE_CATEGORY_LABELS } from "@/lib/learning/mistakes";
import { MISTAKE_CATEGORIES, type MistakeCategory } from "@/lib/types";
import { cn } from "@/lib/utils/cn";

export interface ResultItem {
  responseId: string;
  prompt: string;
  options: string[];
  selectedIndex: number | null;
  correctIndex: number;
  isCorrect: boolean;
  explanation: string | null;
  mistakeCategory: string | null;
}

export interface ResultStrings {
  correct: string;
  incorrect: string;
  explanation: string;
  savedCard: string;
  generic: string;
}

function OptionRow({ text, selected, correct }: { text: string; selected: boolean; correct: boolean }) {
  return (
    <li
      className={cn(
        "flex items-start gap-2 rounded-xl px-3 py-2 text-sm",
        correct ? "bg-success text-teal-ink" : selected ? "bg-apricot-soft text-[#8a5a3c]" : "text-slate",
      )}
    >
      <span aria-hidden="true" className="mt-0.5 text-xs">
        {correct ? "✓" : selected ? "•" : "○"}
      </span>
      <span className={cn(correct && "font-medium")}>{text}</span>
      {selected ? <span className="ml-auto text-xs">your answer</span> : null}
    </li>
  );
}

export function ResultList({ items, strings }: { items: ResultItem[]; strings: ResultStrings }) {
  const router = useRouter();
  const [busyId, setBusyId] = useState<string | null>(null);
  const [savedIds, setSavedIds] = useState<Record<string, boolean>>({});
  const [categories, setCategories] = useState<Record<string, string>>(
    Object.fromEntries(items.map((item) => [item.responseId, item.mistakeCategory ?? "concept_gap"])),
  );
  const [error, setError] = useState<string | null>(null);

  async function reclassify(responseId: string, category: string) {
    setCategories((prev) => ({ ...prev, [responseId]: category }));
    const result = await classifyMistakeAction({ responseId, category });
    if (!result.ok) setError(result.error ?? strings.generic);
  }

  async function saveCard(responseId: string) {
    setBusyId(responseId);
    setError(null);
    try {
      const result = await createCardFromMistakeAction({ responseId });
      if (!result.ok) {
        setError(result.error ?? strings.generic);
        return;
      }
      setSavedIds((prev) => ({ ...prev, [responseId]: true }));
      router.refresh();
    } catch {
      setError(strings.generic);
    } finally {
      setBusyId(null);
    }
  }

  return (
    <div className="space-y-4">
      {error ? (
        <p role="alert" className="rounded-2xl bg-apricot-soft px-4 py-3 text-sm text-[#8a5a3c]">
          {error}
        </p>
      ) : null}

      {items.map((item, index) => (
        <article key={item.responseId} className="rounded-3xl border border-line bg-surface p-5 sm:p-6">
          <div className="flex items-start justify-between gap-3">
            <p className="text-base font-medium leading-snug text-ink">
              {index + 1}. {item.prompt}
            </p>
            <Badge tone={item.isCorrect ? "success" : "apricot"} className="shrink-0">
              {item.isCorrect ? strings.correct : strings.incorrect}
            </Badge>
          </div>

          <ul className="mt-4 space-y-1.5">
            {item.options.map((option, optionIndex) => (
              <OptionRow
                key={optionIndex}
                text={option}
                selected={item.selectedIndex === optionIndex}
                correct={item.correctIndex === optionIndex}
              />
            ))}
          </ul>

          {item.explanation ? (
            <div className="mt-4 rounded-2xl bg-ivory px-4 py-3">
              <p className="text-xs font-medium uppercase tracking-[0.14em] text-slate/70">{strings.explanation}</p>
              <p className="mt-1 text-sm leading-relaxed text-ink">{item.explanation}</p>
            </div>
          ) : null}

          {!item.isCorrect ? (
            <div className="mt-4 flex flex-wrap items-center gap-3">
              <label className="text-xs text-slate" htmlFor={`mistake-${item.responseId}`}>
                What tripped you up?
              </label>
              <select
                id={`mistake-${item.responseId}`}
                value={categories[item.responseId] ?? "concept_gap"}
                onChange={(event) => void reclassify(item.responseId, event.target.value)}
                className="rounded-xl border border-line bg-surface px-3 py-1.5 text-sm text-ink focus:border-teal focus:outline-none"
              >
                {MISTAKE_CATEGORIES.map((category: MistakeCategory) => (
                  <option key={category} value={category}>
                    {MISTAKE_CATEGORY_LABELS[category]}
                  </option>
                ))}
              </select>

              {savedIds[item.responseId] ? (
                <span className="text-xs text-teal-ink">{strings.savedCard}</span>
              ) : (
                <Button
                  variant="secondary"
                  size="sm"
                  disabled={busyId === item.responseId}
                  onClick={() => void saveCard(item.responseId)}
                >
                  Save as revision card
                </Button>
              )}
            </div>
          ) : null}
        </article>
      ))}
    </div>
  );
}
