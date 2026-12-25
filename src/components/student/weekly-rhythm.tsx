import type { WeeklyDay } from "@/lib/learning/learner-context";
import { cn } from "@/lib/utils/cn";

const DAY_INITIALS = ["S", "M", "T", "W", "T", "F", "S"];

/** A quiet 7-dot rhythm. No streak, no warning, no number of "days lost". */
export function WeeklyRhythm({ days, emptyLabel }: { days: WeeklyDay[]; emptyLabel: string }) {
  const active = days.filter((d) => d.count > 0).length;

  return (
    <div>
      <div className="flex items-center gap-2.5" role="img" aria-label={`${active} of 7 days with activity`}>
        {days.map((day) => {
          const date = new Date(day.key + "T00:00:00Z");
          const weekday = DAY_INITIALS[date.getUTCDay()] ?? "·";
          const shown = day.count > 0;
          return (
            <div key={day.key} className="flex flex-col items-center gap-1.5">
              <span
                className={cn(
                  "grid h-9 w-9 place-items-center rounded-full text-xs font-medium transition-colors",
                  shown ? "bg-teal text-white" : "bg-ivory text-slate/70 ring-1 ring-inset ring-line",
                )}
              >
                {shown ? day.count : "·"}
              </span>
              <span className="text-[10px] text-slate/70">{weekday}</span>
            </div>
          );
        })}
      </div>
      {active === 0 ? <p className="mt-3 text-sm text-slate">{emptyLabel}</p> : null}
    </div>
  );
}
