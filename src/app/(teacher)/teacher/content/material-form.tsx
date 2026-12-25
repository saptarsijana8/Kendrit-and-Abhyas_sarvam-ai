"use client";

import { useActionState } from "react";
import { createMaterialAction, type TeacherState } from "@/app/(teacher)/teacher/actions";
import { FieldError, Hint, Input, Label, Select, Textarea } from "@/components/ui/field";
import { SubmitButton } from "@/components/ui/submit-button";

const initialState: TeacherState = {};

export function MaterialForm({ topics }: { topics: Array<{ id: string; name: string }> }) {
  const [state, action] = useActionState(createMaterialAction, initialState);

  return (
    <form action={action} className="space-y-4">
      <div className="grid gap-4 sm:grid-cols-2">
        <div>
          <Label htmlFor="material-topic">Topic</Label>
          <Select id="material-topic" name="topicId" required defaultValue="">
            <option value="" disabled>
              Choose a topic
            </option>
            {topics.map((topic) => (
              <option key={topic.id} value={topic.id}>
                {topic.name}
              </option>
            ))}
          </Select>
        </div>
        <div>
          <Label htmlFor="material-language">Language</Label>
          <Select id="material-language" name="language" defaultValue="en">
            <option value="en">English</option>
            <option value="hi">हिन्दी</option>
            <option value="bn">বাংলা</option>
            <option value="ta">தமிழ்</option>
          </Select>
        </div>
      </div>

      <div>
        <Label htmlFor="material-title">Title</Label>
        <Input id="material-title" name="title" required maxLength={160} />
      </div>

      <div>
        <Label htmlFor="material-body">Body</Label>
        <Textarea id="material-body" name="body" required maxLength={20000} rows={5} />
        <Hint>New materials start as drafts. Publish them when you have checked them.</Hint>
      </div>

      <FieldError message={state.error} />
      {state.saved ? (
        <p role="status" className="text-sm text-teal-ink">
          Material saved as a draft.
        </p>
      ) : null}

      <SubmitButton variant="secondary" pendingLabel="Saving…">
        Add material
      </SubmitButton>
    </form>
  );
}
