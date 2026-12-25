import "server-only";
import { createClient, type SupabaseClient } from "@supabase/supabase-js";
import { getSupabasePublicEnv, getSupabaseServiceRoleKey } from "@/lib/env";

export class ServiceRoleUnavailableError extends Error {
  constructor() {
    super("SUPABASE_SERVICE_ROLE_KEY is missing. Server-side writes are unavailable.");
    this.name = "ServiceRoleUnavailableError";
  }
}

/**
 * Service-role client. It bypasses RLS, so EVERY caller must first verify the
 * signed-in user and ownership of the row it is about to read or write.
 * It must never be imported into a Client Component.
 */
export function createSupabaseAdminClient(): SupabaseClient {
  const env = getSupabasePublicEnv();
  const serviceKey = getSupabaseServiceRoleKey();
  if (!env || !serviceKey) throw new ServiceRoleUnavailableError();

  return createClient(env.NEXT_PUBLIC_SUPABASE_URL, serviceKey, {
    auth: { persistSession: false, autoRefreshToken: false, detectSessionInUrl: false },
  });
}

export function isServiceRoleConfigured(): boolean {
  return getSupabasePublicEnv() !== null && getSupabaseServiceRoleKey() !== null;
}
