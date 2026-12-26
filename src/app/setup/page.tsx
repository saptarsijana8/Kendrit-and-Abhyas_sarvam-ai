import Link from "next/link";
import { redirect } from "next/navigation";
import { getSupabasePublicEnv } from "@/lib/env";
import { createSupabaseAdminClient } from "@/lib/supabase/admin";
import { checkDatabaseSchema, type SchemaReport } from "@/lib/supabase/schema-check";

export const metadata = { title: "Setup" };
export const dynamic = "force-dynamic";

const MIGRATION_STEP =
  "Run the SQL files in supabase/migrations in order (0001 to 0008) in the Supabase SQL editor, then supabase/seed.sql.";

/** Checks the database with the service-role client; never throws. */
async function readDatabaseReport(): Promise<SchemaReport> {
  let admin;
  try {
    admin = createSupabaseAdminClient();
  } catch {
    return { ok: false, problems: ["SUPABASE_SERVICE_ROLE_KEY is missing, so the database could not be checked."] };
  }
  try {
    return await checkDatabaseSchema(admin);
  } catch {
    return { ok: false, problems: ["The Supabase database could not be reached from the server."] };
  }
}

function StepList({ steps }: { steps: string[] }) {
  return (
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
  );
}

/**
 * Shown while the Supabase environment variables are missing, and when they
 * are set but the database is missing migrations the app needs.
 */
export default async function SetupPage() {
  const supabaseEnv = getSupabasePublicEnv();

  if (supabaseEnv) {
    const report = await readDatabaseReport();
    if (report.ok) redirect("/");

    return (
      <main className="mx-auto flex min-h-screen w-full max-w-2xl flex-col justify-center px-5 py-16">
        <p className="text-sm font-medium uppercase tracking-[0.18em] text-teal-ink">Database setup needed</p>
        <h1 className="mt-3 text-3xl font-semibold tracking-tight">The database is not set up yet</h1>
        <p className="mt-3 text-base leading-relaxed text-slate">
          Your account is connected, but the Supabase database is missing tables or columns this app reads. Run the
          migration files in the Supabase SQL editor, then reload this page.
        </p>
        <ul className="mt-6 space-y-2">
          {report.problems.map((problem) => (
            <li key={problem} className="rounded-2xl border border-line bg-surface p-4 text-sm leading-relaxed text-ink">
              {problem}
            </li>
          ))}
        </ul>
        <StepList
          steps={[
            "Open your Supabase project → SQL Editor.",
            "Run each file in supabase/migrations in order, 0001 to 0008, one file per run.",
            "Run supabase/seed.sql for demo content.",
            "Reload this page.",
          ]}
        />
        <p className="mt-8 text-sm text-slate">
          The machine-readable version is at{" "}
          <Link href="/api/health" className="font-medium text-teal-ink underline underline-offset-2">
            /api/health
          </Link>
          . See README.md §5.1 for the full guide.
        </p>
      </main>
    );
  }

  const steps = [
    "Copy .env.example to .env.local.",
    "Create a Supabase project and paste NEXT_PUBLIC_SUPABASE_URL, NEXT_PUBLIC_SUPABASE_ANON_KEY and SUPABASE_SERVICE_ROLE_KEY.",
    MIGRATION_STEP,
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
      <StepList steps={steps} />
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
