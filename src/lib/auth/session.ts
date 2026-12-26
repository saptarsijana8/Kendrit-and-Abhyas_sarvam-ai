import "server-only";
import { cache } from "react";
import { cookies } from "next/headers";
import { redirect } from "next/navigation";
import { getSupabasePublicEnv } from "@/lib/env";
import { logEvent } from "@/lib/log";
import { createSupabaseAdminClient } from "@/lib/supabase/admin";
import { isSchemaMissingError } from "@/lib/supabase/schema-check";
import { createSupabaseServerClient } from "@/lib/supabase/server";
import { withTimeout } from "@/lib/utils/with-timeout";
import type { DailyIntention, LanguageCode, AppRole } from "@/lib/types";

export interface Profile {
  id: string;
  display_name: string;
  role: AppRole;
  preferred_language: LanguageCode;
  daily_intention: DailyIntention | null;
  onboarding_completed_at: string | null;
}

export type Session =
  | { status: "unconfigured" }
  | { status: "anonymous" }
  | { status: "authenticated"; userId: string; email: string | null; profile: Profile };

export type AuthenticatedSession = Extract<Session, { status: "authenticated" }>;

const PROFILE_COLUMNS = "id, display_name, role, preferred_language, daily_intention, onboarding_completed_at";

/** Upper bounds for the two network steps of a session check. */
export const AUTH_TIMEOUT_MS = 8_000;
export const PROFILE_TIMEOUT_MS = 8_000;

/**
 * Thrown when Supabase could not be reached at all (timeout or network error).
 *
 * This is NOT the same as "signed out". Returning `anonymous` here would send
 * a signed-in learner to /login, where the proxy would send them straight back
 * to /home — a redirect loop with no way out. Throwing lets the route error
 * boundary show a retry instead.
 */
export class SessionUnavailableError extends Error {
  constructor(message: string, options?: { cause?: unknown }) {
    super(message, options);
    this.name = "SessionUnavailableError";
  }
}

/**
 * The user is signed in, but has no profile row and the server could not create
 * one (for example: SUPABASE_SERVICE_ROLE_KEY is missing, or the
 * on_auth_user_created trigger was never applied).
 *
 * Throwing shows the retry screen. Returning `anonymous` here would send the
 * signed-in user to /login, where the proxy sends them straight back to /home
 * — an endless redirect loop with no way out.
 */
export class ProfileUnavailableError extends SessionUnavailableError {
  constructor() {
    super("The signed-in user has no profile and it could not be created.");
    this.name = "ProfileUnavailableError";
  }
}

/** Network-level failure from Supabase Auth (never answered, or 5xx gateway). */
export function isAuthUnreachable(error: { name?: string; status?: number } | null | undefined): boolean {
  return !!error && (error.name === "AuthRetryableFetchError" || error.status === 0);
}

/**
 * The `on_auth_user_created` trigger creates the profile row in the same
 * transaction as the signup. If that row is ever missing (trigger not applied
 * to an older project, row removed by hand), the learner would otherwise be
 * bounced between /login and /home forever.
 *
 * Repair it server-side with the service role and a fixed `student` role —
 * the role is never taken from the request. A learner still cannot choose it.
 */
async function repairMissingProfile(user: {
  id: string;
  user_metadata?: Record<string, unknown> | null;
}): Promise<Profile | "schema_missing" | null> {
  let admin;
  try {
    admin = createSupabaseAdminClient();
  } catch {
    logEvent("auth.profile_repair_unavailable");
    return null;
  }

  const rawName = typeof user.user_metadata?.display_name === "string" ? user.user_metadata.display_name.trim() : "";
  const displayName = (rawName || "Learner").slice(0, 80);

  try {
    const { error: insertError } = await withTimeout(
      admin.from("profiles").upsert(
        { id: user.id, display_name: displayName, role: "student", preferred_language: "en" },
        { onConflict: "id", ignoreDuplicates: true },
      ),
      PROFILE_TIMEOUT_MS,
      "profiles.repair.upsert",
    );
    if (insertError) {
      // A migration has not been applied: the caller sends the learner to /setup,
      // which lists what is missing.
      if (isSchemaMissingError(insertError)) return "schema_missing";
      logEvent("auth.profile_repair_failed", { reason: insertError.code ?? "unknown" });
      return null;
    }

    const { data: profile, error: readError } = await withTimeout(
      admin.from("profiles").select(PROFILE_COLUMNS).eq("id", user.id).maybeSingle(),
      PROFILE_TIMEOUT_MS,
      "profiles.repair.read",
    );
    if (readError) {
      if (isSchemaMissingError(readError)) return "schema_missing";
      logEvent("auth.profile_repair_unreadable", { reason: readError.code ?? "unknown" });
      return null;
    }
    if (!profile) {
      logEvent("auth.profile_repair_unreadable", { reason: "unknown" });
      return null;
    }
    logEvent("auth.profile_repaired");
    return profile as Profile;
  } catch {
    // Network error or timeout while repairing. Do not loop or hang.
    logEvent("auth.profile_repair_failed", { reason: "unreachable" });
    return null;
  }
}

