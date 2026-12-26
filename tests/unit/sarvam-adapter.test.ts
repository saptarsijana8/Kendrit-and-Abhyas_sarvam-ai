import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { createChatCompletion, SarvamError } from "@/lib/sarvam/token-factory";

const ORIGINAL_ENV = { ...process.env };

function jsonResponse(body: unknown, status = 200): Response {
  return new Response(JSON.stringify(body), { status, headers: { "content-type": "application/json" } });
}

const okBody = {
  model: "sarvam-105b",
  choices: [{ message: { role: "assistant", content: '{"ok":true}' }, finish_reason: "stop" }],
  usage: { prompt_tokens: 12, completion_tokens: 34, total_tokens: 46 },
};

describe("Sarvam Token Factory adapter", () => {
  beforeEach(() => {
    process.env.SARVAM_API_KEY = "test-key";
    process.env.SARVAM_BASE_URL = "https://api.sarvam.ai";
    process.env.SARVAM_CHAT_MODEL = "sarvam-105b";
  });

  afterEach(() => {
    vi.unstubAllGlobals();
    process.env = { ...ORIGINAL_ENV };
  });

  it("fails clearly when no API key is configured", async () => {
    delete process.env.SARVAM_API_KEY;
    await expect(createChatCompletion({ messages: [{ role: "user", content: "hi" }] })).rejects.toMatchObject({
      kind: "not_configured",
    });
  });

  it("posts to /v2/chat/completions with the documented header, model and body", async () => {
    const fetchMock = vi.fn(async () => jsonResponse(okBody));
    vi.stubGlobal("fetch", fetchMock);

    const result = await createChatCompletion({
      messages: [{ role: "user", content: "hello" }],
      temperature: 0.4,
      maxTokens: 200,
      sessionAffinity: "conv-1",
    });

    expect(result.content).toBe('{"ok":true}');
    expect(result.model).toBe("sarvam-105b");
    expect(result.usage).toEqual({ promptTokens: 12, completionTokens: 34, totalTokens: 46 });

    const [url, init] = fetchMock.mock.calls[0] as unknown as [string, RequestInit];
    expect(url).toBe("https://api.sarvam.ai/v2/chat/completions");
    expect(init.method).toBe("POST");
    const headers = init.headers as Record<string, string>;
    expect(headers["api-subscription-key"]).toBe("test-key");
    expect(headers["content-type"]).toBe("application/json");
    expect(headers["x-session-affinity"]).toBe("conv-1");
    const body = JSON.parse(String(init.body)) as Record<string, unknown>;
    expect(body.model).toBe("sarvam-105b");
    expect(body.temperature).toBe(0.4);
    expect(body.max_tokens).toBe(200);
    expect(body.reasoning_effort).toBeUndefined();
  });

  it("sends reasoning_effort when asked, so sarvam-105b does not spend the budget thinking", async () => {
    const fetchMock = vi.fn(async () => jsonResponse(okBody));
    vi.stubGlobal("fetch", fetchMock);

    await createChatCompletion({
      messages: [{ role: "user", content: "hello" }],
      reasoningEffort: "none",
      maxTokens: 2048,
    });

    const [, init] = fetchMock.mock.calls[0] as unknown as [string, RequestInit];
    const body = JSON.parse(String(init.body)) as Record<string, unknown>;
    expect(body.reasoning_effort).toBe("none");
    expect(body.max_tokens).toBe(2048);
  });

  it("uses the configured model rather than a hard-coded one", async () => {
    process.env.SARVAM_CHAT_MODEL = "glm5.3-flash";
    const fetchMock = vi.fn(async () => jsonResponse(okBody));
    vi.stubGlobal("fetch", fetchMock);

    await createChatCompletion({ messages: [{ role: "user", content: "hi" }] });
    const [, init] = fetchMock.mock.calls[0] as unknown as [string, RequestInit];
    expect((JSON.parse(String(init.body)) as { model: string }).model).toBe("glm5.3-flash");
  });

  it("maps an HTTP error to a typed SarvamError with the provider message", async () => {
    vi.stubGlobal("fetch", vi.fn(async () => jsonResponse({ error: { message: "Invalid subscription key" } }, 401)));

    const error = await createChatCompletion({ messages: [{ role: "user", content: "hi" }] }).catch((e) => e);
    expect(error).toBeInstanceOf(SarvamError);
    expect((error as SarvamError).kind).toBe("http");
    expect((error as SarvamError).status).toBe(401);
    expect((error as SarvamError).message).toContain("Invalid subscription key");
  });

  it("treats a reply with no message content as invalid", async () => {
    vi.stubGlobal("fetch", vi.fn(async () => jsonResponse({ model: "sarvam-105b", choices: [{ message: { content: "" } }] })));
    await expect(createChatCompletion({ messages: [{ role: "user", content: "hi" }] })).rejects.toMatchObject({
      kind: "invalid_response",
    });
  });

  it("times out instead of hanging", async () => {
    vi.stubGlobal(
      "fetch",
      vi.fn(
        (_url: string, init: RequestInit) =>
          new Promise((_resolve, reject) => {
            init.signal?.addEventListener("abort", () => {
              const abort = new Error("aborted");
              abort.name = "AbortError";
              reject(abort);
            });
          }),
      ),
    );

    await expect(
      createChatCompletion({ messages: [{ role: "user", content: "hi" }], timeoutMs: 20 }),
    ).rejects.toMatchObject({ kind: "timeout" });
  });

  it("maps a network failure to kind 'network'", async () => {
    vi.stubGlobal("fetch", vi.fn(async () => Promise.reject(new TypeError("fetch failed"))));
    await expect(createChatCompletion({ messages: [{ role: "user", content: "hi" }] })).rejects.toMatchObject({
      kind: "network",
    });
  });
});
