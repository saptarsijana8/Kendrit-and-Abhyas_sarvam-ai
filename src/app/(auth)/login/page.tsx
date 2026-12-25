"use client";

import Link from "next/link";
import { useActionState } from "react";
import { signInAction, type AuthState } from "@/app/auth/actions";
import { Button } from "@/components/ui/button";
import { FieldError, Input, Label } from "@/components/ui/field";

const initialState: AuthState = {};

export default function LoginPage() {
  const [state, action, pending] = useActionState(signInAction, initialState);

  return (
    <div className="rounded-4xl border border-line bg-surface p-7 shadow-[0_1px_2px_rgba(23,43,58,0.04)] sm:p-9">
      <h1 className="text-2xl font-semibold tracking-tight">Welcome back</h1>
      <p className="mt-1.5 text-sm text-slate">Pick up where you left off.</p>

      <form action={action} className="mt-7 space-y-4" noValidate>
        <div>
          <Label htmlFor="email">Email</Label>
          <Input id="email" name="email" type="email" autoComplete="email" required placeholder="you@example.com" />
        </div>
        <div>
          <div className="mb-1.5 flex items-center justify-between gap-2">
            <Label htmlFor="password" className="mb-0">
              Password
            </Label>
            <Link href="/forgot-password" className="text-xs font-medium text-teal-ink underline-offset-4 hover:underline">
              Forgot password?
            </Link>
          </div>
          <Input id="password" name="password" type="password" autoComplete="current-password" required />
        </div>

        <FieldError message={state.error} />

        <Button type="submit" className="w-full" disabled={pending}>
          {pending ? "Signing in…" : "Sign in"}
        </Button>
      </form>

      <p className="mt-6 text-center text-sm text-slate">
        New here?{" "}
        <Link href="/signup" className="font-medium text-teal-ink underline-offset-4 hover:underline">
          Create an account
        </Link>
      </p>
    </div>
  );
}
