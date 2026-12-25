"use client";

import { useActionState, useState } from "react";
import { createAssignmentAction, type TeacherState } from "@/app/(teacher)/teacher/actions";
import { FieldError, Hint, Input, Label, Select, Textarea } from "@/components/ui/field";
import { SubmitButton } from "@/components/ui/submit-button";

export interface AssignableQuestion {
  id: string;
  prompt: string;
  topicName: string;
  status: string;
}

const initialState: TeacherState = {};

export function AssignmentForm({
  classId,
  questions,
  topics,
}: {
  classId: string;
  questions: AssignableQuestion[];
  topics: Array<{ id: string; name: string }>;
}) {
  const [state, action] = useActionState(createAssignmentAction, initialState);
  const [selected, setSelected] = useState<string[]>([]);

  function toggle(id: string) {
    setSelected((prev) => (prev.includes(id) ? prev.filter((value) => value !== id) : [...prev, id]));
  }

  return (
    <form action={action} className="space-y-4">
      <input type="hidden" name="classId" value={classId} />
      <input type="hidden" name="questionIds" value={selected.join(",")} />

      <div className="grid gap-4 sm:grid-cols-2">
        <div>
          <Label htmlFor="assignment-title">Title</Label>
          <Input id="assignment-title" name="title" required maxLength={120} placeholder="Practice set 1" />
        </div>
        <div>
          <Label htmlFor="assignment-topic">Topic (optional)</Label>
          <Select id="assignment-topic" name="topicId" defaultValue="">
            <option value="">No topic</option>
            {topics.map((topic) => (
              <option key={topic.id} value={topic.id}>
                {topic.name}
              </option>
            ))}
          </Select>
        </div>
      </div>

      <div>
        <Label htmlFor="assignment-instructions">Instructions (optional)</Label>
        <Textarea id="assignment-instructions" name="instructions" maxLength={1000} rows={2} />
      </div>

      <div>
        <Label htmlFor="assignment-due">Due date (optional)</Label>
        <Input id="assignment-due" name="dueAt" type="datetime-local" />
        <Hint>Leave empty for open-ended practice.</Hint>
      </div>

      <fieldset>
        <legend className="mb-1.5 text-sm font-medium text-ink">Questions</legend>
        <div className="max-h-72 space-y-1.5 overflow-y-auto rounded-2xl border border-line bg-surface p-3">
          {questions.length === 0 ? (
            <p className="text-sm text-slate">No questions are available yet.</p>
          ) : (
            questions.map((question) => (
              <label key={question.id} className="flex cursor-pointer items-start gap-2.5 rounded-xl px-2 py-1.5 hover:bg-ivory">
                <input
                  type="checkbox"
                  checked={selected.includes(question.id)}
                  onChange={() => toggle(question.id)}
                  className="mt-0.5 h-4 w-4 accent-teal"
                />
                <span className="text-sm text-ink">
                  {question.prompt}
                  <span className="block text-xs text-slate">
                    {question.topicName} · {question.status}
                  </span>
                </span>
              </label>
            ))
          )}
        </div>
        <Hint>Selected: {selected.length}. Only questions you created or that are published can be assigned.</Hint>
      </fieldset>

      <FieldError message={state.error} />
      {state.saved ? (
        <p role="status" className="text-sm text-teal-ink">
          Assignment created.
        </p>
      ) : null}

      <SubmitButton pendingLabel="Creating…">Create assignment</SubmitButton>
    </form>
  );
}
