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
      {!enabled ? (
        <div className="mx-auto max-w-5xl px-4 pt-4 sm:px-6">
          <p role="status" className="rounded-2xl bg-apricot-soft px-4 py-3 text-sm leading-relaxed text-[#8a5a3c]">
            The Sarvam Playground is switched off on this server (<code>SARVAM_ENABLE_PLAYGROUND=false</code>). The pages stay visible,
            but every API call returns <code>403 PLAYGROUND_DISABLED</code>. Set the variable to <code>true</code> or remove it, then
            restart the server.
          </p>
        </div>
      ) : null}
      <main className="mx-auto max-w-5xl px-4 py-8 sm:px-6">{children}</main>
    </div>
  );
}
