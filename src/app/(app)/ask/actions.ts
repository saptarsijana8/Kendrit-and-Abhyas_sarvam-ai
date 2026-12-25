"use server";

import { revalidatePath } from "next/cache";
import { redirect } from "next/navigation";
import { requireSession } from "@/lib/auth/session";
import { logEvent } from "@/lib/log";
import { consumeRateLimit } from "@/lib/rate-limit";
import { tutorOutputSchema, type TutorOutput } from "@/lib/sarvam/tutor-contract";
import { createSupabaseAdminClient } from "@/lib/supabase/admin";
import { createSupabaseServerClient } from "@/lib/supabase/server";
import type { MessageRow } from "@/lib/types";
import { truncate } from "@/lib/utils/format";
import { createConversationSchema, createReportSchema, firstIssue, idSchema } from "@/lib/validation/schemas";

export interface AskState {
  error?: string;
}

/** Start a new conversation and store the learner's first question. */
export async function createConversationAction(_prev: AskState, formData: FormData): Promise<AskState> {
  const parsed = createConversationSchema.safeParse({
    firstMessage: formData.get("firstMessage"),
    mode: formData.get("mode") || "hint",
    language: formData.get("language") || undefined,
    topicId: formData.get("topicId") || undefined,
  });
  if (!parsed.success) return { error: firstIssue(parsed.error) };

  const session = await requireSession();
  const admin = createSupabaseAdminClient();

  try {
    const allowed = await consumeRateLimit(admin, "createConversation", session.userId);
    if (!allowed) return { error: "You have started a lot of conversations in the last hour. Take a short pause and try again soon." };
  } catch {
    return { error: "The tutor is temporarily unavailable. Please try again shortly." };
  }

  const { data: conversation, error } = await admin
    .from("conversations")
    .insert({
      user_id: session.userId,
      title: truncate(parsed.data.firstMessage, 60),
      language: parsed.data.language ?? session.profile.preferred_language,
      topic_id: parsed.data.topicId ?? null,
    })
    .select("id")
    .single();

  if (error || !conversation) return { error: "Could not start the conversation. Please try again." };

  const { error: messageError } = await admin.from("messages").insert({
    conversation_id: conversation.id,
    user_id: session.userId,
    role: "user",
    content: parsed.data.firstMessage,
    metadata: { mode: parsed.data.mode },
  });

  if (messageError) {
    // Compensate: never leave an empty conversation behind (audit finding M-2).
    await admin.from("conversations").delete().eq("id", conversation.id).eq("user_id", session.userId);
    logEvent("conversation.create_failed", { reason: "message_insert_failed" });
    return { error: "Could not save your question. Please try again." };
  }

  redirect(`/ask/${conversation.id}`);
}

/** Parse a stored assistant message back into the tutor contract. */
function tutorFromMessage(message: Pick<MessageRow, "content" | "metadata">): TutorOutput | null {
  const meta = (message.metadata ?? {}) as { tutor?: unknown };
  const fromMeta = tutorOutputSchema.safeParse(meta.tutor);
  if (fromMeta.success) return fromMeta.data;
  try {
    const parsed = tutorOutputSchema.safeParse(JSON.parse(message.content));
    return parsed.success ? parsed.data : null;
  } catch {
    return null;
  }
}

export interface SaveState {
  saved?: boolean;
  error?: string;
}

/** Turn a tutor explanation into a revision card (PRD: "Save a useful explanation"). */
export async function saveForRevisionAction(_prev: SaveState, formData: FormData): Promise<SaveState> {
  const messageId = idSchema.safeParse(formData.get("messageId"));
  if (!messageId.success) return { error: "Invalid message." };

  const session = await requireSession();
  const admin = createSupabaseAdminClient();

  const { data: message } = await admin
    .from("messages")
    .select("id, conversation_id, user_id, role, content, metadata")
    .eq("id", messageId.data)
    .maybeSingle();

  if (!message) return { error: "Message not found." };

  // Ownership: the message must sit in the caller's own conversation.
  const { data: conversation } = await admin
    .from("conversations")
    .select("id, user_id, topic_id")
    .eq("id", message.conversation_id)
    .eq("user_id", session.userId)
    .maybeSingle();
  if (!conversation) return { error: "Message not found." };

  const tutor = tutorFromMessage(message as MessageRow);
  if (!tutor) return { error: "This reply cannot be saved as a card." };

  const front = truncate(tutor.restatement, 300);
  const back = truncate([tutor.answer, tutor.concept].filter(Boolean).join(" — "), 600);

  const { data: card, error } = await admin
    .from("flashcards")
    .insert({
      user_id: session.userId,
      topic_id: conversation.topic_id ?? null,
      front,
      back,
      source_type: "material",
      fsrs_state: {},
      due_at: new Date().toISOString(),
    })
    .select("id")
    .single();

  if (error || !card) return { error: "Could not save the card." };

  await admin.from("learning_events").insert({
    user_id: session.userId,
    event_type: "card_created",
    topic_id: conversation.topic_id ?? null,
    source_id: card.id,
    observed_data: { source: "tutor_answer", conversation_id: conversation.id },
  });

  revalidatePath(`/ask/${conversation.id}`);
  revalidatePath("/recall");
  return { saved: true };
}

export interface ReportState {
  done?: boolean;
  error?: string;
}

/** Report an incorrect or unsafe tutor answer. Snapshot is stored for the teacher. */
export async function reportAnswerAction(_prev: ReportState, formData: FormData): Promise<ReportState> {
  const parsed = createReportSchema.safeParse({
    messageId: formData.get("messageId"),
    category: formData.get("category") ?? "incorrect",
    details: formData.get("details") || undefined,
  });
  if (!parsed.success) return { error: firstIssue(parsed.error) };

  const session = await requireSession();
  const supabase = await createSupabaseServerClient();

  // Read the message through the learner's own RLS-scoped client.
  const { data: message } = await supabase
    .from("messages")
    .select("id, conversation_id, role, content, user_id")
    .eq("id", parsed.data.messageId)
    .maybeSingle();

  if (!message || message.user_id !== session.userId) return { error: "Message not found." };

  const { error } = await supabase.from("ai_reports").insert({
    user_id: session.userId,
    conversation_id: message.conversation_id,
    message_id: message.id,
    category: parsed.data.category,
    details: parsed.data.details ?? null,
    message_excerpt: truncate(String(message.content), 500),
  });

  if (error) return { error: "Could not send the report. Please try again." };
  return { done: true };
}
