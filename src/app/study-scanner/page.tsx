import Link from "next/link";
import { PlaygroundPageHeader } from "@/components/playground/page-header";
import { PlaygroundNav } from "@/components/playground/playground-nav";
import { StudyScanner } from "@/components/playground/study-scanner";
import { isPlaygroundEnabled } from "@/lib/sarvam/config";

export const metadata = { title: "AI Study Scanner · Kendrit & Abhyas" };

/**
 * /study-scanner — the end-to-end learning pipeline:
 * voice / document → understanding → retrieval → reasoning → translation → speech.
 * Like the playground, it needs no Supabase configuration.
 */
export default function StudyScannerPage() {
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
      <main className="mx-auto max-w-5xl space-y-6 px-4 py-8 sm:px-6">
        {!enabled ? (
          <section className="rounded-3xl border border-line bg-surface p-6">
            <p className="text-xs font-medium uppercase tracking-[0.14em] text-slate/70">Study Scanner disabled</p>
            <h1 className="mt-2 text-2xl font-semibold tracking-tight text-ink">The AI Study Scanner is switched off</h1>
            <p className="mt-3 max-w-2xl text-sm leading-relaxed text-slate">
              This server has <code className="rounded bg-ivory px-1.5 py-0.5 text-[11px]">SARVAM_ENABLE_PLAYGROUND=false</code>, so
              the scanner and every <code className="rounded bg-ivory px-1.5 py-0.5 text-[11px]">/api/sarvam/*</code> route are closed.
              The rest of the app is unaffected.
            </p>
            <p className="mt-3 max-w-2xl text-sm leading-relaxed text-slate">
              Set the variable to <code className="rounded bg-ivory px-1.5 py-0.5 text-[11px]">true</code> or remove it, then restart
              the server.
            </p>
          </section>
        ) : null}
        <PlaygroundPageHeader
          eyebrow="Document AI → Token Factory → EmbeddingGemma 2 → Mayura → Bulbul"
          title="AI Study Scanner"
          description="Upload a short study PDF or photo of a page. Sarvam Vision extracts the text, you check it, Token Factory builds a revision pack (summary, concepts, definitions, notes, FAQs, practice questions, quiz, flashcards), EmbeddingGemma 2 makes the material searchable, Mayura translates it and Bulbul reads it aloud."
        />
        {enabled ? <StudyScanner /> : null}
      </main>
    </div>
  );
}
