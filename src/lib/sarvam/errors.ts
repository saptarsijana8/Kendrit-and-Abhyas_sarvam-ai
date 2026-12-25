/**
 * Shared error type for every Sarvam adapter.
 *
 * `http` keeps the provider status code. Two statuses get their own kind because
 * the UI must treat them differently: 402 (no credits left — do not retry) and
 * 429 (rate limit — respect Retry-After). The remaining kinds are local guards.
 */
export type SarvamErrorKind =
  | "not_configured"
  | "timeout"
  | "http"
  | "invalid_response"
  | "network"
  | "insufficient_quota"
  | "rate_limited"
  | "budget_exceeded"
  | "confirmation_required";

export interface SarvamErrorOptions {
  status?: number;
  cause?: unknown;
  retryAfterSeconds?: number | null;
}

export class SarvamError extends Error {
  readonly kind: SarvamErrorKind;
  readonly status: number | null;
  readonly retryAfterSeconds: number | null;

  constructor(kind: SarvamErrorKind, message: string, options: SarvamErrorOptions = {}) {
    super(message);
    this.name = "SarvamError";
    this.kind = kind;
    this.status = options.status ?? null;
    this.retryAfterSeconds = options.retryAfterSeconds ?? null;
    if (options.cause !== undefined) this.cause = options.cause;
  }
}

/** Pull a human-readable message out of the several error body shapes Sarvam uses. */
export function readProviderMessage(body: unknown): string | null {
  if (body === null || typeof body !== "object") return null;
  const record = body as Record<string, unknown>;

  const error = record.error;
  if (typeof error === "string" && error.trim()) return error;
  if (error && typeof error === "object") {
    const nested = error as Record<string, unknown>;
    if (typeof nested.message === "string" && nested.message.trim()) return nested.message;
  }
  for (const key of ["message", "detail", "title", "error_message"]) {
    const value = record[key];
    if (typeof value === "string" && value.trim()) return value;
  }
  return null;
}

/** Map an HTTP status to the error kind the rest of the app switches on. */
export function kindForStatus(status: number): SarvamErrorKind {
  if (status === 402) return "insufficient_quota";
  if (status === 429) return "rate_limited";
  return "http";
}
