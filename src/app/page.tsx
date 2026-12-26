import Link from "next/link";
import { redirect } from "next/navigation";
import { Icon } from "@/components/ui/icon";
import { getSession, homePathFor, type Session } from "@/lib/auth/session";

export default async function LandingPage() {
  let session: Session | null = null;
  try {
    session = await getSession();
  } catch {
    // Auth or the profile read failed (for example a missing migration): show
    // the landing page instead of the error boundary, so the visitor can still
    // reach /login or /auth/signout.
    session = null;
  }
  if (session?.status === "unconfigured") redirect("/setup");
  if (session?.status === "authenticated") redirect(homePathFor(session.profile.role));

  const features = [
    { icon: "ask" as const, title: "Ask", body: "A tutor that gives you a hint first, then explains once you have tried." },
    { icon: "recall" as const, title: "Recall", body: "A few cards a day, timed to when you are about to forget them." },
    { icon: "practice" as const, title: "Practice", body: "Short topic quizzes with a clear explanation of each answer." },
    { icon: "spark" as const, title: "Your companion", body: "Remembers what you have actually done, and suggests one small next step." },
  ];

  return (
    <div className="min-h-screen bg-ivory">
      <header className="mx-auto flex w-full max-w-6xl items-center justify-between px-5 py-6 sm:px-8">
        <span className="flex items-center gap-2.5 text-ink">
          <span className="grid h-9 w-9 place-items-center rounded-2xl bg-teal text-white" aria-hidden="true">
            <Icon name="spark" width={18} height={18} />
          </span>
          <span className="whitespace-nowrap text-[15px] font-semibold tracking-tight">Kendrit &amp; Abhyas</span>
        </span>
        <nav className="flex items-center gap-2">
          <Link href="/login" className="whitespace-nowrap rounded-full px-3 py-2 text-sm font-medium text-slate hover:text-ink sm:px-4">
            Sign in
          </Link>
          <Link
            href="/signup"
            className="whitespace-nowrap rounded-full bg-teal px-4 py-2 text-sm font-medium text-white transition-colors hover:bg-teal/90"
          >
            Get started
          </Link>
        </nav>
      </header>

      <main className="mx-auto w-full max-w-6xl px-5 pb-20 sm:px-8">
        <section className="grid gap-10 py-12 sm:py-20 lg:grid-cols-[1.1fr_0.9fr] lg:items-center">
          <div>
            <p className="text-sm font-medium uppercase tracking-[0.18em] text-teal-ink">Learn at your pace</p>
            <h1 className="mt-4 text-4xl font-semibold leading-[1.1] tracking-tight text-ink sm:text-5xl">
              Learn at your pace.
              <br />
              Build a habit.
              <br />
              Remember what matters.
            </h1>
            <p className="mt-5 max-w-xl text-base leading-relaxed text-slate">
              A quiet study companion for students — ask a question, revise gently, and practise the thing that actually needs
              practice. No ranks, no pressure, no lost-streak warnings.
            </p>
            <div className="mt-8 flex flex-wrap gap-3">
              <Link
                href="/signup"
                className="inline-flex items-center gap-2 rounded-full bg-ink px-6 py-3 text-sm font-medium text-white transition-colors hover:bg-ink/90"
              >
                Start learning
                <Icon name="arrow" width={16} height={16} />
              </Link>
              <Link
                href="/login"
                className="inline-flex items-center rounded-full border border-line bg-surface px-6 py-3 text-sm font-medium text-ink transition-colors hover:border-teal/40"
              >
                I already have an account
              </Link>
            </div>
          </div>

          <div className="relative">
            <div className="rounded-4xl border border-line bg-surface p-7 shadow-[0_2px_20px_rgba(23,43,58,0.05)]">
              <p className="text-xs font-medium uppercase tracking-[0.16em] text-slate">Your next small step</p>
              <p className="mt-3 text-2xl font-semibold leading-snug tracking-tight">
                Five cards are ready for review
              </p>
              <p className="mt-2 text-sm leading-relaxed text-slate">
                These cards are due today based on your earlier answers.
              </p>
              <div className="mt-6 flex items-center gap-2">
                <span className="rounded-full bg-teal px-4 py-2 text-sm font-medium text-white">Open review</span>
                <span className="rounded-full bg-apricot-soft px-4 py-2 text-sm text-[#8a5a3c]">Hint first</span>
              </div>
            </div>
            <div
              aria-hidden="true"
              className="absolute -bottom-6 -right-4 -z-10 h-40 w-40 rounded-full bg-lavender-soft blur-2xl"
            />
          </div>
        </section>

        <section aria-label="What you can do" className="grid gap-4 sm:grid-cols-2 lg:grid-cols-4">
          {features.map((f) => (
            <div key={f.title} className="rounded-3xl border border-line bg-surface p-6">
              <span className="grid h-10 w-10 place-items-center rounded-2xl bg-teal-soft text-teal-ink" aria-hidden="true">
                <Icon name={f.icon} />
              </span>
              <h2 className="mt-4 text-base font-semibold tracking-tight">{f.title}</h2>
              <p className="mt-1.5 text-sm leading-relaxed text-slate">{f.body}</p>
            </div>
          ))}
        </section>
      </main>

      <footer className="mx-auto w-full max-w-6xl px-5 pb-10 text-xs text-slate sm:px-8">
        Kendrit &amp; Abhyas · English · हिन्दी · বাংলা · தமிழ்
      </footer>
    </div>
  );
}
