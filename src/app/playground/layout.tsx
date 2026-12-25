import Link from "next/link";
import { PlaygroundNav } from "@/components/playground/playground-nav";
import { isPlaygroundEnabled } from "@/lib/sarvam/config";

export const metadata = { title: "Sarvam Playground" };

/**
 * Playground shell. It deliberately sits outside the (app) route group: no
 * session, no Supabase client, so the playground renders with zero database
 * configuration. Student and teacher routes keep their own protection.
 */
export default function PlaygroundLayout({ children }: { children: React.ReactNode }) {
  const enabled = isPlaygroundEnabled();
  return (
    <div className="min-h-dvh bg-ivory">
      <header className="border-b border-line bg-surface/80 backdrop-blur">
        <div className="mx-auto max-w-5xl px-4 py-4 sm:px-6">
          <div className="flex flex-wrap items-center justify-between gap-3">
            <Link href="/playground" className="text-sm font-semibold tracking-tight text-ink">
              Kendrit &amp; Abhyas <span className="font-normal text-slate">· Sarvam Playground</span>
            </Link>
            <Link href="/" className="text-xs text-slate transition-colors hover:text-ink">
              Back to the app
            </Link>
          </div>
          <div className="mt-3">
            <PlaygroundNav />
          </div>
        </div>
      </header>
      <main className="mx-auto max-w-5xl px-4 py-8 sm:px-6">
        {enabled ? (
          children
        ) : (
          <section className="rounded-3xl border border-line bg-surface p-6">
            <p className="text-xs font-medium uppercase tracking-[0.14em] text-slate/70">Playground disabled</p>
            <h1 className="mt-2 text-2xl font-semibold tracking-tight text-ink">The Sarvam Playground is switched off</h1>
            <p className="mt-3 max-w-2xl text-sm leading-relaxed text-slate">
              This server has <code className="rounded bg-ivory px-1.5 py-0.5 text-[11px]">SARVAM_ENABLE_PLAYGROUND=false</code>, so the
              playground pages and every <code className="rounded bg-ivory px-1.5 py-0.5 text-[11px]">/api/sarvam/*</code> route are
              closed (each route answers <code className="rounded bg-ivory px-1.5 py-0.5 text-[11px]">403 PLAYGROUND_DISABLED</code>).
              The rest of the app is unaffected.
            </p>
            <p className="mt-3 max-w-2xl text-sm leading-relaxed text-slate">
              To turn it back on, set the variable to <code className="rounded bg-ivory px-1.5 py-0.5 text-[11px]">true</code> or
              remove it, then restart the server. The speech routes used by the ASK tutor stay available either way.
            </p>
            <p className="mt-5 text-sm">
              <Link href="/" className="font-medium text-teal-ink underline underline-offset-2">
                Back to the app
              </Link>
            </p>
          </section>
        )}
      </main>
    </div>
  );
}