/**
 * Read the current session without throwing on a normal signed-out request.
 *
 * Wrapped in React `cache()` so the app layout and the page it wraps share one
 * lookup per request instead of each paying for `getUser()` + the profile read.
 * Safe in any Server Component.
 */
export const getSession = cache(async (): Promise<Session> => {
  // Reading cookies opts the route into dynamic rendering. Without this, a
  // build made before the env vars exist would freeze an "unconfigured"
  // result into a static page.
  await cookies();

  if (!getSupabasePublicEnv()) return { status: "unconfigured" };

  const supabase = await createSupabaseServerClient();

  let user;
  try {
    const { data, error } = await withTimeout(supabase.auth.getUser(), AUTH_TIMEOUT_MS, "auth.getUser");
    if (error) {
      if (isAuthUnreachable(error)) throw new SessionUnavailableError("Supabase Auth did not respond.");
      return { status: "anonymous" };
    }
    user = data.user;
  } catch (error) {
    if (error instanceof SessionUnavailableError) throw error;
    throw new SessionUnavailableError("Supabase Auth did not respond.", { cause: error });
  }
  if (!user) return { status: "anonymous" };

  let profile: Profile | null;
  let profileError: { code?: string | null } | null = null;
  try {
    const { data, error } = await withTimeout(
      supabase.from("profiles").select(PROFILE_COLUMNS).eq("id", user.id).maybeSingle(),
      PROFILE_TIMEOUT_MS,
      "profiles.select",
    );
    if (error) profileError = error;
    profile = (data as Profile | null) ?? null;
  } catch (error) {
    throw new SessionUnavailableError("Profile lookup failed.", { cause: error });
  }

  // The database is behind its migrations (missing table or column): /setup
  // names what is missing instead of showing a dead-end retry screen.
  // redirect() throws, so it is called outside the try above.
  if (profileError) {
    if (isSchemaMissingError(profileError)) {
      logEvent("auth.profile_schema_missing", { reason: profileError.code ?? "unknown" });
      redirect("/setup");
    }
    throw new SessionUnavailableError("Profile lookup failed.");
  }

  if (!profile) {
    const repaired = await repairMissingProfile(user);
    if (repaired === "schema_missing") {
      logEvent("auth.profile_schema_missing", { reason: "repair" });
      redirect("/setup");
    }
    profile = repaired;
    // The user IS signed in, so never report them as signed out: that would
    // bounce them between /login and /home forever. Throw instead, so the
    // route error boundary shows a retry screen.
    if (!profile) {
      logEvent("auth.profile_unavailable");
      throw new ProfileUnavailableError();
    }
  }

  return {
    status: "authenticated",
    userId: user.id,
    email: user.email ?? null,
    profile,
  };
});

/** Require a signed-in user. Redirects otherwise. */
export async function requireSession(): Promise<AuthenticatedSession> {
  const session = await getSession();
  if (session.status === "unconfigured") redirect("/setup");
  if (session.status === "anonymous") redirect("/login");
  return session;
}

/** Require a teacher or admin. Redirects learners to their home. */
export async function requireTeacher(): Promise<AuthenticatedSession> {
  const session = await requireSession();
  if (session.profile.role !== "teacher" && session.profile.role !== "admin") redirect("/home");
  return session;
}

export function isTeacher(role: AppRole): boolean {
  return role === "teacher" || role === "admin";
}

/** Where a user should land after signing in. */
export function homePathFor(role: AppRole): string {
  return isTeacher(role) ? "/teacher" : "/home";
}
