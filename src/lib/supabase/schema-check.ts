import "server-only";
import type { SupabaseClient } from "@supabase/supabase-js";
import { withTimeout } from "@/lib/utils/with-timeout";

/**
 * Readiness check for the database schema the app needs.
 *
 * The app's pages read `profiles` on every signed-in request (see
 * src/lib/auth/session.ts). When a migration has not been applied, that read
 * fails with a missing-table or missing-column error and the learner sees a
 * generic retry screen. This check names what is missing so /setup and
 * /api/health can say which migration file to run.
 */

export interface SchemaReport {
  ok: boolean;
  problems: string[];
}

interface RequiredTable {
  table: string;
  columns: readonly string[];
  /** The migration file that creates the table or the last columns listed. */
  migration: string;
}

const REQUIRED: readonly RequiredTable[] = [
  { table: "profiles", columns: ["id", "display_name", "role", "preferred_language"], migration: "0001" },
  { table: "profiles", columns: ["daily_intention", "onboarding_completed_at"], migration: "0002" },
  { table: "subjects", columns: ["id"], migration: "0001" },
  { table: "topics", columns: ["id"], migration: "0001" },
  { table: "learning_materials", columns: ["id"], migration: "0001" },
  { table: "questions", columns: ["id"], migration: "0001" },
  { table: "question_answer_keys", columns: ["question_id"], migration: "0001" },
  { table: "conversations", columns: ["id"], migration: "0001" },
  { table: "messages", columns: ["id"], migration: "0001" },
  { table: "learning_events", columns: ["id"], migration: "0001" },
  { table: "topic_mastery", columns: ["user_id"], migration: "0001" },
  { table: "mistake_patterns", columns: ["id"], migration: "0001" },
  { table: "flashcards", columns: ["id", "source_type"], migration: "0001" },
  { table: "flashcards", columns: ["fsrs_revision"], migration: "0005" },
  { table: "review_logs", columns: ["id"], migration: "0001" },
  { table: "classes", columns: ["id"], migration: "0001" },
  { table: "class_members", columns: ["class_id"], migration: "0001" },
  { table: "assignments", columns: ["id"], migration: "0001" },
  { table: "quiz_attempts", columns: ["id"], migration: "0001" },
  { table: "question_responses", columns: ["id"], migration: "0001" },
  { table: "study_recommendations", columns: ["id"], migration: "0001" },
  { table: "document_chunks", columns: ["id"], migration: "0006" },
];

/** The whole check must answer within this budget, or the caller is told it timed out. */
export const SCHEMA_CHECK_TIMEOUT_MS = 5_000;

/** Postgres / PostgREST codes for "no such table" and "no such column". */
const MISSING_TABLE_CODES = new Set(["42P01", "PGRST205"]);
const MISSING_COLUMN_CODES = new Set(["42703", "PGRST204"]);
/** Postgres "insufficient_privilege": the API roles were never granted the table. */
const PRIVILEGE_CODES = new Set(["42501"]);

interface SupabaseError {
  code?: string | null;
}

export function isMissingTableError(error: SupabaseError | null | undefined): boolean {
  return MISSING_TABLE_CODES.has(error?.code ?? "");
}

export function isMissingColumnError(error: SupabaseError | null | undefined): boolean {
  return MISSING_COLUMN_CODES.has(error?.code ?? "");
}

export function isPrivilegeError(error: SupabaseError | null | undefined): boolean {
  return PRIVILEGE_CODES.has(error?.code ?? "");
}

/** True for the errors that mean "the database is not set up yet" (a migration, or the grants in 0009). */
export function isSchemaMissingError(error: SupabaseError | null | undefined): boolean {
  return isMissingTableError(error) || isMissingColumnError(error) || isPrivilegeError(error);
}

/** One table: either an empty list (fine) or the problems found. */
async function checkOne(admin: SupabaseClient, item: RequiredTable): Promise<string[]> {
  const { error } = await admin.from(item.table).select(item.columns.join(",")).limit(1);
  if (!error) return [];

  if (isMissingTableError(error)) {
    return [`table ${item.table} is missing — run migration ${item.migration}`];
  }

  if (isPrivilegeError(error)) {
    return [`table ${item.table} is not readable by the API role (permission denied, 42501) — run migration 0009`];
  }

  if (isMissingColumnError(error)) {
    const problems: string[] = [];
    for (const column of item.columns) {
      const { error: columnError } = await admin.from(item.table).select(column).limit(1);
      if (!columnError) continue;
      if (isMissingTableError(columnError)) {
        return [`table ${item.table} is missing — run migration ${item.migration}`];
      }
      if (isMissingColumnError(columnError)) {
        problems.push(`column ${item.table}.${column} is missing — run migration ${item.migration}`);
      }
    }
    return problems.length > 0 ? problems : [`table ${item.table} could not be read (${error.code ?? "unknown error"})`];
  }

  return [`table ${item.table} could not be read (${error.code ?? "unknown error"})`];
}

async function runCheck(admin: SupabaseClient): Promise<SchemaReport> {
  // Probed in parallel: one round trip per table, not one after another.
  const results = await Promise.all(REQUIRED.map((item) => checkOne(admin, item)));

  const seen = new Set<string>();
  const problems: string[] = [];
  for (const problem of results.flat()) {
    if (seen.has(problem)) continue;
    seen.add(problem);
    problems.push(problem);
  }

  // A project created without Supabase's default grants fails on every table
  // with 42501: one clear line is more useful than a list of 18. Other
  // problems (a missing column, say) are still listed after it.
  const PRIVILEGE_SUFFIX = " — run migration 0009";
  const privilegeProblems = problems.filter((p) => p.endsWith(PRIVILEGE_SUFFIX));
  const otherProblems = problems.filter((p) => !p.endsWith(PRIVILEGE_SUFFIX));

  // When a table is missing, its column problems say the same thing again.
  const missingTables = new Set(
    otherProblems
      .filter((p) => p.startsWith("table ") && p.includes(" is missing"))
      .map((p) => p.split(" ")[1] ?? ""),
  );
  const kept = otherProblems.filter((p) => {
    if (!p.startsWith("column ")) return true;
    const table = (p.split(" ")[1] ?? "").split(".")[0];
    return !missingTables.has(table ?? "");
  });

  const report =
    privilegeProblems.length > 0
      ? [
          "The API roles have no privileges on the public tables (permission denied, 42501) — run migration 0009_api_role_grants.sql",
          ...kept,
        ]
      : kept;

  return { ok: report.length === 0, problems: report };
}

export async function checkDatabaseSchema(admin: SupabaseClient): Promise<SchemaReport> {
  try {
    return await withTimeout(runCheck(admin), SCHEMA_CHECK_TIMEOUT_MS, "schema.check");
  } catch {
    return { ok: false, problems: ["The database did not answer in time — check that the Supabase project is running."] };
  }
}
