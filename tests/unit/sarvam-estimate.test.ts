import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { DEFAULT_DAILY_BUDGET_INR, getBudgetConfig } from "@/lib/sarvam/config";
import { estimateRequest } from "@/lib/sarvam/playground/estimate";
import { clearRateLimitForTests } from "@/lib/sarvam/playground/rate-limit";
import { getUsageSummary, recordUsage, resetUsageForTests } from "@/lib/sarvam/playground/usage-meter";
import { POST as estimatePost } from "@/app/api/sarvam/estimate/route";

const ORIGINAL_ENV = { ...process.env };

function reset() {
  resetUsageForTests();
  clearRateLimitForTests();
}

function request(body: unknown): Request {
  return new Request("http://localhost/api/sarvam/estimate", {
    method: "POST",
    headers: { "content-type": "application/json", "x-forwarded-for": `estimate-test-${Math.random()}` },
    body: JSON.stringify(body),
  });
}

describe("pre-request cost estimate (pure — never calls Sarvam)", () => {
  beforeEach(() => {
    reset();
    process.env = { ...ORIGINAL_ENV };
    delete process.env.SARVAM_DAILY_BUDGET_INR;
    delete process.env.SARVAM_MAX_REQUEST_COST_INR;
  });
  afterEach(() => {
    vi.unstubAllGlobals();
    process.env = { ...ORIGINAL_ENV };
  });

  it("uses ₹20 a day by default and ₹5 per request when the env vars are unset", () => {
    expect(DEFAULT_DAILY_BUDGET_INR).toBe(20);
    const config = getBudgetConfig();
    expect(config.dailyBudgetInr).toBe(20);
    expect(config.maxRequestCostInr).toBe(5);
  });

  it("estimates a chat request with API, model, operation, input size, ₹ and budget", () => {
    const estimate = estimateRequest({ operation: "chat", model: "sarvam-105b", systemPrompt: "You are a tutor.", userPrompt: "What is photosynthesis?", maxTokens: 512 });

    expect(estimate.api).toBe("Token Factory");
    expect(estimate.model).toBe("sarvam-105b");
    expect(estimate.operation).toBe("chat");
    expect(estimate.inputSummary).toContain("characters in the prompt");
    expect(estimate.inputSummary).toContain("512 output tokens");
    expect(estimate.estimatedCostInr).toBeGreaterThan(0);
    expect(estimate.budget.dailyBudgetInr).toBe(20);
    expect(estimate.budget.spentTodayInr).toBe(0);
    expect(estimate.budget.remainingTodayInr).toBe(20);
    expect(estimate.budget.afterThisInr).toBeCloseTo(20 - estimate.estimatedCostInr, 4);
    expect(estimate.decision.allowed).toBe(true);
    expect(estimate.requiresConfirmation).toBe(false);
  });

  it("estimates each paid operation with its own rate", () => {
    const tts = estimateRequest({ operation: "tts", characters: 500 });
    expect(tts.api).toBe("Bulbul (text to speech)");
    expect(tts.model).toBe("bulbul:v4-flash");
    expect(tts.estimatedCostInr).toBeCloseTo(1.0, 4); // ₹2 per 1,000 chars

    const stt = estimateRequest({ operation: "stt", durationSeconds: 30 });
    expect(stt.api).toBe("Saaras (speech to text)");
    expect(stt.estimatedCostInr).toBeCloseTo(0.245, 4);
    // no duration known: budget for the worst case (30 s)
    expect(estimateRequest({ operation: "stt" }).estimatedCostInr).toBeCloseTo(0.245, 4);

    const doc = estimateRequest({ operation: "document_ai", docOperation: "extract", pages: 2, extractMode: "advanced" });
    expect(doc.api).toBe("Document AI");
    expect(doc.model).toBe("sarvam-vision-v1");
    expect(doc.operation).toBe("extract");
    expect(doc.inputSummary).toContain("2 pages");
    expect(doc.inputSummary).toContain("advanced");
    expect(doc.estimatedCostInr).toBeCloseTo(5.0, 4);

    const translate = estimateRequest({ operation: "translate", action: "translate", input: "a".repeat(500), model: "mayura:v1" });
    expect(translate.api).toBe("Translation");
    expect(translate.model).toBe("mayura:v1");
    expect(translate.estimatedCostInr).toBeCloseTo(1.0, 4);

    const lid = estimateRequest({ operation: "translate", action: "lid", input: "a".repeat(1000) });
    expect(lid.model).toBe("text-lid");
    expect(lid.estimatedCostInr).toBeCloseTo(0.35, 4);

    const embeddings = estimateRequest({ operation: "embeddings", texts: ["one", "two"] });
    expect(embeddings.api).toBe("Embeddings");
    expect(embeddings.model).toBe("embeddinggemma-2");
    expect(embeddings.inputSummary).toContain("2 texts");

    const prism = estimateRequest({ operation: "prism", state: "some text", questions: { q: { type: "noul" } } });
    expect(prism.api).toBe("Prism (decisions)");
    expect(prism.model).toBe("sarvam-prism");
    expect(prism.inputSummary).toContain("1 question");
  });

  it("shows the remaining budget after earlier spend today", () => {
    recordUsage({ api: "token_factory", model: "sarvam-105b", operation: "chat", ok: true, estimatedCostInr: 4, latencyMs: 100, status: 200, errorKind: null });
    const estimate = estimateRequest({ operation: "tts", characters: 1000 });
    expect(estimate.budget.spentTodayInr).toBeCloseTo(4, 5);
    expect(estimate.budget.remainingTodayInr).toBeCloseTo(16, 5);
    expect(estimate.budget.afterThisInr).toBeCloseTo(14, 4);
    expect(estimate.budget.categorySpentInr).toBe(0);
    expect(estimate.budget.categoryCeilingInr).toBeCloseTo(2, 4); // 10% of ₹20
  });

  it("reports the daily ceiling as a blocked decision when the budget is spent", () => {
    recordUsage({ api: "token_factory", model: "sarvam-105b", operation: "chat", ok: true, estimatedCostInr: 20, latencyMs: 100, status: 200, errorKind: null });
    const estimate = estimateRequest({ operation: "tts", characters: 100 });
    expect(estimate.decision.allowed).toBe(false);
    expect(estimate.decision.code).toBe("BUDGET_EXCEEDED");
    expect(estimate.budget.remainingTodayInr).toBe(0);
  });

  it("reports the category ceiling when only that API's share is spent", () => {
    // bulbul share of ₹20 is ₹2
    recordUsage({ api: "bulbul", model: "bulbul:v4-flash", operation: "synthesize", ok: true, estimatedCostInr: 1.9, latencyMs: 100, status: 200, errorKind: null });
    const estimate = estimateRequest({ operation: "tts", characters: 200 }); // ₹0.40
    expect(estimate.decision.allowed).toBe(false);
    expect(estimate.decision.code).toBe("CATEGORY_BUDGET_EXCEEDED");
  });

  it("flags an estimate above the per-request limit for confirmation", () => {
    process.env.SARVAM_DAILY_BUDGET_INR = "100";
    const estimate = estimateRequest({ operation: "document_ai", docOperation: "extract", pages: 10, extractMode: "advanced" }); // ₹25
    expect(estimate.estimatedCostInr).toBe(25);
    expect(estimate.requiresConfirmation).toBe(true);
    expect(estimate.decision.code).toBe("CONFIRMATION_REQUIRED");
  });

  it("respects SARVAM_DAILY_BUDGET_INR when it is set", () => {
    process.env.SARVAM_DAILY_BUDGET_INR = "7";
    const estimate = estimateRequest({ operation: "tts", characters: 100 });
    expect(estimate.budget.dailyBudgetInr).toBe(7);
    expect(estimate.budget.remainingTodayInr).toBe(7);
  });
});

