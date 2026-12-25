import Link from "next/link";
import { DailyIntentionPicker } from "@/components/student/daily-intention";
import { FocusTimer } from "@/components/student/focus-timer";
import { NextStepCard } from "@/components/student/next-step-card";
import { OnboardingCard } from "@/components/student/onboarding-card";
import { WeeklyRhythm } from "@/components/student/weekly-rhythm";
import { Card, CardHint, CardTitle } from "@/components/ui/card";
import { DataUnavailable } from "@/components/ui/data-unavailable";
import { Icon } from "@/components/ui/icon";
import { requireSession } from "@/lib/auth/session";
import { translatorFor } from "@/lib/i18n/dictionary";
import { loadLearnerSnapshot } from "@/lib/learning/learner-context";
import { createSupabaseAdminClient } from "@/lib/supabase/admin";
import { dailyNote, greetingKey } from "@/lib/utils/greeting";

export const metadata = { title: "Home" };

export default async function HomePage() {
  const session = await requireSession();
  const { profile } = session;
  const t = translatorFor(profile.preferred_language);

  let admin;
  try {
    admin = createSupabaseAdminClient();
  } catch {
    return <DataUnavailable what="Your dashboard" />;
  }

  const snapshot = await loadLearnerSnapshot(admin, session.userId);
  const lastTopic = snapshot.mastery.find((m) => m.evidenceCount > 0) ?? null;

  return (
    <div className="mx-auto max-w-4xl space-y-6">
      <header>
        <p className="text-sm text-slate">{t(greetingKey())}</p>
        <h1 className="mt-1 text-2xl font-semibold tracking-tight sm:text-3xl">{profile.display_name}</h1>
        <p className="mt-1.5 text-base text-slate">{t("greeting_question")}</p>
      </header>

      {profile.onboarding_completed_at === null ? (
        <OnboardingCard displayName={profile.display_name} language={profile.preferred_language} />
      ) : null}

      <p className="rounded-3xl bg-apricot-soft px-5 py-3.5 text-sm text-[#8a5a3c]">
        {dailyNote()}
        <span className="ml-2 text-xs text-[#8a5a3c]/70">— A note for today</span>
      </p>

      <NextStepCard recommendation={snapshot.recommendation} title={t("next_step_title")} />

      <div className="grid gap-6 sm:grid-cols-2">
        <Card>
          <CardTitle>{t("continue_title")}</CardTitle>
          {lastTopic ? (
            <>
              <p className="mt-3 text-lg font-medium text-ink">{lastTopic.topicName}</p>
              <CardHint className="mt-1">
                {lastTopic.evidenceCount} practice answer{lastTopic.evidenceCount === 1 ? "" : "s"} so far.
              </CardHint>
              <Link
                href={`/practice?topic=${lastTopic.topicId}`}
                className="mt-5 inline-flex items-center gap-2 rounded-full bg-teal-soft px-4 py-2 text-sm font-medium text-teal-ink"
              >
                Pick up where you left off
                <Icon name="arrow" width={15} height={15} />
              </Link>
            </>
          ) : (
            <CardHint className="mt-3">{t("continue_empty")}</CardHint>
          )}
        </Card>

        <Card>
          <CardTitle>{t("review_ready")}</CardTitle>
          <p className="mt-3 text-lg font-medium text-ink">
            {snapshot.dueCardCount === 0
              ? "Nothing due right now"
              : snapshot.dueCardCount === 1
                ? "One card is ready"
                : `${snapshot.dueCardCount} cards are ready`}
          </p>
          <CardHint className="mt-1">A short review keeps things from slipping away.</CardHint>
          <Link
            href="/recall"
            className="mt-5 inline-flex items-center gap-2 rounded-full bg-teal-soft px-4 py-2 text-sm font-medium text-teal-ink"
          >
            Open Recall
            <Icon name="arrow" width={15} height={15} />
          </Link>
        </Card>
      </div>

      <div className="grid gap-6 lg:grid-cols-[1.1fr_1fr]">
        <Card>
          <CardTitle>{t("weekly_title")}</CardTitle>
          <div className="mt-4">
            <WeeklyRhythm days={snapshot.weekly} emptyLabel={t("weekly_empty")} />
          </div>
        </Card>

        <Card>
          <CardTitle>{t("intention_title")}</CardTitle>
          <CardHint className="mt-1">{t("intention_prompt")}</CardHint>
          <div className="mt-4">
            <DailyIntentionPicker
              current={profile.daily_intention}
              labels={{ save: t("save"), saving: t("saving"), saved: t("settings_saved") }}
            />
          </div>
        </Card>
      </div>

      <Card>
        <CardTitle>{t("focus_title")}</CardTitle>
        <CardHint className="mt-1">A quiet block of time. Pause whenever you need to.</CardHint>
        <div className="mt-5 max-w-sm">
          <FocusTimer
            labels={{
              title: t("focus_title"),
              start: t("focus_start"),
              pause: t("focus_pause"),
              finish: t("focus_finish"),
              done: t("focus_done"),
            }}
          />
        </div>
      </Card>
    </div>
  );
}
