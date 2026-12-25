import "server-only";
import { cookies } from "next/headers";
import { redirect } from "next/navigation";
import { getSupabasePublicEnv } from "@/lib/env";
import { createSupabaseServerClient } from "@/lib/supabase/server";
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

/** Read the current session without throwing. Safe in any Server Component. */
export async function getSession(): Promise<Session> {
  // Reading cookies opts the route into dynamic rendering. Without this, a
  // build made before the env vars exist would freeze an "unconfigured"
  // result into a static page.
  await cookies();

  if (!getSupabasePublicEnv()) return { status: "unconfigured" };

  const supabase = await createSupabaseServerClient();
  const {
    data: { user },
  } = await supabase.auth.getUser();
  if (!user) return { status: "anonymous" };

  const { data: profile } = await supabase.from("profiles").select(PROFILE_COLUMNS).eq("id", user.id).maybeSingle();
  if (!profile) return { status: "anonymous" };

  return {
    status: "authenticated",
    userId: user.id,
    email: user.email ?? null,
    profile: profile as Profile,
  };
}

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
