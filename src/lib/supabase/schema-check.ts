import "server-only";
import type { SupabaseClient } from "@supabase/supabase-js";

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

/** Postgres / PostgREST codes for "no such table" and "no such column". */
const MISSING_TABLE_CODES = new Set(["42P01", "PGRST205"]);
const MISSING_COLUMN_CODES = new Set(["42703", "PGRST204"]);

interface SupabaseError {
  code?: string | null;
}

export function isMissingTableError(error: SupabaseError | null | undefined): boolean {
  return MISSING_TABLE_CODES.has(error?.code ?? "");
}

export function isMissingColumnError(error: SupabaseError | null | undefined): boolean {
  return MISSING_COLUMN_CODES.has(error?.code ?? "");
}

/** True for the errors that mean "a migration has not been applied". */
export function isSchemaMissingError(error: SupabaseError | null | undefined): boolean {
  return isMissingTableError(error) || isMissingColumnError(error);
}

export async function checkDatabaseSchema(admin: SupabaseClient): Promise<SchemaReport> {
  const problems: string[] = [];
  const reportedTables = new Set<string>();

  for (const item of REQUIRED) {
    if (reportedTables.has(item.table)) continue;

    const { error } = await admin.from(item.table).select(item.columns.join(",")).limit(1);
    if (!error) continue;

    if (isMissingTableError(error)) {
      problems.push(`table ${item.table} is missing — run migration ${item.migration}`);
      reportedTables.add(item.table);
      continue;
    }

    if (isMissingColumnError(error)) {
      for (const column of item.columns) {
        const { error: columnError } = await admin.from(item.table).select(column).limit(1);
        if (!columnError) continue;
        if (isMissingTableError(columnError)) {
          problems.push(`table ${item.table} is missing — run migration ${item.migration}`);
          reportedTables.add(item.table);
          break;
        }
        if (isMissingColumnError(columnError)) {
          problems.push(`column ${item.table}.${column} is missing — run migration ${item.migration}`);
        }
      }
      continue;
    }

    problems.push(`table ${item.table} could not be read (${error.code ?? "unknown error"})`);
  }

  return { ok: problems.length === 0, problems };
}
