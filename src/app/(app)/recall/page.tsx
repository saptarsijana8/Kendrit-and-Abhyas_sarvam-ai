import { CreateCardForm } from "@/app/(app)/recall/create-card-form";
import { ReviewSession } from "@/components/recall/review-session";
import { Card, CardHint, CardTitle, SectionHeading } from "@/components/ui/card";
import { EmptyState } from "@/components/ui/misc";
import { requireSession } from "@/lib/auth/session";
import { translatorFor } from "@/lib/i18n/dictionary";
import { toSarvamLanguageCode } from "@/lib/sarvam/catalogue";
import { isPlaygroundEnabled } from "@/lib/sarvam/config";
import { createSupabaseServerClient } from "@/lib/supabase/server";
import { formatDate } from "@/lib/utils/format";

export const metadata = { title: "Recall" };

export default async function RecallPage() {
  const session = await requireSession();
  const t = translatorFor(session.profile.preferred_language);
  const supabase = await createSupabaseServerClient();
  const nowIso = new Date().toISOString();

  const [{ data: dueRows }, { data: nextRows }, { data: topics }] = await Promise.all([
    supabase
      .from("flashcards")
      .select("id, front, back, due_at")
      .eq("user_id", session.userId)
      .eq("suspended", false)
      .or(`due_at.is.null,due_at.lte.${nowIso}`)
      .order("due_at", { ascending: true, nullsFirst: true })
      .limit(30),
    supabase
      .from("flashcards")
      .select("due_at")
      .eq("user_id", session.userId)
      .eq("suspended", false)
      .gt("due_at", nowIso)
      .order("due_at", { ascending: true })
      .limit(1),
    supabase.from("topics").select("id, name").order("name"),
  ]);

  const due = (dueRows ?? []) as Array<{ id: string; front: string; back: string }>;
  const nextDue = (nextRows?.[0]?.due_at as string | undefined) ?? null;

  return (
    <div className="mx-auto max-w-3xl space-y-6">
      <header>
        <SectionHeading>{t("recall_title")}</SectionHeading>
        <p className="mt-1.5 text-base text-slate">{t("recall_explainer")}</p>
      </header>

      {due.length === 0 ? (
        <EmptyState
          title="Nothing due right now"
          body={t("recall_empty")}
          action={
            nextDue ? (
              <span className="text-sm text-slate">
                {t("recall_next_due")}: {formatDate(nextDue, session.profile.preferred_language)}
              </span>
            ) : undefined
          }
        />
      ) : (
        <section aria-label="Today's review">
          <p className="mb-3 text-sm text-slate">
            {due.length} {t("recall_due")}
          </p>
          <ReviewSession
            cards={due.map((c) => ({ id: c.id, front: c.front, back: c.back }))}
            speechLanguage={toSarvamLanguageCode(session.profile.preferred_language)}
            voiceEnabled={isPlaygroundEnabled()}
            strings={{
              show: t("recall_show"),
              again: t("recall_again"),
              hard: t("recall_hard"),
              good: t("recall_good"),
              easy: t("recall_easy"),
              done: t("recall_done"),
              nextDue: t("recall_next_due"),
              generic: t("error_generic"),
              conflict: t("recall_conflict"),
            }}
          />
        </section>
      )}

      <Card>
        <CardTitle>{t("recall_create")}</CardTitle>
        <CardHint className="mt-1">A card can come from your notes, a mistake or a tutor explanation.</CardHint>
        <div className="mt-5">
          <CreateCardForm topics={(topics ?? []) as Array<{ id: string; name: string }>} />
        </div>
      </Card>
    </div>
  );
}
