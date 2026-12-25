import Link from "next/link";
import { CreateClassForm } from "@/app/(teacher)/teacher/create-class-form";
import { Card, CardHint, CardTitle, SectionHeading } from "@/components/ui/card";
import { Badge, EmptyState } from "@/components/ui/misc";
import { requireTeacher } from "@/lib/auth/session";
import { createSupabaseServerClient } from "@/lib/supabase/server";
import { formatDate } from "@/lib/utils/format";

export const metadata = { title: "Teacher workspace" };

export default async function TeacherHomePage() {
  const session = await requireTeacher();
  const supabase = await createSupabaseServerClient();

  const [{ data: classes }, { data: reports }] = await Promise.all([
    supabase.from("classes").select("id, name, created_at").order("created_at", { ascending: false }),
    supabase.from("ai_reports").select("id").eq("status", "open"),
  ]);

  const classList = (classes ?? []) as Array<{ id: string; name: string; created_at: string }>;
  const openReports = (reports ?? []).length;

  return (
    <div className="mx-auto max-w-4xl space-y-6">
      <header>
        <SectionHeading>Teacher workspace</SectionHeading>
        <p className="mt-1.5 text-base text-slate">
          Classes, assignments and class-level insight — never a public ranking of learners.
        </p>
      </header>

      <Card>
        <CardTitle>Create a class</CardTitle>
        <CardHint className="mt-1">You will get a join code to share with your students.</CardHint>
        <div className="mt-5">
          <CreateClassForm />
        </div>
      </Card>

      <section aria-labelledby="classes-heading">
        <div className="mb-3 flex items-center justify-between gap-3">
          <h2 id="classes-heading" className="text-base font-semibold tracking-tight">
            Your classes
          </h2>
          <Link href="/teacher/review" className="text-sm text-teal-ink underline-offset-4 hover:underline">
            Review queue {openReports > 0 ? `(${openReports} open)` : ""}
          </Link>
        </div>

        {classList.length === 0 ? (
          <EmptyState
            title="No classes yet"
            body="Create one above and share its join code with your students."
          />
        ) : (
          <ul className="grid gap-3 sm:grid-cols-2">
            {classList.map((klass) => (
              <li key={klass.id}>
                <Link
                  href={`/teacher/classes/${klass.id}`}
                  className="block rounded-3xl border border-line bg-surface p-5 transition-colors hover:border-teal/30"
                >
                  <div className="flex items-start justify-between gap-3">
                    <p className="text-base font-medium text-ink">{klass.name}</p>
                    <Badge tone="teal">Open</Badge>
                  </div>
                  <p className="mt-1 text-xs text-slate">
                    Created {formatDate(klass.created_at, session.profile.preferred_language)}
                  </p>
                </Link>
              </li>
            ))}
          </ul>
        )}
      </section>
    </div>
  );
}
