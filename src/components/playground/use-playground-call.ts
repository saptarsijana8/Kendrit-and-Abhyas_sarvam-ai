"use client";

import { useCallback, useState } from "react";

export type PlaygroundMode = "real" | "demo";

export interface CallError {
  code: string;
  message: string;
}

export interface CallResult<T> {
  ok: boolean;
  status: number;
  mode: PlaygroundMode | null;
  data: T | null;
  error?: CallError;
}

const FRIENDLY: Record<string, string> = {
  SARVAM_NOT_CONFIGURED: "SARVAM_API_KEY is not set on the server. Switch to Demo mode to explore this page.",
  PLAYGROUND_DISABLED: "The playground is turned off (SARVAM_ENABLE_PLAYGROUND=false).",
  RATE_LIMITED: "Too many requests in a minute. Wait a moment and try again.",
  SARVAM_RATE_LIMITED: "Sarvam rate limit reached. Wait and retry; nothing was retried automatically.",
  SARVAM_INSUFFICIENT_QUOTA: "Sarvam credits are exhausted (HTTP 402). Add credits in the Sarvam dashboard.",
  SARVAM_TIMEOUT: "Sarvam did not answer in time. Try a shorter input.",
  BUDGET_EXCEEDED: "Today's local development budget is used up.",
  CATEGORY_BUDGET_EXCEEDED: "This API's share of today's budget is used up.",
  CONFIRMATION_REQUIRED: "This request costs more than the per-request limit. Confirm to send it.",
  NETWORK: "Could not reach the playground route. Check that the dev server is running.",
};

export function friendlyError(error: CallError | undefined): string {
  if (!error) return "Something went wrong.";
  return FRIENDLY[error.code] ?? error.message ?? `Request failed (${error.code}).`;
}

/** POST/GET JSON or FormData against /api/sarvam/* and keep loading/result state. */
export function usePlaygroundCall<T>() {
  const [loading, setLoading] = useState(false);
  const [result, setResult] = useState<CallResult<T> | null>(null);

  const run = useCallback(async (url: string, init: RequestInit): Promise<CallResult<T>> => {
    setLoading(true);
    setResult(null);
    try {
      const response = await fetch(url, init);
      const json = (await response.json().catch(() => null)) as (Record<string, unknown> & { mode?: PlaygroundMode }) | null;
      const out: CallResult<T> = response.ok
        ? { ok: true, status: response.status, mode: json?.mode ?? null, data: json as T }
        : {
            ok: false,
            status: response.status,
            mode: json?.mode ?? null,
            data: json as T,
            error: {
              code: typeof json?.error === "string" ? json.error : `HTTP_${response.status}`,
              message: typeof json?.message === "string" ? json.message : `Request failed (HTTP ${response.status}).`,
            },
          };
      setResult(out);
      return out;
    } catch {
      const out: CallResult<T> = {
        ok: false,
        status: 0,
        mode: null,
        data: null,
        error: { code: "NETWORK", message: "Could not reach the playground route." },
      };
      setResult(out);
      return out;
    } finally {
      setLoading(false);
    }
  }, []);

  const reset = useCallback(() => setResult(null), []);

  return { loading, result, run, reset };
}

export function postJson(body: unknown): RequestInit {
  return { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify(body) };
}

/** Read a server-sent-events response from /api/sarvam/chat (stream: true). */
export async function readSse(
  response: Response,
  onEvent: (event: Record<string, unknown>) => void,
): Promise<void> {
  const reader = response.body?.getReader();
  if (!reader) return;
  const decoder = new TextDecoder();
  let buffer = "";
  try {
    while (true) {
      const { value, done } = await reader.read();
      if (done) break;
      buffer += decoder.decode(value, { stream: true });
      const lines = buffer.split("\n");
      buffer = lines.pop() ?? "";
      for (const raw of lines) {
        const line = raw.trim();
        if (!line.startsWith("data:")) continue;
        try {
          onEvent(JSON.parse(line.slice(5).trim()) as Record<string, unknown>);
        } catch {
          // ignore malformed keep-alive lines
        }
      }
    }
  } finally {
    reader.releaseLock();
  }
}
