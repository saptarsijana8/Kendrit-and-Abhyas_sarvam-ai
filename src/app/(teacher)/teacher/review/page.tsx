import { ReportStatusForm } from "@/app/(teacher)/teacher/review/report-status-form";
import { SectionHeading } from "@/components/ui/card";
import { Badge, EmptyState } from "@/components/ui/misc";
import { requireTeacher } from "@/lib/auth/session";
import { createSupabaseServerClient } from "@/lib/supabase/server";
import { formatDate } from "@/lib/utils/format";

export const metadata = { title: "Review queue" };

interface ReportRow {
  id: string;
  category: string;
  details: string | null;
  message_excerpt: string | null;
  status: string;
  created_at: string;
}

export default async function ReviewQueuePage() {
  const session = await requireTeacher();
  const supabase = await createSupabaseServerClient();

  // RLS: a teacher sees reports filed by learners in their own classes.
  const { data } = await supabase
    .from("ai_reports")
    .select("id, category, details, message_excerpt, status, created_at")
    .order("created_at", { ascending: false })
    .limit(50);

  const reports = (data ?? []) as ReportRow[];

  return (
    <div className="mx-auto max-w-4xl space-y-6">
      <header>
        <SectionHeading>Review queue</SectionHeading>
        <p className="mt-1.5 text-base text-slate">
          Answers your students flagged. You see the flagged excerpt only — never their full conversation.
        </p>
      </header>

      {reports.length === 0 ? (
        <EmptyState title="Nothing to review right now" body="When a learner reports a tutor answer, it will appear here." />
      ) : (
        <ul className="space-y-4">
          {reports.map((report) => (
            <li key={report.id} className="rounded-3xl border border-line bg-surface p-5 sm:p-6">
              <div className="flex flex-wrap items-center gap-2">
                <Badge tone={report.status === "open" ? "apricot" : "neutral"}>{report.status}</Badge>
                <Badge tone="lavender">{report.category}</Badge>
                <span className="text-xs text-slate">
                  {formatDate(report.created_at, session.profile.preferred_language)}
                </span>
              </div>

              {report.message_excerpt ? (
                <blockquote className="mt-4 rounded-2xl bg-ivory px-4 py-3 text-sm leading-relaxed text-ink">
                  {report.message_excerpt}
                </blockquote>
              ) : null}

              {report.details ? <p className="mt-3 text-sm text-slate">Learner note: {report.details}</p> : null}

              <div className="mt-4">
                <ReportStatusForm reportId={report.id} status={report.status} />
              </div>
            </li>
          ))}
        </ul>
      )}
    </div>
  );
}
