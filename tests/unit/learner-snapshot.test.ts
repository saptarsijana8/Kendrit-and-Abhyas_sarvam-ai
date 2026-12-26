import { describe, expect, it, vi } from "vitest";
import { LearnerSnapshotError, loadLearnerSnapshot, SNAPSHOT_TIMEOUT_MS } from "@/lib/learning/learner-context";
import type { SupabaseClient } from "@supabase/supabase-js";

/**
 * The dashboard snapshot must never report "nothing due" when the database
 * simply did not answer: a failed or hung query throws so the page can show a
 * retry state (SIGNUP_PERFORMANCE_AUDIT.md).
 */

type QueryResult = { data: unknown; error: unknown };

function builder(result: QueryResult | Promise<QueryResult>) {
  const node: Record<string, unknown> = {};
  for (const method of ["select", "eq", "in", "order", "limit", "or", "gte"]) node[method] = () => node;
  node.then = (resolve: (value: QueryResult) => unknown, reject: (reason: unknown) => unknown) =>
    Promise.resolve(result).then(resolve, reject);
  return node;
}

function fakeClient(byTable: Record<string, QueryResult | Promise<QueryResult>>): SupabaseClient {
  return {
    from: (table: string) => {
      const result = byTable[table];
      if (!result) throw new Error(`unexpected table ${table}`);
      return builder(result);
    },
  } as unknown as SupabaseClient;
}

const EMPTY_OK: QueryResult = { data: [], error: null };

function healthyTables(): Record<string, QueryResult> {
  return {
    flashcards: { data: [{ id: "c1" }], error: null },
    mistake_patterns: EMPTY_OK,
    topic_mastery: EMPTY_OK,
    topics: { data: [{ id: "t1", name: "Fractions" }], error: null },
    learning_events: EMPTY_OK,
  };
}

describe("loadLearnerSnapshot", () => {
  it("loads a snapshot when every query succeeds", async () => {
    const snapshot = await loadLearnerSnapshot(fakeClient(healthyTables()), "user-1");
    expect(snapshot.dueCardCount).toBe(1);
    expect(snapshot.topics).toEqual([{ id: "t1", name: "Fractions" }]);
    expect(snapshot.weekly).toHaveLength(7);
  });

  it("throws when a query returns an error instead of showing empty data", async () => {
    const tables = healthyTables();
    tables.flashcards = { data: null, error: { code: "57014", message: "canceling statement due to statement timeout" } };

    await expect(loadLearnerSnapshot(fakeClient(tables), "user-1")).rejects.toBeInstanceOf(LearnerSnapshotError);
    await expect(loadLearnerSnapshot(fakeClient(tables), "user-1")).rejects.toMatchObject({ query: "flashcards" });
  });

  it("gives up after the timeout when a query never answers", async () => {
    vi.useFakeTimers();
    const tables: Record<string, QueryResult | Promise<QueryResult>> = {
      ...healthyTables(),
      topic_mastery: new Promise<QueryResult>(() => {}),
    };

    const pending = loadLearnerSnapshot(fakeClient(tables as Record<string, QueryResult>), "user-1");
    const assertion = expect(pending).rejects.toMatchObject({ name: "LearnerSnapshotError", query: "timeout" });
    await vi.advanceTimersByTimeAsync(SNAPSHOT_TIMEOUT_MS);
    await assertion;
    vi.useRealTimers();
  });
});
