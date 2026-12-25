import { NextResponse } from "next/server";
import { getDefaultChatModel, isSarvamKeyConfigured } from "@/lib/sarvam/config";
import { DEMO_NOTICE, demoChat } from "@/lib/sarvam/demo";
import { SarvamError } from "@/lib/sarvam/errors";
import { estimateChatCostInr } from "@/lib/sarvam/pricing";
import { checkBudget } from "@/lib/sarvam/playground/budget-guard";
import { budgetBlocked, guardPlayground, jsonError, mapSarvamError, readJsonBody } from "@/lib/sarvam/playground/route-kit";
import { recordUsage } from "@/lib/sarvam/playground/usage-meter";
import { createChatCompletion, streamChatCompletion, type ChatMessage, type ResponseFormat } from "@/lib/sarvam/token-factory";
import { firstSarvamIssue, sarvamChatSchema } from "@/lib/validation/sarvam-schemas";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

/**
 * POST /api/sarvam/chat — Token Factory chat completions.
 * Body: see sarvamChatSchema. `demo: true` returns a labelled local sample and
 * never calls Sarvam. `stream: true` returns server-sent events.
 */
export async function POST(request: Request) {
  const guarded = guardPlayground(request);
  if (guarded) return guarded;

  const body = await readJsonBody(request);
  if (!body.ok) return body.response;

  const parsed = sarvamChatSchema.safeParse(body.data);
  if (!parsed.success) return jsonError("INVALID_INPUT", 400, firstSarvamIssue(parsed.error));
  const input = parsed.data;

  const model = input.model ?? getDefaultChatModel();
  const maxTokens = input.maxTokens ?? 1024;
  const promptText = `${input.systemPrompt}\n${input.userPrompt}`;
  const estimatedCostInr = estimateChatCostInr(model, promptText, maxTokens);

  let responseFormat: ResponseFormat | undefined;
  if (input.structured === "json_object") {
    responseFormat = { type: "json_object" };
  } else if (input.structured === "json_schema") {
    if (!input.jsonSchema) return jsonError("INVALID_INPUT", 400, "Paste a JSON schema for structured output.");
    let schema: unknown;
    try {
      schema = JSON.parse(input.jsonSchema);
    } catch {
      return jsonError("INVALID_INPUT", 400, "The JSON schema is not valid JSON.");
    }
    if (!schema || typeof schema !== "object") return jsonError("INVALID_INPUT", 400, "The JSON schema must be an object.");
    responseFormat = { type: "json_schema", json_schema: { name: "playground_response", schema: schema as Record<string, unknown> } };
  }

  // ── Demo mode: local sample, clearly labelled, no network. ────────────────
  if (input.demo) {
    const sample = demoChat(input.userPrompt, model);
    if (input.stream) {
      return sseResponse(async (send) => {
        send({ type: "delta", text: sample.content });
        send({ type: "done", mode: "demo", model: sample.model, usage: sample.usage, finishReason: "stop", notice: DEMO_NOTICE });
      });
    }
    return NextResponse.json({ mode: "demo", ...sample, estimatedCostInr, notice: DEMO_NOTICE });
  }

  // ── Real mode ─────────────────────────────────────────────────────────────
  const decision = checkBudget({ category: "token_factory", estimatedCostInr, confirmed: input.confirmed });
  if (!decision.allowed) {
    return budgetBlocked(decision, { api: "token_factory", model, operation: "chat" }).response;
  }
  if (!isSarvamKeyConfigured()) {
    return mapSarvamError(new SarvamError("not_configured", "SARVAM_API_KEY is not set on the server."));
  }

  const messages: ChatMessage[] = [
    ...(input.systemPrompt.trim() ? [{ role: "system" as const, content: input.systemPrompt }] : []),
    { role: "user" as const, content: input.userPrompt },
  ];

  if (input.stream) {
    return sseResponse(async (send) => {
      let finalModel: string | null = null;
      try {
        for await (const event of streamChatCompletion({ messages, model, temperature: input.temperature, maxTokens, responseFormat })) {
          if (event.type === "delta") {
            send({ type: "delta", text: event.text });
          } else {
            finalModel = event.model;
            send({ type: "done", mode: "real", model: event.model, usage: event.usage, finishReason: event.finishReason, estimatedCostInr });
          }
        }
        recordUsage({ api: "token_factory", model: finalModel ?? model, operation: "chat-stream", ok: true, estimatedCostInr, latencyMs: null, status: 200, errorKind: null });
      } catch (error) {
        const kind = error instanceof SarvamError ? error.kind : "network";
        const message = error instanceof Error ? error.message : "Stream failed.";
        recordUsage({ api: "token_factory", model, operation: "chat-stream", ok: false, estimatedCostInr: 0, latencyMs: null, status: error instanceof SarvamError ? error.status : null, errorKind: kind });
        send({ type: "error", error: "SARVAM_ERROR", message });
      }
    });
  }

  try {
    const result = await createChatCompletion({ messages, model, temperature: input.temperature, maxTokens, responseFormat });
    recordUsage({
      api: "token_factory",
      model: result.model,
      operation: "chat",
      ok: true,
      estimatedCostInr,
      latencyMs: result.latencyMs,
      status: 200,
      errorKind: null,
    });
    return NextResponse.json({
      mode: "real",
      content: result.content,
      model: result.model,
      finishReason: result.finishReason,
      usage: result.usage,
      latencyMs: result.latencyMs,
      estimatedCostInr,
    });
  } catch (error) {
    recordUsage({
      api: "token_factory",
      model,
      operation: "chat",
      ok: false,
      estimatedCostInr: 0,
      latencyMs: null,
      status: error instanceof SarvamError ? error.status : null,
      errorKind: error instanceof SarvamError ? error.kind : "unknown",
    });
    return mapSarvamError(error);
  }
}

type SseSend = (payload: Record<string, unknown>) => void;

function sseResponse(produce: (send: SseSend) => Promise<void>): Response {
  const encoder = new TextEncoder();
  const stream = new ReadableStream<Uint8Array>({
    async start(controller) {
      const send: SseSend = (payload) => controller.enqueue(encoder.encode(`data: ${JSON.stringify(payload)}\n\n`));
      try {
        await produce(send);
      } catch (error) {
        send({ type: "error", error: "SARVAM_ERROR", message: error instanceof Error ? error.message : "Stream failed." });
      } finally {
        controller.close();
      }
    },
  });

  return new Response(stream, {
    headers: {
      "content-type": "text/event-stream; charset=utf-8",
      "cache-control": "no-cache, no-transform",
      connection: "keep-alive",
      "x-accel-buffering": "no",
    },
  });
}
