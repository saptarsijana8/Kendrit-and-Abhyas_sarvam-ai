import { Card, CardHint, CardTitle, SectionHeading } from "@/components/ui/card";
import { Badge, EmptyState } from "@/components/ui/misc";
import { DataUnavailable } from "@/components/ui/data-unavailable";
import { requireSession } from "@/lib/auth/session";
import { translatorFor } from "@/lib/i18n/dictionary";
import { MISTAKE_CATEGORY_LABELS } from "@/lib/learning/mistakes";
import { loadLearnerSnapshot } from "@/lib/learning/learner-context";
import { createSupabaseAdminClient } from "@/lib/supabase/admin";
import { createSupabaseServerClient } from "@/lib/supabase/server";
import { LANGUAGE_LABELS } from "@/lib/types";
import { formatDate } from "@/lib/utils/format";

export const metadata = { title: "My journey" };

const BAND_COPY: Record<string, string> = {
  getting_started: "Just starting",
  building: "Building",
  comfortable: "Comfortable",
  strong: "Strong",
};

const EVENT_COPY: Record<string, string> = {
  tutor_question: "Asked the tutor a question",
  tutor_feedback: "Gave feedback on an answer",
  quiz_answer: "Practised a topic",
  flashcard_review: "Reviewed a card",
  topic_completed: "Completed a topic",
  focus_session: "Spent time in focus",
  material_viewed: "Read a material",
  card_created: "Added a card",
  recommendation_completed: "Completed a suggestion",
  onboarding_completed: "Set up the account",
  quiz_submitted: "Submitted a quiz",
  intention_set: "Set a daily intention",
};

