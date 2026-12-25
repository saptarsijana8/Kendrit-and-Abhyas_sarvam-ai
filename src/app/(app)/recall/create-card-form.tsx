"use client";

import { useActionState } from "react";
import { createFlashcardAction, type CreateCardState } from "@/app/(app)/recall/actions";
import { FieldError, Hint, Input, Label, Select, Textarea } from "@/components/ui/field";
import { SubmitButton } from "@/components/ui/submit-button";

const initialState: CreateCardState = {};

export function CreateCardForm({ topics }: { topics: Array<{ id: string; name: string }> }) {
  const [state, action] = useActionState(createFlashcardAction, initialState);

  return (
    <form action={action} className="space-y-4">
      <div>
        <Label htmlFor="front">Front — the prompt</Label>
        <Input id="front" name="front" required maxLength={300} placeholder="e.g. Solve 2x + 3 = 11" />
      </div>
      <div>
        <Label htmlFor="back">Back — the answer</Label>
        <Textarea id="back" name="back" required maxLength={600} rows={3} placeholder="x = 4, because 2x = 8" />
      </div>
      <div>
        <Label htmlFor="topicId">Topic (optional)</Label>
        <Select id="topicId" name="topicId" defaultValue="">
          <option value="">No topic</option>
          {topics.map((topic) => (
            <option key={topic.id} value={topic.id}>
              {topic.name}
            </option>
          ))}
        </Select>
      </div>
      <Hint>New cards are ready to review straight away, then spread out over time.</Hint>
      <FieldError message={state.error} />
      {state.saved ? (
        <p role="status" className="text-sm text-teal-ink">
          Saved. It will come back at the right time.
        </p>
      ) : null}
      <SubmitButton variant="secondary" pendingLabel="Saving…">
        Add card
      </SubmitButton>
    </form>
  );
}
