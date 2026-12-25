import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { POST as chatPost } from "@/app/api/sarvam/chat/route";
import { POST as decisionsPost } from "@/app/api/sarvam/decisions/route";
import { POST as docAiPost } from "@/app/api/sarvam/document-ai/route";
import { POST as embeddingsPost } from "@/app/api/sarvam/embeddings/route";
import { POST as estimatePost } from "@/app/api/sarvam/estimate/route";
import { POST as sttPost } from "@/app/api/sarvam/speech-to-text/route";
import { POST as ttsPost } from "@/app/api/sarvam/text-to-speech/route";
import { POST as translatePost } from "@/app/api/sarvam/translate/route";
import { clearRateLimitForTests } from "@/lib/sarvam/playground/rate-limit";
import { recordUsage, resetUsageForTests } from "@/lib/sarvam/playground/usage-meter";

const ORIGINAL_ENV = { ...process.env };

function json(body: unknown, status = 200): Response {
  return new Response(JSON.stringify(body), { status, headers: { "content-type": "application/json" } });
}

/** One IP per request so the in-memory rate limit never interferes. */
function ip(): string {
  return `flow-test-${Math.random().toString(36).slice(2, 10)}`;
}

function jsonRequest(path: string, body: unknown): Request {
  return new Request(`http://localhost${path}`, {
    method: "POST",
    headers: { "content-type": "application/json", "x-forwarded-for": ip() },
    body: JSON.stringify(body),
  });
}

function formRequest(path: string, form: FormData): Request {
  return new Request(`http://localhost${path}`, { method: "POST", headers: { "x-forwarded-for": ip() }, body: form });
}

/** Stubs the Sarvam upstream: every adapter call lands here, never the network. */
function mockUpstream() {
  const calls: string[] = [];
  const fetchMock = vi.fn(async (input: RequestInfo | URL, _init?: RequestInit) => {
    const url = String(input);
    calls.push(url);
    if (url.endsWith("/speech-to-text")) return json({ request_id: "r1", transcript: "What is photosynthesis?", language_code: "en-IN" });
    if (url.endsWith("/v2/chat/completions")) {
      return json({
        model: "sarvam-105b",
        choices: [{ message: { content: "Plants make their own food using sunlight." }, finish_reason: "stop" }],
        usage: { prompt_tokens: 20, completion_tokens: 12, total_tokens: 32 },
      });
    }
    if (url.endsWith("/text-to-speech")) return json({ request_id: "t1", audios: ["UklGRg=="] });
    if (url.endsWith("/translate")) return json({ request_id: "x1", translated_text: "সালোকসংশ্লেষণ কী?", source_language_code: "hi-IN" });
    return json({ message: `unexpected upstream call: ${url}` }, 500);
  });
  vi.stubGlobal("fetch", fetchMock);
  return { fetchMock, calls };
}

