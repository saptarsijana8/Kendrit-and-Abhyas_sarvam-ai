import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { synthesizeSpeech } from "@/lib/sarvam/bulbul";
import { getDocumentJobResults, getDocumentJobStatus, submitDocumentJob } from "@/lib/sarvam/document-ai";
import { createEmbeddings, applyTaskPrefix } from "@/lib/sarvam/embeddings";
import { SarvamError } from "@/lib/sarvam/errors";
import { createDecision } from "@/lib/sarvam/prism";
import { transcribeAudio } from "@/lib/sarvam/saaras";
import { identifyLanguage, transliterateText, translateText } from "@/lib/sarvam/translation";

const ORIGINAL_ENV = { ...process.env };

function jsonResponse(body: unknown, status = 200, headers: Record<string, string> = {}): Response {
  return new Response(JSON.stringify(body), { status, headers: { "content-type": "application/json", ...headers } });
}

function lastCall(fetchMock: ReturnType<typeof vi.fn>) {
  const call = fetchMock.mock.calls[fetchMock.mock.calls.length - 1] as unknown as [string, RequestInit];
  return { url: call[0], init: call[1], headers: call[1].headers as Record<string, string> };
}

describe("Saaras v4 adapter", () => {
  beforeEach(() => {
    process.env.SARVAM_API_KEY = "test-key";
    process.env.SARVAM_BASE_URL = "https://api.sarvam.ai";
  });
  afterEach(() => {
    vi.unstubAllGlobals();
    process.env = { ...ORIGINAL_ENV };
  });

  it("posts multipart form data to /speech-to-text with model saaras:v4", async () => {
    const fetchMock = vi.fn(async () =>
      jsonResponse({ request_id: "r1", transcript: "नमस्ते", language_code: "hi-IN", language_probability: 0.92 }),
    );
    vi.stubGlobal("fetch", fetchMock);

    const result = await transcribeAudio({
      file: new Blob(["audio"], { type: "audio/webm" }),
      filename: "clip.webm",
      languageCode: "hi-IN",
      mode: "transcribe",
    });

    expect(result.transcript).toBe("नमस्ते");
    expect(result.languageCode).toBe("hi-IN");
    expect(result.languageProbability).toBe(0.92);

    const { url, init, headers } = lastCall(fetchMock);
    expect(url).toBe("https://api.sarvam.ai/speech-to-text");
    expect(init.method).toBe("POST");
    expect(headers["api-subscription-key"]).toBe("test-key");
    const form = init.body as FormData;
    expect(form.get("model")).toBe("saaras:v4");
    expect(form.get("mode")).toBe("transcribe");
    expect(form.get("language_code")).toBe("hi-IN");
    expect(form.get("file")).toBeInstanceOf(File);
  });

  it("sends language_code=unknown when the language is auto-detected", async () => {
    const fetchMock = vi.fn(async () => jsonResponse({ transcript: "hello" }));
    vi.stubGlobal("fetch", fetchMock);
    await transcribeAudio({ file: new Blob(["a"], { type: "audio/wav" }), languageCode: "unknown" });
    const form = lastCall(fetchMock).init.body as FormData;
    expect(form.get("language_code")).toBe("unknown");
  });

  it("rejects an empty file before calling the API", async () => {
    const fetchMock = vi.fn();
    vi.stubGlobal("fetch", fetchMock);
    await expect(transcribeAudio({ file: new Blob([]) })).rejects.toMatchObject({ kind: "invalid_response" });
    expect(fetchMock).not.toHaveBeenCalled();
  });
});

