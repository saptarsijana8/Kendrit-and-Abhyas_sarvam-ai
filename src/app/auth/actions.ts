"use server";

import { headers } from "next/headers";
import { redirect } from "next/navigation";
import { homePathFor } from "@/lib/auth/session";
import { getAppUrl } from "@/lib/env";
import { createSupabaseServerClient } from "@/lib/supabase/server";
import { firstIssue, resetPasswordSchema, signInSchema, signUpSchema } from "@/lib/validation/schemas";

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

  const { data, error } = await supabase.auth.signUp({
    email: parsed.data.email,
    password: parsed.data.password,
    options: {
      data: { display_name: parsed.data.displayName },
      emailRedirectTo: `${origin}/auth/callback`,
    },
  });

  if (error) return { error: error.message };

  if (!data.session) {
    // Email confirmation is enabled on this Supabase project.
    return { notice: "check_email" };
  }

  redirect("/home");
}

export async function signInAction(_prev: AuthState, formData: FormData): Promise<AuthState> {
  const parsed = signInSchema.safeParse({
    email: formData.get("email"),
    password: formData.get("password"),
  });
  if (!parsed.success) return { error: firstIssue(parsed.error) };

  const supabase = await createSupabaseServerClient();
  const { data, error } = await supabase.auth.signInWithPassword({
    email: parsed.data.email,
    password: parsed.data.password,
  });
  if (error || !data.user) return { error: "Email or password is not correct." };

  const { data: profile } = await supabase.from("profiles").select("role").eq("id", data.user.id).maybeSingle();
  const role = (profile?.role as "student" | "teacher" | "admin" | undefined) ?? "student";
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
