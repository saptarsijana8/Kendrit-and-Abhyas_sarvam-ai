/** Shown when the server-side service role key is missing. Never fakes data. */
export function DataUnavailable({ what = "This page" }: { what?: string }) {
  return (
    <div className="rounded-3xl border border-dashed border-line bg-surface p-8">
      <p className="text-base font-medium text-ink">{what} needs the server-side Supabase key.</p>
      <p className="mt-2 max-w-xl text-sm leading-relaxed text-slate">
        Add <code className="rounded bg-ivory px-1.5 py-0.5 text-xs">SUPABASE_SERVICE_ROLE_KEY</code> to your environment
        (see .env.example) and restart the server. Until then, saved learning data cannot be loaded.
      </p>
    </div>
  );
}