describe("Bulbul v4 Flash adapter", () => {
  beforeEach(() => {
    process.env.SARVAM_API_KEY = "test-key";
  });
  afterEach(() => {
    vi.unstubAllGlobals();
    process.env = { ...ORIGINAL_ENV };
  });

  it("sends model, speaker and language_code and returns base64 audio", async () => {
    const fetchMock = vi.fn(async () => jsonResponse({ request_id: "t1", audios: ["QUJD"] }));
    vi.stubGlobal("fetch", fetchMock);

    const result = await synthesizeSpeech({ text: "नमस्ते", languageCode: "hi-IN", speaker: "aparna_hi_customer" });

    expect(result.audioBase64).toBe("QUJD");
    expect(result.mimeType).toBe("audio/wav");
    expect(result.characters).toBe(6);

    const { url, init, headers } = lastCall(fetchMock);
    expect(url).toBe("https://api.sarvam.ai/text-to-speech");
    expect(headers["content-type"]).toBe("application/json");
    const body = JSON.parse(String(init.body)) as Record<string, unknown>;
    expect(body.model).toBe("bulbul:v4-flash");
    expect(body.speaker).toBe("aparna_hi_customer");
    expect(body.language_code).toBe("hi-IN");
    expect(body.output_audio_codec).toBe("wav");
  });

  it("refuses text over the 2,500 character limit without calling the API", async () => {
    const fetchMock = vi.fn();
    vi.stubGlobal("fetch", fetchMock);
    await expect(synthesizeSpeech({ text: "a".repeat(2501), languageCode: "en-IN" })).rejects.toMatchObject({ kind: "invalid_response" });
    expect(fetchMock).not.toHaveBeenCalled();
  });

  it("maps 402 to insufficient_quota and 429 to rate_limited with Retry-After", async () => {
    vi.stubGlobal("fetch", vi.fn(async () => jsonResponse({ error: { message: "no credits" } }, 402)));
    const quota = (await synthesizeSpeech({ text: "hi", languageCode: "en-IN" }).catch((e) => e)) as SarvamError;
    expect(quota).toBeInstanceOf(SarvamError);
    expect(quota.kind).toBe("insufficient_quota");
    expect(quota.status).toBe(402);

    vi.stubGlobal("fetch", vi.fn(async () => jsonResponse({ error: { message: "slow down" } }, 429, { "retry-after": "12" })));
    const limited = (await synthesizeSpeech({ text: "hi", languageCode: "en-IN" }).catch((e) => e)) as SarvamError;
    expect(limited.kind).toBe("rate_limited");
    expect(limited.retryAfterSeconds).toBe(12);
  });
});

describe("Translation adapters", () => {
  beforeEach(() => {
    process.env.SARVAM_API_KEY = "test-key";
  });
  afterEach(() => {
    vi.unstubAllGlobals();
    process.env = { ...ORIGINAL_ENV };
  });

  it("posts /translate with model, mode and script", async () => {
    const fetchMock = vi.fn(async () => jsonResponse({ request_id: "x", translated_text: "नमस्ते", source_language_code: "en-IN" }));
    vi.stubGlobal("fetch", fetchMock);

    const result = await translateText({
      input: "Hello",
      sourceLanguageCode: "en-IN",
      targetLanguageCode: "hi-IN",
      model: "mayura:v1",
      mode: "modern-colloquial",
      outputScript: "roman",
    });
    expect(result.translatedText).toBe("नमस्ते");

    const { url, init } = lastCall(fetchMock);
    expect(url).toBe("https://api.sarvam.ai/translate");
    const body = JSON.parse(String(init.body)) as Record<string, unknown>;
    expect(body).toMatchObject({
      input: "Hello",
      source_language_code: "en-IN",
      target_language_code: "hi-IN",
      model: "mayura:v1",
      mode: "modern-colloquial",
      output_script: "roman",
    });
  });

  it("enforces the model-specific character limit locally", async () => {
    const fetchMock = vi.fn(async () => jsonResponse({ translated_text: "ok" }));
    vi.stubGlobal("fetch", fetchMock);
    await expect(
      translateText({ input: "a".repeat(1001), sourceLanguageCode: "en-IN", targetLanguageCode: "hi-IN", model: "mayura:v1" }),
    ).rejects.toMatchObject({ kind: "invalid_response" });
    await expect(
      translateText({ input: "a".repeat(1500), sourceLanguageCode: "en-IN", targetLanguageCode: "hi-IN", model: "sarvam-translate:v1" }),
    ).resolves.toBeTruthy();
    expect(fetchMock).toHaveBeenCalledTimes(1);
  });

  it("transliterates and identifies language with the documented paths", async () => {
    const fetchMock = vi.fn(async (url: string) =>
      String(url).endsWith("/transliterate")
        ? jsonResponse({ transliterated_text: "namaste", source_language_code: "hi-IN" })
        : jsonResponse({ language_code: "hi-IN", script_code: "Deva" }),
    );
    vi.stubGlobal("fetch", fetchMock);

    const t = await transliterateText({ input: "नमस्ते", sourceLanguageCode: "hi-IN", targetLanguageCode: "en-IN" });
    expect(t.transliteratedText).toBe("namaste");

    const lid = await identifyLanguage("नमस्ते");
    expect(lid.languageCode).toBe("hi-IN");
    expect(lid.scriptCode).toBe("Deva");
  });
});

