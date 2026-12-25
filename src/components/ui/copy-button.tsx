"use client";

import { useState } from "react";

export function CopyButton({ value, label = "Copy" }: { value: string; label?: string }) {
  const [copied, setCopied] = useState(false);

  async function copy() {
    try {
      await navigator.clipboard.writeText(value);
      setCopied(true);
      window.setTimeout(() => setCopied(false), 2000);
    } catch {
      setCopied(false);
    }
  }

  return (
    <button
      type="button"
      onClick={() => void copy()}
      className="rounded-full border border-line bg-surface px-3.5 py-1.5 text-xs font-medium text-slate transition-colors hover:border-teal/40 hover:text-ink"
    >
      {copied ? "Copied" : label}
    </button>
  );
}
