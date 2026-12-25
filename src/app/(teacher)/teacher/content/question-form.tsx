"use client";

import { useActionState } from "react";
import { createQuestionAction, type TeacherState } from "@/app/(teacher)/teacher/actions";
import { FieldError, Hint, Input, Label, Select, Textarea } from "@/components/ui/field";
import { SubmitButton } from "@/components/ui/submit-button";

const initialState: TeacherState = {};

export function QuestionForm({ topics }: { topics: Array<{ id: string; name: string }> }) {
  const [state, action] = useActionState(createQuestionAction, initialState);

  return (
    <form action={action} className="space-y-4">
      <div className="grid gap-4 sm:grid-cols-2">
        <div>
          <Label htmlFor="question-topic">Topic</Label>
          <Select id="question-topic" name="topicId" required defaultValue="">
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
          <Label htmlFor="question-difficulty">Difficulty</Label>
          <Select id="question-difficulty" name="difficulty" defaultValue="1">
            <option value="1">1 — gentle</option>
            <option value="2">2</option>
            <option value="3">3</option>
            <option value="4">4</option>
            <option value="5">5 — challenging</option>
          </Select>
        </div>
      </div>

      <div>
        <Label htmlFor="question-prompt">Question</Label>
        <Textarea id="question-prompt" name="prompt" required maxLength={1000} rows={2} />
      </div>

      <div className="grid gap-4 sm:grid-cols-2">
        <div>
          <Label htmlFor="optionA">Option A</Label>
          <Input id="optionA" name="optionA" required maxLength={300} />
        </div>
        <div>
          <Label htmlFor="optionB">Option B</Label>
          <Input id="optionB" name="optionB" required maxLength={300} />
        </div>
        <div>
          <Label htmlFor="optionC">Option C</Label>
          <Input id="optionC" name="optionC" maxLength={300} />
        </div>
        <div>
          <Label htmlFor="optionD">Option D</Label>
          <Input id="optionD" name="optionD" maxLength={300} />
        </div>
      </div>

      <div>
        <Label htmlFor="correctIndex">Correct option</Label>
        <Select id="correctIndex" name="correctIndex" defaultValue="0">
          <option value="0">A</option>
          <option value="1">B</option>
          <option value="2">C</option>
          <option value="3">D</option>
        </Select>
      </div>

      <div>
        <Label htmlFor="explanation">Explanation</Label>
        <Textarea id="explanation" name="explanation" required maxLength={2000} rows={3} />
        <Hint>
          Kept with the answer key, so learners see it only after they submit.
        </Hint>
      </div>

      <FieldError message={state.error} />
      {state.saved ? (
        <p role="status" className="text-sm text-teal-ink">
          Question saved as a draft.
        </p>
      ) : null}

      <SubmitButton variant="secondary" pendingLabel="Saving…">
        Add question
      </SubmitButton>
    </form>
  );
}
