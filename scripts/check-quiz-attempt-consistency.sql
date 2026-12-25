-- Kendrit & Abhyas — quiz attempt consistency check.
--
-- READ ONLY. Safe to run at any time, on any environment.
--
-- Background: before migration 0004 the quiz submission was several separate
-- statements. A failure part-way through could leave an attempt with
-- question_responses rows but no submitted_at (or a submitted attempt with no
-- learning event). Migration 0004/0005 made new submissions atomic and made a
-- resubmission finish a partially saved attempt, but any rows written by the
-- old code are still there. These queries find them. Nothing is changed.
--
-- Run all three in the Supabase SQL editor and read the result tables.

-- 1. Responses saved on an attempt that was never marked submitted.
--    A learner re-submitting this attempt now completes it (the RPC upserts).
select
  a.id as attempt_id,
  a.user_id,
  a.topic_id,
  a.started_at,
  count(r.id) as saved_responses,
  coalesce(array_length(a.question_ids, 1), 0) as attempt_questions,
  max(r.created_at) as last_response_at
from public.quiz_attempts a
join public.question_responses r on r.attempt_id = a.id
where a.submitted_at is null
group by a.id, a.user_id, a.topic_id, a.started_at, a.question_ids
order by last_response_at desc;

-- 2. Submitted attempts whose result_summary disagrees with the stored responses
--    (a submission that was interrupted after the responses were written).
select
  a.id as attempt_id,
  a.submitted_at,
  a.result_summary ->> 'total' as summary_total,
  count(r.id) as saved_responses,
  a.result_summary ->> 'correct' as summary_correct,
  count(*) filter (where r.is_correct) as saved_correct
from public.quiz_attempts a
left join public.question_responses r on r.attempt_id = a.id
where a.submitted_at is not null
group by a.id
having a.result_summary ->> 'total' is distinct from count(r.id)::text
    or a.result_summary ->> 'correct' is distinct from (count(*) filter (where r.is_correct))::text;

-- 3. Submitted attempts with no quiz_answer learning event — the evidence row,
--    topic mastery and mistake patterns from that submission may be missing.
select
  a.id as attempt_id,
  a.user_id,
  a.submitted_at
from public.quiz_attempts a
where a.submitted_at is not null
  and not exists (
    select 1
    from public.learning_events e
    where e.source_id = a.id and e.event_type = 'quiz_answer'
  )
order by a.submitted_at desc;
