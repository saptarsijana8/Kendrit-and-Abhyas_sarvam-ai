import Link from "next/link";
import { Icon } from "@/components/ui/icon";
import type { Recommendation } from "@/lib/learning/recommendations";

/** The single clear next action. One card, one button, one honest reason. */
export function NextStepCard({ recommendation, title }: { recommendation: Recommendation; title: string }) {
  return (
    <section className="relative overflow-hidden rounded-4xl bg-ink p-7 text-white sm:p-8">
      <div
        aria-hidden="true"
        className="pointer-events-none absolute -right-16 -top-20 h-56 w-56 rounded-full bg-teal/30 blur-2xl"
      />
      <p className="text-xs font-medium uppercase tracking-[0.16em] text-white/60">{title}</p>
      <h2 className="mt-3 text-2xl font-semibold leading-snug tracking-tight sm:text-[28px]">
        {recommendation.title}
      </h2>
      <p className="mt-2.5 max-w-md text-sm leading-relaxed text-white/70">{recommendation.reason}</p>
      <Link
        href={recommendation.href}
        className="mt-6 inline-flex items-center gap-2 rounded-full bg-white px-5 py-2.5 text-sm font-medium text-ink transition-colors hover:bg-apricot"
      >
        {recommendation.actionType === "review_cards"
          ? "Open review"
          : recommendation.actionType === "ask_tutor"
            ? "Ask a question"
            : "Open practice"}
        <Icon name="arrow" width={16} height={16} />
      </Link>
    </section>
  );
}