describe("demo flow: Voice Classroom (estimate → Saaras → Token Factory → Bulbul)", () => {
  beforeEach(() => {
    resetUsageForTests();
    clearRateLimitForTests();
    process.env = { ...ORIGINAL_ENV, SARVAM_API_KEY: "test-key", SARVAM_BASE_URL: "https://api.sarvam.ai", SARVAM_DAILY_BUDGET_INR: "20" };
  });
  afterEach(() => {
    vi.unstubAllGlobals();
    process.env = { ...ORIGINAL_ENV };
  });

  it("walks all three paid steps and the estimates in between cost nothing", async () => {
    const { fetchMock, calls } = mockUpstream();

    // Step 1 estimate — no upstream call
    const e1 = await estimatePost(jsonRequest("/api/sarvam/estimate", { operation: "stt", durationSeconds: 5 }));
    expect(e1.status).toBe(200);
    expect(fetchMock).not.toHaveBeenCalled();

    // Step 1 — Saaras v4
    const form = new FormData();
    form.append("file", new File(["audio-bytes"], "clip.webm", { type: "audio/webm" }));
    form.append("languageCode", "en-IN");
    form.append("mode", "transcribe");
    form.append("durationSeconds", "5");
    form.append("confirmed", "true");
    const stt = await sttPost(formRequest("/api/sarvam/speech-to-text", form));
    const sttBody = (await stt.json()) as { mode: string; transcript: string; estimatedCostInr: number };
    expect(stt.status).toBe(200);
    expect(sttBody.mode).toBe("real");
    expect(sttBody.transcript).toBe("What is photosynthesis?");

    // Step 2 estimate — still no new upstream call
    const callsAfterStt = fetchMock.mock.calls.length;
    const e2 = await estimatePost(jsonRequest("/api/sarvam/estimate", { operation: "chat", model: "sarvam-105b", systemPrompt: "tutor", userPrompt: sttBody.transcript, maxTokens: 400 }));
    expect(e2.status).toBe(200);
    expect(fetchMock.mock.calls.length).toBe(callsAfterStt);

    // Step 2 — Token Factory
    const chat = await chatPost(
      jsonRequest("/api/sarvam/chat", { model: "sarvam-105b", systemPrompt: "tutor", userPrompt: sttBody.transcript, maxTokens: 400, confirmed: true }),
    );
    const chatBody = (await chat.json()) as { mode: string; content: string };
    expect(chat.status).toBe(200);
    expect(chatBody.content).toContain("Plants");

    // Step 3 estimate
    const e3 = await estimatePost(jsonRequest("/api/sarvam/estimate", { operation: "tts", characters: chatBody.content.length }));
    expect(e3.status).toBe(200);

    // Step 3 — Bulbul
    const tts = await ttsPost(jsonRequest("/api/sarvam/text-to-speech", { text: chatBody.content, languageCode: "en-IN", speaker: "shubh_enhi_ads", outputCodec: "wav", confirmed: true }));
    const ttsBody = (await tts.json()) as { mode: string; audioBase64: string };
    expect(tts.status).toBe(200);
    expect(ttsBody.mode).toBe("real");
    expect(ttsBody.audioBase64).toBe("UklGRg==");

    // Three paid upstream calls in total: speech-to-text, chat, text-to-speech.
    expect(calls.filter((url) => url.endsWith("/speech-to-text"))).toHaveLength(1);
    expect(calls.filter((url) => url.endsWith("/v2/chat/completions"))).toHaveLength(1);
    expect(calls.filter((url) => url.endsWith("/text-to-speech"))).toHaveLength(1);
    expect(calls).toHaveLength(3);
  });

  it("stops the flow at the budget: a spent budget blocks the next step before any upstream call", async () => {
    const { fetchMock } = mockUpstream();
    recordUsage({ api: "token_factory", model: "sarvam-105b", operation: "chat", ok: true, estimatedCostInr: 20, latencyMs: 10, status: 200, errorKind: null });

    const form = new FormData();
    form.append("file", new File(["audio-bytes"], "clip.webm", { type: "audio/webm" }));
    form.append("confirmed", "true");
    const stt = await sttPost(formRequest("/api/sarvam/speech-to-text", form));
    expect(stt.status).toBe(429);
    const body = (await stt.json()) as { error: string };
    expect(body.error).toBe("BUDGET_EXCEEDED");
    expect(fetchMock).not.toHaveBeenCalled();
  });
});

describe("demo flow: Multilingual (Hindi answer → Mayura → Bulbul Bengali + Hindi)", () => {
  beforeEach(() => {
    resetUsageForTests();
    clearRateLimitForTests();
    process.env = { ...ORIGINAL_ENV, SARVAM_API_KEY: "test-key", SARVAM_BASE_URL: "https://api.sarvam.ai", SARVAM_DAILY_BUDGET_INR: "20" };
  });
  afterEach(() => {
    vi.unstubAllGlobals();
    process.env = { ...ORIGINAL_ENV };
  });

  it("answers in Hindi, translates to Bengali and speaks both", async () => {
    const { fetchMock, calls } = mockUpstream();

    const estimate = await estimatePost(jsonRequest("/api/sarvam/estimate", { operation: "chat", model: "sarvam-105b", userPrompt: "प्रकाश संश्लेषण क्या है?", maxTokens: 400 }));
    expect(estimate.status).toBe(200);
    expect(fetchMock).not.toHaveBeenCalled();

    const chat = await chatPost(jsonRequest("/api/sarvam/chat", { model: "sarvam-105b", systemPrompt: "Answer in Hindi.", userPrompt: "प्रकाश संश्लेषण क्या है?", maxTokens: 400, confirmed: true }));
    const chatBody = (await chat.json()) as { content: string };
    expect(chat.status).toBe(200);
    const original = chatBody.content;

    const estimateTranslate = await estimatePost(jsonRequest("/api/sarvam/estimate", { operation: "translate", action: "translate", input: original, model: "mayura:v1" }));
    expect(estimateTranslate.status).toBe(200);

    const translate = await translatePost(
      jsonRequest("/api/sarvam/translate", {
        action: "translate",
        input: original,
        sourceLanguageCode: "hi-IN",
        targetLanguageCode: "bn-IN",
        model: "mayura:v1",
        mode: "formal",
        confirmed: true,
      }),
    );
    const translated = (await translate.json()) as { translatedText: string };
    expect(translate.status).toBe(200);
    expect(translated.translatedText).toBe("সালোকসংশ্লেষণ কী?");

    const ttsBn = await ttsPost(jsonRequest("/api/sarvam/text-to-speech", { text: translated.translatedText, languageCode: "bn-IN", speaker: "shubh_enhi_ads", outputCodec: "wav", confirmed: true }));
    expect(ttsBn.status).toBe(200);

    const ttsHi = await ttsPost(jsonRequest("/api/sarvam/text-to-speech", { text: original, languageCode: "hi-IN", speaker: "shubh_enhi_ads", outputCodec: "wav", confirmed: true }));
    expect(ttsHi.status).toBe(200);

    // chat → translate → tts(bn) → tts(hi)
    expect(calls.map((url) => url.replace("https://api.sarvam.ai", ""))).toEqual([
      "/v2/chat/completions",
      "/translate",
      "/text-to-speech",
      "/text-to-speech",
    ]);

    // the translate body carried the Bengali target and the Hindi source
    const translateInit = fetchMock.mock.calls.find(([url]) => String(url).endsWith("/translate"))?.[1] as RequestInit | undefined;
    const translatePayload = JSON.parse(String(translateInit?.body)) as Record<string, unknown>;
    expect(translatePayload.target_language_code).toBe("bn-IN");
    expect(translatePayload.source_language_code).toBe("hi-IN");
    expect(translatePayload.model).toBe("mayura:v1");
  });
});

