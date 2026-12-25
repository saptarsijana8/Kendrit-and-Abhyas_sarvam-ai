import Link from "next/link";
import { notFound } from "next/navigation";
import { TutorChat, type ChatMessageView } from "@/components/tutor/chat";
import { Card } from "@/components/ui/card";
import { Icon } from "@/components/ui/icon";
import { requireSession } from "@/lib/auth/session";
import { translatorFor } from "@/lib/i18n/dictionary";
import { tutorOutputSchema, type TutorOutput } from "@/lib/sarvam/tutor-contract";
import { toSarvamLanguageCode } from "@/lib/sarvam/catalogue";
import { isPlaygroundEnabled } from "@/lib/sarvam/config";
import { createSupabaseServerClient } from "@/lib/supabase/server";
import type { MessageRow, TutorMode } from "@/lib/types";

export const metadata = { title: "Conversation" };

function toView(row: MessageRow): ChatMessageView {
  const meta = (row.metadata ?? {}) as { tutor?: unknown; mode?: string };
  let tutor: TutorOutput | null = null;

  const fromMeta = tutorOutputSchema.safeParse(meta.tutor);
  if (fromMeta.success) {
    tutor = fromMeta.data;
  } else if (row.role === "assistant") {
    try {
      const parsed = tutorOutputSchema.safeParse(JSON.parse(row.content));
      if (parsed.success) tutor = parsed.data;
    } catch {
      tutor = null;
    }
  }

  return {
    id: row.id,
    role: row.role === "assistant" ? "assistant" : "user",
    content: row.content,
    tutor,
    createdAt: row.created_at,
  };
}

export default async function ConversationPage({ params }: { params: Promise<{ id: string }> }) {
  const { id } = await params;
  const session = await requireSession();
  const t = translatorFor(session.profile.preferred_language);
  const supabase = await createSupabaseServerClient();

  // RLS: a learner can only select their own conversation and messages.
  const { data: conversation } = await supabase
    .from("conversations")
    .select("id, title, language, topic_id, updated_at")
    .eq("id", id)
    .maybeSingle();

  if (!conversation) notFound();

  const { data: messageRows } = await supabase
    .from("messages")
    .select("id, conversation_id, user_id, role, content, metadata, created_at")
    .eq("conversation_id", id)
    .order("created_at", { ascending: true })
    .limit(200);

  const messages = ((messageRows ?? []) as MessageRow[]).filter((m) => m.role !== "system").map(toView);

  let topicName: string | null = null;
  if (conversation.topic_id) {
    const { data: topic } = await supabase.from("topics").select("name").eq("id", conversation.topic_id).maybeSingle();
    topicName = (topic?.name as string | undefined) ?? null;
  }

  const last = messages[messages.length - 1];
  const needsReply = last?.role === "user" ? last.id : null;

  // Mode of the most recent user message becomes the default for the composer
  // (one reverse pass over the stored rows).
  let initialMode: TutorMode = "hint";
  for (const row of [...((messageRows ?? []) as MessageRow[])].reverse()) {
    if (row.role !== "user") continue;
    initialMode = (((row.metadata as { mode?: string } | undefined)?.mode ?? "hint") as TutorMode);
    break;
  }

  return (
    <div className="mx-auto max-w-3xl">
      <div className="mb-5 flex items-center justify-between gap-3">
        <Link href="/ask" className="inline-flex items-center gap-1.5 text-sm text-slate hover:text-ink">
          <Icon name="arrow" width={16} height={16} className="rotate-180" />
          {t("ask_history")}
        </Link>
        {topicName ? (
          <span className="rounded-full bg-teal-soft px-3 py-1 text-xs font-medium text-teal-ink">{topicName}</span>
        ) : null}
      </div>

      <h1 className="mb-6 text-xl font-semibold tracking-tight sm:text-2xl">
        {conversation.title ?? t("ask_title")}
      </h1>

      {messages.length === 0 ? (
        <Card>
          <p className="text-sm text-slate">{t("ask_empty_body")}</p>
        </Card>
      ) : (
        <TutorChat
          conversationId={conversation.id}
          initialMessages={messages}
          initialMode={initialMode}
          autoReplyMessageId={needsReply}
          speechLanguage={toSarvamLanguageCode(conversation.language ?? "en")}
          voiceEnabled={isPlaygroundEnabled()}
          strings={{
            placeholder: t("ask_placeholder"),
            send: t("ask_send"),
            thinking: t("ask_thinking"),
            modeHint: t("mode_hint"),
            modeExplain: t("mode_explain"),
            modeSolution: t("mode_solution"),
            hintReminder: t("ask_hint_reminder"),
            unavailable: t("ask_unavailable"),
            rateLimited: t("ask_rate_limited"),
            genericError: t("error_generic"),
            saveForRevision: t("ask_save_for_revision"),
            saved: t("practice_saved_card"),
            report: t("ask_report"),
            reportSent: t("ask_report_sent"),
          }}
        />
      )}
    </div>
  );
}
