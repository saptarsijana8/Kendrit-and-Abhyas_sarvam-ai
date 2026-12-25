"use server";

import { randomUUID } from "node:crypto";
import { revalidatePath } from "next/cache";
import { redirect } from "next/navigation";
import { requireSession } from "@/lib/auth/session";
import {
  applyMasteryObservation,
  masteryFromRow,
  type MasteryState,
} from "@/lib/learning/mastery";
import { mistakeConfidence, mistakeStatusFor, suggestMistakeCategory } from "@/lib/learning/mistakes";
import { refreshRecommendation } from "@/lib/learning/persist-recommendation";
import { consumeRateLimit } from "@/lib/rate-limit";
import { createSupabaseAdminClient } from "@/lib/supabase/admin";
import { createSupabaseServerClient } from "@/lib/supabase/server";
import type { MistakeCategory } from "@/lib/types";
import { truncate } from "@/lib/utils/format";
import {
  classifyMistakeSchema,
  firstIssue,
  idSchema,
  startPracticeSchema,
  submitAttemptSchema,
} from "@/lib/validation/schemas";

/**
 * TEST — practice.
 *
 * Grading is server-side and server-controlled: the answer key is read with
 * the service-role client inside this action only, and the client can never
 * write a score, a correctness flag or a mastery value.
 */

function practiceRedirect(query: string): never {
  redirect(`/practice?${query}`);
}

/** Start an attempt: snapshot the question list, then open the runner page. */
export async function startPracticeAction(formData: FormData): Promise<void> {
  const parsed = startPracticeSchema.safeParse({
    topicId: formData.get("topicId"),
    assignmentId: formData.get("assignmentId") || null,
  });
  if (!parsed.success) practiceRedirect("error=invalid");

  const session = await requireSession();
  const admin = createSupabaseAdminClient();

  let questionIds: string[] = [];
  let topicId: string | null = parsed.data.topicId ?? null;

  if (parsed.data.assignmentId) {
    const { data: assignment } = await admin
      .from("assignments")
      .select("id, class_id, topic_id, question_ids")
      .eq("id", parsed.data.assignmentId)
      .maybeSingle();
    if (!assignment) practiceRedirect("error=not_found");

    // A learner may only practise an assignment from a class they belong to.
    const { data: membership } = await admin
      .from("class_members")
      .select("class_id")
      .eq("class_id", assignment.class_id)
      .eq("student_id", session.userId)
      .maybeSingle();
    if (!membership) practiceRedirect("error=forbidden");

    questionIds = ((assignment.question_ids ?? []) as string[]).slice(0, 30);
    topicId = (assignment.topic_id as string | null) ?? topicId;
  } else {
    if (!parsed.data.topicId) practiceRedirect("error=invalid");
    const { data: questions } = await admin
      .from("questions")
      .select("id")
      .eq("topic_id", parsed.data.topicId)
      .eq("status", "published")
      .order("difficulty", { ascending: true })
      .limit(10);
    questionIds = (questions ?? []).map((q) => String(q.id));
  }

  if (questionIds.length === 0) practiceRedirect("error=no_questions");

  const { data: attempt, error } = await admin
    .from("quiz_attempts")
    .insert({
      user_id: session.userId,
      topic_id: topicId,
      assignment_id: parsed.data.assignmentId ?? null,
      question_ids: questionIds,
      idempotency_key: randomUUID(),
    })
    .select("id")
    .single();

  if (error || !attempt) practiceRedirect("error=failed");
  redirect(`/practice/${attempt.id}`);
}

export interface SubmitResult {
  ok: boolean;
  error?: string;
}

type OptionRow = { id: string; prompt: string; options: unknown; difficulty: number; topic_id: string | null };

/**
 * Grade a submitted attempt.
 * - ownership is checked against the signed-in user
 * - correctness comes from question_answer_keys (never from the browser)
 * - mastery, mistake patterns, events and the recommendation are updated here
 * - calling it twice returns the already-graded attempt (idempotent)
 */
