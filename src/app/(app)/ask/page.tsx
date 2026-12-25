import Link from "next/link";
import { NewQuestionForm } from "@/app/(app)/ask/new-question-form";
import { Card, SectionHeading } from "@/components/ui/card";
import { EmptyState } from "@/components/ui/misc";
import { requireSession } from "@/lib/auth/session";
import { translatorFor } from "@/lib/i18n/dictionary";
import { createSupabaseServerClient } from "@/lib/supabase/server";
import { formatDate } from "@/lib/utils/format";

export const metadata = { title: "Ask" };

export default async function AskPage() {
  const session = await requireSession();
  const t = translatorFor(session.profile.preferred_language);
  const supabase = await createSupabaseServerClient();

  const [{ data: topics }, { data: conversations }] = await Promise.all([
    supabase.from("topics").select("id, name").order("name"),
    supabase
      .from("conversations")
      .select("id, title, updated_at, language")
      .order("updated_at", { ascending: false })
      .limit(20),
  ]);

  return (
    <div className="mx-auto max-w-3xl space-y-6">
      <header>
        <SectionHeading>{t("ask_title")}</SectionHeading>
        <p className="mt-1.5 text-base text-slate">{t("ask_empty_body")}</p>
      </header>

      <Card>
        <NewQuestionForm topics={(topics ?? []) as Array<{ id: string; name: string }>} language={session.profile.preferred_language} />
      </Card>

      <section aria-labelledby="ask-history">
        <h2 id="ask-history" className="mb-3 text-base font-semibold tracking-tight">
          {t("ask_history")}
        </h2>

        {(conversations ?? []).length === 0 ? (
          <EmptyState title={t("ask_empty_title")} body={t("ask_empty_body")} />
        ) : (
          <ul className="space-y-2">
            {(conversations ?? []).map((conversation) => (
              <li key={conversation.id}>
                <Link
                  href={`/ask/${conversation.id}`}
                  className="flex items-center justify-between gap-4 rounded-2xl border border-line bg-surface px-5 py-4 transition-colors hover:border-teal/30"
                >
                  <span className="min-w-0">
                    <span className="block truncate text-sm font-medium text-ink">
                      {conversation.title ?? "Untitled question"}
                    </span>
                    <span className="mt-0.5 block text-xs text-slate">
                      {formatDate(conversation.updated_at, session.profile.preferred_language)}
                    </span>
                  </span>
                </Link>
              </li>
            ))}
          </ul>
        )}
      </section>
    </div>
  );
}