export default async function JourneyPage() {
  const session = await requireSession();
  const { profile } = session;
  const t = translatorFor(profile.preferred_language);
  const supabase = await createSupabaseServerClient();

  let admin;
  try {
    admin = createSupabaseAdminClient();
  } catch {
    return <DataUnavailable what="Your journey" />;
  }

  const snapshot = await loadLearnerSnapshot(admin, session.userId);
  const { data: recommendations } = await supabase
    .from("study_recommendations")
    .select("id, title, reason, status, created_at")
    .order("created_at", { ascending: false })
    .limit(8);

  const topicName = new Map(snapshot.topics.map((topic) => [topic.id, topic.name]));
  const studied = snapshot.mastery.filter((m) => m.evidenceCount > 0);

  return (
    <div className="mx-auto max-w-4xl space-y-6">
      <header>
        <SectionHeading>{t("journey_title")}</SectionHeading>
        <p className="mt-1.5 text-base text-slate">
          A quiet record of what you have done — no scores, no ranking.
        </p>
      </header>

      <section aria-labelledby="done-heading" className="space-y-4">
        <h2 id="done-heading" className="text-base font-semibold tracking-tight">
          {t("journey_observed")}
        </h2>

        <div className="grid gap-4 sm:grid-cols-2">
          <Card>
            <CardTitle>Topics you have practised</CardTitle>
            {studied.length === 0 ? (
              <CardHint className="mt-2">Nothing yet. Your first practice will appear here.</CardHint>
            ) : (
              <ul className="mt-3 space-y-2">
                {studied.map((m) => (
                  <li key={m.topicId} className="flex items-center justify-between gap-3 text-sm">
                    <span className="text-ink">{m.topicName}</span>
                    <Badge tone="teal">{BAND_COPY[m.band] ?? m.band}</Badge>
                  </li>
                ))}
              </ul>
            )}
          </Card>

          <Card>
            <CardTitle>Recent activity</CardTitle>
            {snapshot.recentEvents.length === 0 ? (
              <CardHint className="mt-2">Nothing recorded yet.</CardHint>
            ) : (
              <ul className="mt-3 space-y-2.5">
                {snapshot.recentEvents.slice(0, 7).map((event) => (
                  <li key={event.id} className="text-sm">
                    <span className="text-ink">{EVENT_COPY[event.event_type] ?? event.event_type}</span>
                    {event.topic_id ? (
                      <span className="text-slate"> · {topicName.get(event.topic_id) ?? "a topic"}</span>
                    ) : null}
                    <span className="block text-xs text-slate">
                      {formatDate(event.created_at, profile.preferred_language)}
                    </span>
                  </li>
                ))}
              </ul>
            )}
          </Card>
        </div>
      </section>

      <section aria-labelledby="noticed-heading">
        <h2 id="noticed-heading" className="text-base font-semibold tracking-tight">
          {t("journey_noticed")}
        </h2>
        <CardHint className="mt-1">{t("journey_noticed_note")}</CardHint>

        <div className="mt-4">
          {snapshot.mistakes.length === 0 ? (
            <EmptyState
              title="Nothing to point out yet"
              body="When the same kind of slip shows up a few times, it will be listed here — clearly marked as a guess."
            />
          ) : (
            <ul className="space-y-3">
              {snapshot.mistakes.map((mistake) => (
                <li key={mistake.id} className="rounded-3xl border border-line bg-surface p-5">
                  <div className="flex flex-wrap items-center gap-2">
                    <Badge tone="lavender">Guess</Badge>
                    <span className="text-sm font-medium text-ink">
                      {mistake.topicName ?? "A topic"} · {MISTAKE_CATEGORY_LABELS[mistake.category]}
                    </span>
                  </div>
                  <p className="mt-2 text-sm leading-relaxed text-slate">{mistake.description}</p>
                  <p className="mt-2 text-xs text-slate">
                    Based on {mistake.evidenceEventIds.length || 1} answer
                    {(mistake.evidenceEventIds.length || 1) === 1 ? "" : "s"} · confidence{" "}
                    {Math.round((mistake.confidence ?? 0) * 100)}% · last seen{" "}
                    {formatDate(mistake.lastSeenAt, profile.preferred_language)}
                  </p>
                </li>
              ))}
            </ul>
          )}
        </div>
      </section>

      <section aria-labelledby="prefs-heading">
        <h2 id="prefs-heading" className="text-base font-semibold tracking-tight">
          {t("journey_preferences")}
        </h2>
        <Card className="mt-3">
          <dl className="grid gap-3 text-sm sm:grid-cols-2">
            <div>
              <dt className="text-slate">Language</dt>
              <dd className="mt-0.5 font-medium text-ink">{LANGUAGE_LABELS[profile.preferred_language]}</dd>
            </div>
            <div>
              <dt className="text-slate">Daily intention</dt>
              <dd className="mt-0.5 font-medium text-ink">
                {profile.daily_intention
                  ? profile.daily_intention.replace("_", " ")
                  : "Not chosen yet"}
              </dd>
            </div>
          </dl>
          <CardHint className="mt-3">You chose these yourself — change them any time in Settings.</CardHint>
        </Card>
      </section>

      <section aria-labelledby="recs-heading">
        <h2 id="recs-heading" className="text-base font-semibold tracking-tight">
          {t("journey_recommendations")}
        </h2>
        <div className="mt-3">
          {(recommendations ?? []).length === 0 ? (
            <EmptyState title="No suggestions yet" body="Practise a topic or review a card and one will appear." />
          ) : (
            <ul className="space-y-2">
              {(recommendations ?? []).map((rec) => (
                <li key={rec.id} className="rounded-2xl border border-line bg-surface px-5 py-4">
                  <div className="flex items-start justify-between gap-3">
                    <p className="text-sm font-medium text-ink">{rec.title}</p>
                    <Badge tone={rec.status === "pending" ? "teal" : "neutral"}>{rec.status}</Badge>
                  </div>
                  {rec.reason ? <p className="mt-1 text-sm text-slate">{rec.reason}</p> : null}
                  <p className="mt-1 text-xs text-slate">
                    {formatDate(rec.created_at, profile.preferred_language)}
                  </p>
                </li>
              ))}
            </ul>
          )}
        </div>
      </section>
    </div>
  );
}
