"use client";

import Link from "next/link";
import { useActionState } from "react";
import { signUpAction, type AuthState } from "@/app/auth/actions";
import { Button } from "@/components/ui/button";
import { FieldError, Hint, Input, Label } from "@/components/ui/field";

const initialState: AuthState = {};

export default function SignupPage() {
  const [state, action, pending] = useActionState(signUpAction, initialState);

  if (state.notice === "check_email") {
    return (
      <div className="rounded-4xl border border-line bg-surface p-7 text-center shadow-[0_1px_2px_rgba(23,43,58,0.04)] sm:p-9">
        <h1 className="text-2xl font-semibold tracking-tight">Check your email</h1>
        <p className="mt-2 text-sm leading-relaxed text-slate">
          We sent you a link to confirm your account. Open it, then sign in.
        </p>
        <Link href="/login" className="mt-6 inline-block text-sm font-medium text-teal-ink underline-offset-4 hover:underline">
          Go to sign in
        </Link>
      </div>
    );
  }

  return (
    <div className="rounded-4xl border border-line bg-surface p-7 shadow-[0_1px_2px_rgba(23,43,58,0.04)] sm:p-9">
      <h1 className="text-2xl font-semibold tracking-tight">Create your account</h1>
      <p className="mt-1.5 text-sm text-slate">A calm place to learn, at your own pace.</p>

      <form action={action} className="mt-7 space-y-4" noValidate>
        <div>
          <Label htmlFor="displayName">What should we call you?</Label>
          <Input id="displayName" name="displayName" autoComplete="nickname" required maxLength={80} placeholder="Asha" />
        </div>
        <div>
          <Label htmlFor="email">Email</Label>
          <Input id="email" name="email" type="email" autoComplete="email" required placeholder="you@example.com" />
        </div>
        <div>
          <Label htmlFor="password">Password</Label>
          <Input id="password" name="password" type="password" autoComplete="new-password" required minLength={8} />
          <Hint>At least 8 characters.</Hint>
        </div>

        <FieldError message={state.error} />

        <Button type="submit" className="w-full" disabled={pending}>
          {pending ? "Creating your account…" : "Create account"}
        </Button>
      </form>

      <p className="mt-6 text-center text-sm text-slate">
        Already have an account?{" "}
        <Link href="/login" className="font-medium text-teal-ink underline-offset-4 hover:underline">
          Sign in
        </Link>
      </p>
    </div>
  );
}
