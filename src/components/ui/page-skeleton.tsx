/** A quiet placeholder shown while a server page loads (loading.tsx files). */
export function PageSkeleton({ blocks = 3 }: { blocks?: number }) {
  return (
    <div className="mx-auto max-w-4xl space-y-6" aria-busy="true" aria-live="polite">
      <span className="sr-only">Loading…</span>
      <div className="space-y-3">
        <div className="h-8 w-56 animate-pulse rounded-full bg-line/70" />
        <div className="h-4 w-80 max-w-full animate-pulse rounded-full bg-line/50" />
      </div>
      <div className="h-44 animate-pulse rounded-4xl bg-line/60" />
      <div className="grid gap-6 sm:grid-cols-2">
        {Array.from({ length: blocks }).map((_, index) => (
          <div key={index} className="h-32 animate-pulse rounded-3xl bg-line/50" />
        ))}
      </div>
    </div>
  );
}

/** Placeholder for one dashboard card whose data is still loading. */
export function CardSkeleton({ tall = false }: { tall?: boolean }) {
  return (
    <div aria-busy="true" aria-live="polite" className="rounded-4xl border border-line bg-surface p-7">
      <span className="sr-only">Loading…</span>
      <div className="h-4 w-24 animate-pulse rounded-full bg-line/60" />
      <div className="mt-4 h-6 w-2/3 animate-pulse rounded-full bg-line/60" />
      {tall ? <div className="mt-4 h-10 w-40 animate-pulse rounded-full bg-line/50" /> : null}
    </div>
  );
}
