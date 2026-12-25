"use client";

import { useRouter } from "next/navigation";
import { useState } from "react";
import { reviewCardAction } from "@/app/(app)/recall/actions";
import { ListenButton } from "@/components/audio/audio-player";
import { Button } from "@/components/ui/button";

export interface ReviewCard {
  id: string;
  front: string;
  back: string;
}

export interface ReviewStrings {
  show: string;
  again: string;
  hard: string;
  good: string;
  easy: string;
  done: string;
  nextDue: string;
  generic: string;
  conflict: string;
}

const RATINGS: Array<{ value: 1 | 2 | 3 | 4; key: "again" | "hard" | "good" | "easy"; tone: string }> = [
  { value: 1, key: "again", tone: "border-apricot bg-apricot-soft text-[#8a5a3c]" },
  { value: 2, key: "hard", tone: "border-line bg-surface text-slate" },
  { value: 3, key: "good", tone: "border-teal/30 bg-teal-soft text-teal-ink" },
  { value: 4, key: "easy", tone: "border-teal bg-teal text-white" },
];

/**
 * One card at a time: reveal, then four simple ratings.
 * "Listen" reads the card aloud with Bulbul (optional; the audio is cached
 * server-side by text + voice, so listening twice is not paid for twice).
 */
export function ReviewSession({
  cards,
  strings,
  speechLanguage = "en-IN",
  voiceEnabled = true,
}: {
  cards: ReviewCard[];
  strings: ReviewStrings;
  speechLanguage?: string;
  voiceEnabled?: boolean;
}) {
  const router = useRouter();
  const [index, setIndex] = useState(0);
  const [revealed, setRevealed] = useState(false);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [finished, setFinished] = useState(cards.length === 0);
  const [nextReview, setNextReview] = useState<string | null>(null);

  const card = cards[index];

  async function rate(rating: 1 | 2 | 3 | 4) {
    if (!card || busy) return;
    setBusy(true);
    setError(null);
    try {
      const result = await reviewCardAction({ cardId: card.id, rating });
      if (!result.ok) {
        if (result.conflict) {
          // The card was reviewed somewhere else in the meantime. Nothing was
          // saved; reload the due list from the server so the next rating is
          // calculated from the current FSRS state.
          setError(result.error ?? strings.conflict);
          setRevealed(false);
          setIndex(0);
          router.refresh();
          return;
        }
        setError(result.error ?? strings.generic);
        return;
      }
      setNextReview(result.nextReview ?? null);
      setRevealed(false);
      if (index + 1 >= cards.length) {
        setFinished(true);
      } else {
        setIndex(index + 1);
      }
    } catch {
      setError(strings.generic);
    } finally {
      setBusy(false);
    }
  }

  if (finished) {
    return (
      <div role="status" className="rounded-3xl border border-line bg-surface p-8 text-center">
        <p className="text-lg font-medium text-ink">{strings.done}</p>
        {nextReview ? (
          <p className="mt-1 text-sm text-slate">
            {strings.nextDue}: {nextReview}
          </p>
        ) : null}
      </div>
    );
  }

  if (!card) return null;

  return (
    <div>
      <div className="rounded-4xl border border-line bg-surface p-7 sm:p-9">
        <p className="text-xs font-medium uppercase tracking-[0.16em] text-slate">
          Card {index + 1} of {cards.length}
        </p>
        <p className="mt-5 text-xl font-medium leading-snug text-ink sm:text-2xl">{card.front}</p>

        {voiceEnabled ? (
          <div className="mt-3">
            <ListenButton
              text={revealed ? `${card.front}. ${card.back}` : card.front}
              languageCode={speechLanguage}
              label="Listen to this card"
            />
          </div>
        ) : null}

        {revealed ? (
          <div className="mt-6 animate-rise rounded-3xl bg-ivory p-5 text-base leading-relaxed text-ink">
            {card.back}
          </div>
        ) : null}
      </div>

      {error ? (
        <p role="alert" className="mt-4 rounded-2xl bg-apricot-soft px-4 py-3 text-sm text-[#8a5a3c]">
          {error}
        </p>
      ) : null}

      <div className="mt-5">
        {revealed ? (
          <div className="flex flex-wrap gap-2" role="group" aria-label="How well did you recall it?">
            {RATINGS.map((rating) => (
              <button
                key={rating.value}
                type="button"
                disabled={busy}
                onClick={() => void rate(rating.value)}
                className={`flex-1 rounded-2xl border px-4 py-3 text-sm font-medium transition-opacity disabled:opacity-50 ${rating.tone}`}
              >
                {strings[rating.key]}
              </button>
            ))}
          </div>
        ) : (
          <Button onClick={() => setRevealed(true)} className="w-full sm:w-auto">
            {strings.show}
          </Button>
        )}
      </div>
    </div>
  );
}
