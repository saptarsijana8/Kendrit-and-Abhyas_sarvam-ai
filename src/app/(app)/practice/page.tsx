import Link from "next/link";
import { startPracticeAction } from "@/app/(app)/practice/actions";
import { Card, CardHint, CardTitle, SectionHeading } from "@/components/ui/card";
import { EmptyState } from "@/components/ui/misc";
import { SubmitButton } from "@/components/ui/submit-button";
import { requireSession } from "@/lib/auth/session";
import { translatorFor } from "@/lib/i18n/dictionary";
import { createSupabaseServerClient } from "@/lib/supabase/server";
import { formatDate } from "@/lib/utils/format";

export const metadata = { title: "Practice" };

const ERROR_COPY: Record<string, string> = {
  invalid: "That request was not valid. Please pick a topic again.",
  not_found: "That assignment could not be found.",
  forbidden: "That assignment is not part of one of your classes.",
  no_questions: "This topic has no practice questions yet.",
  failed: "Could not start the practice. Please try again.",
  rate_limited: "You have started a lot of practice in the last hour. Take a short pause and try again soon.",
};

export default async function PracticePage({
  searchParams,
}: {
  searchParams: Promise<{ topic?: string; error?: string }>;
}) {
  const { topic: selectedTopic, error } = await searchParams;
  const session = await requireSession();
  const t = translatorFor(session.profile.preferred_language);
  const supabase = await createSupabaseServerClient();

  const [{ data: topics }, { data: questions }, { data: assignments }, { data: classes }] = await Promise.all([
    supabase.from("topics").select("id, name, description").order("name"),
    supabase.from("questions").select("id, topic_id").eq("status", "published"),
    supabase
      .from("assignments")
      .select("id, class_id, title, due_at, topic_id")
      .order("created_at", { ascending: false })
      .limit(20),
    supabase.from("classes").select("id, name"),
  ]);

  const countByTopic = new Map<string, number>();
  for (const q of questions ?? []) {
    const key = String(q.topic_id);
    countByTopic.set(key, (countByTopic.get(key) ?? 0) + 1);
  }
  const classNameById = new Map<string, string>((classes ?? []).map((c) => [String(c.id), String(c.name)]));

  const topicList = (topics ?? []) as Array<{ id: string; name: string; description: string | null }>;
  const assignmentList = (assignments ?? []) as Array<{
    id: string;
    class_id: string;
    title: string;
    due_at: string | null;
    topic_id: string | null;
  }>;

  return (
    <div className="mx-auto max-w-4xl space-y-6">
      <header>
        <SectionHeading>{t("practice_title")}</SectionHeading>
        <p className="mt-1.5 text-base text-slate">
          Short topic quizzes. You get the explanation straight after you submit.
        </p>
      </header>

      {error ? (
        <p role="alert" className="rounded-2xl bg-apricot-soft px-4 py-3 text-sm text-[#8a5a3c]">
          {ERROR_COPY[error] ?? ERROR_COPY.failed}
        </p>
      ) : null}

      <section aria-labelledby="topics-heading">
        <h2 id="topics-heading" className="mb-3 text-base font-semibold tracking-tight">
          Topics
        </h2>
        <div className="grid gap-4 sm:grid-cols-2">
          {topicList.map((topic) => {
            const count = countByTopic.get(topic.id) ?? 0;
            const active = selectedTopic === topic.id;
            return (
              <Card key={topic.id} className={active ? "border-teal/40" : undefined}>
                <CardTitle>{topic.name}</CardTitle>
                {topic.description ? <CardHint className="mt-1">{topic.description}</CardHint> : null}
                <div className="mt-4 flex items-center justify-between gap-3">
                  <span className="text-xs text-slate">{count} question{count === 1 ? "" : "s"}</span>
                  {count > 0 ? (
                    <form action={startPracticeAction}>
                      <input type="hidden" name="topicId" value={topic.id} />
                      <SubmitButton size="sm" pendingLabel="Opening…">
                        {t("practice_start")}
                      </SubmitButton>
                    </form>
                  ) : (
                    <span className="text-xs text-slate">{t("practice_no_questions")}</span>
                  )}
                </div>
              </Card>
            );
          })}
        </div>
      </section>

      <section aria-labelledby="assignments-heading">
        <h2 id="assignments-heading" className="mb-3 text-base font-semibold tracking-tight">
          From your classes
        </h2>
        {assignmentList.length === 0 ? (
          <EmptyState
            title="No assignments yet"
            body="When a teacher shares an assignment with your class, it will appear here."
          />
        ) : (
          <ul className="space-y-2">
            {assignmentList.map((assignment) => (
              <li key={assignment.id} className="flex items-center justify-between gap-4 rounded-2xl border border-line bg-surface px-5 py-4">
                <div className="min-w-0">
                  <p className="truncate text-sm font-medium text-ink">{assignment.title}</p>
                  <p className="mt-0.5 text-xs text-slate">
                    {classNameById.get(assignment.class_id) ?? "Class"}
                    {assignment.due_at ? ` · due ${formatDate(assignment.due_at, session.profile.preferred_language)}` : ""}
                  </p>
                </div>
                <form action={startPracticeAction}>
                  <input type="hidden" name="assignmentId" value={assignment.id} />
                  <input type="hidden" name="topicId" value={assignment.topic_id ?? ""} />
                  <SubmitButton size="sm" variant="secondary" pendingLabel="Opening…">
                    Start
                  </SubmitButton>
                </form>
              </li>
            ))}
          </ul>
        )}
      </section>

      <p className="text-sm text-slate">
        <Link href="/recall" className="text-teal-ink underline-offset-4 hover:underline">
          Go to Recall
        </Link>{" "}
        to review the cards you have saved.
      </p>
    </div>
  );
}
