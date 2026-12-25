"use client";

import Link from "next/link";
import { useActionState } from "react";
import { requestPasswordResetAction, type ResetState } from "@/app/auth/actions";
import { Button } from "@/components/ui/button";
import { FieldError, Hint, Input, Label } from "@/components/ui/field";

const initialState: ResetState = {};

export default function ForgotPasswordPage() {
  const [state, action, pending] = useActionState(requestPasswordResetAction, initialState);

  if (state.notice === "reset_sent") {
    return (
      <div className="rounded-4xl border border-line bg-surface p-7 text-center shadow-[0_1px_2px_rgba(23,43,58,0.04)] sm:p-9">
        <h1 className="text-2xl font-semibold tracking-tight">Check your email</h1>
        <p className="mt-2 text-sm leading-relaxed text-slate">
          If an account exists for that address, we have sent a link to reset your password. The link opens a page where
          you can choose a new one.
        </p>
        <Link href="/login" className="mt-6 inline-block text-sm font-medium text-teal-ink underline-offset-4 hover:underline">
          Back to sign in
        </Link>
      </div>
    );
  }

  return (
    <div className="rounded-4xl border border-line bg-surface p-7 shadow-[0_1px_2px_rgba(23,43,58,0.04)] sm:p-9">
      <h1 className="text-2xl font-semibold tracking-tight">Reset your password</h1>
      <p className="mt-1.5 text-sm text-slate">Enter the email you signed up with and we will send you a link.</p>

      <form action={action} className="mt-7 space-y-4" noValidate>
        <div>
          <Label htmlFor="email">Email</Label>
          <Input id="email" name="email" type="email" autoComplete="email" required placeholder="you@example.com" />
          <Hint>For your privacy, the answer is the same whether or not an account exists.</Hint>
        </div>

        <FieldError message={state.error} />

        <Button type="submit" className="w-full" disabled={pending}>
          {pending ? "Sending…" : "Send the link"}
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
