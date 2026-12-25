import { afterEach, beforeEach, describe, expect, it } from "vitest";
import { ALLOCATION_PERCENT, RESERVE_PERCENT, checkBudget, getBudgetSnapshot } from "@/lib/sarvam/playground/budget-guard";
import { getUsageSummary, recordUsage, resetUsageForTests, todayKey } from "@/lib/sarvam/playground/usage-meter";

const ORIGINAL_ENV = { ...process.env };

function reset() {
  resetUsageForTests();
}

describe("playground usage ledger", () => {
  beforeEach(() => {
    reset();
    process.env = { ...ORIGINAL_ENV };
  });
  afterEach(() => {
    process.env = { ...ORIGINAL_ENV };
  });

  it("records spend, category totals, last success and recent errors", () => {
    recordUsage({ api: "token_factory", model: "sarvam-105b", operation: "chat", ok: true, estimatedCostInr: 0.5, latencyMs: 900, status: 200, errorKind: null });
    recordUsage({ api: "saaras", model: "saaras:v4", operation: "transcribe", ok: false, estimatedCostInr: 0, latencyMs: null, status: 402, errorKind: "insufficient_quota" });

    const summary = getUsageSummary();
    expect(summary.requestsToday).toBe(2);
    expect(summary.totalEstimatedCostInr).toBeCloseTo(0.5, 5);
    expect(summary.spentByCategory.token_factory).toBeCloseTo(0.5, 5);
    expect(summary.spentByCategory.saaras).toBe(0);
    expect(summary.lastSuccess?.api).toBe("token_factory");
    expect(summary.recentErrors).toHaveLength(1);
    expect(summary.recentErrors[0]?.errorKind).toBe("insufficient_quota");
  });

  it("uses the IST calendar day as the ledger key", () => {
    // 2026-12-25 20:00 UTC is already 2026-12-26 in IST.
    expect(todayKey(new Date("2026-12-25T20:00:00Z"))).toBe("2026-12-26");
    expect(todayKey(new Date("2026-12-25T18:00:00Z"))).toBe("2026-12-25");
  });
});

describe("development budget guard", () => {
  beforeEach(() => {
    reset();
    process.env = { ...ORIGINAL_ENV };
    process.env.SARVAM_DAILY_BUDGET_INR = "100";
    process.env.SARVAM_MAX_REQUEST_COST_INR = "5";
  });
  afterEach(() => {
    process.env = { ...ORIGINAL_ENV };
  });

  it("allocates the documented shares and keeps a 20% reserve", () => {
    expect(ALLOCATION_PERCENT.token_factory).toBe(15);
    expect(ALLOCATION_PERCENT.document_ai).toBe(25);
    expect(RESERVE_PERCENT).toBe(20);
    const total = Object.values(ALLOCATION_PERCENT).reduce((a, b) => a + b, 0) + RESERVE_PERCENT;
    expect(total).toBe(100);

    const snapshot = getBudgetSnapshot();
    expect(snapshot.dailyBudgetInr).toBe(100);
    expect(snapshot.ceilingByCategory.document_ai).toBeCloseTo(25, 4);
    expect(snapshot.ceilingByCategory.embeddings).toBeCloseTo(5, 4);
    expect(snapshot.remainingTodayInr).toBeCloseTo(100, 4);
  });

  it("blocks a request once the daily budget is spent", () => {
    recordUsage({ api: "token_factory", model: "sarvam-105b", operation: "chat", ok: true, estimatedCostInr: 99.9, latencyMs: 10, status: 200, errorKind: null });
    const decision = checkBudget({ category: "saaras", estimatedCostInr: 0.5, confirmed: true });
    expect(decision.allowed).toBe(false);
    expect(decision.code).toBe("BUDGET_EXCEEDED");
  });

  it("blocks a category whose own share is used up even when the total is not", () => {
    // embeddings share is 5% of 100 = ₹5
    recordUsage({ api: "embeddings", model: "embeddinggemma-2", operation: "embed", ok: true, estimatedCostInr: 4.9, latencyMs: 10, status: 200, errorKind: null });
    const decision = checkBudget({ category: "embeddings", estimatedCostInr: 0.5, confirmed: true });
    expect(decision.allowed).toBe(false);
    expect(decision.code).toBe("CATEGORY_BUDGET_EXCEEDED");
    // another category is unaffected
    expect(checkBudget({ category: "token_factory", estimatedCostInr: 0.5, confirmed: true }).allowed).toBe(true);
  });

  it("asks for confirmation above the per-request limit, then allows it once confirmed", () => {
    const first = checkBudget({ category: "document_ai", estimatedCostInr: 7.5 });
    expect(first.allowed).toBe(false);
    expect(first.code).toBe("CONFIRMATION_REQUIRED");
    const second = checkBudget({ category: "document_ai", estimatedCostInr: 7.5, confirmed: true });
    expect(second.allowed).toBe(true);
  });

  it("falls back to the ₹20 default daily ceiling when SARVAM_DAILY_BUDGET_INR is not set", () => {
    delete process.env.SARVAM_DAILY_BUDGET_INR;
    const snapshot = getBudgetSnapshot();
    expect(snapshot.dailyBudgetInr).toBe(20);
    expect(snapshot.remainingTodayInr).toBe(20);
    expect(checkBudget({ category: "token_factory", estimatedCostInr: 1, confirmed: true }).allowed).toBe(true);
  });

  it("blocks even a zero-rupee estimate once the daily budget is fully spent", () => {
    recordUsage({ api: "token_factory", model: "sarvam-105b", operation: "chat", ok: true, estimatedCostInr: 100, latencyMs: 10, status: 200, errorKind: null });
    const decision = checkBudget({ category: "embeddings", estimatedCostInr: 0, confirmed: true });
    expect(decision.allowed).toBe(false);
    expect(decision.code).toBe("BUDGET_EXCEEDED");
  });

  it("blocks even a zero-rupee estimate once a category's share is fully spent", () => {
    // embeddings share of ₹100 is ₹5
    recordUsage({ api: "embeddings", model: "embeddinggemma-2", operation: "embed", ok: true, estimatedCostInr: 5, latencyMs: 10, status: 200, errorKind: null });
    const decision = checkBudget({ category: "embeddings", estimatedCostInr: 0, confirmed: true });
    expect(decision.allowed).toBe(false);
    expect(decision.code).toBe("CATEGORY_BUDGET_EXCEEDED");
  });
});
