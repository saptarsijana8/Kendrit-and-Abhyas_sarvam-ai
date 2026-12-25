-- Kendrit & Abhyas — recovery for quiz attempts left inconsistent by the
-- pre-0004 submission code.
--
-- ⚠  THIS FILE CHANGES DATA. Run it only with the owner's approval, after a
--    backup (Supabase: Project Settings → Database → Backups), and only for
--    rows that scripts/check-quiz-attempt-consistency.sql has reported.
--
-- It is additive and idempotent: it fills in missing values and inserts a
-- missing evidence row. It NEVER deletes a response, an attempt or an event.
-- Nothing here is run automatically by the application.
--
-- What it does NOT do: recompute topic_mastery or mistake_patterns for the
-- affected attempts. Those are derived values; they will be corrected on the
-- learner's next practice submission. Recomputing them from history is a
-- separate decision (docs/content-and-evaluation.md, "UNRESOLVED").

begin;

-- 1. Mark attempts that have responses but were never submitted as submitted,
--    using the responses that are already stored (no new answers are invented).
update public.quiz_attempts a
set submitted_at = coalesce(a.submitted_at, now()),
    result_summary = jsonb_build_object(
      'total', s.total,
      'correct', s.correct,
      'graded_at', now(),
      'recovered', true
    )
from (
  select attempt_id,
         count(*)::int as total,
         count(*) filter (where is_correct)::int as correct
  from public.question_responses
  group by attempt_id
) s
where s.attempt_id = a.id
  and a.submitted_at is null;

-- 2. Add the missing evidence row for submitted attempts that have none.
--    The `not exists` guard makes this idempotent.
insert into public.learning_events (user_id, event_type, topic_id, source_id, observed_data)
select
  a.user_id,
  'quiz_answer',
  a.topic_id,
  a.id,
  jsonb_build_object(
    'attempt_id', a.id,
    'total', coalesce((a.result_summary ->> 'total')::int, 0),
    'correct', coalesce((a.result_summary ->> 'correct')::int, 0),
    'assignment_id', a.assignment_id,
    'recovered', true
  )
from public.quiz_attempts a
where a.submitted_at is not null
  and not exists (
    select 1 from public.learning_events e
    where e.source_id = a.id and e.event_type = 'quiz_answer'
  );

commit;

-- After running, run scripts/check-quiz-attempt-consistency.sql again:
-- all three result sets should be empty.
