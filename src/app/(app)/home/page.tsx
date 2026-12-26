import { Suspense } from "react";
import {
  ContinueSection,
  loadDashboardSnapshot,
  NextStepSection,
  ReviewReadySection,
  WeeklySection,
} from "@/app/(app)/home/dashboard-sections";
import { DailyIntentionPicker } from "@/components/student/daily-intention";
import { FocusTimer } from "@/components/student/focus-timer";
import { OnboardingCard } from "@/components/student/onboarding-card";
import { Card, CardHint, CardTitle } from "@/components/ui/card";
import { CardSkeleton } from "@/components/ui/page-skeleton";
import { requireSession } from "@/lib/auth/session";
import { translatorFor } from "@/lib/i18n/dictionary";
import { dailyNote, greetingKey } from "@/lib/utils/greeting";

export const metadata = { title: "Home" };

export default async function HomePage() {
  // The session is already resolved by the layout and shared with this page
  // (React `cache()`), so this costs nothing extra.
  const session = await requireSession();
  const { profile } = session;
  const t = translatorFor(profile.preferred_language);

  // Kick the dashboard data off now, but do not wait for it: the shell below
  // renders immediately and each card streams in when its data arrives.
  const snapshot = loadDashboardSnapshot(session.userId);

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

      <Suspense fallback={<CardSkeleton tall />}>
        <NextStepSection snapshot={snapshot} title={t("next_step_title")} />
      </Suspense>

      <div className="grid gap-6 sm:grid-cols-2">
        <Suspense fallback={<CardSkeleton />}>
          <ContinueSection snapshot={snapshot} title={t("continue_title")} emptyLabel={t("continue_empty")} />
        </Suspense>
        <Suspense fallback={<CardSkeleton />}>
          <ReviewReadySection snapshot={snapshot} title={t("review_ready")} />
        </Suspense>
      </div>

      <div className="grid gap-6 lg:grid-cols-[1.1fr_1fr]">
        <Suspense fallback={<CardSkeleton />}>
          <WeeklySection snapshot={snapshot} title={t("weekly_title")} emptyLabel={t("weekly_empty")} />
        </Suspense>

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
