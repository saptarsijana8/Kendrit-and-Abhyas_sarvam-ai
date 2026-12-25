import type { HTMLAttributes, ReactNode } from "react";
import { cn } from "@/lib/utils/cn";

export function Badge({
  tone = "neutral",
  className,
  ...props
}: HTMLAttributes<HTMLSpanElement> & { tone?: "neutral" | "teal" | "lavender" | "apricot" | "success" }) {
  const tones = {
    neutral: "bg-ivory text-slate border-line",
    teal: "bg-teal-soft text-teal-ink border-transparent",
    lavender: "bg-lavender-soft text-lavender border-transparent",
    apricot: "bg-apricot-soft text-[#8a5a3c] border-transparent",
    success: "bg-success text-teal-ink border-transparent",
  } as const;
  return (
    <span
      className={cn("inline-flex items-center rounded-full border px-3 py-1 text-xs font-medium", tones[tone], className)}
      {...props}
    />
  );
}

export function Skeleton({ className }: { className?: string }) {
  return <div className={cn("animate-pulse rounded-2xl bg-line/70", className)} aria-hidden="true" />;
}

export function EmptyState({
  title,
  body,
  action,
  className,
}: {
  title: string;
  body?: string;
  action?: ReactNode;
  className?: string;
}) {
  return (
    <div className={cn("rounded-3xl border border-dashed border-line bg-surface/60 px-6 py-10 text-center", className)}>
      <p className="text-base font-medium text-ink">{title}</p>
      {body ? <p className="mx-auto mt-2 max-w-md text-sm leading-relaxed text-slate">{body}</p> : null}
      {action ? <div className="mt-5 flex justify-center">{action}</div> : null}
    </div>
  );
}

export function Divider({ className }: { className?: string }) {
  return <hr className={cn("border-line", className)} />;
}
