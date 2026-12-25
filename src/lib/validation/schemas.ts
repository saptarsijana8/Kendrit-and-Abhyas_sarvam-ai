import { z } from "zod";
import { DAILY_INTENTIONS, LANGUAGES, MISTAKE_CATEGORIES, TUTOR_MODES } from "@/lib/types";
import { normaliseJoinCode } from "@/lib/utils/join-code";

/**
 * Every server entry point validates its input with one of these schemas.
 * Nothing the browser sends is trusted beyond what is declared here.
 */

export const emailSchema = z.string().trim().toLowerCase().pipe(z.email()).pipe(z.string().max(254));

export const signUpSchema = z.object({
  email: emailSchema,
  password: z.string().min(8, "Use at least 8 characters.").max(200),
  displayName: z.string().trim().min(1, "Please add a name.").max(80),
});

export const signInSchema = z.object({
  email: emailSchema,
  password: z.string().min(1).max(200),
});

/**
 * Used for both the "forgot password" email field and the "new password"
 * field — the caller picks the field, this only validates its shape.
 */
export const resetPasswordSchema = z.object({
  email: emailSchema.optional(),
  password: z.string().min(8, "Use at least 8 characters.").max(200).optional(),
});

export const updateProfileSchema = z.object({
  displayName: z.string().trim().min(1).max(80),
  preferredLanguage: z.enum(LANGUAGES),
  dailyIntention: z.enum(DAILY_INTENTIONS).nullable(),
});

export const setIntentionSchema = z.object({
  intention: z.enum(DAILY_INTENTIONS),
});

export const focusSessionSchema = z.object({
  minutes: z.number().int().min(1).max(180),
});

export const createConversationSchema = z.object({
  firstMessage: z.string().trim().min(1).max(2000),
  mode: z.enum(TUTOR_MODES).default("hint"),
  language: z.enum(LANGUAGES).optional(),
  topicId: z.uuid().optional(),
});

export const tutorRequestSchema = z.object({
  conversationId: z.uuid(),
  message: z.string().trim().min(1, "Write a question first.").max(2000),
  mode: z.enum(TUTOR_MODES).default("hint"),
  /**
   * Set when the user message was already stored (the first question of a new
   * conversation). The route then reuses that row instead of inserting another.
   */
  existingMessageId: z.uuid().optional(),
});

export const flashcardSchema = z.object({
  front: z.string().trim().min(1, "Add the front of the card.").max(300),
  back: z.string().trim().min(1, "Add the back of the card.").max(600),
  topicId: z.uuid().nullable().optional(),
});

export const reviewSchema = z.object({
  cardId: z.uuid(),
  rating: z.number().int().min(1).max(4),
});

const emptyToNull = (value: unknown) => (value === "" ? null : value);

export const startPracticeSchema = z
  .object({
    // The assignment form posts topicId="" when the assignment has no topic.
    topicId: z.preprocess(emptyToNull, z.uuid().nullable().optional()),
    assignmentId: z.preprocess(emptyToNull, z.uuid().nullable().optional()),
  })
  .refine((value) => Boolean(value.topicId || value.assignmentId), { message: "Choose a topic or an assignment." });

export const attemptResponseSchema = z.object({
  questionId: z.uuid(),
  answerIndex: z.number().int().min(0).max(20),
  confidence: z.number().int().min(1).max(5).nullable().optional(),
  hintsUsed: z.number().int().min(0).max(20).default(0),
});

export const submitAttemptSchema = z.object({
  attemptId: z.uuid(),
  responses: z.array(attemptResponseSchema).min(1).max(50),
});

export const classifyMistakeSchema = z.object({
  responseId: z.uuid(),
  category: z.enum(MISTAKE_CATEGORIES),
});

export const createReportSchema = z.object({
  messageId: z.uuid(),
  category: z.enum(["incorrect", "unsafe", "unclear", "other"]),
  details: z.string().trim().max(500).optional(),
});

export const createClassSchema = z.object({
  name: z.string().trim().min(2, "Give the class a name.").max(80),
});

export const joinClassSchema = z.object({
  // People type codes with spaces and dashes ("abcd 2345"); normalise first.
  code: z.preprocess(
    (value) => (typeof value === "string" ? normaliseJoinCode(value) : value),
    z.string().regex(/^[A-Z0-9]{8}$/, "That code does not look right."),
  ),
});

export const createAssignmentSchema = z.object({
  classId: z.uuid(),
  title: z.string().trim().min(2).max(120),
  instructions: z.string().trim().max(1000).optional(),
  topicId: z.uuid().nullable().optional(),
  questionIds: z.array(z.uuid()).min(1, "Pick at least one question.").max(50),
  /**
   * <input type="datetime-local"> sends "2026-12-31T10:00" — no seconds and no
   * zone. Accept any string here and parse it with parseDueAt() in the action;
   * an unparseable value is rejected there.
   */
  dueAt: z.string().trim().max(40).nullable().optional(),
});

/**
 * Turn a form value into an ISO instant, or null. Returns undefined when the
 * value is present but not a valid date, so the caller can show an error.
 */
export function parseDueAt(value: string | null | undefined): string | null | undefined {
  if (value === null || value === undefined || value.trim() === "") return null;
  const date = new Date(value);
  if (Number.isNaN(date.getTime())) return undefined;
  return date.toISOString();
}

export const createMaterialSchema = z.object({
  topicId: z.uuid(),
  title: z.string().trim().min(2).max(160),
  body: z.string().trim().min(10).max(20000),
  language: z.enum(LANGUAGES).default("en"),
});

export const createQuestionSchema = z.object({
  topicId: z.uuid(),
  prompt: z.string().trim().min(5).max(1000),
  options: z.array(z.string().trim().min(1).max(300)).min(2).max(6),
  correctIndex: z.number().int().min(0).max(5),
  explanation: z.string().trim().min(1).max(2000),
  difficulty: z.number().int().min(1).max(5).default(1),
});

export const updateReportSchema = z.object({
  reportId: z.uuid(),
  status: z.enum(["open", "reviewing", "resolved", "dismissed"]),
});

export const idSchema = z.uuid();

/** Format a ZodError into a short message safe to show the user. */
export function firstIssue(error: z.ZodError): string {
  const issue = error.issues[0];
  if (!issue) return "Please check the form and try again.";
  return issue.message;
}
