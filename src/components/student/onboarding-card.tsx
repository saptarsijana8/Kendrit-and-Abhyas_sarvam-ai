"use client";

import { useActionState } from "react";
import { completeOnboardingAction, type OnboardingState } from "@/app/(app)/home/actions";
import { Label, Select } from "@/components/ui/field";
import { SubmitButton } from "@/components/ui/submit-button";
import { LANGUAGE_LABELS, LANGUAGES, type LanguageCode } from "@/lib/types";

const initialState: OnboardingState = {};

/** First-run card: name, language, one small intention. Shown once. */
export function OnboardingCard({ displayName, language }: { displayName: string; language: LanguageCode }) {
  const [state, action] = useActionState(completeOnboardingAction, initialState);

  return (
    <section className="rounded-4xl border border-teal/20 bg-teal-soft/60 p-6 sm:p-8">
      <p className="text-xs font-medium uppercase tracking-[0.16em] text-teal-ink">Welcome</p>
      <h2 className="mt-2 text-xl font-semibold tracking-tight text-ink">Let us set things up for you</h2>
      <p className="mt-1.5 max-w-lg text-sm leading-relaxed text-slate">
        Three small choices. You can change all of them later in Settings.
      </p>

      <form action={action} className="mt-6 grid gap-4 sm:grid-cols-2">
        <div>
          <Label htmlFor="onboarding-name">What should we call you?</Label>
          <input
            id="onboarding-name"
            name="displayName"
            defaultValue={displayName}
            maxLength={80}
            required
            className="w-full rounded-2xl border border-line bg-surface px-4 py-2.5 text-sm text-ink focus:border-teal focus:outline-none focus:ring-2 focus:ring-teal/15"
          />
        </div>
        <div>
          <Label htmlFor="onboarding-language">Language</Label>
          <Select id="onboarding-language" name="preferredLanguage" defaultValue={language}>
            {LANGUAGES.map((code) => (
              <option key={code} value={code}>
                {LANGUAGE_LABELS[code]}
              </option>
            ))}
          </Select>
        </div>
        <div className="sm:col-span-2">
          <Label htmlFor="onboarding-intention">A small goal for most days</Label>
          <Select id="onboarding-intention" name="dailyIntention" defaultValue="ten_minutes">
            <option value="five_minutes">5 minutes</option>
            <option value="ten_minutes">10 minutes</option>
            <option value="one_concept">One concept</option>
            <option value="five_cards">Five cards</option>
          </Select>
        </div>
        {state.error ? (
          <p role="alert" className="text-sm text-[#9a4b3a] sm:col-span-2">
            {state.error}
          </p>
        ) : null}
        <div className="sm:col-span-2">
          <SubmitButton pendingLabel="Saving…">Save and continue</SubmitButton>
        </div>
      </form>
    </section>
  );
}
