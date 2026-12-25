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
          <p role="status" className="rounded-2xl bg-apricot-soft px-4 py-3 text-sm leading-relaxed text-[#8a5a3c]">
            The Sarvam Playground is switched off on this server (<code>SARVAM_ENABLE_PLAYGROUND=false</code>). Every API call from
            this page returns <code>403 PLAYGROUND_DISABLED</code> until the variable is set to <code>true</code> or removed and the
            server restarted.
          </p>
        ) : null}
        <PlaygroundPageHeader
          eyebrow="Document AI → Token Factory → EmbeddingGemma 2 → Mayura → Bulbul"
          title="AI Study Scanner"
          description="Upload a short study PDF or photo of a page. Sarvam Vision extracts the text, you check it, Token Factory builds a revision pack (summary, concepts, definitions, notes, FAQs, practice questions, quiz, flashcards), EmbeddingGemma 2 makes the material searchable, Mayura translates it and Bulbul reads it aloud."
        />
        <StudyScanner />
      </main>
    </div>
  );
}
