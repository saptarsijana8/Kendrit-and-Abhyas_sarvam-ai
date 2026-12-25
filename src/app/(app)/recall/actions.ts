"use server";

import { revalidatePath } from "next/cache";
import { requireSession } from "@/lib/auth/session";
import { applyReview, describeNextReview, parseCardState, serializeCardState, type ReviewRating } from "@/lib/learning/fsrs";
import { refreshRecommendation } from "@/lib/learning/persist-recommendation";
import { consumeRateLimit } from "@/lib/rate-limit";
import { createSupabaseAdminClient } from "@/lib/supabase/admin";
import { flashcardSchema, firstIssue, reviewSchema } from "@/lib/validation/schemas";

export interface CreateCardState {
  saved?: boolean;
  error?: string;
}

/** A learner writes their own card. FSRS state is always created by the server. */
export async function createFlashcardAction(_prev: CreateCardState, formData: FormData): Promise<CreateCardState> {
  const parsed = flashcardSchema.safeParse({
    front: formData.get("front"),
    back: formData.get("back"),
    topicId: formData.get("topicId") || null,
  });
  if (!parsed.success) return { error: firstIssue(parsed.error) };

  const session = await requireSession();
  const admin = createSupabaseAdminClient();

  const now = new Date();
  const { data: card, error } = await admin
    .from("flashcards")
    .insert({
      user_id: session.userId,
      topic_id: parsed.data.topicId ?? null,
      front: parsed.data.front,
      back: parsed.data.back,
      source_type: "personal",
      fsrs_state: {},
      due_at: now.toISOString(),
    })
    .select("id")
    .single();

  if (error || !card) return { error: "Could not save the card. Please try again." };

  await admin.from("learning_events").insert({
    user_id: session.userId,
    event_type: "card_created",
    topic_id: parsed.data.topicId ?? null,
    source_id: card.id,
    observed_data: { source: "personal" },
  });

  await refreshRecommendation(admin, session.userId);

  revalidatePath("/recall");
  revalidatePath("/home");
  return { saved: true };
}

export interface ReviewResult {
  ok: boolean;
  dueAt?: string;
  nextReview?: string;
  error?: string;
}

/**
 * Grade one card. Ownership is checked against the signed-in user; the FSRS
 * state and the review log are written by the server, never by the client.
 */
export async function reviewCardAction(input: { cardId: string; rating: number }): Promise<ReviewResult> {
  const parsed = reviewSchema.safeParse(input);
  if (!parsed.success) return { ok: false, error: "Invalid review." };

  const session = await requireSession();
  const admin = createSupabaseAdminClient();

  try {
    const allowed = await consumeRateLimit(admin, "cardReview", session.userId);
    if (!allowed) return { ok: false, error: "That is plenty for now. Please take a short break." };
  } catch {
    return { ok: false, error: "Reviews are temporarily unavailable. Please try again shortly." };
  }

  const { data: card } = await admin
    .from("flashcards")
    .select("id, user_id, fsrs_state, due_at, suspended")
    .eq("id", parsed.data.cardId)
    .eq("user_id", session.userId)
    .maybeSingle();

  if (!card) return { ok: false, error: "Card not found." };

  const now = new Date();
  const { card: nextCard, log } = applyReview(card.fsrs_state, parsed.data.rating as ReviewRating, now);

  const { error: updateError } = await admin
    .from("flashcards")
    .update({ fsrs_state: serializeCardState(nextCard), due_at: nextCard.due.toISOString() })
    .eq("id", card.id)
    .eq("user_id", session.userId);

  if (updateError) return { ok: false, error: "Could not save your review. Please try again." };

  await admin.from("review_logs").insert({
    card_id: card.id,
    user_id: session.userId,
    rating: parsed.data.rating,
    reviewed_at: now.toISOString(),
    scheduler_result: log,
  });

  await admin.from("learning_events").insert({
    user_id: session.userId,
    event_type: "flashcard_review",
    source_id: card.id,
    observed_data: {
      card_id: card.id,
      rating: parsed.data.rating,
      scheduled_days: nextCard.scheduled_days,
      state: nextCard.state,
    },
  });

  await refreshRecommendation(admin, session.userId);

  revalidatePath("/recall");
  revalidatePath("/home");

  return {
    ok: true,
    dueAt: nextCard.due.toISOString(),
    nextReview: describeNextReview(nextCard.due, now),
  };
}

/** Used by the review screen to show what the stored state looks like (tests). */
export async function previewNextDue(fsrsState: unknown, now: Date = new Date()): Promise<string> {
  const card = parseCardState(fsrsState, now);
  return card.due.toISOString();
}
