"use client";

import { Button } from "@/components/ui/button";
import type { EstimateResponse } from "@/components/playground/use-estimate";

function inr(value: number | null | undefined): string {
  if (value === null || value === undefined) return "not set";
  return `₹${value.toFixed(2)}`;
}

/**
 * The pre-request cost panel. Shown after the user presses the action button
 * and before any paid call is made: API, model, operation, input size,
 * estimated ₹, remaining daily budget. "Confirm and send" is the only way to
 * proceed; the request then carries `confirmed: true`.
 */
export function EstimateCard({
  estimate,
  error,
  busy,
  onConfirm,
  onCancel,
}: {
  estimate: EstimateResponse | null;
  error?: string | null;
  busy?: boolean;
  onConfirm: () => void;
  onCancel: () => void;
}) {
  if (error) {
    return (
      <div role="alert" className="rounded-2xl bg-apricot-soft px-4 py-3 text-sm text-[#8a5a3c]">
        {error}
      </div>
    );
  }
  if (!estimate) return null;

  const blocked = !estimate.decision.allowed && estimate.decision.code !== "CONFIRMATION_REQUIRED";

  return (
    <div className="rounded-2xl border border-line bg-ivory/70 p-4" role="group" aria-label="Cost estimate">
      <div className="flex flex-wrap items-baseline justify-between gap-2">
        <p className="text-sm font-medium text-ink">Cost estimate — before you confirm</p>
        <p className="text-xs text-slate">No API call has been made yet</p>
      </div>

      <dl className="mt-3 grid grid-cols-2 gap-x-4 gap-y-2 text-xs sm:grid-cols-3">
        <div>
          <dt className="text-slate">API</dt>
          <dd className="text-ink">{estimate.api}</dd>
        </div>
        <div>
          <dt className="text-slate">Model</dt>
          <dd className="text-ink">{estimate.model}</dd>
        </div>
        <div>
          <dt className="text-slate">Operation</dt>
          <dd className="text-ink">{estimate.operation}</dd>
        </div>
        <div className="col-span-2 sm:col-span-3">
          <dt className="text-slate">Input</dt>
          <dd className="text-ink">{estimate.inputSummary}</dd>
        </div>
        <div>
          <dt className="text-slate">Estimated cost</dt>
          <dd className="font-semibold text-ink">₹{estimate.estimatedCostInr.toFixed(4)}</dd>
        </div>
        <div>
          <dt className="text-slate">Daily budget</dt>
          <dd className="text-ink">
            {inr(estimate.budget.dailyBudgetInr)} · spent {inr(estimate.budget.spentTodayInr)} · left {inr(estimate.budget.remainingTodayInr)}
          </dd>
        </div>
        <div>
          <dt className="text-slate">After this request</dt>
          <dd className="text-ink">{inr(estimate.budget.afterThisInr)}</dd>
        </div>
      </dl>

      {blocked ? (
        <p role="alert" className="mt-3 rounded-xl bg-apricot-soft px-3 py-2 text-xs text-[#8a5a3c]">
          {estimate.decision.message ?? "The local budget guard is blocking this request."}
        </p>
      ) : null}

      {estimate.requiresConfirmation ? (
        <p className="mt-3 rounded-xl bg-apricot-soft px-3 py-2 text-xs text-[#8a5a3c]">
          This estimate is above the per-request limit of {inr(estimate.maxRequestCostInr)}. Press confirm to send it anyway.
        </p>
      ) : null}

      <div className="mt-3 flex flex-wrap items-center gap-2">
        <Button onClick={onConfirm} disabled={blocked || busy}>
          {busy ? "Sending…" : `Confirm and send — ₹${estimate.estimatedCostInr.toFixed(4)}`}
        </Button>
        <Button variant="ghost" onClick={onCancel} disabled={busy}>
          Cancel
        </Button>
      </div>
    </div>
  );
}
