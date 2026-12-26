import "server-only";
import { z } from "zod";
import { getSarvamConfig } from "@/lib/env";
import { SarvamError } from "@/lib/sarvam/errors";
import { sarvamStream } from "@/lib/sarvam/client";

export { SarvamError } from "@/lib/sarvam/errors";
export type { SarvamErrorKind } from "@/lib/sarvam/errors";

/**
 * Sarvam Token Factory adapter — the ONLY place that talks to the LLM.
 *
 * Verified against docs.sarvam.ai on 2026-12-25:
 *   POST https://api.sarvam.ai/v2/chat/completions  (OpenAI-compatible)
 *   auth header: api-subscription-key
 *   body: { model, messages, temperature?, max_tokens?, response_format? }
 *   response: { choices[0].message.content, usage }
 * The model ID comes from SARVAM_CHAT_MODEL (default sarvam-105b).
 */

export type ChatRole = "system" | "user" | "assistant";

export interface ChatMessage {
  role: ChatRole;
  content: string;
}

export interface ChatUsage {
  promptTokens: number | null;
  completionTokens: number | null;
  totalTokens: number | null;
}

export interface ChatCompletionResult {
  content: string;
  model: string;
  finishReason: string | null;
  usage: ChatUsage;
  latencyMs: number;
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

const DEFAULT_TIMEOUT_MS = 30_000;

/** Reasoning effort for models that think by default (sarvam-105b). "none" turns it off. */
export type ReasoningEffort = "none" | "low" | "medium" | "high" | "max";

export type ResponseFormat =
  | { type: "json_object" }
  | { type: "json_schema"; json_schema: { name: string; schema: Record<string, unknown>; strict?: boolean } };

export interface CompletionOptions {
  messages: ChatMessage[];
  temperature?: number;
  maxTokens?: number;
  timeoutMs?: number;
  /** Optional opaque id (a conversation UUID) sent as x-session-affinity. */
  sessionAffinity?: string;
  /** Override SARVAM_CHAT_MODEL for this call (playground model selector). */
  model?: string;
  responseFormat?: ResponseFormat;
  /**
   * sarvam-105b thinks by default (effort "low") and reasoning tokens count
   * toward max_tokens, so a reply can come back with empty content and
   * finish_reason "length". Pass "none" to turn reasoning off.
   */
  reasoningEffort?: ReasoningEffort;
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
      model: options.model ?? config.model,
      messages: options.messages,
    };
    if (options.temperature !== undefined) payload.temperature = options.temperature;
    if (options.maxTokens !== undefined) payload.max_tokens = options.maxTokens;
    if (options.responseFormat !== undefined) payload.response_format = options.responseFormat;
    if (options.reasoningEffort !== undefined) payload.reasoning_effort = options.reasoningEffort;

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
      const message = readMessage(rawBody) ?? `Sarvam API returned HTTP ${response.status}.`;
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
      model: parsed.data.model ?? options.model ?? config.model,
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

function readMessage(body: unknown): string | null {
  if (body === null || typeof body !== "object") return null;
  const record = body as Record<string, unknown>;
  const error = record.error;
  if (error && typeof error === "object") {
    const message = (error as Record<string, unknown>).message;
    if (typeof message === "string" && message.trim()) return message;
  }
  if (typeof record.message === "string" && record.message.trim()) return record.message;
  return null;
}

export type ChatStreamEvent =
  | { type: "delta"; text: string }
  | { type: "done"; model: string | null; usage: ChatUsage; finishReason: string | null };

const streamChunkSchema = z.object({
  model: z.string().optional(),
  choices: z
    .array(
      z.object({
        delta: z.object({ content: z.string().nullable().optional() }).optional(),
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

/**
 * Server-sent-events chat completion. Yields text deltas, then one `done`
 * event with the final usage (stream_options.include_usage). The last SSE
 * chunk can carry an empty choices array — handled below.
 */
export async function* streamChatCompletion(options: CompletionOptions): AsyncGenerator<ChatStreamEvent> {
  const config = getSarvamConfig();
  if (!config) throw new SarvamError("not_configured", "SARVAM_API_KEY is not set.");

  const payload: Record<string, unknown> = {
    model: options.model ?? config.model,
    messages: options.messages,
    stream: true,
    stream_options: { include_usage: true },
  };
  if (options.temperature !== undefined) payload.temperature = options.temperature;
  if (options.maxTokens !== undefined) payload.max_tokens = options.maxTokens;
  if (options.responseFormat !== undefined) payload.response_format = options.responseFormat;
  if (options.reasoningEffort !== undefined) payload.reasoning_effort = options.reasoningEffort;

  const { response } = await sarvamStream({
    path: "/v2/chat/completions",
    json: payload,
    timeoutMs: options.timeoutMs ?? 120_000,
  });

  if (!response.body) throw new SarvamError("invalid_response", "Sarvam returned an empty stream.");

  const reader = response.body.getReader();
  const decoder = new TextDecoder();
  let buffer = "";
  let model: string | null = null;
  let finishReason: string | null = null;
  let usage: ChatUsage = { promptTokens: null, completionTokens: null, totalTokens: null };

  try {
    while (true) {
      const { value, done } = await reader.read();
      if (done) break;
      buffer += decoder.decode(value, { stream: true });

      const lines = buffer.split("\n");
      buffer = lines.pop() ?? "";

      for (const rawLine of lines) {
        const line = rawLine.trim();
        if (!line.startsWith("data:")) continue;
        const payloadText = line.slice(5).trim();
        if (!payloadText) continue;
        if (payloadText === "[DONE]") continue;

        let json: unknown;
        try {
          json = JSON.parse(payloadText);
        } catch {
          continue;
        }
        const parsed = streamChunkSchema.safeParse(json);
        if (!parsed.success) continue;

        if (parsed.data.model) model = parsed.data.model;
        if (parsed.data.usage) {
          usage = {
            promptTokens: parsed.data.usage.prompt_tokens ?? null,
            completionTokens: parsed.data.usage.completion_tokens ?? null,
            totalTokens: parsed.data.usage.total_tokens ?? null,
          };
        }
        const choice = parsed.data.choices?.[0];
        if (choice?.finish_reason) finishReason = choice.finish_reason;
        const text = choice?.delta?.content;
        if (typeof text === "string" && text.length > 0) {
          yield { type: "delta", text };
        }
      }
    }
  } finally {
    reader.releaseLock();
  }

  yield { type: "done", model: model ?? options.model ?? config.model, usage, finishReason };
}
