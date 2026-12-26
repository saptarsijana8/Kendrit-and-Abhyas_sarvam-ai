import { NextResponse } from "next/server";
import { getSarvamConfig, getSupabasePublicEnv, getSupabaseServiceRoleKey } from "@/lib/env";
import { createSupabaseAdminClient } from "@/lib/supabase/admin";
import { checkDatabaseSchema, type SchemaReport } from "@/lib/supabase/schema-check";
import { withTimeout } from "@/lib/utils/with-timeout";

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

/** Can this server reach Supabase Auth at all? A page that cannot shows the retry screen. */
async function readAuth(): Promise<{ ok: boolean; problems: string[] }> {
  const env = getSupabasePublicEnv();
  if (env === null) return { ok: false, problems: ["Supabase is not configured."] };
  try {
    const response = await withTimeout(
      fetch(`${env.NEXT_PUBLIC_SUPABASE_URL}/auth/v1/health`, {
        headers: { apikey: env.NEXT_PUBLIC_SUPABASE_ANON_KEY },
        cache: "no-store",
      }),
      4_000,
      "auth.health",
    );
    if (!response.ok) return { ok: false, problems: [`Supabase Auth answered HTTP ${response.status}.`] };
    return { ok: true, problems: [] };
  } catch {
    return { ok: false, problems: ["Supabase Auth did not answer in time."] };
  }
}

/**
 * Is SUPABASE_SERVICE_ROLE_KEY really a service-role key? The admin users
 * endpoint accepts only that key, so a 200 proves it (a 401 means the wrong
 * key was pasted — the app then cannot create a missing profile row).
 */
async function readServiceRole(): Promise<{ ok: boolean; problems: string[] }> {
  const env = getSupabasePublicEnv();
  const key = getSupabaseServiceRoleKey();
  if (env === null || key === null) return { ok: false, problems: ["SUPABASE_SERVICE_ROLE_KEY is not set."] };
  try {
    const response = await withTimeout(
      fetch(`${env.NEXT_PUBLIC_SUPABASE_URL}/auth/v1/admin/users?page=1&per_page=1`, {
        headers: { apikey: key, Authorization: `Bearer ${key}` },
        cache: "no-store",
      }),
      4_000,
      "auth.admin",
    );
    if (response.ok) return { ok: true, problems: [] };
    return {
      ok: false,
      problems: [
        `Supabase rejected SUPABASE_SERVICE_ROLE_KEY (HTTP ${response.status}) — paste the service_role key from Project Settings → API.`,
      ],
    };
  } catch {
    return { ok: false, problems: ["Supabase Auth admin endpoint did not answer in time."] };
  }
}

export async function GET() {
  const [database, auth, serviceRole] = await Promise.all([readDatabase(), readAuth(), readServiceRole()]);
  return NextResponse.json({
    status: "ok",
    checks: {
      supabasePublic: getSupabasePublicEnv() !== null,
      supabaseServiceRole: getSupabaseServiceRoleKey() !== null,
      sarvam: getSarvamConfig() !== null,
      sarvamModel: getSarvamConfig()?.model ?? null,
    },
    database,
    auth,
    serviceRole,
  });
}
