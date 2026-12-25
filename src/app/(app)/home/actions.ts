"use server";

import { revalidatePath } from "next/cache";
import { requireSession } from "@/lib/auth/session";
import { logEvent } from "@/lib/log";
import { createSupabaseAdminClient } from "@/lib/supabase/admin";
import { createSupabaseServerClient } from "@/lib/supabase/server";
import { firstIssue, focusSessionSchema, setIntentionSchema, updateProfileSchema } from "@/lib/validation/schemas";

export interface IntentionState {
  saved?: boolean;
  error?: string;
}

/**
 * Daily intention — a small, learner-chosen goal. Stored on the profile.
 * Returns a state so the form can tell the truth when the write fails
 * (audit finding H-5).
 */
export async function setIntentionAction(_prev: IntentionState, formData: FormData): Promise<IntentionState> {
  const parsed = setIntentionSchema.safeParse({ intention: formData.get("intention") });
  if (!parsed.success) return { error: "Please pick a goal first." };

  const session = await requireSession();
  const supabase = await createSupabaseServerClient();

  // Column-level grant: a learner may only touch their own preference columns.
  const { error } = await supabase
    .from("profiles")
    .update({ daily_intention: parsed.data.intention })
    .eq("id", session.userId);

  if (error) return { error: "Could not save your intention. Please try again." };

  try {
    const admin = createSupabaseAdminClient();
    const { error: eventError } = await admin.from("learning_events").insert({
      user_id: session.userId,
      event_type: "intention_set",
      observed_data: { intention: parsed.data.intention },
    });
    if (eventError) logEvent("intention.event_failed", { reason: eventError.code ?? "unknown" });
  } catch {
    // The preference itself is saved; the evidence row is best-effort.
    logEvent("intention.event_failed", { reason: "admin_unavailable" });
  }

  revalidatePath("/home");
  return { saved: true };
}

export interface FocusResult {
  ok: boolean;
}

/** Record a completed focus session as observed learning history. */
export async function recordFocusSession(input: { minutes: number }): Promise<FocusResult> {
  const parsed = focusSessionSchema.safeParse(input);
  if (!parsed.success) return { ok: false };

  const session = await requireSession();
  const admin = createSupabaseAdminClient();

  const { error } = await admin.from("learning_events").insert({
    user_id: session.userId,
    event_type: "focus_session",
    observed_data: { minutes: parsed.data.minutes },
  });

  if (error) return { ok: false };
  revalidatePath("/home");
  revalidatePath("/journey");
  return { ok: true };
}

export interface OnboardingState {
  saved?: boolean;
  error?: string;
}

/**
 * First-run onboarding: name, language and a small daily intention.
 * Only records the completion event when the profile update succeeded
 * (audit finding H-6).
 */
export async function completeOnboardingAction(_prev: OnboardingState, formData: FormData): Promise<OnboardingState> {
  const parsed = updateProfileSchema.safeParse({
    displayName: formData.get("displayName"),
    preferredLanguage: formData.get("preferredLanguage"),
    dailyIntention: formData.get("dailyIntention") || null,
  });
  if (!parsed.success) return { error: firstIssue(parsed.error) };

  const session = await requireSession();
  const supabase = await createSupabaseServerClient();

  const { error } = await supabase
    .from("profiles")
    .update({
      display_name: parsed.data.displayName,
      preferred_language: parsed.data.preferredLanguage,
      daily_intention: parsed.data.dailyIntention,
      onboarding_completed_at: new Date().toISOString(),
    })
    .eq("id", session.userId);

  if (error) return { error: "Could not save your details. Please try again." };

  try {
    const admin = createSupabaseAdminClient();
    const { error: eventError } = await admin.from("learning_events").insert({
      user_id: session.userId,
      event_type: "onboarding_completed",
      observed_data: { language: parsed.data.preferredLanguage },
    });
    if (eventError) logEvent("onboarding.event_failed", { reason: eventError.code ?? "unknown" });
  } catch {
    // non-critical
  }

  revalidatePath("/", "layout");
  return { saved: true };
}
