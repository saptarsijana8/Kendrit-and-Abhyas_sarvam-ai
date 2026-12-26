"use server";

import { headers } from "next/headers";
import { redirect } from "next/navigation";
import { homePathFor, isAuthUnreachable, PROFILE_TIMEOUT_MS } from "@/lib/auth/session";
import { getAppUrl } from "@/lib/env";
import { logEvent } from "@/lib/log";
import { createSupabaseServerClient } from "@/lib/supabase/server";
import { TimeoutError, withTimeout } from "@/lib/utils/with-timeout";
import { firstIssue, resetPasswordSchema, signInSchema, signUpSchema } from "@/lib/validation/schemas";

/** A signup or sign-in that has not answered in this long is reported as an error the learner can retry. */
const AUTH_ACTION_TIMEOUT_MS = 15_000;

/** The learner gets one of these messages when Auth gave no real answer. */
function signInUnreachable(timedOut: boolean): AuthState {
  logEvent(timedOut ? "auth.signin_timeout" : "auth.signin_unreachable");
  return {
    error: timedOut
      ? "Signing in is taking too long. Please try again in a moment."
      : "We could not reach the sign-in service. Check your connection and try again.",
  };
}

export interface AuthState {
  error?: string;
  notice?: string;
}

/**
 * Base URL for links we put in emails.
 *
 * It comes from NEXT_PUBLIC_APP_URL when configured. Otherwise it is derived
 * from the Host the request was served for — never from the Origin header,
 * which is supplied by the client and would let a crafted request point the
 * confirmation email at another site (audit finding H-1).
 */
async function resolveAppUrl(): Promise<string> {
  const configured = getAppUrl();
  if (configured) return configured;

  const h = await headers();
  const host = h.get("x-forwarded-host") ?? h.get("host");
  if (!host) throw new Error("Cannot determine the application URL. Set NEXT_PUBLIC_APP_URL.");

  const proto = h.get("x-forwarded-proto") ?? (host.startsWith("localhost") || host.startsWith("127.") ? "http" : "https");
  return `${proto}://${host}`;
}

export async function signUpAction(_prev: AuthState, formData: FormData): Promise<AuthState> {
  const parsed = signUpSchema.safeParse({
    email: formData.get("email"),
    password: formData.get("password"),
    displayName: formData.get("displayName"),
  });
  if (!parsed.success) return { error: firstIssue(parsed.error) };

  const supabase = await createSupabaseServerClient();
  const origin = await resolveAppUrl();

  let result;
  try {
    result = await withTimeout(
      supabase.auth.signUp({
        email: parsed.data.email,
        password: parsed.data.password,
        options: {
          data: { display_name: parsed.data.displayName },
          emailRedirectTo: `${origin}/auth/callback`,
        },
      }),
      AUTH_ACTION_TIMEOUT_MS,
      "auth.signUp",
    );
  } catch {
    // Never leave the form on "Creating your account…" with no answer.
    logEvent("auth.signup_timeout");
    return { error: "The sign-up service is taking too long to answer. Please try again in a moment." };
  }
  const { data, error } = result;

  if (error) return { error: error.message };

  if (!data.session) {
    // Email confirmation is enabled on this Supabase project.
    return { notice: "check_email" };
  }

  // The profile row is created by the on_auth_user_created trigger inside the
  // same transaction as signup, so no extra query is needed here.
  redirect("/home");
}

export async function signInAction(_prev: AuthState, formData: FormData): Promise<AuthState> {
  const parsed = signInSchema.safeParse({
    email: formData.get("email"),
    password: formData.get("password"),
  });
  if (!parsed.success) return { error: firstIssue(parsed.error) };

  const supabase = await createSupabaseServerClient();

  let result;
  try {
    result = await withTimeout(
      supabase.auth.signInWithPassword({
        email: parsed.data.email,
        password: parsed.data.password,
      }),
      AUTH_ACTION_TIMEOUT_MS,
      "auth.signInWithPassword",
    );
  } catch (error) {
    // Timeout or network failure: never leave the button on "Signing in…".
    return signInUnreachable(error instanceof TimeoutError);
  }
  const { data, error } = result;

  if (error || !data.user) {
    if (isAuthUnreachable(error)) return signInUnreachable(false);
    if (error?.status === 429) {
      logEvent("auth.signin_rate_limited");
      return { error: "Too many sign-in attempts. Please wait a moment and try again." };
    }
    // Only a real answer from Auth (wrong email/password) gets this message.
    return { error: "Email or password is not correct." };
  }

  // Choose the landing page from the profile role. If this lookup fails or is
  // slow, land on the student home: the app layout re-reads the session and
  // role itself, and shows a retry screen if the database is unavailable.
  let role: "student" | "teacher" | "admin" = "student";
  try {
    const { data: profile, error: profileError } = await withTimeout(
      supabase.from("profiles").select("role").eq("id", data.user.id).maybeSingle(),
      PROFILE_TIMEOUT_MS,
      "auth.signin.profile",
    );
    if (profileError) {
      logEvent("auth.signin_profile_lookup_failed", { reason: profileError.code ?? "unknown" });
    } else if (profile?.role === "teacher" || profile?.role === "admin") {
      role = profile.role;
    }
  } catch {
    logEvent("auth.signin_profile_lookup_failed", { reason: "unreachable" });
  }
  redirect(homePathFor(role));
}

export async function signOutAction(): Promise<void> {
  const supabase = await createSupabaseServerClient();
  await supabase.auth.signOut();
  redirect("/login");
}

export interface ResetState {
  error?: string;
  notice?: string;
}

/** Ask Supabase to email a recovery link. The reply never reveals whether the account exists. */
export async function requestPasswordResetAction(_prev: ResetState, formData: FormData): Promise<ResetState> {
  const parsed = resetPasswordSchema.safeParse({ email: formData.get("email") });
  if (!parsed.success) return { error: firstIssue(parsed.error) };
  if (!parsed.data.email) return { error: "Please enter your email address." };

  const supabase = await createSupabaseServerClient();
  const origin = await resolveAppUrl();

  await supabase.auth.resetPasswordForEmail(parsed.data.email, {
    redirectTo: `${origin}/auth/callback?next=/reset-password`,
  });

  // Same answer either way — do not leak which addresses have accounts.
  return { notice: "reset_sent" };
}

/** Set a new password from the recovery session created by the callback route. */
export async function updatePasswordAction(_prev: ResetState, formData: FormData): Promise<ResetState> {
  const parsed = resetPasswordSchema.safeParse({ password: formData.get("password") });
  if (!parsed.success) return { error: firstIssue(parsed.error) };
  if (!parsed.data.password) return { error: "Please choose a new password." };

  const supabase = await createSupabaseServerClient();
  const {
    data: { user },
  } = await supabase.auth.getUser();

  if (!user) return { error: "This reset link has expired. Please request a new one." };

  const { error } = await supabase.auth.updateUser({ password: parsed.data.password });
  if (error) return { error: error.message };

  redirect("/home");
}
