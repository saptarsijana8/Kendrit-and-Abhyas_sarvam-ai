"use server";

import { revalidatePath } from "next/cache";
import { requireSession } from "@/lib/auth/session";
import { createSupabaseAdminClient } from "@/lib/supabase/admin";
import { createSupabaseServerClient } from "@/lib/supabase/server";
import { focusSessionSchema, setIntentionSchema, updateProfileSchema } from "@/lib/validation/schemas";

/** Daily intention — a small, learner-chosen goal. Stored on the profile. */
export async function setIntentionAction(formData: FormData): Promise<void> {
  const parsed = setIntentionSchema.safeParse({ intention: formData.get("intention") });
  if (!parsed.success) return;

  const session = await requireSession();
  const supabase = await createSupabaseServerClient();

  // Column-level grant: a learner may only touch their own preference columns.
  await supabase.from("profiles").update({ daily_intention: parsed.data.intention }).eq("id", session.userId);

  try {
    const admin = createSupabaseAdminClient();
    await admin.from("learning_events").insert({
      user_id: session.userId,
      event_type: "intention_set",
      observed_data: { intention: parsed.data.intention },
    });
  } catch {
    // Evidence is best-effort here; the preference itself is saved.
  }

  revalidatePath("/home");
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

/** First-run onboarding: name, language and a small daily intention. */
export async function completeOnboardingAction(formData: FormData): Promise<void> {
  const parsed = updateProfileSchema.safeParse({
    displayName: formData.get("displayName"),
    preferredLanguage: formData.get("preferredLanguage"),
    dailyIntention: formData.get("dailyIntention") || null,
  });
  if (!parsed.success) return;

  const session = await requireSession();
  const supabase = await createSupabaseServerClient();

  await supabase
    .from("profiles")
    .update({
      display_name: parsed.data.displayName,
      preferred_language: parsed.data.preferredLanguage,
      daily_intention: parsed.data.dailyIntention,
      onboarding_completed_at: new Date().toISOString(),
    })
    .eq("id", session.userId);

  try {
    const admin = createSupabaseAdminClient();
    await admin.from("learning_events").insert({
      user_id: session.userId,
      event_type: "onboarding_completed",
      observed_data: { language: parsed.data.preferredLanguage },
    });
  } catch {
    // non-critical
  }

  revalidatePath("/", "layout");
}
