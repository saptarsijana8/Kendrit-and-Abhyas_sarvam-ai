import Link from "next/link";
import { NextStepCard } from "@/components/student/next-step-card";
import { WeeklyRhythm } from "@/components/student/weekly-rhythm";
import { Card, CardHint, CardTitle } from "@/components/ui/card";
import { DashboardDataError } from "@/components/ui/dashboard-data-error";
import { DataUnavailable } from "@/components/ui/data-unavailable";
import { Icon } from "@/components/ui/icon";
import { LearnerSnapshotError, loadLearnerSnapshot, type LearnerSnapshot } from "@/lib/learning/learner-context";
import { logEvent } from "@/lib/log";
import { createSupabaseAdminClient } from "@/lib/supabase/admin";

/**
 * The dashboard's data is loaded behind Suspense boundaries so the page shell
 * (greeting, onboarding, intention, focus timer) paints as soon as the session
 * is known. Nothing here blocks the shell.
 *
 * The promise never rejects: a failure becomes a value the cards can render as
 * an honest retry state instead of taking the whole page down.
 */
export type DashboardSnapshot =
  | { status: "ready"; snapshot: LearnerSnapshot }
  | { status: "unavailable" }
  | { status: "failed" };

/** Starts the snapshot load immediately; the caller does not await it. */
export function loadDashboardSnapshot(userId: string): Promise<DashboardSnapshot> {
  let admin;
  try {
    admin = createSupabaseAdminClient();
  } catch {
    return Promise.resolve({ status: "unavailable" as const });
  }

  return loadLearnerSnapshot(admin, userId).then(
    (snapshot) => ({ status: "ready" as const, snapshot }),
    (error: unknown) => {
      logEvent("home.snapshot_failed", {
        reason: error instanceof LearnerSnapshotError ? error.query : "unknown",
      });
      return { status: "failed" as const };
    },
  );
}

function SnapshotProblem({ result }: { result: Exclude<DashboardSnapshot, { status: "ready" }> }) {
  if (result.status === "unavailable") return <DataUnavailable what="Your dashboard" />;
  return <DashboardDataError />;
}

export async function NextStepSection({
  snapshot,
  title,
}: {
  snapshot: Promise<DashboardSnapshot>;
  title: string;
}) {
  const result = await snapshot;
  if (result.status !== "ready") return <SnapshotProblem result={result} />;
  return <NextStepCard recommendation={result.snapshot.recommendation} title={title} />;
}

export async function ContinueSection({
  snapshot,
  title,
  emptyLabel,
}: {
  snapshot: Promise<DashboardSnapshot>;
  title: string;
  emptyLabel: string;
}) {
  const result = await snapshot;
  if (result.status !== "ready") return <SnapshotProblem result={result} />;

  const lastTopic = result.snapshot.mastery.find((m) => m.evidenceCount > 0) ?? null;

  return (
    <Card>
      <CardTitle>{title}</CardTitle>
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
        <CardHint className="mt-3">{emptyLabel}</CardHint>
      )}
    </Card>
  );
}

export async function ReviewReadySection({
  snapshot,
  title,
}: {
  snapshot: Promise<DashboardSnapshot>;
  title: string;
}) {
  const result = await snapshot;
  if (result.status !== "ready") return <SnapshotProblem result={result} />;

  const dueCardCount = result.snapshot.dueCardCount;

  return (
    <Card>
      <CardTitle>{title}</CardTitle>
      <p className="mt-3 text-lg font-medium text-ink">
        {dueCardCount === 0
          ? "Nothing due right now"
          : dueCardCount === 1
            ? "One card is ready"
            : `${dueCardCount} cards are ready`}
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
  );
}

export async function WeeklySection({
  snapshot,
  title,
  emptyLabel,
}: {
  snapshot: Promise<DashboardSnapshot>;
  title: string;
  emptyLabel: string;
}) {
  const result = await snapshot;
  if (result.status !== "ready") return <SnapshotProblem result={result} />;

  return (
    <Card>
      <CardTitle>{title}</CardTitle>
      <div className="mt-4">
        <WeeklyRhythm days={result.snapshot.weekly} emptyLabel={emptyLabel} />
      </div>
    </Card>
  );
}
