import "server-only";
import { getSarvamConfig } from "@/lib/env";
import { kindForStatus, readProviderMessage, SarvamError } from "@/lib/sarvam/errors";

/**
 * One HTTP path for every Sarvam call made by the playground adapters.
 *
 * Responsibilities: API key header, timeout, JSON/multipart bodies, error
 * mapping (402 vs 429 vs other), Retry-After capture, latency measurement.
 * It never logs the key or the body.
 */

const DEFAULT_TIMEOUT_MS = 60_000;

export interface SarvamCallOptions {
  /** Path after the base URL, e.g. "/speech-to-text" or "/doc-ai/v1/job/parse". */
  path: string;
  method?: "GET" | "POST";
  json?: unknown;
  formData?: FormData;
  headers?: Record<string, string>;
  timeoutMs?: number;
}

export interface SarvamCallResult<T> {
  data: T;
  status: number;
  latencyMs: number;
}

function parseRetryAfter(value: string | null): number | null {
  if (!value) return null;
  const seconds = Number(value);
  if (Number.isFinite(seconds) && seconds >= 0) return seconds;
  const date = Date.parse(value);
  if (Number.isNaN(date)) return null;
  return Math.max(0, Math.round((date - Date.now()) / 1000));
}

export async function sarvamCall<T = unknown>(options: SarvamCallOptions): Promise<SarvamCallResult<T>> {
  const config = getSarvamConfig();
  if (!config) {
    throw new SarvamError("not_configured", "SARVAM_API_KEY is not set on the server.");
  }

  const timeoutMs = options.timeoutMs ?? DEFAULT_TIMEOUT_MS;
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), timeoutMs);
  const startedAt = Date.now();

  const headers: Record<string, string> = {
    "api-subscription-key": config.apiKey,
    ...(options.headers ?? {}),
  };

  let body: BodyInit | undefined;
  if (options.formData) {
    body = options.formData;
  } else if (options.json !== undefined) {
    headers["content-type"] = "application/json";
    body = JSON.stringify(options.json);
  }

  try {
    const response = await fetch(`${config.baseUrl}${options.path}`, {
      method: options.method ?? "POST",
      headers,
      body,
      signal: controller.signal,
      cache: "no-store",
    });

    const latencyMs = Date.now() - startedAt;

    let rawBody: unknown = null;
    const text = await response.text();
    if (text) {
      try {
        rawBody = JSON.parse(text);
      } catch {
        rawBody = { message: text.slice(0, 500) };
      }
    }

    if (!response.ok) {
      const message = readProviderMessage(rawBody) ?? `Sarvam API returned HTTP ${response.status}.`;
      throw new SarvamError(kindForStatus(response.status), message, {
        status: response.status,
        retryAfterSeconds: parseRetryAfter(response.headers.get("retry-after")),
      });
    }

    return { data: rawBody as T, status: response.status, latencyMs };
  } catch (error) {
    if (error instanceof SarvamError) throw error;
    if (error instanceof Error && error.name === "AbortError") {
      throw new SarvamError("timeout", `Sarvam did not respond within ${timeoutMs} ms.`, { cause: error });
    }
    throw new SarvamError("network", "Could not reach the Sarvam API.", { cause: error });
  } finally {
    clearTimeout(timer);
  }
}

/** Same as sarvamCall but returns the raw Response — used for SSE streaming. */
export async function sarvamStream(options: SarvamCallOptions): Promise<{ response: Response; latencyMs: number }> {
  const config = getSarvamConfig();
  if (!config) throw new SarvamError("not_configured", "SARVAM_API_KEY is not set on the server.");

  const timeoutMs = options.timeoutMs ?? DEFAULT_TIMEOUT_MS;
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), timeoutMs);
  const startedAt = Date.now();

  const headers: Record<string, string> = {
    "api-subscription-key": config.apiKey,
    ...(options.headers ?? {}),
  };
  if (options.json !== undefined) headers["content-type"] = "application/json";

  try {
    const response = await fetch(`${config.baseUrl}${options.path}`, {
      method: options.method ?? "POST",
      headers,
      body: options.json !== undefined ? JSON.stringify(options.json) : undefined,
      signal: controller.signal,
      cache: "no-store",
    });
    const latencyMs = Date.now() - startedAt;
    if (!response.ok) {
      const text = await response.text();
      let parsed: unknown = null;
      try {
        parsed = JSON.parse(text);
      } catch {
        parsed = null;
      }
      const message = readProviderMessage(parsed) ?? `Sarvam API returned HTTP ${response.status}.`;
      throw new SarvamError(kindForStatus(response.status), message, {
        status: response.status,
        retryAfterSeconds: parseRetryAfter(response.headers.get("retry-after")),
      });
    }
    return { response, latencyMs };
  } catch (error) {
    if (error instanceof SarvamError) throw error;
    if (error instanceof Error && error.name === "AbortError") {
      throw new SarvamError("timeout", `Sarvam did not respond within ${timeoutMs} ms.`, { cause: error });
    }
    throw new SarvamError("network", "Could not reach the Sarvam API.", { cause: error });
  } finally {
    clearTimeout(timer);
  }
}
