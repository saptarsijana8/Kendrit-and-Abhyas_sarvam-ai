import Link from "next/link";
import { redirect } from "next/navigation";
import { getSupabasePublicEnv } from "@/lib/env";

export const metadata = { title: "Setup" };
export const dynamic = "force-dynamic";

/** Shown only while the Supabase environment variables are missing. */
export default function SetupPage() {
  if (getSupabasePublicEnv()) redirect("/");

  const steps = [
    "Copy .env.example to .env.local.",
    "Create a Supabase project and paste NEXT_PUBLIC_SUPABASE_URL, NEXT_PUBLIC_SUPABASE_ANON_KEY and SUPABASE_SERVICE_ROLE_KEY.",
    "Run the SQL files in supabase/migrations in order (0001, 0002, 0003) in the Supabase SQL editor, then supabase/seed.sql.",
    "Optionally add SARVAM_API_KEY to turn on the AI tutor.",
    "Restart the dev server.",
  ];

  return (
    <main className="mx-auto flex min-h-screen w-full max-w-2xl flex-col justify-center px-5 py-16">
      <p className="text-sm font-medium uppercase tracking-[0.18em] text-teal-ink">Setup needed</p>
      <h1 className="mt-3 text-3xl font-semibold tracking-tight">Kendrit &amp; Abhyas is not connected yet</h1>
      <p className="mt-3 text-base leading-relaxed text-slate">
        The Supabase environment variables are missing. Until they are set, accounts and saved learning cannot work.
      </p>
      <ol className="mt-8 space-y-3">
        {steps.map((step, index) => (
          <li key={step} className="flex gap-3 rounded-2xl border border-line bg-surface p-4 text-sm leading-relaxed">
            <span className="grid h-6 w-6 shrink-0 place-items-center rounded-full bg-teal-soft text-xs font-semibold text-teal-ink">
              {index + 1}
            </span>
            {step}
          </li>
        ))}
      </ol>
      <p className="mt-8 text-sm text-slate">
        You can try the Sarvam Playground without a database:{" "}
        <Link href="/playground" className="font-medium text-teal-ink underline underline-offset-2">
          open the Playground
        </Link>
        .
      </p>
      <p className="mt-3 text-sm text-slate">See README.md for the full setup and deployment guide.</p>
    </main>
  );
}
