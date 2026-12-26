"use client";

import { useRouter } from "next/navigation";
import { useTransition } from "react";

/**
 * Shown inside a dashboard card when its data could not be loaded (query
 * failed or timed out). The rest of the page stays usable; "Try again"
 * re-renders the server component that owns the data.
 */
export function DashboardDataError({
  title = "This part of your dashboard did not load",
  body = "Your saved work is safe. Try again — if it keeps happening, come back in a few minutes.",
}: {
  title?: string;
  body?: string;
}) {
  const router = useRouter();
  const [pending, startTransition] = useTransition();

  return (
    <div role="alert" className="rounded-4xl border border-line bg-surface p-7">
      <p className="text-base font-medium text-ink">{title}</p>
      <p className="mt-1.5 max-w-md text-sm leading-relaxed text-slate">{body}</p>
      <button
        type="button"
        disabled={pending}
        onClick={() => startTransition(() => router.refresh())}
        className="mt-5 rounded-full bg-teal px-5 py-2.5 text-sm font-medium text-white transition-colors hover:bg-teal/90 disabled:opacity-60"
      >
        {pending ? "Trying again…" : "Try again"}
      </button>
    </div>
  );
}
