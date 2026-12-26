import { NextResponse } from "next/server";
import { isSarvamConfigured } from "@/lib/env";
import { loadLearnerSnapshot, summariseRecentLearning } from "@/lib/learning/learner-context";
import { logEvent } from "@/lib/log";
import { consumeRateLimit } from "@/lib/rate-limit";
import { createChatCompletion, SarvamError, type ChatMessage } from "@/lib/sarvam/token-factory";
import { validateTutorOutput } from "@/lib/sarvam/tutor-contract";
import { buildTutorMessages } from "@/lib/sarvam/tutor-prompt";
import { createSupabaseAdminClient } from "@/lib/supabase/admin";
import { createSupabaseServerClient } from "@/lib/supabase/server";
import type { LanguageCode, TutorMode } from "@/lib/types";
import { firstIssue, tutorRequestSchema } from "@/lib/validation/schemas";
import { truncate } from "@/lib/utils/format";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

/**
 * POST /api/tutor
 *
 * Flow (docs/architecture.md, "Tutor request"):
 *   authenticate -> validate -> rate limit -> check conversation ownership ->
 *   retrieve a bounded slice of learner context -> call the adapter ->
 *   validate the structured reply -> store messages + a learning event.
 *
 * Error bodies are always { error: CODE, message?: string }. The client maps
 * codes to calm copy; raw provider errors never reach the browser.
 */

const HISTORY_LIMIT = 12;

function fail(code: string, status: number, message?: string) {
  return NextResponse.json({ error: code, ...(message ? { message } : {}) }, { status });
}

