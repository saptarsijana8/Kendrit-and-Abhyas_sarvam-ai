import "server-only";
import type { SupabaseClient } from "@supabase/supabase-js";
import type { MasteryBand, MistakeCategory } from "@/lib/types";
import { recommendNextStep, type Recommendation, type RecommendationInput } from "@/lib/learning/recommendations";
import { lastNDayKeys } from "@/lib/utils/format";
import { withTimeout } from "@/lib/utils/with-timeout";

/**
 * Loads the evidence-backed snapshot the dashboard, the companion and the
 * tutor prompt all read from. Everything here is an OBSERVED row in Supabase —
 * no model memory is involved.
 */

/** How long the dashboard waits for its data before giving up (and offering a retry). */
export const SNAPSHOT_TIMEOUT_MS = 8_000;

/**
 * A snapshot query failed or timed out. Thrown instead of quietly returning
 * empty data, so the dashboard can show an honest retry state rather than
 * telling a learner they have no cards when the database simply did not answer.
 */
export class LearnerSnapshotError extends Error {
  readonly query: string;

  constructor(message: string, query: string, options?: { cause?: unknown }) {
    super(message, options);
    this.name = "LearnerSnapshotError";
    this.query = query;
  }
}

export interface RecentEvent {
  id: string;
  event_type: string;
  topic_id: string | null;
  observed_data: Record<string, unknown>;
  created_at: string;
}

export interface MistakeSnapshot {
  id: string;
  topicId: string | null;
  topicName: string | null;
  category: MistakeCategory;
  description: string;
  confidence: number | null;
  status: string;
  evidenceEventIds: string[];
  lastSeenAt: string;
}

export interface MasterySnapshot {
  topicId: string;
  topicName: string;
  band: MasteryBand;
  evidenceCount: number;
  lastPracticedAt: string | null;
}

export interface WeeklyDay {
  key: string;
  count: number;
}

export interface LearnerSnapshot {
  dueCardCount: number;
  mistakes: MistakeSnapshot[];
  mastery: MasterySnapshot[];
  topics: Array<{ id: string; name: string }>;
  recentEvents: RecentEvent[];
  recommendation: Recommendation;
  weekly: WeeklyDay[];
}

type Row = Record<string, unknown>;

function asString(value: unknown): string | null {
  return typeof value === "string" ? value : null;
}

function asNumber(value: unknown): number | null {
  return typeof value === "number" ? value : null;
}

function topicNameOf(joined: unknown): string | null {
  if (Array.isArray(joined)) {
    const first = joined[0] as Row | undefined;
    return first ? asString(first.name) : null;
  }
  if (joined && typeof joined === "object") return asString((joined as Row).name);
  return null;
}

