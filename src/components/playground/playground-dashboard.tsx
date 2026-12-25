"use client";

import { useCallback, useEffect, useState } from "react";
import Link from "next/link";
import { PLAYGROUND_MODULES } from "@/components/playground/modules";
import { Card, CardHint, CardTitle } from "@/components/ui/card";
import type { SpendCategory } from "@/lib/sarvam/pricing";

interface StatusResponse {
  configured: boolean;
  playgroundEnabled: boolean;
  models: Record<string, string>;
  budget: {
    dailyBudgetInr: number | null;
    maxRequestCostInr: number | null;
    spentTodayInr: number;
    remainingTodayInr: number | null;
    spentByCategory: Record<SpendCategory, number>;
    ceilingByCategory: Record<SpendCategory, number | null>;
  };
  usage: {
    day: string;
    requestsToday: number;
    totalEstimatedCostInr: number;
    lastSuccess: { at: number; api: string; model: string | null; latencyMs: number | null } | null;
    recentErrors: Array<{ at: number; api: string; errorKind: string | null; status: number | null }>;
  };
}

const CATEGORY_LABELS: Record<SpendCategory, string> = {
  token_factory: "Token Factory",
  saaras: "Saaras (STT)",
  bulbul: "Bulbul (TTS)",
  document_ai: "Document AI",
  translation: "Translation",
  embeddings: "Embeddings",
  prism: "Prism",
};

function inr(value: number | null): string {
  return value === null ? "not set" : `₹${value.toFixed(2)}`;
}

function timeAgo(timestamp: number): string {
  const seconds = Math.max(0, Math.round((Date.now() - timestamp) / 1000));
  if (seconds < 60) return `${seconds}s ago`;
  const minutes = Math.round(seconds / 60);
  if (minutes < 60) return `${minutes}m ago`;
  return `${Math.round(minutes / 60)}h ago`;
}