export async function POST(request: Request) {
  // 1. Authenticate.
  let supabase;
  try {
    supabase = await createSupabaseServerClient();
  } catch {
    return fail("NOT_CONFIGURED", 503);
  }
  const {
    data: { user },
  } = await supabase.auth.getUser();
  if (!user) return fail("UNAUTHENTICATED", 401);

  // 2. Validate the body.
  const raw = await request.json().catch(() => null);
  const parsed = tutorRequestSchema.safeParse(raw);
  if (!parsed.success) return fail("INVALID_INPUT", 400, firstIssue(parsed.error));
  const { conversationId, message, mode, existingMessageId } = parsed.data;

  // 3. Server client (service role). Without it there is no rate limiting and
  //    no server-controlled write path, so we refuse rather than degrade.
  let admin;
  try {
    admin = createSupabaseAdminClient();
  } catch {
    return fail("NOT_CONFIGURED", 503);
  }

  // 4. Rate limits: a short burst guard and an hourly budget.
  try {
    const burstOk = await consumeRateLimit(admin, "tutorBurst", user.id);
    const hourlyOk = burstOk ? await consumeRateLimit(admin, "tutor", user.id) : false;
    if (!burstOk || !hourlyOk) return fail("RATE_LIMITED", 429);
  } catch {
    return fail("RATE_LIMIT_UNAVAILABLE", 503);
  }

  // 5. Conversation ownership — the service client bypasses RLS, so this check
  //    is the authorization boundary for this route.
  const { data: conversation } = await admin
    .from("conversations")
    .select("id, user_id, language, topic_id, title")
    .eq("id", conversationId)
    .eq("user_id", user.id)
    .maybeSingle();
  if (!conversation) return fail("NOT_FOUND", 404);

  // 6. Provider availability.
  if (!isSarvamConfigured()) return fail("AI_NOT_CONFIGURED", 503);

  const { data: profileRow } = await admin
    .from("profiles")
    .select("display_name, preferred_language")
    .eq("id", user.id)
    .maybeSingle();

  const language = (conversation.language || profileRow?.preferred_language || "en") as LanguageCode;

  // 7. Bounded learner context (recent observed events only, no embeddings).
  const snapshot = await loadLearnerSnapshot(admin, user.id);
  const topicName = conversation.topic_id ? (snapshot.topics.find((t) => t.id === conversation.topic_id)?.name ?? null) : null;

  // 8. Recent history (bounded).
  const { data: historyRows } = await admin
    .from("messages")
    .select("role, content")
    .eq("conversation_id", conversationId)
    .order("created_at", { ascending: true })
    .limit(40);

  const history: ChatMessage[] = (historyRows ?? [])
    .filter((m) => m.role === "user" || m.role === "assistant")
    .slice(-HISTORY_LIMIT)
    .map((m) => ({ role: m.role as "user" | "assistant", content: String(m.content) }));

  // 9. Store the learner's message before calling the model, so it is never
  //    lost. When the message was already stored (first question of a new
  //    conversation) reuse that row after verifying it is really theirs.
  let userMessage: { id: string; created_at: string };

  if (existingMessageId) {
    const { data: existing } = await admin
      .from("messages")
      .select("id, created_at, content")
      .eq("id", existingMessageId)
      .eq("conversation_id", conversationId)
      .eq("user_id", user.id)
      .eq("role", "user")
      .maybeSingle();
    if (!existing) return fail("NOT_FOUND", 404);
    userMessage = { id: existing.id as string, created_at: existing.created_at as string };
  } else {
    const { data: inserted, error: userMessageError } = await admin
      .from("messages")
      .insert({
        conversation_id: conversationId,
        user_id: user.id,
        role: "user",
        content: message,
        metadata: { mode },
      })
      .select("id, created_at")
      .single();

    if (userMessageError || !inserted) return fail("STORE_FAILED", 500);
    userMessage = { id: inserted.id as string, created_at: inserted.created_at as string };
  }

  // 10. Call Token Factory.
  const promptMessages = buildTutorMessages(
    {
      displayName: String(profileRow?.display_name ?? "Learner"),
      language,
      mode: mode as TutorMode,
      recentLearning: summariseRecentLearning(snapshot),
      topicName,
    },
    [...history, { role: "user", content: message }],
  );

  let completion;
  try {
    completion = await createChatCompletion({
      messages: promptMessages,
      temperature: 0.4,
      // sarvam-105b thinks by default and reasoning tokens count toward
      // max_tokens: without this the reply can arrive with empty content and
      // finish_reason "length", which fails the JSON contract every time.
      reasoningEffort: "none",
      maxTokens: 2048,
      sessionAffinity: conversationId,
    });
  } catch (error) {
    if (error instanceof SarvamError) {
      // Provider failures are logged here so they can be traced from the host's
      // request logs; the browser only gets the short code below.
      logEvent("tutor.provider_error", { kind: error.kind, status: error.status });
      if (error.kind === "not_configured") return fail("AI_NOT_CONFIGURED", 503);
      if (error.kind === "timeout") return fail("AI_TIMEOUT", 504);
      return fail("AI_UNAVAILABLE", 502, error.kind);
    }
    logEvent("tutor.provider_error", { kind: "unknown" });
    return fail("AI_UNAVAILABLE", 502);
  }

  // 11. Validate the structured reply; retry once with a correction, then stop.
  let validation = validateTutorOutput(completion.content, mode as TutorMode);
  let retried = false;

  if (!validation.ok) {
    try {
      const retry = await createChatCompletion({
        messages: [
          ...promptMessages,
          { role: "assistant", content: completion.content },
          {
            role: "user",
            content: `That reply was rejected: ${validation.reason}. Reply again with ONLY the JSON object described in the system message, following the mode rules exactly.`,
          },
        ],
        temperature: 0.2,
        reasoningEffort: "none",
        maxTokens: 2048,
        sessionAffinity: conversationId,
      });
      const secondValidation = validateTutorOutput(retry.content, mode as TutorMode);
      if (secondValidation.ok) {
        validation = secondValidation;
        completion = retry;
        retried = true;
      }
    } catch {
      // fall through to the safe failure below
    }
  }

  if (!validation.ok) {
    logEvent("tutor.completion", {
      outcome: "invalid_response",
      reason: validation.reason,
      finish_reason: completion.finishReason,
      model: completion.model,
      mode,
      latency_ms: completion.latencyMs,
      prompt_tokens: completion.usage.promptTokens,
      completion_tokens: completion.usage.completionTokens,
      retried,
    });
    return fail("AI_INVALID_RESPONSE", 502);
  }

  const tutor = validation.value;

  // 12. Store the assistant message with its structured payload.
  const { data: assistantMessage, error: assistantError } = await admin
    .from("messages")
    .insert({
      conversation_id: conversationId,
      user_id: user.id,
      role: "assistant",
      content: JSON.stringify(tutor),
      metadata: {
        mode,
        model: completion.model,
        latency_ms: completion.latencyMs,
        usage: completion.usage,
        tutor,
      },
    })
    .select("id, created_at")
    .single();

  if (assistantError) {
    // The learner still gets the reply; only the stored copy is missing.
    logEvent("tutor.store_failed", { reason: assistantError.code ?? "unknown" });
  }

  // 13. Observed learning event (the evidence the companion reads).
  const { error: eventError } = await admin.from("learning_events").insert({
    user_id: user.id,
    event_type: "tutor_question",
    topic_id: conversation.topic_id ?? null,
    source_id: assistantMessage?.id ?? null,
    observed_data: {
      mode,
      model: completion.model,
      latency_ms: completion.latencyMs,
      prompt_tokens: completion.usage.promptTokens,
      completion_tokens: completion.usage.completionTokens,
    },
  });
  if (eventError) logEvent("tutor.event_failed", { reason: eventError.code ?? "unknown" });

  // Give a new conversation a readable title and bump its updated_at.
  const { error: titleError } = await admin
    .from("conversations")
    .update({ title: conversation.title ?? truncate(message, 60), updated_at: new Date().toISOString() })
    .eq("id", conversationId)
    .eq("user_id", user.id);
  if (titleError) logEvent("tutor.title_failed", { reason: titleError.code ?? "unknown" });

  // One line per completion: provider, model, latency and token usage only.
  // No message content, no user id (docs/architecture.md §10).
  logEvent("tutor.completion", {
    outcome: "ok",
    provider: "sarvam",
    model: completion.model,
    mode,
    latency_ms: completion.latencyMs,
    prompt_tokens: completion.usage.promptTokens,
    completion_tokens: completion.usage.completionTokens,
    finish_reason: completion.finishReason,
    retried,
  });

  return NextResponse.json({
    userMessage: { id: userMessage.id, createdAt: userMessage.created_at },
    assistant: {
      id: assistantMessage?.id ?? null,
      createdAt: assistantMessage?.created_at ?? new Date().toISOString(),
      tutor,
    },
    mode,
    model: completion.model,
  });
}
