"use client";

import type { ReactNode } from "react";
import { CopyButton } from "@/components/ui/copy-button";
import { cn } from "@/lib/utils/cn";
import { friendlyError, type CallResult } from "@/components/playground/use-playground-call";

export function ModeBadge({ mode }: { mode: "real" | "demo" | null | undefined }) {
  if (!mode) return null;
  const isReal = mode === "real";
  return (
    <span
      className={cn(
        "inline-flex items-center gap-1.5 rounded-full px-3 py-1 text-[11px] font-semibold uppercase tracking-[0.12em]",
        isReal ? "bg-teal-soft text-teal-ink" : "bg-apricot-soft text-[#8a5a3c]",
      )}
    >
      <span className={cn("h-1.5 w-1.5 rounded-full", isReal ? "bg-teal" : "bg-[#c58a5a]")} aria-hidden />
      {isReal ? "Real API" : "Demo mode"}
    </span>
  );
}

export interface ResponseMetaFields {
  latencyMs?: number | null;
  estimatedCostInr?: number | null;
  notice?: string;
}

/** Latency / estimated cost / usage strip above the raw response. */
export function ResponseMeta({ data }: { data: ResponseMetaFields | null }) {
  if (!data) return null;
  const items: string[] = [];
  if (typeof data.latencyMs === "number") items.push(`Processing time: ${data.latencyMs} ms`);
  if (typeof data.estimatedCostInr === "number") items.push(`Estimated cost: ₹${data.estimatedCostInr.toFixed(4)}`);
  if (items.length === 0 && !data.notice) return null;
  return (
    <div className="space-y-1 text-xs text-slate">
      {items.length > 0 ? <p>{items.join(" · ")}</p> : null}
      {data.notice ? <p className="text-[#8a5a3c]">{data.notice}</p> : null}
    </div>
  );
}

export function ErrorNotice({ error, onConfirm }: { error: { code: string; message: string } | undefined; onConfirm?: () => void }) {
  if (!error) return null;
  return (
    <div role="alert" className="rounded-2xl bg-apricot-soft px-4 py-3 text-sm text-[#8a5a3c]">
      <p className="font-medium">Request not completed</p>
      <p className="mt-0.5">{friendlyError(error)}</p>
      {error.code === "CONFIRMATION_REQUIRED" && onConfirm ? (
        <button
          type="button"
          onClick={onConfirm}
          className="mt-2 rounded-full bg-[#8a5a3c] px-3.5 py-1.5 text-xs font-medium text-white transition-opacity hover:opacity-90"
        >
          Confirm and send this request
        </button>
      ) : null}
    </div>
  );
}

export function RawResponse({ data }: { data: unknown }) {
  if (data === null || data === undefined) return null;
  const text = JSON.stringify(data, null, 2);
  const preview = text.length > 6000 ? `${text.slice(0, 6000)}\n… (${text.length - 6000} more characters)` : text;
  return (
    <details className="rounded-2xl border border-line bg-ivory/60 px-4 py-3">
      <summary className="flex cursor-pointer items-center justify-between gap-3 text-xs font-medium text-slate">
        <span>Raw response (JSON)</span>
        <CopyButton value={text} label="Copy JSON" />
      </summary>
      <pre className="mt-3 max-h-80 overflow-auto whitespace-pre-wrap break-words text-xs leading-relaxed text-ink">{preview}</pre>
    </details>
  );
}

export function ResultCard({
  result,
  children,
  showRaw = true,
}: {
  result: CallResult<unknown> | null;
  children?: ReactNode;
  showRaw?: boolean;
}) {
  if (!result) return null;
  if (!result.ok) {
    return <ErrorNotice error={result.error} />;
  }
  const data = (result.data ?? {}) as ResponseMetaFields;
  return (
    <div className="space-y-3">
      <div className="flex flex-wrap items-center gap-3">
        <ModeBadge mode={result.mode} />
        <ResponseMeta data={data} />
      </div>
      {children}
      {showRaw ? <RawResponse data={result.data} /> : null}
    </div>
  );
}

export function SectionLabel({ children }: { children: ReactNode }) {
  return <p className="text-xs font-medium uppercase tracking-[0.14em] text-slate/70">{children}</p>;
}
