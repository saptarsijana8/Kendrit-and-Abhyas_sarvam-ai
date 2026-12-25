import { existsSync, readFileSync, readdirSync, statSync } from "node:fs";
import path from "node:path";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { POST as chatPost } from "@/app/api/sarvam/chat/route";
import { POST as decisionsPost } from "@/app/api/sarvam/decisions/route";
import { POST as docAiPost } from "@/app/api/sarvam/document-ai/route";
import { POST as embeddingsPost } from "@/app/api/sarvam/embeddings/route";
import { POST as estimatePost } from "@/app/api/sarvam/estimate/route";
import { GET as statusGet } from "@/app/api/sarvam/status/route";
import { POST as sttPost } from "@/app/api/sarvam/speech-to-text/route";
import { POST as ttsPost } from "@/app/api/sarvam/text-to-speech/route";
import { POST as translatePost } from "@/app/api/sarvam/translate/route";
import { clearRateLimitForTests } from "@/lib/sarvam/playground/rate-limit";
import { getUsageSummary, resetUsageForTests } from "@/lib/sarvam/playground/usage-meter";

const ROOT = process.cwd();
const ORIGINAL_ENV = { ...process.env };

function walk(dir: string, filter: (file: string) => boolean, out: string[] = []): string[] {
  if (!existsSync(dir)) return out;
  for (const entry of readdirSync(dir)) {
    const full = path.join(dir, entry);
    if (statSync(full).isDirectory()) walk(full, filter, out);
    else if (filter(full)) out.push(full);
  }
  return out;
}

function read(file: string): string {
  return readFileSync(file, "utf8");
}

const sourceFiles = walk(path.join(ROOT, "src"), (file) => /\.(ts|tsx)$/.test(file));

