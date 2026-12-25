"use client";

import { useEffect, useState } from "react";

export interface SarvamStatusLite {
  configured: boolean;
  playgroundEnabled: boolean;
}

/**
 * Reads /api/sarvam/status once so a lab can start in Demo mode when no key is
 * configured. Returns null while loading (the default stays Real API mode).
 */
export function useSarvamStatus() {
  const [status, setStatus] = useState<SarvamStatusLite | null>(null);
  useEffect(() => {
    let cancelled = false;
    fetch("/api/sarvam/status", { cache: "no-store" })
      .then((response) => (response.ok ? response.json() : null))
      .then((data: SarvamStatusLite | null) => {
        if (!cancelled && data) setStatus({ configured: Boolean(data.configured), playgroundEnabled: Boolean(data.playgroundEnabled) });
      })
      .catch(() => undefined);
    return () => {
      cancelled = true;
    };
  }, []);
  return status;
}

/** The mode toggle used on every playground page. */
export function DemoModeToggle({ demo, onChange }: { demo: boolean; onChange: (next: boolean) => void }) {
  return (
    <label className="inline-flex cursor-pointer items-center gap-2.5 rounded-full border border-line bg-surface px-4 py-2 text-xs font-medium text-slate">
      <input
        type="checkbox"
        checked={demo}
        onChange={(event) => onChange(event.target.checked)}
        className="h-4 w-4 accent-[#3e8278]"
      />
      {demo ? "Demo mode — local sample, no API call" : "Real API mode — calls Sarvam"}
    </label>
  );
}
