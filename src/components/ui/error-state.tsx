"use client";

import Link from "next/link";
import { useEffect } from "react";

/**
 * Shown by the route error boundaries. Calm copy, a retry button and a way
 * home. Only the error digest is logged — never the message, which can carry
 * details of the failing query.
 */
export function ErrorState({
  error,
  reset,
  homeHref = "/home",
  homeLabel = "Back to home",
}: {
  error: Error & { digest?: string };
  reset: () => void;
  homeHref?: string;
  homeLabel?: string;
}) {
  useEffect(() => {
    console.error(JSON.stringify({ event: "ui.error_boundary", digest: error.digest ?? null }));
  }, [error]);

  return (
    <main className="mx-auto flex min-h-[60vh] w-full max-w-md flex-col items-center justify-center px-5 py-16 text-center">
      <p className="text-sm font-medium uppercase tracking-[0.18em] text-teal-ink">Something went wrong</p>
      <h1 className="mt-3 text-2xl font-semibold tracking-tight text-ink">This page could not be loaded</h1>
      <p className="mt-2 text-sm leading-relaxed text-slate">
        Nothing you saved has been lost. Try again — if it keeps happening, come back in a few minutes.
      </p>
      <div className="mt-6 flex flex-wrap items-center justify-center gap-3">
        <button
          type="button"
          onClick={reset}
          className="rounded-full bg-teal px-5 py-2.5 text-sm font-medium text-white transition-colors hover:bg-teal/90"
        >
          Try again
        </button>
        <Link href={homeHref} className="rounded-full border border-line bg-surface px-5 py-2.5 text-sm font-medium text-ink">
          {homeLabel}
        </Link>
      </div>
      <p className="mt-5 text-sm text-slate">
        Signed in and still stuck?{" "}
        <Link href="/auth/signout" className="font-medium text-teal-ink underline underline-offset-2">
          Sign out and start again
        </Link>
        .
      </p>
    </main>
  );
}