describe("secrets never reach the browser or the logs", () => {
  it("no NEXT_PUBLIC_ variable exposes Sarvam settings", () => {
    const offenders = sourceFiles.filter((file) => /NEXT_PUBLIC_SARVAM/i.test(read(file)));
    expect(offenders).toEqual([]);
  });

  it("no Sarvam API key literal is written in source", () => {
    // Real Sarvam keys look like sk_<id>_<secret>; the length filter avoids words such as "ask_placeholder".
    const offenders = sourceFiles.filter((file) => /\bsk_[A-Za-z0-9_]{24,}/.test(read(file)));
    expect(offenders).toEqual([]);
  });

  it("only server modules touch the API key (no client component imports the Sarvam client)", () => {
    const clientFiles = sourceFiles.filter((file) => /^\s*["']use client["']/m.test(read(file).slice(0, 200)));
    const offenders = clientFiles.filter((file) =>
      /from ["']@\/lib\/sarvam\/(client|saaras|bulbul|document-ai|translation|embeddings|prism|config|token-factory)["']/.test(read(file)),
    );
    expect(offenders).toEqual([]);
    // the key is read in exactly one place
    const keyReaders = sourceFiles.filter((file) => /SARVAM_API_KEY/.test(read(file)) && /process\.env\.SARVAM_API_KEY/.test(read(file)));
    expect(keyReaders.map((file) => path.relative(ROOT, file))).toEqual([path.join("src", "lib", "env.ts")]);
  });

  it("the playground server code never writes to the console", () => {
    const serverFiles = [
      ...walk(path.join(ROOT, "src/lib/sarvam"), (file) => /\.(ts|tsx)$/.test(file)),
      ...walk(path.join(ROOT, "src/app/api/sarvam"), (file) => /\.(ts|tsx)$/.test(file)),
    ];
    const offenders = serverFiles.filter((file) => /console\.(log|info|warn|error|debug)\s*\(/.test(read(file)));
    expect(offenders).toEqual([]);
  });

  it("the usage ledger holds no secret after a failed paid call", async () => {
    resetUsageForTests();
    clearRateLimitForTests();
    process.env = { ...ORIGINAL_ENV, SARVAM_API_KEY: "test-secret-value", SARVAM_BASE_URL: "https://api.sarvam.ai" };
    vi.stubGlobal("fetch", vi.fn(async () => new Response(JSON.stringify({ error: { message: "bad request" } }), { status: 400 })));

    const response = await chatPost(
      new Request("http://localhost/api/sarvam/chat", {
        method: "POST",
        headers: { "content-type": "application/json", "x-forwarded-for": `sec-${Math.random()}` },
        body: JSON.stringify({ userPrompt: "hello" }),
      }),
    );
    expect(response.status).toBe(502);
    expect(JSON.stringify(getUsageSummary())).not.toContain("test-secret-value");
    vi.unstubAllGlobals();
    process.env = { ...ORIGINAL_ENV };
  });

  const bundleDir = path.join(ROOT, ".next", "static");
  it.skipIf(!existsSync(bundleDir))("the production client bundle contains no Sarvam header or key name", () => {
    const chunks = walk(bundleDir, (file) => /\.(js|mjs)$/.test(file));
    expect(chunks.length).toBeGreaterThan(0);
    const offenders = chunks.filter((file) => read(file).includes("api-subscription-key"));
    expect(offenders).toEqual([]);
    // SARVAM_API_KEY may appear only inside a user-facing error message, never as a value assignment
    const assignments = chunks.filter((file) => /SARVAM_API_KEY\s*[:=]\s*["'][^"']+["']/.test(read(file)));
    expect(assignments).toEqual([]);
  });
});

function jsonRequest(body: unknown): Request {
  return new Request("http://localhost/api/sarvam/x", {
    method: "POST",
    headers: { "content-type": "application/json", "x-forwarded-for": `sec-${Math.random()}` },
    body: JSON.stringify(body),
  });
}

describe("the playground flag protects every route", () => {
  beforeEach(() => {
    resetUsageForTests();
    clearRateLimitForTests();
    process.env = { ...ORIGINAL_ENV, SARVAM_ENABLE_PLAYGROUND: "false", SARVAM_API_KEY: "test-key" };
  });
  afterEach(() => {
    vi.unstubAllGlobals();
    process.env = { ...ORIGINAL_ENV };
  });

  it("answers 403 PLAYGROUND_DISABLED from every /api/sarvam route", async () => {
    const fetchSpy = vi.fn();
    vi.stubGlobal("fetch", fetchSpy);

    const form = new FormData();
    form.append("file", new File(["audio"], "clip.webm", { type: "audio/webm" }));

    const responses = [
      await chatPost(jsonRequest({ userPrompt: "hi" })),
      await sttPost(new Request("http://localhost/x", { method: "POST", headers: { "x-forwarded-for": `sec-${Math.random()}` }, body: form })),
      await ttsPost(jsonRequest({ text: "hi", languageCode: "en-IN" })),
      await translatePost(jsonRequest({ input: "hello" })),
      await embeddingsPost(jsonRequest({ texts: ["a"] })),
      await decisionsPost(jsonRequest({ state: "text", questions: { q: { type: "noul", instructions: "?" } } })),
      await docAiPost(new Request("http://localhost/x", { method: "POST", headers: { "x-forwarded-for": `sec-${Math.random()}` }, body: form })),
      await estimatePost(jsonRequest({ operation: "tts", characters: 10 })),
    ];

    for (const response of responses) {
      expect(response.status).toBe(403);
      const body = (await response.json()) as { error: string };
      expect(body.error).toBe("PLAYGROUND_DISABLED");
    }
    expect(fetchSpy).not.toHaveBeenCalled();

    // the read-only status route still answers, and reports the flag
    const status = await statusGet();
    expect(status.status).toBe(200);
    const statusBody = (await status.json()) as { playgroundEnabled: boolean };
    expect(statusBody.playgroundEnabled).toBe(false);
  });
});

describe("malformed requests are rejected before any paid call", () => {
  beforeEach(() => {
    resetUsageForTests();
    clearRateLimitForTests();
    process.env = { ...ORIGINAL_ENV, SARVAM_ENABLE_PLAYGROUND: "true", SARVAM_API_KEY: "test-key" };
  });
  afterEach(() => {
    vi.unstubAllGlobals();
    process.env = { ...ORIGINAL_ENV };
  });

  it("bad JSON → 400 INVALID_JSON", async () => {
    const fetchSpy = vi.fn();
    vi.stubGlobal("fetch", fetchSpy);
    const response = await chatPost(
      new Request("http://localhost/api/sarvam/chat", {
        method: "POST",
        headers: { "content-type": "application/json", "x-forwarded-for": `sec-${Math.random()}` },
        body: "{not json",
      }),
    );
    expect(response.status).toBe(400);
    expect(((await response.json()) as { error: string }).error).toBe("INVALID_JSON");
    expect(fetchSpy).not.toHaveBeenCalled();
  });

  it("missing or out-of-range fields → 400 INVALID_INPUT", async () => {
    const fetchSpy = vi.fn();
    vi.stubGlobal("fetch", fetchSpy);
    const responses = [
      await chatPost(jsonRequest({ userPrompt: "" })),
      await chatPost(jsonRequest({ userPrompt: "hi", temperature: 9 })),
      await ttsPost(jsonRequest({ text: "a".repeat(2501), languageCode: "en-IN" })),
      await ttsPost(jsonRequest({ text: "hi", languageCode: "en-IN", speaker: "shubh" })),
      await translatePost(jsonRequest({ input: "a".repeat(1001), model: "mayura:v1" })),
      await embeddingsPost(jsonRequest({ texts: [] })),
      await decisionsPost(jsonRequest({ state: "x", questions: {} })),
      await estimatePost(jsonRequest({ operation: "nope" })),
    ];
    for (const response of responses) {
      expect(response.status).toBe(400);
      expect(((await response.json()) as { error: string }).error).toBe("INVALID_INPUT");
    }
    expect(fetchSpy).not.toHaveBeenCalled();
  });

  it("an oversized JSON body → 413 PAYLOAD_TOO_LARGE", async () => {
    const fetchSpy = vi.fn();
    vi.stubGlobal("fetch", fetchSpy);
    const response = await chatPost(jsonRequest({ userPrompt: "x".repeat(250_000) }));
    expect(response.status).toBe(413);
    expect(((await response.json()) as { error: string }).error).toBe("PAYLOAD_TOO_LARGE");
    expect(fetchSpy).not.toHaveBeenCalled();
  });

  it("an unsupported upload type → 415 and an oversized upload → 413", async () => {
    const fetchSpy = vi.fn();
    vi.stubGlobal("fetch", fetchSpy);

    const wrongType = new FormData();
    wrongType.append("file", new File(["hello"], "notes.txt", { type: "text/plain" }));
    const wrong = await docAiPost(new Request("http://localhost/x", { method: "POST", headers: { "x-forwarded-for": `sec-${Math.random()}` }, body: wrongType }));
    expect(wrong.status).toBe(415);

    const tooBig = new FormData();
    tooBig.append("file", new File([new Uint8Array(15 * 1024 * 1024 + 1)], "big.pdf", { type: "application/pdf" }));
    tooBig.append("operation", "parse");
    const big = await docAiPost(new Request("http://localhost/x", { method: "POST", headers: { "x-forwarded-for": `sec-${Math.random()}` }, body: tooBig }));
    expect(big.status).toBe(413);

    const audio = new FormData();
    audio.append("file", new File(["hello"], "notes.txt", { type: "text/plain" }));
    const wrongAudio = await sttPost(new Request("http://localhost/x", { method: "POST", headers: { "x-forwarded-for": `sec-${Math.random()}` }, body: audio }));
    expect(wrongAudio.status).toBe(415);

    expect(fetchSpy).not.toHaveBeenCalled();
  });
});

describe("budget confirmation works over HTTP", () => {
  beforeEach(() => {
    resetUsageForTests();
    clearRateLimitForTests();
    process.env = { ...ORIGINAL_ENV, SARVAM_ENABLE_PLAYGROUND: "true", SARVAM_API_KEY: "test-key", SARVAM_DAILY_BUDGET_INR: "100" };
  });
  afterEach(() => {
    vi.unstubAllGlobals();
    process.env = { ...ORIGINAL_ENV };
  });

  it("returns 428 without confirmed, and proceeds once confirmed", async () => {
    const fetchMock = vi.fn(async () => new Response(JSON.stringify({ job_id: "job-1", status: "pending" }), { status: 201, headers: { "content-type": "application/json" } }));
    vi.stubGlobal("fetch", fetchMock);

    const build = (confirmed: boolean) => {
      const form = new FormData();
      form.append("file", new File(["%PDF-1.4"], "notes.pdf", { type: "application/pdf" }));
      form.append("operation", "extract");
      form.append("extractMode", "advanced");
      form.append("pages", "10");
      form.append("schema", JSON.stringify({ type: "object", properties: { t: { type: "string" } } }));
      if (confirmed) form.append("confirmed", "true");
      return new Request("http://localhost/x", { method: "POST", headers: { "x-forwarded-for": `sec-${Math.random()}` }, body: form });
    };

    const blocked = await docAiPost(build(false));
    expect(blocked.status).toBe(428);
    expect(((await blocked.json()) as { error: string }).error).toBe("CONFIRMATION_REQUIRED");
    expect(fetchMock).not.toHaveBeenCalled();

    const allowed = await docAiPost(build(true));
    expect(allowed.status).toBe(200);
    expect(fetchMock).toHaveBeenCalledTimes(1);
  });
});
