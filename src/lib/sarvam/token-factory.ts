import "server-only";
import { z } from "zod";
import { getSarvamConfig } from "@/lib/env";

/**
 * Sarvam Token Factory adapter — the ONLY place that talks to the LLM.
 *
 * Verified against docs.sarvam.ai on 2026-12-25:
 *   POST https://api.sarvam.ai/v2/chat/completions  (OpenAI-compatible)
 *   auth header: api-subscription-key
 *   body: { model, messages, temperature?, max_tokens? }
 *   response: { choices[0].message.content, usage }
 * The model ID comes from SARVAM_CHAT_MODEL (default sarvam-105b).
 */

export type ChatRole = "system" | "user" | "assistant";

export interface ChatMessage {
  role: ChatRole;
  content: string;
}

export interface ChatCompletionResult {
  content: string;
  model: string;
  finishReason: string | null;
  usage: { promptTokens: number | null; completionTokens: number | null; totalTokens: number | null };
  latencyMs: number;
}

export type SarvamErrorKind = "not_configured" | "timeout" | "http" | "invalid_response" | "network";

export class SarvamError extends Error {
  readonly kind: SarvamErrorKind;
  readonly status: number | null;

  constructor(kind: SarvamErrorKind, message: string, options: { status?: number; cause?: unknown } = {}) {
    super(message);
    this.name = "SarvamError";
    this.kind = kind;
    this.status = options.status ?? null;
    if (options.cause !== undefined) this.cause = options.cause;
  }
}

const completionSchema = z.object({
  model: z.string().optional(),
  choices: z
    .array(
      z.object({
        message: z.object({ content: z.string().nullable().optional() }).optional(),
        finish_reason: z.string().nullable().optional(),
      }),
    )
    .optional(),
  usage: z
    .object({
      prompt_tokens: z.number().nullable().optional(),
      completion_tokens: z.number().nullable().optional(),
      total_tokens: z.number().nullable().optional(),
    })
    .optional(),
});

const errorBodySchema = z.object({
  error: z
    .object({ message: z.string().optional() })
    .or(z.object({ message: z.string().optional() }).passthrough())
    .optional(),
  message: z.string().optional(),
});

const DEFAULT_TIMEOUT_MS = 30_000;

function readErrorMessage(body: unknown): string | null {
  const parsed = errorBodySchema.safeParse(body);
  if (!parsed.success) return null;
  return parsed.data.error?.message ?? parsed.data.message ?? null;
}

export interface CompletionOptions {
  messages: ChatMessage[];
  temperature?: number;
  maxTokens?: number;
  timeoutMs?: number;
  /** Optional opaque id (a conversation UUID) sent as x-session-affinity. */
  sessionAffinity?: string;
}

/** Call the chat completions endpoint. Throws SarvamError on any failure. */
export async function createChatCompletion(options: CompletionOptions): Promise<ChatCompletionResult> {
  const config = getSarvamConfig();
  if (!config) {
    throw new SarvamError("not_configured", "SARVAM_API_KEY is not set. The AI tutor is disabled.");
  }

  const controller = new AbortController();
  const timeoutMs = options.timeoutMs ?? DEFAULT_TIMEOUT_MS;
  const timer = setTimeout(() => controller.abort(), timeoutMs);
  const startedAt = Date.now();

  try {
    const payload: Record<string, unknown> = {
      model: config.model,
      messages: options.messages,
    };
    if (options.temperature !== undefined) payload.temperature = options.temperature;
    if (options.maxTokens !== undefined) payload.max_tokens = options.maxTokens;

    const response = await fetch(`${config.baseUrl}/v2/chat/completions`, {
      method: "POST",
      headers: {
        "api-subscription-key": config.apiKey,
        "content-type": "application/json",
        ...(options.sessionAffinity ? { "x-session-affinity": options.sessionAffinity } : {}),
      },
      body: JSON.stringify(payload),
      signal: controller.signal,
      cache: "no-store",
    });

    const latencyMs = Date.now() - startedAt;

    let rawBody: unknown = null;
    try {
      rawBody = await response.json();
    } catch {
      rawBody = null;
    }

    if (!response.ok) {
      const message = readErrorMessage(rawBody) ?? `Sarvam API returned HTTP ${response.status}.`;
      throw new SarvamError("http", message, { status: response.status });
    }

    const parsed = completionSchema.safeParse(rawBody);
    if (!parsed.success) {
      throw new SarvamError("invalid_response", "Sarvam returned an unexpected response shape.");
    }

    const choice = parsed.data.choices?.[0];
    const content = choice?.message?.content;
    if (typeof content !== "string" || content.trim().length === 0) {
      throw new SarvamError("invalid_response", "Sarvam returned an empty message.");
    }

    return {
      content,
      model: parsed.data.model ?? config.model,
      finishReason: choice?.finish_reason ?? null,
      usage: {
        promptTokens: parsed.data.usage?.prompt_tokens ?? null,
        completionTokens: parsed.data.usage?.completion_tokens ?? null,
        totalTokens: parsed.data.usage?.total_tokens ?? null,
      },
      latencyMs,
    };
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
