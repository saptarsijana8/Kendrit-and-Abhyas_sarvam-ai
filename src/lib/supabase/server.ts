import { createServerClient } from "@supabase/ssr";
import { cookies } from "next/headers";
import { cache } from "react";
import { getSupabasePublicEnv } from "@/lib/env";

export class SupabaseNotConfiguredError extends Error {
  constructor() {
    super("Supabase environment variables are missing. See .env.example.");
    this.name = "SupabaseNotConfiguredError";
  }
}

/**
 * User-scoped Supabase client for Server Components, Server Actions and Route
 * Handlers. It carries the user's session cookie and is subject to RLS.
 *
 * Memoised per request with React `cache()`: the layout and the page it wraps
 * (and any two actions in one request) reuse the same client instead of each
 * rebuilding it and re-reading the cookie store. It is never shared between
 * requests.
 */
export const createSupabaseServerClient = cache(async () => {
  const env = getSupabasePublicEnv();
  if (!env) throw new SupabaseNotConfiguredError();

  const cookieStore = await cookies();

  return createServerClient(env.NEXT_PUBLIC_SUPABASE_URL, env.NEXT_PUBLIC_SUPABASE_ANON_KEY, {
    cookies: {
      getAll() {
        return cookieStore.getAll();
      },
      setAll(cookiesToSet) {
        try {
          cookiesToSet.forEach(({ name, value, options }) => cookieStore.set(name, value, options));
        } catch {
          // Called from a Server Component: the proxy refreshes the session instead.
        }
      },
    },
  });
});
