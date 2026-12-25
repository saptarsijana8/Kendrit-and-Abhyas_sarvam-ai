import { z } from "zod";

/**
 * Environment access. Everything here is read on the server only.
 * Values that must never reach the browser (service role key, Sarvam key)
 * have no NEXT_PUBLIC_ prefix and are only read inside server modules.
 */

const supabasePublicSchema = z.object({
  NEXT_PUBLIC_SUPABASE_URL: z.url(),
  NEXT_PUBLIC_SUPABASE_ANON_KEY: z.string().min(1),
});

export type SupabasePublicEnv = z.infer<typeof supabasePublicSchema>;

/** Public Supabase settings, or null when the project is not configured yet. */
export function getSupabasePublicEnv(): SupabasePublicEnv | null {
  const parsed = supabasePublicSchema.safeParse({
    NEXT_PUBLIC_SUPABASE_URL: process.env.NEXT_PUBLIC_SUPABASE_URL,
    NEXT_PUBLIC_SUPABASE_ANON_KEY: process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY,
  });
  return parsed.success ? parsed.data : null;
}

/** Server-only Supabase service role key. Bypasses RLS — never send to a client. */
export function getSupabaseServiceRoleKey(): string | null {
  const key = process.env.SUPABASE_SERVICE_ROLE_KEY?.trim();
  return key ? key : null;
}

/**
 * Sarvam Token Factory settings, or null when SARVAM_API_KEY is missing.
 * Endpoint, header and model IDs were verified against docs.sarvam.ai on
 * 2026-12-25 (POST /v2/chat/completions, `api-subscription-key` header).
 */
export interface SarvamConfig {
  apiKey: string;
  baseUrl: string;
  model: string;
}

export const SARVAM_DEFAULT_BASE_URL = "https://api.sarvam.ai";
/** Default only — override with SARVAM_CHAT_MODEL. Verified in the model list on 2026-12-25. */
export const SARVAM_DEFAULT_MODEL = "sarvam-105b";

export function getSarvamConfig(): SarvamConfig | null {
  const apiKey = process.env.SARVAM_API_KEY?.trim();
  if (!apiKey) return null;
  const baseUrl = (process.env.SARVAM_BASE_URL?.trim() || SARVAM_DEFAULT_BASE_URL).replace(/\/+$/, "");
  const model = process.env.SARVAM_CHAT_MODEL?.trim() || SARVAM_DEFAULT_MODEL;
  return { apiKey, baseUrl, model };
}

export function isSarvamConfigured(): boolean {
  return getSarvamConfig() !== null;
}

/**
 * The public URL of this application, used for links we put in emails
 * (email confirmation, password reset). Read from configuration — never from
 * a request header, which the client controls.
 */
export function getAppUrl(): string | null {
  const raw = process.env.NEXT_PUBLIC_APP_URL?.trim();
  if (!raw) return null;
  const parsed = z.url().safeParse(raw);
  if (!parsed.success) return null;
  return parsed.data.replace(/\/+$/, "");
}
