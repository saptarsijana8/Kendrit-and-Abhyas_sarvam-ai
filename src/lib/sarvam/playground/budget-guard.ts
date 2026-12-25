import "server-only";
import { getBudgetConfig } from "@/lib/sarvam/config";
import type { SpendCategory } from "@/lib/sarvam/pricing";
import { getUsageSummary } from "@/lib/sarvam/playground/usage-meter";

/**
 * Local development-budget guard.
 *
 * The budget is configured with SARVAM_DAILY_BUDGET_INR (INR for one day).
 * The allocation percentages are ceilings, not targets — unused allocation is
 * simply left unspent. The guard runs on the server with the server's own
 * ledger, so a client cannot change the estimate or the spend.
 */

export const ALLOCATION_PERCENT: Record<SpendCategory, number> = {
  token_factory: 15,
  saaras: 10,
  bulbul: 10,
  document_ai: 25,
  translation: 10,
  embeddings: 5,
  prism: 5,
};

/** Share kept unspent on purpose. */
export const RESERVE_PERCENT = 20;

export interface BudgetSnapshot {
  dailyBudgetInr: number | null;
  maxRequestCostInr: number | null;
  spentTodayInr: number;
  remainingTodayInr: number | null;
  spentByCategory: Record<SpendCategory, number>;
  ceilingByCategory: Record<SpendCategory, number | null>;
}

export function getBudgetSnapshot(): BudgetSnapshot {
  const { dailyBudgetInr, maxRequestCostInr } = getBudgetConfig();
  const usage = getUsageSummary();

  const ceilingByCategory = Object.fromEntries(
    (Object.keys(ALLOCATION_PERCENT) as SpendCategory[]).map((category) => [
      category,
      dailyBudgetInr === null ? null : Math.round(dailyBudgetInr * (ALLOCATION_PERCENT[category] / 100) * 10000) / 10000,
    ]),
  ) as Record<SpendCategory, number | null>;

  return {
    dailyBudgetInr,
    maxRequestCostInr,
    spentTodayInr: usage.totalEstimatedCostInr,
    remainingTodayInr:
      dailyBudgetInr === null ? null : Math.max(0, Math.round((dailyBudgetInr - usage.totalEstimatedCostInr) * 10000) / 10000),
    spentByCategory: usage.spentByCategory,
    ceilingByCategory,
  };
}

export type BudgetBlockCode = "BUDGET_EXCEEDED" | "CATEGORY_BUDGET_EXCEEDED" | "CONFIRMATION_REQUIRED";

export interface BudgetDecision {
  allowed: boolean;
  code?: BudgetBlockCode;
  message?: string;
  estimatedCostInr: number;
  remainingTodayInr: number | null;
}

export interface BudgetCheckInput {
  category: SpendCategory;
  estimatedCostInr: number;
  /** The user pressed the confirm button for a request above the per-request limit. */
  confirmed?: boolean;
}

export function checkBudget(input: BudgetCheckInput): BudgetDecision {
  const snapshot = getBudgetSnapshot();
  const estimate = Math.max(0, input.estimatedCostInr);

  // 1. Daily ceiling. Once the budget is fully spent, nothing else is allowed —
  //    even a request whose estimate rounds to ₹0 still costs a fraction of a rupee.
  if (snapshot.dailyBudgetInr !== null && (snapshot.spentTodayInr >= snapshot.dailyBudgetInr || snapshot.spentTodayInr + estimate > snapshot.dailyBudgetInr)) {
    return {
      allowed: false,
      code: "BUDGET_EXCEEDED",
      message: `Today's local development budget is used up (₹${snapshot.dailyBudgetInr}). Raise SARVAM_DAILY_BUDGET_INR to continue.`,
      estimatedCostInr: estimate,
      remainingTodayInr: snapshot.remainingTodayInr,
    };
  }

  // 2. Per-category ceiling (a share of the daily budget).
  const ceiling = snapshot.ceilingByCategory[input.category];
  const categorySpent = snapshot.spentByCategory[input.category] ?? 0;
  if (ceiling !== null && (categorySpent >= ceiling || categorySpent + estimate > ceiling)) {
    return {
      allowed: false,
      code: "CATEGORY_BUDGET_EXCEEDED",
      message: `This API's share of today's budget (₹${ceiling}) is used up. Unused shares of other APIs are not borrowed automatically.`,
      estimatedCostInr: estimate,
      remainingTodayInr: snapshot.remainingTodayInr,
    };
  }

  // 3. Expensive single request needs an explicit confirmation.
  if (snapshot.maxRequestCostInr !== null && estimate > snapshot.maxRequestCostInr && !input.confirmed) {
    return {
      allowed: false,
      code: "CONFIRMATION_REQUIRED",
      message: `This request is estimated at ₹${estimate.toFixed(2)}, above the ₹${snapshot.maxRequestCostInr} per-request limit. Confirm to send it.`,
      estimatedCostInr: estimate,
      remainingTodayInr: snapshot.remainingTodayInr,
    };
  }

  return { allowed: true, estimatedCostInr: estimate, remainingTodayInr: snapshot.remainingTodayInr };
}
