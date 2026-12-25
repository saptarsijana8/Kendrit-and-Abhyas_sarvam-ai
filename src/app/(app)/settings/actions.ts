"use server";

import { revalidatePath } from "next/cache";
import { requireSession } from "@/lib/auth/session";
import { consumeRateLimit } from "@/lib/rate-limit";
import { createSupabaseAdminClient } from "@/lib/supabase/admin";
import { createSupabaseServerClient } from "@/lib/supabase/server";
import { firstIssue, joinClassSchema, updateProfileSchema } from "@/lib/validation/schemas";

export interface SettingsState {
  saved?: boolean;
  error?: string;
}

/** Name, language and daily intention — the learner's own confirmed preferences. */
export async function updateProfileAction(_prev: SettingsState, formData: FormData): Promise<SettingsState> {
  const parsed = updateProfileSchema.safeParse({
    displayName: formData.get("displayName"),
    preferredLanguage: formData.get("preferredLanguage"),
    dailyIntention: formData.get("dailyIntention") || null,
  });
  if (!parsed.success) return { error: firstIssue(parsed.error) };

  const session = await requireSession();
  const supabase = await createSupabaseServerClient();

  // The database only lets a signed-in user update these exact columns of
  // their own row (migration 0002, section 2). `role` is not among them.
  const { error } = await supabase
    .from("profiles")
    .update({
      display_name: parsed.data.displayName,
      preferred_language: parsed.data.preferredLanguage,
      daily_intention: parsed.data.dailyIntention,
    })
    .eq("id", session.userId);

  if (error) return { error: "Could not save your settings. Please try again." };

  revalidatePath("/", "layout");
  return { saved: true };
}

export interface JoinState {
  joined?: string;
  error?: string;
}

/**
 * Join a class with a code. The code is never compared in the browser, the
 * attempt is rate limited, and membership is inserted by the server only
 * (there is no client INSERT policy on class_members).
 */
export async function joinClassAction(_prev: JoinState, formData: FormData): Promise<JoinState> {
  const parsed = joinClassSchema.safeParse({ code: formData.get("code") });
  if (!parsed.success) return { error: firstIssue(parsed.error) };

  const session = await requireSession();
  const admin = createSupabaseAdminClient();

  try {
    const allowed = await consumeRateLimit(admin, "joinClass", session.userId);
    if (!allowed) return { error: "Too many attempts. Please wait a few minutes and try again." };
  } catch {
    return { error: "Joining is temporarily unavailable. Please try again shortly." };
  }

  const { data: klass } = await admin
    .from("classes")
    .select("id, name, archived_at, join_code_expires_at")
    .eq("join_code", parsed.data.code)
    .maybeSingle();

  const expired =
    klass?.join_code_expires_at && new Date(klass.join_code_expires_at as string).getTime() < Date.now();

  if (!klass || klass.archived_at || expired) {
    // One generic message: do not reveal whether a code ever existed.
    return { error: "That code was not recognised. Check it with your teacher." };
  }

  const { error } = await admin
    .from("class_members")
    .upsert({ class_id: klass.id, student_id: session.userId }, { onConflict: "class_id,student_id", ignoreDuplicates: true });

  if (error) return { error: "Could not join the class. Please try again." };

  revalidatePath("/practice");
  revalidatePath("/settings");
  return { joined: String(klass.name) };
}