describe("POST /api/sarvam/estimate", () => {
  beforeEach(() => {
    reset();
    process.env = { ...ORIGINAL_ENV };
    delete process.env.SARVAM_DAILY_BUDGET_INR;
    delete process.env.SARVAM_MAX_REQUEST_COST_INR;
  });
  afterEach(() => {
    vi.unstubAllGlobals();
    process.env = { ...ORIGINAL_ENV };
  });

  it("returns the estimate and NEVER calls the Sarvam API or records usage", async () => {
    const fetchSpy = vi.fn();
    vi.stubGlobal("fetch", fetchSpy);

    const response = await estimatePost(request({ operation: "chat", model: "sarvam-105b", userPrompt: "Explain photosynthesis", maxTokens: 512 }));
    const body = (await response.json()) as { mode: string; api: string; estimatedCostInr: number; budget: { dailyBudgetInr: number } };

    expect(response.status).toBe(200);
    expect(body.mode).toBe("estimate");
    expect(body.api).toBe("Token Factory");
    expect(typeof body.estimatedCostInr).toBe("number");
    expect(body.budget.dailyBudgetInr).toBe(20);

    expect(fetchSpy).not.toHaveBeenCalled();
    expect(getUsageSummary().requestsToday).toBe(0);
    expect(getUsageSummary().totalEstimatedCostInr).toBe(0);
  });

  it("rejects an invalid body with 400 INVALID_INPUT and still makes no call", async () => {
    const fetchSpy = vi.fn();
    vi.stubGlobal("fetch", fetchSpy);
    const response = await estimatePost(request({ operation: "tts", characters: 0 }));
    expect(response.status).toBe(400);
    const body = (await response.json()) as { error: string };
    expect(body.error).toBe("INVALID_INPUT");
    expect(fetchSpy).not.toHaveBeenCalled();
  });

  it("answers 403 PLAYGROUND_DISABLED when the playground flag is off", async () => {
    process.env.SARVAM_ENABLE_PLAYGROUND = "false";
    const fetchSpy = vi.fn();
    vi.stubGlobal("fetch", fetchSpy);
    const response = await estimatePost(request({ operation: "tts", characters: 100 }));
    expect(response.status).toBe(403);
    const body = (await response.json()) as { error: string };
    expect(body.error).toBe("PLAYGROUND_DISABLED");
    expect(fetchSpy).not.toHaveBeenCalled();
  });

  it("estimates every operation type over HTTP", async () => {
    const bodies = [
      { operation: "stt", durationSeconds: 10 },
      { operation: "tts", characters: 120 },
      { operation: "document_ai", docOperation: "parse", pages: 2 },
      { operation: "translate", action: "translate", input: "नमस्ते", model: "mayura:v1" },
      { operation: "embeddings", texts: ["a", "b"] },
      { operation: "prism", state: "text", questions: { q: { type: "noul" } } },
    ];
    for (const body of bodies) {
      const response = await estimatePost(request(body));
      const data = (await response.json()) as { estimatedCostInr?: number; api?: string };
      expect(response.status).toBe(200);
      expect(typeof data.estimatedCostInr).toBe("number");
      expect(typeof data.api).toBe("string");
    }
  });
});