describe("all paid routes share the same budget guard", () => {
  beforeEach(() => {
    resetUsageForTests();
    clearRateLimitForTests();
    process.env = { ...ORIGINAL_ENV, SARVAM_API_KEY: "test-key", SARVAM_BASE_URL: "https://api.sarvam.ai", SARVAM_DAILY_BUDGET_INR: "20" };
  });
  afterEach(() => {
    vi.unstubAllGlobals();
    process.env = { ...ORIGINAL_ENV };
  });

  it("returns 429 BUDGET_EXCEEDED from every paid route once the daily budget is spent — and never calls Sarvam", async () => {
    const fetchMock = vi.fn();
    vi.stubGlobal("fetch", fetchMock);
    recordUsage({ api: "token_factory", model: "sarvam-105b", operation: "chat", ok: true, estimatedCostInr: 20, latencyMs: 10, status: 200, errorKind: null });

    const sttForm = new FormData();
    sttForm.append("file", new File(["audio-bytes"], "clip.webm", { type: "audio/webm" }));
    sttForm.append("confirmed", "true");

    const docForm = new FormData();
    docForm.append("file", new File(["%PDF-1.4"], "notes.pdf", { type: "application/pdf" }));
    docForm.append("operation", "parse");
    docForm.append("pages", "1");
    docForm.append("confirmed", "true");

    const responses = [
      await chatPost(jsonRequest("/api/sarvam/chat", { userPrompt: "hi", confirmed: true })),
      await sttPost(formRequest("/api/sarvam/speech-to-text", sttForm)),
      await ttsPost(jsonRequest("/api/sarvam/text-to-speech", { text: "hi", languageCode: "en-IN", confirmed: true })),
      await docAiPost(formRequest("/api/sarvam/document-ai", docForm)),
      await translatePost(jsonRequest("/api/sarvam/translate", { input: "hello", sourceLanguageCode: "en-IN", targetLanguageCode: "hi-IN", confirmed: true })),
      await embeddingsPost(jsonRequest("/api/sarvam/embeddings", { texts: ["a"], confirmed: true })),
      await decisionsPost(jsonRequest("/api/sarvam/decisions", { state: "text", questions: { q: { type: "noul", instructions: "Is it?" } }, confirmed: true })),
    ];

    for (const response of responses) {
      expect(response.status).toBe(429);
      const body = (await response.json()) as { error: string };
      expect(body.error).toBe("BUDGET_EXCEEDED");
    }
    expect(fetchMock).not.toHaveBeenCalled();
  });

  it("returns 428 CONFIRMATION_REQUIRED from a paid route when the estimate is above the per-request limit and not confirmed", async () => {
    const fetchMock = vi.fn();
    vi.stubGlobal("fetch", fetchMock);
    process.env.SARVAM_DAILY_BUDGET_INR = "100";

    const docForm = new FormData();
    docForm.append("file", new File(["%PDF-1.4"], "notes.pdf", { type: "application/pdf" }));
    docForm.append("operation", "extract");
    docForm.append("extractMode", "advanced");
    docForm.append("pages", "10");
    docForm.append("schema", JSON.stringify({ type: "object", properties: { t: { type: "string" } } }));

    const response = await docAiPost(formRequest("/api/sarvam/document-ai", docForm));
    expect(response.status).toBe(428);
    const body = (await response.json()) as { error: string; estimatedCostInr: number };
    expect(body.error).toBe("CONFIRMATION_REQUIRED");
    expect(body.estimatedCostInr).toBe(25);
    expect(fetchMock).not.toHaveBeenCalled();
  });
});
