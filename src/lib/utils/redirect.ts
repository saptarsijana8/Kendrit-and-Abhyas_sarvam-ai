/**
 * Post-authentication redirect targets.
 *
 * Only a same-site, relative path is allowed. Anything that could leave the
 * site (a scheme, a protocol-relative `//host`, a backslash) falls back to the
 * default. Used by the auth callback and any `next` parameter.
 */
export function safeNextPath(value: string | null | undefined, fallback = "/home"): string {
  if (typeof value !== "string") return fallback;
  const trimmed = value.trim();
  if (trimmed.length === 0 || trimmed.length > 512) return fallback;
  if (!trimmed.startsWith("/")) return fallback;
  if (trimmed.startsWith("//")) return fallback;
  if (trimmed.includes("://") || trimmed.includes("\\")) return fallback;
  if (/[\u0000-\u001f]/.test(trimmed)) return fallback;
  return trimmed;
}
