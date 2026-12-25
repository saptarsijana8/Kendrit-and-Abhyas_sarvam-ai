"use client";

import Link from "next/link";
import { useActionState } from "react";
import { updatePasswordAction, type ResetState } from "@/app/auth/actions";
import { Button } from "@/components/ui/button";
import { FieldError, Hint, Input, Label } from "@/components/ui/field";

const initialState: ResetState = {};

export default function ResetPasswordPage() {
  const [state, action, pending] = useActionState(updatePasswordAction, initialState);

  return (
    <div className="rounded-4xl border border-line bg-surface p-7 shadow-[0_1px_2px_rgba(23,43,58,0.04)] sm:p-9">
      <h1 className="text-2xl font-semibold tracking-tight">Choose a new password</h1>
      <p className="mt-1.5 text-sm text-slate">You are here from the link in your email.</p>

      <form action={action} className="mt-7 space-y-4" noValidate>
        <div>
          <Label htmlFor="password">New password</Label>
          <Input id="password" name="password" type="password" autoComplete="new-password" required minLength={8} />
          <Hint>At least 8 characters.</Hint>
        </div>

        <FieldError message={state.error} />

        <Button type="submit" className="w-full" disabled={pending}>
          {pending ? "Saving…" : "Save the new password"}
        </Button>
      </form>

      <p className="mt-6 text-center text-sm text-slate">
        <Link href="/login" className="font-medium text-teal-ink underline-offset-4 hover:underline">
          Back to sign in
        </Link>
      </p>
    </div>
  );
}
