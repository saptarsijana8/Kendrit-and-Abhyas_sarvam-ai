import Link from "next/link";
import { PlaygroundNav } from "@/components/playground/playground-nav";

export const metadata = { title: "Sarvam Playground" };

/**
 * Playground shell. It deliberately sits outside the (app) route group: no
 * session, no Supabase client, so the playground renders with zero database
 * configuration. Student and teacher routes keep their own protection.
 */
export default function PlaygroundLayout({ children }: { children: React.ReactNode }) {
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
      <main className="mx-auto max-w-5xl px-4 py-8 sm:px-6">{children}</main>
    </div>
  );
}