export async function loadLearnerSnapshot(admin: SupabaseClient, userId: string): Promise<LearnerSnapshot> {
  const now = new Date();
  const nowIso = now.toISOString();
  const weekStart = new Date(now.getTime() - 7 * 24 * 60 * 60 * 1000).toISOString();

  const [dueRes, mistakesRes, masteryRes, topicsRes, eventsRes, weekRes] = await withTimeout(
    Promise.all([
      admin.from("flashcards").select("id").eq("user_id", userId).eq("suspended", false).or(`due_at.is.null,due_at.lte.${nowIso}`),
      admin
        .from("mistake_patterns")
        .select("id, topic_id, category, description, confidence, status, evidence_event_ids, last_seen_at, topics(name)")
        .eq("user_id", userId)
        .in("status", ["tentative", "confirmed"])
        .order("last_seen_at", { ascending: false })
        .limit(10),
      admin
        .from("topic_mastery")
        .select("topic_id, mastery_band, evidence_count, last_practiced_at, topics(name)")
        .eq("user_id", userId)
        .order("last_practiced_at", { ascending: false })
        .limit(20),
      admin.from("topics").select("id, name").order("name"),
      admin
        .from("learning_events")
        .select("id, event_type, topic_id, observed_data, created_at")
        .eq("user_id", userId)
        .order("created_at", { ascending: false })
        .limit(12),
      admin.from("learning_events").select("created_at").eq("user_id", userId).gte("created_at", weekStart),
    ]),
    SNAPSHOT_TIMEOUT_MS,
    "learner snapshot",
  ).catch((error: unknown) => {
    throw new LearnerSnapshotError("Dashboard data did not load in time.", "timeout", { cause: error });
  });

  const failed = [
    { name: "flashcards", error: dueRes.error },
    { name: "mistake_patterns", error: mistakesRes.error },
    { name: "topic_mastery", error: masteryRes.error },
    { name: "topics", error: topicsRes.error },
    { name: "learning_events", error: eventsRes.error },
    { name: "weekly_events", error: weekRes.error },
  ].find((result) => result.error);
  if (failed?.error) {
    throw new LearnerSnapshotError(`Dashboard data query failed: ${failed.name}.`, failed.name, { cause: failed.error });
  }

  const dueRows = (dueRes.data ?? []) as Row[];
  const mistakeRows = (mistakesRes.data ?? []) as Row[];
  const masteryRows = (masteryRes.data ?? []) as Row[];
  const topicRows = (topicsRes.data ?? []) as Row[];
  const eventRows = (eventsRes.data ?? []) as Row[];
  const weekRows = (weekRes.data ?? []) as Row[];

  const mistakes: MistakeSnapshot[] = mistakeRows.map((row) => ({
    id: String(row.id),
    topicId: asString(row.topic_id),
    topicName: topicNameOf(row.topics),
    category: (asString(row.category) ?? "other") as MistakeCategory,
    description: asString(row.description) ?? "",
    confidence: asNumber(row.confidence),
    status: asString(row.status) ?? "tentative",
    evidenceEventIds: Array.isArray(row.evidence_event_ids) ? (row.evidence_event_ids as string[]) : [],
    lastSeenAt: asString(row.last_seen_at) ?? "",
  }));

  const mastery: MasterySnapshot[] = masteryRows.map((row) => ({
    topicId: String(row.topic_id),
    topicName: topicNameOf(row.topics) ?? "Topic",
    band: (asString(row.mastery_band) ?? "getting_started") as MasteryBand,
    evidenceCount: asNumber(row.evidence_count) ?? 0,
    lastPracticedAt: asString(row.last_practiced_at),
  }));

  const topics = topicRows.map((row) => ({ id: String(row.id), name: String(row.name) }));

  const recentEvents: RecentEvent[] = eventRows.map((row) => ({
    id: String(row.id),
    event_type: String(row.event_type),
    topic_id: asString(row.topic_id),
    observed_data: (row.observed_data as Record<string, unknown>) ?? {},
    created_at: String(row.created_at),
  }));

  const dayKeys = lastNDayKeys(7, now);
  const counts = new Map<string, number>();
  for (const row of weekRows) {
    const created = asString(row.created_at);
    if (!created) continue;
    const key = new Date(created).toISOString().slice(0, 10);
    counts.set(key, (counts.get(key) ?? 0) + 1);
  }
  const weekly: WeeklyDay[] = dayKeys.map((key) => ({ key, count: counts.get(key) ?? 0 }));

  const input: RecommendationInput = {
    dueCardCount: dueRows.length,
    mistakes: mistakes.map((m) => ({
      topicId: m.topicId,
      topicName: m.topicName,
      category: m.category,
      confidence: m.confidence,
      evidenceEventIds: m.evidenceEventIds,
      lastSeenAt: m.lastSeenAt,
    })),
    mastery,
    topics,
    recentEventIds: recentEvents.map((e) => e.id),
  };

  return {
    dueCardCount: dueRows.length,
    mistakes,
    mastery,
    topics,
    recentEvents,
    recommendation: recommendNextStep(input),
    weekly,
  };
}

/** Compact lines about recent observed learning for the tutor prompt (bounded). */
export function summariseRecentLearning(snapshot: LearnerSnapshot): string[] {
  const lines: string[] = [];
  const topicName = new Map(snapshot.topics.map((t) => [t.id, t.name]));

  for (const m of snapshot.mastery.slice(0, 4)) {
    lines.push(
      `Topic "${m.topicName}": band ${m.band.replace("_", " ")} after ${m.evidenceCount} practice answer${m.evidenceCount === 1 ? "" : "s"}.`,
    );
  }
  for (const m of snapshot.mistakes.filter((x) => (x.confidence ?? 0) >= 0.4).slice(0, 2)) {
    const name = m.topicName ?? (m.topicId ? topicName.get(m.topicId) : undefined) ?? "a topic";
    lines.push(`Possible repeated mistake in ${name}: ${m.category.replace("_", " ")} (confidence ${m.confidence ?? 0}).`);
  }
  const due = snapshot.dueCardCount;
  if (due > 0) lines.push(`${due} revision card${due === 1 ? " is" : "s are"} due.`);

  return lines.slice(0, 8);
}