export async function submitAttemptAction(input: {
  attemptId: string;
  responses: Array<{ questionId: string; answerIndex: number; confidence?: number | null; hintsUsed?: number }>;
}): Promise<SubmitResult> {
  const parsed = submitAttemptSchema.safeParse(input);
  if (!parsed.success) return { ok: false, error: firstIssue(parsed.error) };

  const session = await requireSession();
  const admin = createSupabaseAdminClient();

  try {
    const allowed = await consumeRateLimit(admin, "quizSubmit", session.userId);
    if (!allowed) return { ok: false, error: "That is plenty for now. Please come back in a little while." };
  } catch {
    return { ok: false, error: "Practice is temporarily unavailable. Please try again shortly." };
  }

  const { data: attempt } = await admin
    .from("quiz_attempts")
    .select("id, user_id, topic_id, assignment_id, question_ids, submitted_at")
    .eq("id", parsed.data.attemptId)
    .eq("user_id", session.userId)
    .maybeSingle();

  if (!attempt) return { ok: false, error: "Attempt not found." };
  if (attempt.submitted_at) return { ok: true }; // already graded — nothing more to do

  const questionIds = ((attempt.question_ids ?? []) as string[]).slice(0, 50);
  if (questionIds.length === 0) return { ok: false, error: "This attempt has no questions." };

  const { data: questions } = await admin
    .from("questions")
    .select("id, prompt, options, difficulty, topic_id")
    .in("id", questionIds);
  const { data: keys } = await admin
    .from("question_answer_keys")
    .select("question_id, answer_key, explanation")
    .in("question_id", questionIds);

  const questionById = new Map<string, OptionRow>((questions ?? []).map((q) => [String(q.id), q as OptionRow]));
  const keyByQuestion = new Map<string, { correctIndex: number }>();
  for (const key of keys ?? []) {
    const answerKey = key.answer_key as { correct_index?: unknown } | null;
    const correctIndex = typeof answerKey?.correct_index === "number" ? answerKey.correct_index : -1;
    keyByQuestion.set(String(key.question_id), { correctIndex });
  }

  const seen = new Set<string>();
  const graded = parsed.data.responses
    .filter((response) => {
      if (!questionIds.includes(response.questionId) || seen.has(response.questionId)) return false;
      seen.add(response.questionId);
      return true;
    })
    .map((response) => {
      const correctIndex = keyByQuestion.get(response.questionId)?.correctIndex ?? -1;
      const isCorrect = correctIndex >= 0 && response.answerIndex === correctIndex;
      return {
        attempt_id: parsed.data.attemptId,
        question_id: response.questionId,
        user_id: session.userId,
        answer: { index: response.answerIndex },
        is_correct: isCorrect,
        confidence: response.confidence ?? null,
        hints_used: response.hintsUsed ?? 0,
        mistake_category: isCorrect
          ? null
          : suggestMistakeCategory({ confidence: response.confidence ?? null, hintsUsed: response.hintsUsed ?? 0 }),
      };
    });

  if (graded.length === 0) return { ok: false, error: "No valid answers were submitted." };

  const now = new Date();
  const nowIso = now.toISOString();

  const { error: responseError } = await admin.from("question_responses").insert(graded);
  if (responseError) {
    // A concurrent submit may have won the race (unique attempt_id + question_id).
    const { data: fresh } = await admin
      .from("quiz_attempts")
      .select("submitted_at")
      .eq("id", parsed.data.attemptId)
      .maybeSingle();
    if (fresh?.submitted_at) return { ok: true };
    return { ok: false, error: "Could not save your answers. Please try again." };
  }

  const total = graded.length;
  const correct = graded.filter((row) => row.is_correct).length;

  await admin
    .from("quiz_attempts")
    .update({ submitted_at: nowIso, result_summary: { total, correct, graded_at: nowIso } })
    .eq("id", parsed.data.attemptId)
    .eq("user_id", session.userId);

  // One observed event for the attempt: this is the evidence row.
  const { data: event } = await admin
    .from("learning_events")
    .insert({
      user_id: session.userId,
      event_type: "quiz_answer",
      topic_id: attempt.topic_id ?? null,
      source_id: parsed.data.attemptId,
      observed_data: { attempt_id: parsed.data.attemptId, total, correct, assignment_id: attempt.assignment_id ?? null },
    })
    .select("id")
    .single();
  const eventId = (event?.id as string | undefined) ?? null;

  // --- Mastery, per topic ---------------------------------------------------
  const topicOf = (questionId: string): string | null =>
    (questionById.get(questionId)?.topic_id as string | null) ?? (attempt.topic_id as string | null) ?? null;

  const topicIds = [...new Set(graded.map((row) => topicOf(row.question_id)).filter((id): id is string => Boolean(id)))];
  if (topicIds.length > 0) {
    const { data: existingRows } = await admin
      .from("topic_mastery")
      .select("topic_id, evidence_count, mastery_band, evidence_summary")
      .eq("user_id", session.userId)
      .in("topic_id", topicIds);

    const stateByTopic = new Map<string, MasteryState>();
    for (const row of existingRows ?? []) {
      stateByTopic.set(
        String(row.topic_id),
        masteryFromRow({
          evidence_count: Number(row.evidence_count ?? 0),
          mastery_band: String(row.mastery_band ?? "getting_started"),
          evidence_summary: row.evidence_summary,
        }),
      );
    }

    for (const row of graded) {
      const topic = topicOf(row.question_id);
      if (!topic) continue;
      const current =
        stateByTopic.get(topic) ?? { evidenceCount: 0, band: "getting_started", summary: { score: 0, correct: 0, incorrect: 0 } };
      stateByTopic.set(topic, applyMasteryObservation(current, { correct: row.is_correct, hintsUsed: row.hints_used }));
    }

    for (const [topic, state] of stateByTopic) {
      await admin.from("topic_mastery").upsert(
        {
          user_id: session.userId,
          topic_id: topic,
          evidence_count: state.evidenceCount,
          mastery_band: state.band,
          evidence_summary: state.summary,
          last_practiced_at: nowIso,
          updated_at: nowIso,
        },
        { onConflict: "user_id,topic_id" },
      );
    }
  }

  // --- Mistake patterns, per wrong answer ----------------------------------
  const wrong = graded.filter((row) => !row.is_correct && row.mistake_category);
  for (const row of wrong) {
    const topic = topicOf(row.question_id);
    const category = row.mistake_category as MistakeCategory;
    if (!topic) continue;

    const { data: existing } = await admin
      .from("mistake_patterns")
      .select("id, evidence_event_ids")
      .eq("user_id", session.userId)
      .eq("topic_id", topic)
      .eq("category", category)
      .in("status", ["tentative", "confirmed"])
      .limit(1)
      .maybeSingle();

    if (existing) {
      const evidence = [...((existing.evidence_event_ids ?? []) as string[])];
      if (eventId) evidence.push(eventId);
      const count = evidence.length;
      await admin
        .from("mistake_patterns")
        .update({
          evidence_event_ids: evidence,
          confidence: mistakeConfidence(count),
          status: mistakeStatusFor(count),
          last_seen_at: nowIso,
        })
        .eq("id", existing.id)
        .eq("user_id", session.userId);
    } else {
      await admin.from("mistake_patterns").insert({
        user_id: session.userId,
        topic_id: topic,
        category,
        description: `A ${category.replace("_", " ")} has shown up in recent answers.`,
        evidence_event_ids: eventId ? [eventId] : [],
        confidence: mistakeConfidence(1),
        status: "tentative",
        first_seen_at: nowIso,
        last_seen_at: nowIso,
      });
    }
  }

  await refreshRecommendation(admin, session.userId);

  revalidatePath(`/practice/${parsed.data.attemptId}`);
  revalidatePath("/home");
  revalidatePath("/journey");

  return { ok: true };
}

