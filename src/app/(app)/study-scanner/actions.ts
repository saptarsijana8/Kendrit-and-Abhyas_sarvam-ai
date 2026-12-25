"use server";

import { randomUUID } from "node:crypto";
import { revalidatePath } from "next/cache";
import { z } from "zod";
import { getSession } from "@/lib/auth/session";
import { refreshRecommendation } from "@/lib/learning/persist-recommendation";
import { logEvent } from "@/lib/log";
import { consumeRateLimit } from "@/lib/rate-limit";
import { createSupabaseAdminClient } from "@/lib/supabase/admin";
import { generatedQuizSchema } from "@/lib/study-pack/questions";

/**
 * Study Scanner → RECALL.
 *
 * The scanner runs without a session (it is part of the public playground), so
 * this action checks the session itself instead of using requireSession().
 * It writes only the signed-in user's own flashcards: user_id comes from the
 * session, never from the request. FSRS state is left empty so the existing
 * scheduler treats the cards like any other new card (due now).
 *
 * source_type = 'study_scanner' needs migration 0007.
 */

const packCardsSchema = z.object({
  cards: z
    .array(
      z.object({
        front: z.string().trim().min(1).max(300),
        back: z.string().trim().min(1).max(600),
      }),
    )
    .min(1, "There are no flashcards to save.")
    .max(40, "Save at most 40 cards at a time."),
});

export interface SaveToRecallResult {
  saved?: number;
  error?: string;
}

export async function saveStudyPackAction(input: { cards: Array<{ front: string; back: string }> }): Promise<SaveToRecallResult> {
  const session = await getSession();
  if (session.status === "unconfigured") {
    return { error: "Saving to RECALL needs the database to be configured. The scanner itself still works." };
  }
  if (session.status !== "authenticated") {
    return { error: "Sign in to save flashcards to RECALL." };
  }

  const parsed = packCardsSchema.safeParse(input);
  if (!parsed.success) {
    return { error: parsed.error.issues[0]?.message ?? "The study pack has no valid flashcards to save." };
  }

  let admin;
  try {
    admin = createSupabaseAdminClient();
  } catch {
    return { error: "Saving is temporarily unavailable. Please try again shortly." };
  }

  try {
    const allowed = await consumeRateLimit(admin, "createCard", session.userId);
    if (!allowed) return { error: "You have added a lot of cards in the last hour. Take a short pause and try again soon." };
  } catch {
    return { error: "Saving is temporarily unavailable. Please try again shortly." };
  }

  const now = new Date().toISOString();
  const rows = parsed.data.cards.map((card) => ({
    user_id: session.userId,
    topic_id: null,
    front: card.front,
    back: card.back,
    source_type: "study_scanner",
    fsrs_state: {},
    due_at: now,
  }));

  const { data: inserted, error } = await admin.from("flashcards").insert(rows).select("id");
  if (error || !inserted || inserted.length === 0) {
    logEvent("study_scanner.save_failed", { reason: error?.code ?? "unknown" });
    return { error: "Could not save the cards. Please try again." };
  }

  const { error: eventError } = await admin.from("learning_events").insert(
    inserted.map((row) => ({
      user_id: session.userId,
      event_type: "card_created",
      topic_id: null,
      source_id: row.id as string,
      observed_data: { source: "study_scanner" },
    })),
  );
  if (eventError) logEvent("study_scanner.card_event_failed", { reason: eventError.code ?? "unknown" });

  await refreshRecommendation(admin, session.userId);

  revalidatePath("/recall");
  revalidatePath("/home");
  return { saved: inserted.length };
}

/* ────────────────────────────────────────────────────────────────────────────
 * Study Scanner → TEST
 *
 * The scanner asks Token Factory for multiple-choice questions with an
 * explanation, the client validates them, and this action stores them as
 * questions + answer keys and opens a normal quiz attempt. Grading stays with
 * the existing server-side submit_quiz_attempt function — the model never
 * decides the score.
 *
 * The questions are created as drafts owned by the student (created_by), so
 * they are visible to that student (RLS: created_by = auth.uid()) and do not
 * enter the published catalogue.
 * ──────────────────────────────────────────────────────────────────────────── */

export interface CreatePracticeTestResult {
  attemptId?: string;
  created?: number;
  error?: string;
}

export async function createPracticeTestAction(input: {
  questions: Array<{ prompt: string; options: string[]; correctIndex: number; explanation: string }>;
  difficulty?: number;
  language?: string;
}): Promise<CreatePracticeTestResult> {
  const session = await getSession();
  if (session.status === "unconfigured") return { error: "Practice tests need the database to be configured." };
  if (session.status !== "authenticated") return { error: "Sign in to generate a practice test." };

  const parsed = generatedQuizSchema.safeParse(input);
  if (!parsed.success) {
    return { error: parsed.error.issues[0]?.message ?? "The generated questions are not valid." };
  }

  let admin;
  try {
    admin = createSupabaseAdminClient();
  } catch {
    return { error: "Practice tests are temporarily unavailable. Please try again shortly." };
  }

  try {
    const allowed = await consumeRateLimit(admin, "startPractice", session.userId);
    if (!allowed) return { error: "You have started a lot of practice tests recently. Take a short pause and try again soon." };
  } catch {
    return { error: "Practice tests are temporarily unavailable. Please try again shortly." };
  }

  const difficulty = parsed.data.difficulty ?? 2;
  const language = parsed.data.language ?? "en";

  const { data: inserted, error } = await admin
    .from("questions")
    .insert(
      parsed.data.questions.map((question) => ({
        topic_id: null,
        prompt: question.prompt,
        options: question.options,
        explanation: question.explanation,
        language,
        difficulty,
        status: "draft",
        created_by: session.userId,
      })),
    )
    .select("id");
  if (error || !inserted || inserted.length === 0) {
    logEvent("study_scanner.test_questions_failed", { reason: error?.code ?? "unknown" });
    return { error: "Could not save the practice questions. Please try again." };
  }

  const questionIds = inserted.map((row) => row.id as string);

  const { error: keyError } = await admin.from("question_answer_keys").insert(
    questionIds.map((questionId, index) => ({
      question_id: questionId,
      answer_key: { correct_index: parsed.data.questions[index]?.correctIndex ?? -1 },
      solution: parsed.data.questions[index]?.explanation ?? null,
    })),
  );
  if (keyError) {
    // Without an answer key the attempt cannot be graded: remove the questions.
    await admin.from("questions").delete().in("id", questionIds).eq("created_by", session.userId);
    logEvent("study_scanner.test_keys_failed", { reason: keyError.code ?? "unknown" });
    return { error: "Could not save the practice questions. Please try again." };
  }

  const { data: attempt, error: attemptError } = await admin
    .from("quiz_attempts")
    .insert({
      user_id: session.userId,
      topic_id: null,
      assignment_id: null,
      question_ids: questionIds,
      idempotency_key: randomUUID(),
    })
    .select("id")
    .single();
  if (attemptError || !attempt) {
    logEvent("study_scanner.test_attempt_failed", { reason: attemptError?.code ?? "unknown" });
    return { error: "Could not start the practice test. Please try again." };
  }

  revalidatePath("/practice");
  return { attemptId: attempt.id as string, created: questionIds.length };
}
