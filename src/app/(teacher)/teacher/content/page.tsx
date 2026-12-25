import { publishMaterialAction, setQuestionStatusAction } from "@/app/(teacher)/teacher/actions";
import { MaterialForm } from "@/app/(teacher)/teacher/content/material-form";
import { QuestionForm } from "@/app/(teacher)/teacher/content/question-form";
import { Card, CardHint, CardTitle, SectionHeading } from "@/components/ui/card";
import { Badge } from "@/components/ui/misc";
import { SubmitButton } from "@/components/ui/submit-button";
import { requireTeacher } from "@/lib/auth/session";
import { createSupabaseServerClient } from "@/lib/supabase/server";

export const metadata = { title: "Content" };

export default async function ContentPage() {
  const session = await requireTeacher();
  const supabase = await createSupabaseServerClient();

  const [{ data: topics }, { data: materials }, { data: questions }] = await Promise.all([
    supabase.from("topics").select("id, name").order("name"),
    supabase
      .from("learning_materials")
      .select("id, title, status, topic_id, created_at")
      .eq("created_by", session.userId)
      .order("created_at", { ascending: false })
      .limit(30),
    supabase
      .from("questions")
      .select("id, prompt, status, topic_id, created_at")
      .eq("created_by", session.userId)
      .order("created_at", { ascending: false })
      .limit(30),
  ]);

  const topicList = (topics ?? []).map((topic) => ({ id: String(topic.id), name: String(topic.name) }));
  const topicName = new Map(topicList.map((topic) => [topic.id, topic.name]));

  return (
    <div className="mx-auto max-w-4xl space-y-6">
      <header>
        <SectionHeading>Content</SectionHeading>
        <p className="mt-1.5 text-base text-slate">
          Your own materials and practice questions. Everything starts as a draft; publish it when you have checked it.
        </p>
      </header>

      <div className="grid gap-6 lg:grid-cols-2">
        <Card>
          <CardTitle>Add a learning material</CardTitle>
          <div className="mt-4">
            <MaterialForm topics={topicList} />
          </div>
        </Card>

        <Card>
          <CardTitle>Add a practice question</CardTitle>
          <div className="mt-4">
            <QuestionForm topics={topicList} />
          </div>
        </Card>
      </div>

      <Card>
        <CardTitle>Your materials</CardTitle>
        {(materials ?? []).length === 0 ? (
          <CardHint className="mt-2">You have not added any materials yet.</CardHint>
        ) : (
          <ul className="mt-4 divide-y divide-line">
            {(materials ?? []).map((material) => (
              <li key={material.id} className="flex flex-wrap items-center justify-between gap-3 py-3">
                <span className="min-w-0">
                  <span className="block truncate text-sm font-medium text-ink">{material.title}</span>
                  <span className="text-xs text-slate">
                    {topicName.get(String(material.topic_id)) ?? "No topic"} · {material.status}
                  </span>
                </span>
                <span className="flex items-center gap-2">
                  <Badge tone={material.status === "published" ? "success" : "neutral"}>{material.status}</Badge>
                  {material.status !== "published" ? (
                    <form action={publishMaterialAction}>
                      <input type="hidden" name="materialId" value={material.id} />
                      <SubmitButton variant="secondary" size="sm">
                        Publish
                      </SubmitButton>
                    </form>
                  ) : null}
                </span>
              </li>
            ))}
          </ul>
        )}
      </Card>

      <Card>
        <CardTitle>Your questions</CardTitle>
        {(questions ?? []).length === 0 ? (
          <CardHint className="mt-2">You have not added any questions yet.</CardHint>
        ) : (
          <ul className="mt-4 divide-y divide-line">
            {(questions ?? []).map((question) => (
              <li key={question.id} className="flex flex-wrap items-center justify-between gap-3 py-3">
                <span className="min-w-0">
                  <span className="block truncate text-sm text-ink">{question.prompt}</span>
                  <span className="text-xs text-slate">
                    {topicName.get(String(question.topic_id)) ?? "No topic"} · {question.status}
                  </span>
                </span>
                <form action={setQuestionStatusAction} className="flex items-center gap-2">
                  <input type="hidden" name="questionId" value={question.id} />
                  <label htmlFor={`q-status-${question.id}`} className="sr-only">
                    Question status
                  </label>
                  <select
                    id={`q-status-${question.id}`}
                    name="status"
                    defaultValue={question.status}
                    className="rounded-xl border border-line bg-surface px-3 py-1.5 text-sm text-ink focus:border-teal focus:outline-none"
                  >
                    <option value="draft">draft</option>
                    <option value="reviewed">reviewed</option>
                    <option value="published">published</option>
                    <option value="archived">archived</option>
                  </select>
                  <SubmitButton variant="secondary" size="sm">
                    Save
                  </SubmitButton>
                </form>
              </li>
            ))}
          </ul>
        )}
      </Card>
    </div>
  );
}