/** Let the learner correct the suggested category of one wrong answer. */
export async function classifyMistakeAction(input: { responseId: string; category: string }): Promise<SubmitResult> {
  const parsed = classifyMistakeSchema.safeParse(input);
  if (!parsed.success) return { ok: false, error: firstIssue(parsed.error) };

  const session = await requireSession();
  const admin = createSupabaseAdminClient();

  const { data: response } = await admin
    .from("question_responses")
    .select("id, user_id, is_correct, attempt_id")
    .eq("id", parsed.data.responseId)
    .eq("user_id", session.userId)
    .maybeSingle();

  if (!response) return { ok: false, error: "Answer not found." };
  if (response.is_correct) return { ok: false, error: "This answer was correct." };

  const { error } = await admin
    .from("question_responses")
    .update({ mistake_category: parsed.data.category })
    .eq("id", response.id)
    .eq("user_id", session.userId);
  if (error) return { ok: false, error: "Could not update the category." };

  revalidatePath(`/practice/${response.attempt_id}`);
  return { ok: true };
}

/** Turn a missed question into a revision card. */
export async function createCardFromMistakeAction(input: { responseId: string }): Promise<SubmitResult> {
  const id = idSchema.safeParse(input.responseId);
  if (!id.success) return { ok: false, error: "Invalid answer." };

  const session = await requireSession();
  const admin = createSupabaseAdminClient();

  const { data: response } = await admin
    .from("question_responses")
    .select("id, user_id, question_id, is_correct, attempt_id")
    .eq("id", id.data)
    .eq("user_id", session.userId)
    .maybeSingle();
  if (!response) return { ok: false, error: "Answer not found." };
  if (response.is_correct) return { ok: false, error: "Only a missed question can become a card." };

  const { data: question } = await admin
    .from("questions")
    .select("id, prompt, options, topic_id")
    .eq("id", response.question_id)
    .maybeSingle();
  const { data: key } = await admin
    .from("question_answer_keys")
    .select("answer_key, explanation")
    .eq("question_id", response.question_id)
    .maybeSingle();

  if (!question) return { ok: false, error: "Question not found." };

  const options = (question.options ?? []) as string[];
  const correctIndex = Number((key?.answer_key as { correct_index?: unknown } | null)?.correct_index ?? -1);
  const correctText = correctIndex >= 0 ? options[correctIndex] : undefined;

  const back = truncate([correctText ? `Answer: ${correctText}` : null, (key?.explanation as string | undefined) ?? null].filter(Boolean).join(" "), 600);

  const { data: card, error } = await admin
    .from("flashcards")
    .insert({
      user_id: session.userId,
      topic_id: question.topic_id ?? null,
      front: truncate(String(question.prompt), 300),
      back: back || "Review this question with your teacher.",
      source_type: "mistake",
      fsrs_state: {},
      due_at: new Date().toISOString(),
    })
    .select("id")
    .single();

  if (error || !card) return { ok: false, error: "Could not save the card." };

  await admin.from("learning_events").insert({
    user_id: session.userId,
    event_type: "card_created",
    topic_id: question.topic_id ?? null,
    source_id: card.id,
    observed_data: { source: "mistake", response_id: response.id },
  });

  await refreshRecommendation(admin, session.userId);

  revalidatePath(`/practice/${response.attempt_id}`);
  revalidatePath("/recall");
  return { ok: true };
}

/** Used by the runner after a successful submit to re-render the result view. */
export async function getAttemptStatusAction(attemptId: string): Promise<{ submitted: boolean }> {
  const id = idSchema.safeParse(attemptId);
  if (!id.success) return { submitted: false };

  const session = await requireSession();
  const supabase = await createSupabaseServerClient();
  const { data } = await supabase
    .from("quiz_attempts")
    .select("submitted_at")
    .eq("id", id.data)
    .eq("user_id", session.userId)
    .maybeSingle();

  return { submitted: Boolean(data?.submitted_at) };
}
