import Link from "next/link";
import { notFound } from "next/navigation";
import { PracticeRunner, type RunnerQuestion } from "@/components/practice/practice-runner";
import { ResultList, type ResultItem } from "@/components/practice/result-list";
import { Card, SectionHeading } from "@/components/ui/card";
import { DataUnavailable } from "@/components/ui/data-unavailable";
import { Icon } from "@/components/ui/icon";
import { requireSession } from "@/lib/auth/session";
import { translatorFor } from "@/lib/i18n/dictionary";
import { createSupabaseAdminClient } from "@/lib/supabase/admin";
import { createSupabaseServerClient } from "@/lib/supabase/server";

export const metadata = { title: "Practice" };

export default async function AttemptPage({ params }: { params: Promise<{ attemptId: string }> }) {
  const { attemptId } = await params;
  const session = await requireSession();
  const t = translatorFor(session.profile.preferred_language);
  const supabase = await createSupabaseServerClient();

  // RLS: only the owner can read this attempt.
  const { data: attempt } = await supabase
    .from("quiz_attempts")
    .select("id, user_id, topic_id, question_ids, submitted_at, result_summary")
    .eq("id", attemptId)
    .maybeSingle();

  if (!attempt) notFound();

  const questionIds = ((attempt.question_ids ?? []) as string[]).slice(0, 50);
  const submitted = Boolean(attempt.submitted_at);

  const [{ data: questionRows }, { data: responseRows }, { data: topicRow }] = await Promise.all([
    supabase.from("questions").select("id, prompt, options, difficulty").in("id", questionIds),
    supabase
      .from("question_responses")
      .select("id, question_id, answer, is_correct, mistake_category")
      .eq("attempt_id", attemptId),
    attempt.topic_id
      ? supabase.from("topics").select("name").eq("id", attempt.topic_id).maybeSingle()
      : Promise.resolve({ data: null }),
  ]);

  const topicName = ((topicRow as { name?: string } | null)?.name as string | undefined) ?? "Practice";

  const questionById = new Map(
    (questionRows ?? []).map((q) => [
      String(q.id),
      { id: String(q.id), prompt: String(q.prompt), options: (q.options ?? []) as string[], difficulty: Number(q.difficulty ?? 1) },
    ]),
  );

  const ordered = questionIds.map((id) => questionById.get(id)).filter((q): q is RunnerQuestion => Boolean(q));

  let items: ResultItem[] = [];

  if (submitted) {
    let admin;
    try {
      admin = createSupabaseAdminClient();
    } catch {
      return <DataUnavailable what="The result screen" />;
    }

    const { data: keyRows } = await admin
      .from("question_answer_keys")
      .select("question_id, answer_key, explanation")
      .in("question_id", questionIds);

    const keyByQuestion = new Map<string, { correctIndex: number; explanation: string | null }>();
    for (const key of keyRows ?? []) {
      const answerKey = key.answer_key as { correct_index?: unknown } | null;
      keyByQuestion.set(String(key.question_id), {
        correctIndex: typeof answerKey?.correct_index === "number" ? answerKey.correct_index : -1,
        explanation: (key.explanation as string | null) ?? null,
      });
    }

    items = (responseRows ?? [])
      .map((response) => {
        const question = questionById.get(String(response.question_id));
        const key = keyByQuestion.get(String(response.question_id));
        if (!question) return null;
        const answer = response.answer as { index?: unknown } | null;
        return {
          responseId: String(response.id),
          prompt: question.prompt,
          options: question.options,
          selectedIndex: typeof answer?.index === "number" ? answer.index : null,
          correctIndex: key?.correctIndex ?? -1,
          isCorrect: Boolean(response.is_correct),
          explanation: key?.explanation ?? null,
          mistakeCategory: (response.mistake_category as string | null) ?? null,
        } satisfies ResultItem;
      })
      .filter((item): item is ResultItem => item !== null);
  }

  const summary = (attempt.result_summary ?? {}) as { total?: number; correct?: number };

  return (
    <div className="mx-auto max-w-3xl">
      <div className="mb-5">
        <Link href="/practice" className="inline-flex items-center gap-1.5 text-sm text-slate hover:text-ink">
          <Icon name="arrow" width={16} height={16} className="rotate-180" />
          {t("practice_back")}
        </Link>
      </div>

      <header className="mb-6">
        <SectionHeading>{submitted ? t("practice_results") : topicName}</SectionHeading>
        {submitted ? (
          <p className="mt-1.5 text-base text-slate">
            {summary.correct ?? 0} of {summary.total ?? items.length} correct · {topicName}
          </p>
        ) : (
          <p className="mt-1.5 text-base text-slate">Take your time. You can go back to an earlier question.</p>
        )}
      </header>

      {submitted ? (
        <ResultList
          items={items}
          strings={{
            correct: t("practice_correct"),
            incorrect: t("practice_incorrect"),
            explanation: t("practice_explanation"),
            savedCard: t("practice_saved_card"),
            generic: t("error_generic"),
          }}
        />
      ) : ordered.length === 0 ? (
        <Card>
          <p className="text-sm text-slate">{t("practice_no_questions")}</p>
        </Card>
      ) : (
        <PracticeRunner
          attemptId={attemptId}
          questions={ordered}
          strings={{
            question: t("practice_question"),
            of: t("practice_of"),
            submit: t("practice_submit"),
            confidence: t("practice_confidence"),
            next: "Next",
            back: "Back",
            generic: t("error_generic"),
          }}
        />
      )}
    </div>
  );
}
