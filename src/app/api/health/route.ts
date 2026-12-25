import { NextResponse } from "next/server";
import { getSarvamConfig, getSupabasePublicEnv, getSupabaseServiceRoleKey } from "@/lib/env";

export const dynamic = "force-dynamic";

/**
 * Readiness probe. Reports only whether each dependency is configured — never
 * a key, a URL or any user data.
 */
export function GET() {
  return NextResponse.json({
    status: "ok",
    checks: {
      supabasePublic: getSupabasePublicEnv() !== null,
      supabaseServiceRole: getSupabaseServiceRoleKey() !== null,
      sarvam: getSarvamConfig() !== null,
      sarvamModel: getSarvamConfig()?.model ?? null,
    },
  });
}