describe("EmbeddingGemma 2 adapter", () => {
  beforeEach(() => {
    process.env.SARVAM_API_KEY = "test-key";
  });
  afterEach(() => {
    vi.unstubAllGlobals();
    process.env = { ...ORIGINAL_ENV };
  });

  it("applies the official task prefixes", () => {
    expect(applyTaskPrefix("how do plants eat", "search_query")).toBe("task: search result | query: how do plants eat");
    expect(applyTaskPrefix("chlorophyll absorbs light", "document")).toBe("title: none | text: chlorophyll absorbs light");
    expect(applyTaskPrefix("x", "document", "Photosynthesis")).toBe("title: Photosynthesis | text: x");
  });

  it("posts /v2/embeddings with the model and prefixed inputs, in order", async () => {
    const fetchMock = vi.fn(async () =>
      jsonResponse({
        data: [
          { index: 1, embedding: [0, 1] },
          { index: 0, embedding: [1, 0] },
        ],
        usage: { prompt_tokens: 5, total_tokens: 5 },
      }),
    );
    vi.stubGlobal("fetch", fetchMock);

    const result = await createEmbeddings({ texts: ["doc one", "doc two"], task: "document" });
    expect(result.vectors).toEqual([
      [1, 0],
      [0, 1],
    ]);
    expect(result.dimensions).toBe(2);
    expect(result.usage.totalTokens).toBe(5);

    const { url, init } = lastCall(fetchMock);
    expect(url).toBe("https://api.sarvam.ai/v2/embeddings");
    const body = JSON.parse(String(init.body)) as { model: string; input: string[] };
    expect(body.model).toBe("embeddinggemma-2");
    expect(body.input).toEqual(["title: none | text: doc one", "title: none | text: doc two"]);
  });

  it("fails clearly when the vector count does not match the input", async () => {
    vi.stubGlobal("fetch", vi.fn(async () => jsonResponse({ data: [{ index: 0, embedding: [1] }] })));
    await expect(createEmbeddings({ texts: ["a", "b"] })).rejects.toMatchObject({ kind: "invalid_response" });
  });
});

describe("Sarvam Prism adapter", () => {
  beforeEach(() => {
    process.env.SARVAM_API_KEY = "test-key";
  });
  afterEach(() => {
    vi.unstubAllGlobals();
    process.env = { ...ORIGINAL_ENV };
  });

  it("posts /v2/systemone with model sarvam-prism, state and typed questions", async () => {
    const fetchMock = vi.fn(async () =>
      jsonResponse({ answers: { urgent: { type: "noul", noul: 0.8 }, kind: { type: "choice", choice: "a", confidence: 0.5, probabilities: { a: 0.6, b: 0.4 } } } }),
    );
    vi.stubGlobal("fetch", fetchMock);

    const result = await createDecision("the student added the denominators", {
      urgent: { type: "noul", instructions: "Is this urgent?" },
      kind: { type: "choice", instructions: "Which mistake?", criteria: { a: "concept", b: "slip" } },
    });
    expect(result.answers.urgent).toMatchObject({ type: "noul", noul: 0.8 });

    const { url, init } = lastCall(fetchMock);
    expect(url).toBe("https://api.sarvam.ai/v2/systemone");
    const body = JSON.parse(String(init.body)) as { model: string; state: string; questions: Record<string, unknown> };
    expect(body.model).toBe("sarvam-prism");
    expect(body.state).toBe("the student added the denominators");
    expect(Object.keys(body.questions)).toEqual(["urgent", "kind"]);
    // Prism refuses generation fields — they must never be sent.
    expect(body).not.toHaveProperty("temperature");
    expect(body).not.toHaveProperty("max_tokens");
  });

  it("rejects a choice question with fewer than two options", async () => {
    const fetchMock = vi.fn();
    vi.stubGlobal("fetch", fetchMock);
    await expect(createDecision("state", { q: { type: "choice", criteria: { only: "one" } } })).rejects.toMatchObject({ kind: "invalid_response" });
    expect(fetchMock).not.toHaveBeenCalled();
  });
});

