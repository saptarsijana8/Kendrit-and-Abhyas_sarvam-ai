/** Shared domain types (kept hand-written; the schema is in supabase/migrations). */

export const LANGUAGES = ["en", "hi", "bn", "ta"] as const;
export type LanguageCode = (typeof LANGUAGES)[number];

export const LANGUAGE_LABELS: Record<LanguageCode, string> = {
  en: "English",
  hi: "हिन्दी",
  bn: "বাংলা",
  ta: "தமிழ்",
};

export const DAILY_INTENTIONS = ["five_minutes", "ten_minutes", "one_concept", "five_cards"] as const;
export type DailyIntention = (typeof DAILY_INTENTIONS)[number];

export type AppRole = "student" | "teacher" | "admin";

export const TUTOR_MODES = ["hint", "explain", "solution"] as const;
export type TutorMode = (typeof TUTOR_MODES)[number];

export const MISTAKE_CATEGORIES = ["concept_gap", "calculation_slip", "misread", "uncertain_guess", "other"] as const;
export type MistakeCategory = (typeof MISTAKE_CATEGORIES)[number];

export type MasteryBand = "getting_started" | "building" | "comfortable" | "strong";

export type LearningEventType =
  | "tutor_question"
  | "tutor_feedback"
  | "quiz_answer"
  | "flashcard_review"
  | "topic_completed"
  | "focus_session"
  | "material_viewed"
  | "card_created"
  | "recommendation_completed"
  | "onboarding_completed"
  | "quiz_submitted"
  | "intention_set";

export interface QuestionRow {
  id: string;
  topic_id: string | null;
  prompt: string;
  options: string[];
  language: string;
  difficulty: number;
  status: string;
  created_by: string | null;
}

export interface TopicRow {
  id: string;
  name: string;
  slug: string;
  description: string | null;
  subject_id: string;
}

export interface FlashcardRow {
  id: string;
  user_id: string;
  topic_id: string | null;
  front: string;
  back: string;
  source_type: string;
  fsrs_state: unknown;
  due_at: string | null;
  suspended: boolean;
  created_at: string;
}

export interface ConversationRow {
  id: string;
  user_id: string;
  title: string | null;
  language: string;
  created_at: string;
  updated_at: string;
}

export interface MessageRow {
  id: string;
  conversation_id: string;
  user_id: string;
  role: "user" | "assistant" | "system";
  content: string;
  metadata: Record<string, unknown>;
  created_at: string;
}

export interface LearningEventRow {
  id: string;
  user_id: string;
  event_type: LearningEventType;
  topic_id: string | null;
  source_id: string | null;
  observed_data: Record<string, unknown>;
  created_at: string;
}

export interface QuizAttemptRow {
  id: string;
  user_id: string;
  assignment_id: string | null;
  topic_id: string | null;
  started_at: string;
  submitted_at: string | null;
  result_summary: Record<string, unknown>;
  idempotency_key: string;
}

export interface AssignmentRow {
  id: string;
  class_id: string;
  title: string;
  instructions: string | null;
  topic_id: string | null;
  question_ids: string[];
  due_at: string | null;
  created_by: string;
  created_at: string;
}

export interface ClassRow {
  id: string;
  name: string;
  teacher_id: string;
  created_at: string;
  archived_at: string | null;
}

export interface AiReportRow {
  id: string;
  user_id: string;
  conversation_id: string | null;
  message_id: string | null;
  category: string;
  details: string | null;
  message_excerpt: string | null;
  status: "open" | "reviewing" | "resolved" | "dismissed";
  created_at: string;
}
