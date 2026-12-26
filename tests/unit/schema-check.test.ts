import { describe, expect, it, vi } from "vitest";
import type { SupabaseClient } from "@supabase/supabase-js";
import {
  checkDatabaseSchema,
  isMissingColumnError,
  isMissingTableError,
  isSchemaMissingError,
} from "@/lib/supabase/schema-check";

type Result = { error: { code: string; message?: string } | null };

/** Minimal PostgREST stand-in: records each probe and answers from `handler`. */
function fakeAdmin(handler: (table: string, columns: string) => Result): SupabaseClient {
  return {
    from: (table: string) => ({
      select: (columns: string) => ({
        limit: () => Promise.resolve(handler(table, columns)),
      }),
    }),
  } as unknown as SupabaseClient;
}

describe("schema error classification", () => {
  it("recognises missing tables and columns from Postgres and PostgREST", () => {
    expect(isMissingTableError({ code: "42P01" })).toBe(true);
    expect(isMissingTableError({ code: "PGRST205" })).toBe(true);
    expect(isMissingColumnError({ code: "42703" })).toBe(true);
    expect(isMissingColumnError({ code: "PGRST204" })).toBe(true);
    expect(isSchemaMissingError({ code: "42501" })).toBe(true);
    expect(isSchemaMissingError({ code: "57014" })).toBe(false);
    expect(isSchemaMissingError(null)).toBe(false);
  });
});

describe("checkDatabaseSchema", () => {
  it("reports ok when every table and column reads", async () => {
    const report = await checkDatabaseSchema(fakeAdmin(() => ({ error: null })));
    expect(report).toEqual({ ok: true, problems: [] });
  });

  it("names the missing profile column and its migration", async () => {
    const admin = fakeAdmin((table, columns) => {
      if (table !== "profiles") return { error: null };
      if (columns.includes("daily_intention") && columns === "daily_intention") {
        return { error: { code: "42703", message: "column profiles.daily_intention does not exist" } };
      }
      if (columns.includes("daily_intention")) {
        return { error: { code: "42703", message: "column profiles.daily_intention does not exist" } };
      }
      return { error: null };
    });

    const report = await checkDatabaseSchema(admin);
    expect(report.ok).toBe(false);
    expect(report.problems).toContain("column profiles.daily_intention is missing — run migration 0002");
  });

  it("names a missing table once, with the migration that creates it", async () => {
    const admin = fakeAdmin((table) =>
      table === "document_chunks" ? { error: { code: "PGRST205", message: "Could not find the table" } } : { error: null },
    );

    const report = await checkDatabaseSchema(admin);
    expect(report.ok).toBe(false);
    expect(report.problems).toEqual(["table document_chunks is missing — run migration 0006"]);
  });

  it("collapses permission-denied tables into one line that names migration 0009", async () => {
    const admin = fakeAdmin(() => ({ error: { code: "42501", message: "permission denied for table" } }));

    const report = await checkDatabaseSchema(admin);
    expect(report.ok).toBe(false);
    expect(report.problems).toEqual([
      "The API roles have no privileges on the public tables (permission denied, 42501) — run migration 0009_api_role_grants.sql",
    ]);
  });

  it("keeps a missing column next to the privilege problem", async () => {
    const admin = fakeAdmin((table, columns) => {
      if (table === "flashcards" && columns === "fsrs_revision") {
        return { error: { code: "42703", message: "column flashcards.fsrs_revision does not exist" } };
      }
      return { error: { code: "42501", message: "permission denied for table" } };
    });

    const report = await checkDatabaseSchema(admin);
    expect(report.problems).toContain("column flashcards.fsrs_revision is missing — run migration 0005");
    expect(report.problems).toContain(
      "The API roles have no privileges on the public tables (permission denied, 42501) — run migration 0009_api_role_grants.sql",
    );
  });

  it("gives up with a clear message when the database never answers", async () => {
    vi.useFakeTimers();
    const admin = {
      from: () => ({ select: () => ({ limit: () => new Promise(() => {}) }) }),
    } as unknown as SupabaseClient;

    const pending = checkDatabaseSchema(admin);
    await vi.advanceTimersByTimeAsync(5_000);

    await expect(pending).resolves.toEqual({
      ok: false,
      problems: ["The database did not answer in time — check that the Supabase project is running."],
    });
    vi.useRealTimers();
  });

  it("reports a non-schema error without calling it a missing migration", async () => {
    const admin = fakeAdmin((table) =>
      table === "topics" ? { error: { code: "57014", message: "statement timeout" } } : { error: null },
    );

    const report = await checkDatabaseSchema(admin);
    expect(report.ok).toBe(false);
    expect(report.problems).toEqual(["table topics could not be read (57014)"]);
  });
});
