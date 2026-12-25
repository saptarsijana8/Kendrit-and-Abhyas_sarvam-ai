"use server";

import { revalidatePath } from "next/cache";
import { requireSession } from "@/lib/auth/session";
import { applyReview, describeNextReview, serializeCardState, type ReviewRating } from "@/lib/learning/fsrs";
import { refreshRecommendation } from "@/lib/learning/persist-recommendation";
import { logEvent } from "@/lib/log";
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

  try {
    const allowed = await consumeRateLimit(admin, "createCard", session.userId);
    if (!allowed) return { error: "You have added a lot of cards in the last hour. Take a short pause and try again soon." };
  } catch {
    return { error: "Cards are temporarily unavailable. Please try again shortly." };
  }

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

  const { error: eventError } = await admin.from("learning_events").insert({
    user_id: session.userId,
    event_type: "card_created",
    topic_id: parsed.data.topicId ?? null,
    source_id: card.id,
    observed_data: { source: "personal" },
  });
  if (eventError) logEvent("card.create_event_failed", { reason: eventError.code ?? "unknown" });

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
  /**
   * True when the card changed between reading it and saving the review
   * (another tab, a double tap). Nothing was written; the UI reloads the card.
   */
  conflict?: boolean;
}

/**
 * Grade one card. Ownership is checked against the signed-in user; the FSRS
 * state, the review log and the learning event are written together inside one
 * database function (`record_card_review`), which locks the card row first.
 * A partial write is therefore impossible (audit finding C-1).
 *
 * Concurrency (finding C-3): the card is read with its `fsrs_revision`, the
 * next state is computed from that snapshot, and both the revision and the
 * state we read are passed back. The database compares them under the row lock
 * and returns `conflict` instead of writing if anything changed meanwhile —
 * so a stale calculation can never overwrite a newer FSRS state.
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
    .select("id, user_id, fsrs_state, due_at, suspended, fsrs_revision")
    .eq("id", parsed.data.cardId)
    .eq("user_id", session.userId)
    .maybeSingle();

  if (!card) return { ok: false, error: "Card not found." };

  const now = new Date();
  // Compute from the snapshot we read. If the card moves on before the write
  // lands, the database rejects this calculation (see the RPC).
  const { card: nextCard, log } = applyReview(card.fsrs_state, parsed.data.rating as ReviewRating, now);

  const { data, error } = await admin.rpc("record_card_review", {
    p_user_id: session.userId,
    p_card_id: card.id,
    p_rating: parsed.data.rating,
    p_expected_revision: card.fsrs_revision as number,
    p_expected_state: card.fsrs_state,
    p_fsrs_state: serializeCardState(nextCard),
    p_due_at: nextCard.due.toISOString(),
    p_scheduler_result: log,
    p_observed_data: {
      card_id: card.id,
      rating: parsed.data.rating,
      scheduled_days: nextCard.scheduled_days,
      state: nextCard.state,
    },
  });

  if (error) return { ok: false, error: "Could not save your review. Please try again." };

  const status = (data as { status?: string } | null)?.status;

  if (status === "conflict") {
    // Nothing was written. The card was reviewed somewhere else in the
    // meantime — the learner's list is reloaded with the current state.
    return {
      ok: false,
      conflict: true,
      error: "This card was just reviewed somewhere else. We have refreshed your list — please try again.",
    };
  }

  if (status === "not_found") return { ok: false, error: "Card not found." };
  if (status !== "ok") return { ok: false, error: "Could not save your review. Please try again." };

  await refreshRecommendation(admin, session.userId);

  revalidatePath("/recall");
  revalidatePath("/home");

  return {
    ok: true,
    dueAt: nextCard.due.toISOString(),
    nextReview: describeNextReview(nextCard.due, now),
  };
}
