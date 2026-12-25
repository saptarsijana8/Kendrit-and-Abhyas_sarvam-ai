"use client";

import { useActionState } from "react";
import { createConversationAction, type AskState } from "@/app/(app)/ask/actions";
import { SubmitButton } from "@/components/ui/submit-button";
import { FieldError, Hint, Label, Select, Textarea } from "@/components/ui/field";

export interface NewQuestionFormProps {
  topics: Array<{ id: string; name: string }>;
  language: string;
}

const initialState: AskState = {};

export function NewQuestionForm({ topics, language }: NewQuestionFormProps) {
  const [state, action] = useActionState(createConversationAction, initialState);

  return (
    <form action={action} className="space-y-4">
      <div>
        <Label htmlFor="firstMessage">Your question</Label>
        <Textarea
          id="firstMessage"
          name="firstMessage"
          required
          maxLength={2000}
          rows={3}
          placeholder="e.g. Why does 2x + 3 = 11 give x = 4?"
        />
      </div>

      <div className="grid gap-4 sm:grid-cols-3">
        <div>
          <Label htmlFor="mode">Start with</Label>
          <Select id="mode" name="mode" defaultValue="hint">
            <option value="hint">A hint</option>
            <option value="explain">An explanation</option>
            <option value="solution">A full solution</option>
          </Select>
        </div>
        <div>
          <Label htmlFor="topicId">Topic</Label>
          <Select id="topicId" name="topicId" defaultValue="">
            <option value="">No topic</option>
            {topics.map((topic) => (
              <option key={topic.id} value={topic.id}>
                {topic.name}
              </option>
            ))}
          </Select>
        </div>
        <div>
          <Label htmlFor="language">Answer in</Label>
          <Select id="language" name="language" defaultValue={language}>
            <option value="en">English</option>
            <option value="hi">हिन्दी</option>
            <option value="bn">বাংলা</option>
            <option value="ta">தமிழ்</option>
          </Select>
        </div>
      </div>

      <Hint>The tutor gives you a hint first, then explains the steps once you have tried.</Hint>
      <FieldError message={state.error} />

      <SubmitButton pendingLabel="Opening…">Ask the tutor</SubmitButton>
    </form>
  );
}
