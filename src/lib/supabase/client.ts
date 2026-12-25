"use client";

import { createBrowserClient } from "@supabase/ssr";

/** Browser client — public anon key only, always subject to RLS. */
export function createSupabaseBrowserClient() {
  const url = process.env.NEXT_PUBLIC_SUPABASE_URL;
  const key = process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY;
  if (!url || !key) throw new Error("Supabase environment variables are missing.");
  return createBrowserClient(url, key);
}
