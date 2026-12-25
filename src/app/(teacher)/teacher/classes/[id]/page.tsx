import Link from "next/link";
import { notFound } from "next/navigation";
import {
  deleteAssignmentAction,
  deleteClassAction,
  removeMemberAction,
  rotateJoinCodeAction,
} from "@/app/(teacher)/teacher/actions";
import { AssignmentForm, type AssignableQuestion } from "@/app/(teacher)/teacher/classes/[id]/assignment-form";
import { Card, CardHint, CardTitle, SectionHeading } from "@/components/ui/card";
import { CopyButton } from "@/components/ui/copy-button";
import { Icon } from "@/components/ui/icon";
import { SubmitButton } from "@/components/ui/submit-button";
import { requireTeacher } from "@/lib/auth/session";
import { createSupabaseServerClient } from "@/lib/supabase/server";
import { formatDate } from "@/lib/utils/format";

export const metadata = { title: "Class" };

interface RosterRow {
  student_id: string;
  display_name: string;
  joined_at: string;
}

interface InsightRow {
  topic_id: string;
  topic_name: string;
  learners_asking: number;
  learners_with_mistakes: number;
  learners_practising: number;
}

export default async function ClassDetailPage({ params }: { params: Promise<{ id: string }> }) {
  const { id } = await params;
  const session = await requireTeacher();
  const supabase = await createSupabaseServerClient();

  const { data: klass } = await supabase.from("classes").select("id, name, created_at").eq("id", id).maybeSingle();
  if (!klass) notFound();

  const [joinCodeRes, rosterRes, insightRes, weeklyRes, assignmentsRes, questionsRes, topicsRes] = await Promise.all([
    supabase.rpc("get_class_join_code", { p_class_id: id }),
    supabase.rpc("get_class_roster", { p_class_id: id }),
    supabase.rpc("get_class_topic_insights", { p_class_id: id }),
    supabase.rpc("get_class_weekly_activity", { p_class_id: id }),
    supabase.from("assignments").select("id, title, due_at, question_ids, instructions").eq("class_id", id).order("created_at", { ascending: false }),
    supabase.from("questions").select("id, prompt, topic_id, status").order("created_at", { ascending: false }).limit(200),
    supabase.from("topics").select("id, name").order("name"),
  ]);

  const joinCode = (joinCodeRes.data as string | null) ?? null;
  const roster = (rosterRes.data ?? []) as RosterRow[];
  const insights = (insightRes.data ?? []) as InsightRow[];
  const weekly = (weeklyRes.data ?? []) as Array<{ day: string; active_learners: number }>;
  const assignments = (assignmentsRes.data ?? []) as Array<{
    id: string;
    title: string;
    due_at: string | null;
    question_ids: string[];
    instructions: string | null;
  }>;
  const topicName = new Map((topicsRes.data ?? []).map((topic) => [String(topic.id), String(topic.name)]));

  const assignable: AssignableQuestion[] = (questionsRes.data ?? []).map((question) => ({
    id: String(question.id),
    prompt: String(question.prompt),
    topicName: topicName.get(String(question.topic_id)) ?? "No topic",
    status: String(question.status),
  }));

  return (
    <div className="mx-auto max-w-4xl space-y-6">
      <div>
        <Link href="/teacher" className="inline-flex items-center gap-1.5 text-sm text-slate hover:text-ink">
          <Icon name="arrow" width={16} height={16} className="rotate-180" />
          Your classes
        </Link>
        <SectionHeading className="mt-3">{klass.name}</SectionHeading>
        <p className="mt-1.5 text-sm text-slate">Created {formatDate(klass.created_at, session.profile.preferred_language)}</p>
      </div>

      <div className="grid gap-6 sm:grid-cols-2">
        <Card>
          <CardTitle>Join code</CardTitle>
          <CardHint className="mt-1">Share this 8-character code with your students.</CardHint>
          <div className="mt-4 flex items-center gap-3">
            <code className="rounded-2xl bg-ivory px-4 py-2.5 font-mono text-xl tracking-[0.28em] text-ink">
              {joinCode ?? "————"}
            </code>
            {joinCode ? <CopyButton value={joinCode} /> : null}
          </div>
          <div className="mt-4 flex flex-wrap gap-2">
            <form action={rotateJoinCodeAction}>
              <input type="hidden" name="classId" value={klass.id} />
              <SubmitButton variant="secondary" size="sm">
                New code
              </SubmitButton>
            </form>
            <form action={deleteClassAction}>
              <input type="hidden" name="classId" value={klass.id} />
              <SubmitButton variant="ghost" size="sm">
                Delete class
              </SubmitButton>
            </form>
          </div>
        </Card>

        <Card>
          <CardTitle>This week</CardTitle>
          <CardHint className="mt-1">Days with at least one learning activity, class total.</CardHint>
          {weekly.length === 0 ? (
            <p className="mt-4 text-sm text-slate">No activity recorded in the last seven days.</p>
          ) : (
            <ul className="mt-4 space-y-1.5 text-sm">
              {weekly.map((row) => (
                <li key={row.day} className="flex justify-between gap-3">
                  <span className="text-slate">{formatDate(row.day, session.profile.preferred_language)}</span>
                  <span className="text-ink">
                    {row.active_learners} learner{Number(row.active_learners) === 1 ? "" : "s"} active
                  </span>
                </li>
              ))}
            </ul>
          )}
        </Card>
      </div>

      <Card>
        <CardTitle>Students</CardTitle>
        {roster.length === 0 ? (
          <CardHint className="mt-2">Nobody has joined yet. Share the join code above.</CardHint>
        ) : (
          <ul className="mt-4 divide-y divide-line">
            {roster.map((student) => (
              <li key={student.student_id} className="flex items-center justify-between gap-3 py-2.5">
                <span className="text-sm text-ink">{student.display_name}</span>
                <span className="flex items-center gap-3">
                  <span className="text-xs text-slate">
                    joined {formatDate(student.joined_at, session.profile.preferred_language)}
                  </span>
                  <form action={removeMemberAction}>
                    <input type="hidden" name="classId" value={klass.id} />
                    <input type="hidden" name="studentId" value={student.student_id} />
                    <SubmitButton variant="ghost" size="sm">
                      Remove
                    </SubmitButton>
                  </form>
                </span>
              </li>
            ))}
          </ul>
        )}
      </Card>

      <Card>
        <CardTitle>Class insights</CardTitle>
        <CardHint className="mt-1">
          Counts of learners, never names or scores. Only topics with some activity are listed.
        </CardHint>
        {insights.length === 0 ? (
          <p className="mt-4 text-sm text-slate">No topic activity yet.</p>
        ) : (
          <div className="mt-4 overflow-x-auto">
            <table className="w-full text-left text-sm">
              <thead className="text-xs uppercase tracking-wide text-slate">
                <tr>
                  <th className="pb-2 pr-4 font-medium">Topic</th>
                  <th className="pb-2 pr-4 font-medium">Asked about</th>
                  <th className="pb-2 pr-4 font-medium">Possible mistakes</th>
                  <th className="pb-2 font-medium">Practising</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-line">
                {insights.map((row) => (
                  <tr key={row.topic_id}>
                    <td className="py-2.5 pr-4 text-ink">{row.topic_name}</td>
                    <td className="py-2.5 pr-4 text-slate">{row.learners_asking}</td>
                    <td className="py-2.5 pr-4 text-slate">{row.learners_with_mistakes}</td>
                    <td className="py-2.5 text-slate">{row.learners_practising}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
      </Card>

      <Card>
        <CardTitle>Assignments</CardTitle>
        {assignments.length === 0 ? (
          <p className="mt-2 text-sm text-slate">No assignments yet.</p>
        ) : (
          <ul className="mt-4 space-y-2">
            {assignments.map((assignment) => (
              <li key={assignment.id} className="flex items-center justify-between gap-3 rounded-2xl border border-line px-4 py-3">
                <span className="min-w-0">
                  <span className="block truncate text-sm font-medium text-ink">{assignment.title}</span>
                  <span className="text-xs text-slate">
                    {assignment.question_ids.length} question{assignment.question_ids.length === 1 ? "" : "s"}
                    {assignment.due_at ? ` · due ${formatDate(assignment.due_at, session.profile.preferred_language)}` : ""}
                  </span>
                </span>
                <form action={deleteAssignmentAction}>
                  <input type="hidden" name="assignmentId" value={assignment.id} />
                  <input type="hidden" name="classId" value={klass.id} />
                  <SubmitButton variant="ghost" size="sm">
                    Remove
                  </SubmitButton>
                </form>
              </li>
            ))}
          </ul>
        )}

        <div className="mt-6 border-t border-line pt-6">
          <h3 className="text-sm font-semibold text-ink">New assignment</h3>
          <div className="mt-4">
            <AssignmentForm
              classId={klass.id}
              questions={assignable}
              topics={(topicsRes.data ?? []).map((topic) => ({ id: String(topic.id), name: String(topic.name) }))}
            />
          </div>
        </div>
      </Card>
    </div>
  );
}