export function PlaygroundDashboard() {
  const [status, setStatus] = useState<StatusResponse | null>(null);
  const [error, setError] = useState<string | null>(null);

  const load = useCallback(async () => {
    try {
      const response = await fetch("/api/sarvam/status", { cache: "no-store" });
      if (!response.ok) throw new Error("status failed");
      setStatus((await response.json()) as StatusResponse);
      setError(null);
    } catch {
      setError("Could not read the playground status.");
    }
  }, []);

  useEffect(() => {
    // Talks to an external system (the status route) once on mount; state is
    // set inside the async callback, not in the effect body.
    // eslint-disable-next-line react-hooks/set-state-in-effect
    void load();
  }, [load]);

  return (
    <div className="space-y-6">
      <Card>
        <div className="flex flex-wrap items-start justify-between gap-4">
          <div>
            <CardTitle>Sarvam connection</CardTitle>
            {status ? (
              <CardHint className="mt-1">
                {!status.playgroundEnabled
                  ? "The Playground is switched off on this server (SARVAM_ENABLE_PLAYGROUND=false). Pages are visible, but every API call returns 403 PLAYGROUND_DISABLED until the flag is set to true and the server restarted."
                  : status.configured
                    ? "SARVAM_API_KEY is set on the server. Real API mode is available on every page."
                    : "SARVAM_API_KEY is not set on this server. Every page works in Demo mode; real API calls return a clear error until the key is added."}
              </CardHint>
            ) : (
              <CardHint className="mt-1">{error ?? "Checking…"}</CardHint>
            )}
          </div>
          {status ? (
            <span
              className={`inline-flex items-center gap-1.5 rounded-full px-3 py-1 text-[11px] font-semibold uppercase tracking-[0.12em] ${
                status.configured ? "bg-teal-soft text-teal-ink" : "bg-apricot-soft text-[#8a5a3c]"
              }`}
            >
              <span className={`h-1.5 w-1.5 rounded-full ${status.configured ? "bg-teal" : "bg-[#c58a5a]"}`} aria-hidden />
              {status.configured ? "API key configured" : "No API key"}
            </span>
          ) : null}
        </div>
        {status ? (
          <dl className="mt-4 grid grid-cols-2 gap-3 text-sm sm:grid-cols-3">
            <div>
              <dt className="text-xs text-slate">Default chat model</dt>
              <dd className="font-medium text-ink">{status.models.chat}</dd>
            </div>
            <div>
              <dt className="text-xs text-slate">Speech to text</dt>
              <dd className="font-medium text-ink">{status.models.speechToText}</dd>
            </div>
            <div>
              <dt className="text-xs text-slate">Text to speech</dt>
              <dd className="font-medium text-ink">{status.models.textToSpeech}</dd>
            </div>
            <div>
              <dt className="text-xs text-slate">Embeddings</dt>
              <dd className="font-medium text-ink">{status.models.embeddings}</dd>
            </div>
            <div>
              <dt className="text-xs text-slate">Decisions</dt>
              <dd className="font-medium text-ink">{status.models.prism}</dd>
            </div>
            <div>
              <dt className="text-xs text-slate">Document AI</dt>
              <dd className="font-medium text-ink">{status.models.documentAi}</dd>
            </div>
          </dl>
        ) : null}
      </Card>

      {status ? (
        <div className="grid gap-6 lg:grid-cols-2">
          <Card>
            <CardTitle>Local development budget</CardTitle>
            <CardHint className="mt-1">
              Estimated from published Sarvam rates for requests this server has sent today ({status.usage.day}). This is a local
              estimate, not your Sarvam account balance — Sarvam does not expose a balance API.
            </CardHint>
            <dl className="mt-4 grid grid-cols-3 gap-3 text-sm">
              <div>
                <dt className="text-xs text-slate">Daily budget</dt>
                <dd className="font-medium text-ink">{inr(status.budget.dailyBudgetInr)}</dd>
              </div>
              <div>
                <dt className="text-xs text-slate">Spent today (est.)</dt>
                <dd className="font-medium text-ink">{inr(status.budget.spentTodayInr)}</dd>
              </div>
              <div>
                <dt className="text-xs text-slate">Remaining (est.)</dt>
                <dd className="font-medium text-ink">{inr(status.budget.remainingTodayInr)}</dd>
              </div>
            </dl>
            <table className="mt-4 w-full text-left text-xs">
              <thead className="text-slate">
                <tr>
                  <th className="py-1.5 font-medium">API</th>
                  <th className="py-1.5 font-medium">Spent (est.)</th>
                  <th className="py-1.5 font-medium">Share ceiling</th>
                </tr>
              </thead>
              <tbody>
                {(Object.keys(CATEGORY_LABELS) as SpendCategory[]).map((category) => (
                  <tr key={category} className="border-t border-line">
                    <td className="py-1.5 text-ink">{CATEGORY_LABELS[category]}</td>
                    <td className="py-1.5 text-slate">₹{(status.budget.spentByCategory[category] ?? 0).toFixed(4)}</td>
                    <td className="py-1.5 text-slate">{status.budget.ceilingByCategory[category] === null ? "—" : inr(status.budget.ceilingByCategory[category])}</td>
                  </tr>
                ))}
              </tbody>
            </table>
            <CardHint className="mt-3">
              Per-request confirmation limit: {status.budget.maxRequestCostInr === null ? "not set" : inr(status.budget.maxRequestCostInr)}.
              Shares are ceilings, not targets — unused budget stays unspent.
            </CardHint>
          </Card>

          <Card>
            <CardTitle>Usage today (local ledger)</CardTitle>
            <dl className="mt-3 grid grid-cols-2 gap-3 text-sm">
              <div>
                <dt className="text-xs text-slate">Requests sent</dt>
                <dd className="font-medium text-ink">{status.usage.requestsToday}</dd>
              </div>
              <div>
                <dt className="text-xs text-slate">Last successful request</dt>
                <dd className="font-medium text-ink">
                  {status.usage.lastSuccess
                    ? `${CATEGORY_LABELS[status.usage.lastSuccess.api as SpendCategory] ?? status.usage.lastSuccess.api} · ${timeAgo(status.usage.lastSuccess.at)}`
                    : "None yet"}
                </dd>
              </div>
            </dl>
            <div className="mt-4">
              <p className="text-xs font-medium text-slate">Recent errors</p>
              {status.usage.recentErrors.length === 0 ? (
                <p className="mt-1 text-sm text-slate">No errors recorded today.</p>
              ) : (
                <ul className="mt-1 space-y-1 text-sm text-ink">
                  {status.usage.recentErrors.map((entry, index) => (
                    <li key={index}>
                      {CATEGORY_LABELS[entry.api as SpendCategory] ?? entry.api} — {entry.errorKind ?? "error"}
                      {entry.status ? ` (HTTP ${entry.status})` : ""} · {timeAgo(entry.at)}
                    </li>
                  ))}
                </ul>
              )}
            </div>
            <button
              type="button"
              onClick={() => void load()}
              className="mt-4 rounded-full border border-line bg-surface px-3.5 py-1.5 text-xs font-medium text-slate transition-colors hover:border-teal/40 hover:text-ink"
            >
              Refresh
            </button>
          </Card>
        </div>
      ) : null}

      <div className="grid gap-4 sm:grid-cols-2 lg:grid-cols-3">
        {PLAYGROUND_MODULES.map((module) => (
          <Link
            key={module.href}
            href={module.href}
            className="group rounded-3xl border border-line bg-surface p-5 transition-colors hover:border-teal/40"
          >
            <p className="text-xs font-medium uppercase tracking-[0.14em] text-slate/70">{module.model}</p>
            <h3 className="mt-1.5 text-base font-semibold text-ink group-hover:text-teal-ink">{module.title}</h3>
            <p className="mt-1.5 text-sm leading-relaxed text-slate">{module.purpose}</p>
          </Link>
        ))}
      </div>
    </div>
  );
}
