"use client";

import { useActionState } from "react";
import { setIntentionAction, type IntentionState } from "@/app/(app)/home/actions";
import { SubmitButton } from "@/components/ui/submit-button";
import type { DailyIntention } from "@/lib/types";

const OPTIONS: Array<{ value: DailyIntention; label: string }> = [
  { value: "five_minutes", label: "5 minutes" },
  { value: "ten_minutes", label: "10 minutes" },
  { value: "one_concept", label: "One concept" },
  { value: "five_cards", label: "Five cards" },
];

export interface IntentionLabels {
  save: string;
  saving: string;
  saved: string;
}

const initialState: IntentionState = {};

/** Choose one small goal for today. There is no penalty for not finishing it. */
export function DailyIntentionPicker({ current, labels }: { current: DailyIntention | null; labels: IntentionLabels }) {
  const [state, action] = useActionState(setIntentionAction, initialState);

  return (
    <form action={action} className="space-y-4">
      <fieldset>
        <legend className="sr-only">Daily intention</legend>
        <div className="flex flex-wrap gap-2">
          {OPTIONS.map((option) => (
            <label key={option.value} className="cursor-pointer">
              <input
                type="radio"
                name="intention"
                value={option.value}
                defaultChecked={current === option.value}
                className="peer sr-only"
              />
              <span className="inline-flex rounded-full border border-line bg-surface px-4 py-2 text-sm text-slate transition-colors hover:border-teal/40 peer-checked:border-teal peer-checked:bg-teal peer-checked:text-white peer-focus-visible:outline peer-focus-visible:outline-2 peer-focus-visible:outline-offset-2 peer-focus-visible:outline-teal">
                {option.label}
              </span>
            </label>
          ))}
        </div>
      </fieldset>

      {state.error ? (
        <p role="alert" className="text-sm text-[#9a4b3a]">
          {state.error}
        </p>
      ) : null}
      {state.saved ? (
        <p role="status" className="text-sm text-teal-ink">
          {labels.saved}
        </p>
      ) : null}

      <SubmitButton variant="secondary" size="sm" pendingLabel={labels.saving}>
        {labels.save}
      </SubmitButton>
    </form>
  );
}
