"use client";

import { useActionState } from "react";
import { updateProfileAction, type SettingsState } from "@/app/(app)/settings/actions";
import { FieldError, Hint, Input, Label, Select } from "@/components/ui/field";
import { SubmitButton } from "@/components/ui/submit-button";
import { LANGUAGE_LABELS, LANGUAGES, type DailyIntention, type LanguageCode } from "@/lib/types";

const initialState: SettingsState = {};

export function SettingsForm({
  displayName,
  language,
  intention,
}: {
  displayName: string;
  language: LanguageCode;
  intention: DailyIntention | null;
}) {
  const [state, action] = useActionState(updateProfileAction, initialState);

  return (
    <form action={action} className="space-y-4">
      <div>
        <Label htmlFor="displayName">Display name</Label>
        <Input id="displayName" name="displayName" defaultValue={displayName} required maxLength={80} />
      </div>

      <div className="grid gap-4 sm:grid-cols-2">
        <div>
          <Label htmlFor="preferredLanguage">Language</Label>
          <Select id="preferredLanguage" name="preferredLanguage" defaultValue={language}>
            {LANGUAGES.map((code) => (
              <option key={code} value={code}>
                {LANGUAGE_LABELS[code]}
              </option>
            ))}
          </Select>
          <Hint>The interface and tutor replies use this language.</Hint>
        </div>

        <div>
          <Label htmlFor="dailyIntention">Daily intention</Label>
          <Select id="dailyIntention" name="dailyIntention" defaultValue={intention ?? ""}>
            <option value="">No goal right now</option>
            <option value="five_minutes">5 minutes</option>
            <option value="ten_minutes">10 minutes</option>
            <option value="one_concept">One concept</option>
            <option value="five_cards">Five cards</option>
          </Select>
          <Hint>You can pause a goal at any time — nothing is lost.</Hint>
        </div>
      </div>

      <FieldError message={state.error} />
      {state.saved ? (
        <p role="status" className="text-sm text-teal-ink">
          Saved.
        </p>
      ) : null}

      <SubmitButton pendingLabel="Saving…">Save changes</SubmitButton>
    </form>
  );
}
