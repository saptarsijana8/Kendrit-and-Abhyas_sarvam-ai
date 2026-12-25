"use client";

import { useCallback, useEffect, useRef, useState } from "react";
import { recordFocusSession } from "@/app/(app)/home/actions";
import { Button } from "@/components/ui/button";

const PRESETS = [5, 10, 15, 25];

function formatClock(totalSeconds: number): string {
  const minutes = Math.floor(totalSeconds / 60);
  const seconds = totalSeconds % 60;
  return `${minutes}:${seconds.toString().padStart(2, "0")}`;
}

/** A plain timer with pause and finish. No interruption, no guilt copy. */
export function FocusTimer({
  labels,
}: {
  labels: { start: string; pause: string; finish: string; done: string; title: string };
}) {
  const [minutes, setMinutes] = useState(10);
  const [remaining, setRemaining] = useState(10 * 60);
  const [running, setRunning] = useState(false);
  const [finished, setFinished] = useState(false);
  const [saving, setSaving] = useState(false);
  const startedAt = useRef<number | null>(null);
  const elapsedBeforePause = useRef(0);

  const finish = useCallback(
    async (ranSeconds: number) => {
      setRunning(false);
      setFinished(true);
      const whole = Math.floor(ranSeconds / 60);
      if (whole >= 1) {
        setSaving(true);
        try {
          await recordFocusSession({ minutes: Math.min(whole, 180) });
        } finally {
          setSaving(false);
        }
      }
    },
    [],
  );

  useEffect(() => {
    if (!running) return;
    const id = window.setInterval(() => {
      setRemaining((prev) => {
        if (prev <= 1) {
          window.clearInterval(id);
          const total = elapsedBeforePause.current + (Date.now() - (startedAt.current ?? Date.now())) / 1000;
          void finish(total);
          return 0;
        }
        return prev - 1;
      });
    }, 1000);
    return () => window.clearInterval(id);
  }, [running, finish]);

  function start() {
    setFinished(false);
    startedAt.current = Date.now();
    setRunning(true);
  }

  function pause() {
    if (startedAt.current) {
      elapsedBeforePause.current += (Date.now() - startedAt.current) / 1000;
    }
    setRunning(false);
  }

  function reset(nextMinutes?: number) {
    const value = nextMinutes ?? minutes;
    setMinutes(value);
    setRemaining(value * 60);
    setRunning(false);
    setFinished(false);
    startedAt.current = null;
    elapsedBeforePause.current = 0;
  }

  function finishNow() {
    if (startedAt.current) {
      elapsedBeforePause.current += (Date.now() - startedAt.current) / 1000;
    }
    void finish(elapsedBeforePause.current);
  }

  return (
    <div className="space-y-4">
      <div className="flex flex-wrap gap-2" role="group" aria-label="Session length">
        {PRESETS.map((preset) => (
          <button
            key={preset}
            type="button"
            onClick={() => reset(preset)}
            disabled={running}
            aria-pressed={minutes === preset}
            className={
              "rounded-full border px-3.5 py-1.5 text-xs font-medium transition-colors disabled:opacity-50 " +
              (minutes === preset ? "border-teal bg-teal-soft text-teal-ink" : "border-line bg-surface text-slate hover:border-teal/40")
            }
          >
            {preset} min
          </button>
        ))}
      </div>

      <p className="font-mono text-4xl font-medium tracking-tight tabular-nums text-ink" aria-live="off">
        {formatClock(remaining)}
      </p>

      <div className="flex flex-wrap items-center gap-2">
        {running ? (
          <Button variant="secondary" size="sm" onClick={pause}>
            {labels.pause}
          </Button>
        ) : (
          <Button size="sm" onClick={start} disabled={remaining === 0}>
            {labels.start}
          </Button>
        )}
        {(running || remaining < minutes * 60) && !finished ? (
          <Button variant="ghost" size="sm" onClick={finishNow}>
            {labels.finish}
          </Button>
        ) : null}
      </div>

      {finished ? (
        <p role="status" className="text-sm text-teal-ink">
          {labels.done}
          {saving ? " …" : ""}
        </p>
      ) : null}
    </div>
  );
}
