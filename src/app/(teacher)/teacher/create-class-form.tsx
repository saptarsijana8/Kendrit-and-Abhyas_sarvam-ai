"use client";

import { useActionState } from "react";
import { createClassAction, type TeacherState } from "@/app/(teacher)/teacher/actions";
import { FieldError, Input, Label } from "@/components/ui/field";
import { SubmitButton } from "@/components/ui/submit-button";

const initialState: TeacherState = {};

export function CreateClassForm() {
  const [state, action] = useActionState(createClassAction, initialState);

  return (
    <form action={action} className="flex flex-col gap-3 sm:flex-row sm:items-end">
      <div className="flex-1">
        <Label htmlFor="class-name">Class name</Label>
        <Input id="class-name" name="name" required maxLength={80} placeholder="Class 8 — Mathematics" />
        <FieldError message={state.error} />
      </div>
      <SubmitButton pendingLabel="Creating…">Create a class</SubmitButton>
    </form>
  );
}