describe("Document AI adapter", () => {
  beforeEach(() => {
    process.env.SARVAM_API_KEY = "test-key";
  });
  afterEach(() => {
    vi.unstubAllGlobals();
    process.env = { ...ORIGINAL_ENV };
  });

  it("submits a Parse job to /doc-ai/v1/job/parse with language, output_format and an Idempotency-Key", async () => {
    const fetchMock = vi.fn(async () => jsonResponse({ job_id: "job-1", status: "pending", run_id: "run-1" }, 201));
    vi.stubGlobal("fetch", fetchMock);

    const result = await submitDocumentJob({
      file: new Blob(["%PDF-1.4"], { type: "application/pdf" }),
      filename: "notes.pdf",
      operation: "parse",
      language: "en-IN",
      outputFormat: "md",
      idempotencyKey: "abc-123",
    });
    expect(result.jobId).toBe("job-1");
    expect(result.status).toBe("pending");

    const { url, init, headers } = lastCall(fetchMock);
    expect(url).toBe("https://api.sarvam.ai/doc-ai/v1/job/parse");
    expect(headers["Idempotency-Key"]).toBe("abc-123");
    const form = init.body as FormData;
    expect(form.get("language")).toBe("en-IN");
    expect(form.get("output_format")).toBe("md");
  });

  it("sends a JSON request config for classify", async () => {
    const fetchMock = vi.fn(async () => jsonResponse({ job_id: "job-2", status: "accepted" }, 201));
    vi.stubGlobal("fetch", fetchMock);

    await submitDocumentJob({
      file: new Blob(["x"], { type: "image/png" }),
      operation: "classify",
      categories: ["study_notes", "question_paper"],
    });

    const { url, init } = lastCall(fetchMock);
    expect(url).toBe("https://api.sarvam.ai/doc-ai/v1/job/classify");
    const form = init.body as FormData;
    const request = JSON.parse(String(form.get("request"))) as { config: { categories: Array<{ type: string }> } };
    expect(request.config.categories.map((c) => c.type)).toEqual(["study_notes", "question_paper"]);
  });

  it("polls status and fetches results with GET", async () => {
    const fetchMock = vi.fn(async (url: string) =>
      String(url).includes("/status")
        ? jsonResponse({ job_id: "job-1", status: "running", usage: { pages_total: 2 } })
        : jsonResponse({ job_id: "job-1", type: "digitise", status: "completed", documents: [] }),
    );
    vi.stubGlobal("fetch", fetchMock);

    const status = await getDocumentJobStatus("job-1");
    expect(status.status).toBe("running");
    expect(lastCall(fetchMock).init.method).toBe("GET");
    expect(lastCall(fetchMock).url).toBe("https://api.sarvam.ai/doc-ai/v1/job/job-1/status");

    const results = await getDocumentJobResults("job-1");
    expect(results.results).toMatchObject({ status: "completed" });
  });

  it("refuses files above the local 15 MB guard", async () => {
    const fetchMock = vi.fn();
    vi.stubGlobal("fetch", fetchMock);
    const big = new Blob([new Uint8Array(15 * 1024 * 1024 + 1)], { type: "application/pdf" });
    await expect(submitDocumentJob({ file: big, operation: "parse" })).rejects.toMatchObject({ kind: "invalid_response" });
    expect(fetchMock).not.toHaveBeenCalled();
  });
});
