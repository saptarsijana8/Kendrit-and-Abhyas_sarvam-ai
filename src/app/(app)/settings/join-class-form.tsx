"use client";

import { useActionState } from "react";
import { joinClassAction, type JoinState } from "@/app/(app)/settings/actions";
import { FieldError, Hint, Input, Label } from "@/components/ui/field";
import { SubmitButton } from "@/components/ui/submit-button";

const initialState: JoinState = {};

export function JoinClassForm() {
  const [state, action] = useActionState(joinClassAction, initialState);

  return (
    <form action={action} className="space-y-3">
      <div>
        <Label htmlFor="code">Class code</Label>
        <Input
          id="code"
          name="code"
          required
          maxLength={8}
          placeholder="ABCD2345"
          autoCapitalize="characters"
          autoComplete="off"
          spellCheck={false}
          className="font-mono tracking-[0.2em] uppercase"
        />
        <Hint>Ask your teacher for the 8-character code.</Hint>
      </div>

      <FieldError message={state.error} />
      {state.joined ? (
        <p role="status" className="text-sm text-teal-ink">
          You have joined {state.joined}.
        </p>
      ) : null}

      <SubmitButton variant="secondary" pendingLabel="Joining…">
        Join class
      </SubmitButton>
    </form>
  );
}
