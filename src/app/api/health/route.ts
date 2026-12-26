import { NextResponse } from "next/server";
import { getSarvamConfig, getSupabasePublicEnv, getSupabaseServiceRoleKey } from "@/lib/env";
import { createSupabaseAdminClient } from "@/lib/supabase/admin";
import { checkDatabaseSchema, type SchemaReport } from "@/lib/supabase/schema-check";

export const dynamic = "force-dynamic";

/**
 * Readiness probe. Reports only whether each dependency is configured — never
 * a key, a URL or any user data — plus whether the database has the tables
 * and columns the app reads (so a missing migration is visible from a browser).
 */
async function readDatabase(): Promise<SchemaReport> {
  if (getSupabasePublicEnv() === null || getSupabaseServiceRoleKey() === null) {
    return { ok: false, problems: ["Supabase is not configured, so the database could not be checked."] };
  }
  try {
    return await checkDatabaseSchema(createSupabaseAdminClient());
  } catch {
    return { ok: false, problems: ["The database could not be reached from the server."] };
  }
}

export async function GET() {
  return NextResponse.json({
    status: "ok",
    checks: {
      supabasePublic: getSupabasePublicEnv() !== null,
      supabaseServiceRole: getSupabaseServiceRoleKey() !== null,
      sarvam: getSarvamConfig() !== null,
      sarvamModel: getSarvamConfig()?.model ?? null,
    },
    database: await readDatabase(),
  });
}
