-- Kendrit & Abhyas — 0004 atomic learning writes.
--
-- Apply AFTER 0003_storage_policies.sql.
--
-- Two multi-step writes used to run as separate statements from the server
-- action (audit findings C-1 and C-2):
--   * a flashcard review: card state + review log + learning event
--   * a quiz submission: responses + attempt result + event + mastery + mistakes
-- A failure half-way left the data inconsistent (and a quiz attempt could become
-- impossible to finish). Both are now single SECURITY DEFINER functions, so each
-- runs inside one transaction and locks the row it is changing.
--
-- Caller model: these functions are revoked from anon/authenticated and granted
-- to service_role only. The server (which has already authenticated the user and
-- verified ownership) passes p_user_id. Every function re-checks that the row it
-- touches belongs to p_user_id, and takes a row lock so two concurrent calls
-- cannot both act on the same row.

-- ============================================================================
-- 1. Shared rule helpers (one source of truth for the mistake confidence rule)
-- ============================================================================

-- Mirrors src/lib/learning/mistakes.ts: 0.2 + 0.2 * observations, capped at 0.9.
-- A database test asserts the two agree.
create or replace function public.mistake_confidence(p_count integer)
returns numeric
language sql
immutable
set search_path = public
as $$
  select least(0.9, round(0.2 + p_count * 0.2, 2))::numeric(4, 3);
$$;

create or replace function public.mistake_status(p_count integer)
returns text
language sql
immutable
set search_path = public
as $$
  select case when p_count >= 3 then 'confirmed' else 'tentative' end;
$$;

revoke all on function public.mistake_confidence(integer) from public, anon, authenticated;
revoke all on function public.mistake_status(integer) from public, anon, authenticated;

-- ============================================================================
-- 2. record_card_review — one flashcard review, atomically
-- ============================================================================

create or replace function public.record_card_review(
  p_user_id uuid,
  p_card_id uuid,
  p_rating smallint,
  p_fsrs_state jsonb,
  p_due_at timestamptz,
  p_scheduler_result jsonb,
  p_observed_data jsonb
)
returns jsonb
language plpgsql
security definer
set search_path = public
as $$
declare
  v_card public.flashcards;
  v_log_id uuid;
  v_event_id uuid;
begin
  if p_user_id is null or p_card_id is null then
    raise exception 'user and card are required' using errcode = '22023';
  end if;

  if p_rating is null or p_rating < 1 or p_rating > 4 then
    raise exception 'rating must be between 1 and 4' using errcode = '22023';
  end if;

  if p_fsrs_state is null or p_due_at is null then
    raise exception 'scheduler state and due date are required' using errcode = '22023';
  end if;

  -- Lock the card and verify ownership in the same statement. A concurrent
  -- review of the same card waits here, so the second one reads the state the
  -- first one wrote instead of overwriting it from a stale copy.
  select * into v_card
  from public.flashcards
  where id = p_card_id and user_id = p_user_id
  for update;

  if not found then
    return jsonb_build_object('status', 'not_found');
  end if;

  update public.flashcards
     set fsrs_state = p_fsrs_state,
         due_at = p_due_at
   where id = p_card_id
     and user_id = p_user_id;

  insert into public.review_logs (card_id, user_id, rating, reviewed_at, scheduler_result)
  values (p_card_id, p_user_id, p_rating, now(), coalesce(p_scheduler_result, '{}'::jsonb))
  returning id into v_log_id;

  insert into public.learning_events (user_id, event_type, source_id, observed_data)
  values (p_user_id, 'flashcard_review', p_card_id, coalesce(p_observed_data, '{}'::jsonb))
  returning id into v_event_id;

  return jsonb_build_object('status', 'ok', 'review_log_id', v_log_id, 'event_id', v_event_id);
end;
$$;

revoke all on function public.record_card_review(uuid, uuid, smallint, jsonb, timestamptz, jsonb, jsonb)
  from public, anon, authenticated;
grant execute on function public.record_card_review(uuid, uuid, smallint, jsonb, timestamptz, jsonb, jsonb)
  to service_role;

-- ============================================================================
-- 3. submit_quiz_attempt — one graded attempt, atomically
-- ============================================================================
--
-- p_responses: [{ question_id, answer_index, is_correct, confidence,
--                 hints_used, mistake_category }]
-- p_mastery:   [{ topic_id, evidence_count, mastery_band, evidence_summary }]
-- p_mistakes:  [{ topic_id, category, description }]   (one per topic+category)
--
-- The caller has already graded against question_answer_keys. This function
-- does not trust the browser; it trusts the server. What it enforces itself:
--   * the attempt belongs to p_user_id and is not yet submitted (row lock)
--   * every question id is one of the attempt's questions
--   * one response per question (the table's unique constraint backs this up)
--   * totals are counted from the inserted rows, not taken from the caller

create or replace function public.submit_quiz_attempt(
  p_user_id uuid,
  p_attempt_id uuid,
  p_responses jsonb,
  p_mastery jsonb,
  p_mistakes jsonb
)
returns jsonb
language plpgsql
security definer
set search_path = public
as $$
declare
  v_attempt public.quiz_attempts;
  v_item jsonb;
  v_total integer;
  v_correct integer;
  v_event_id uuid;
  v_existing uuid;
  v_evidence uuid[];
  v_count integer;
begin
  if p_user_id is null or p_attempt_id is null then
    raise exception 'user and attempt are required' using errcode = '22023';
  end if;

  if p_responses is null or jsonb_typeof(p_responses) <> 'array' or jsonb_array_length(p_responses) = 0 then
    raise exception 'responses must be a non-empty array' using errcode = '22023';
  end if;

  select * into v_attempt
  from public.quiz_attempts
  where id = p_attempt_id and user_id = p_user_id
  for update;

  if not found then
    return jsonb_build_object('status', 'not_found');
  end if;

  if v_attempt.submitted_at is not null then
    return jsonb_build_object(
      'status', 'already_submitted',
      'total', coalesce((v_attempt.result_summary ->> 'total')::integer, 0),
      'correct', coalesce((v_attempt.result_summary ->> 'correct')::integer, 0)
    );
  end if;

  -- Every response must belong to this attempt.
  for v_item in select * from jsonb_array_elements(p_responses) loop
    if not exists (
      select 1 from unnest(v_attempt.question_ids) as q where q::text = v_item ->> 'question_id'
    ) then
      raise exception 'response references a question outside this attempt' using errcode = '22023';
    end if;
  end loop;

  insert into public.question_responses
    (attempt_id, question_id, user_id, answer, is_correct, confidence, hints_used, mistake_category)
  select
    p_attempt_id,
    (i ->> 'question_id')::uuid,
    p_user_id,
    jsonb_build_object('index', (i ->> 'answer_index')::integer),
    coalesce((i ->> 'is_correct')::boolean, false),
    nullif(i ->> 'confidence', '')::smallint,
    coalesce(nullif(i ->> 'hints_used', '')::smallint, 0),
    nullif(i ->> 'mistake_category', '')
  from jsonb_array_elements(p_responses) as i;

  select count(*), count(*) filter (where is_correct)
    into v_total, v_correct
  from public.question_responses
  where attempt_id = p_attempt_id;

  update public.quiz_attempts
     set submitted_at = now(),
         result_summary = jsonb_build_object('total', v_total, 'correct', v_correct, 'graded_at', now())
   where id = p_attempt_id
     and user_id = p_user_id;

  insert into public.learning_events (user_id, event_type, topic_id, source_id, observed_data)
  values (
    p_user_id,
    'quiz_answer',
    v_attempt.topic_id,
    p_attempt_id,
    jsonb_build_object(
      'attempt_id', p_attempt_id,
      'total', v_total,
      'correct', v_correct,
      'assignment_id', v_attempt.assignment_id
    )
  )
  returning id into v_event_id;

  -- Topic mastery (bands and scores are computed by the server from the rules
  -- in docs/content-and-evaluation.md; this function stores the outcome).
  for v_item in select * from jsonb_array_elements(coalesce(p_mastery, '[]'::jsonb)) loop
    insert into public.topic_mastery
      (user_id, topic_id, evidence_count, mastery_band, evidence_summary, last_practiced_at, updated_at)
    values (
      p_user_id,
      (v_item ->> 'topic_id')::uuid,
      (v_item ->> 'evidence_count')::integer,
      v_item ->> 'mastery_band',
      coalesce(v_item -> 'evidence_summary', '{}'::jsonb),
      now(),
      now()
    )
    on conflict (user_id, topic_id) do update
      set evidence_count = excluded.evidence_count,
          mastery_band = excluded.mastery_band,
          evidence_summary = excluded.evidence_summary,
          last_practiced_at = now(),
          updated_at = now();
  end loop;

  -- Mistake patterns: one item per (topic, category) per attempt.
  for v_item in select * from jsonb_array_elements(coalesce(p_mistakes, '[]'::jsonb)) loop
    v_existing := null;
    v_evidence := null;

    select id, evidence_event_ids
      into v_existing, v_evidence
    from public.mistake_patterns
    where user_id = p_user_id
      and topic_id = (v_item ->> 'topic_id')::uuid
      and category = v_item ->> 'category'
      and status in ('tentative', 'confirmed')
    order by last_seen_at desc
    limit 1;

    if v_existing is not null then
      v_count := coalesce(array_length(v_evidence, 1), 0) + 1;
      update public.mistake_patterns
         set evidence_event_ids = array_append(coalesce(v_evidence, '{}'::uuid[]), v_event_id),
             confidence = public.mistake_confidence(v_count),
             status = public.mistake_status(v_count),
             last_seen_at = now()
       where id = v_existing;
    else
      insert into public.mistake_patterns
        (user_id, topic_id, category, description, evidence_event_ids, confidence, status, first_seen_at, last_seen_at)
      values (
        p_user_id,
        (v_item ->> 'topic_id')::uuid,
        v_item ->> 'category',
        coalesce(v_item ->> 'description', ''),
        array[v_event_id],
        public.mistake_confidence(1),
        public.mistake_status(1),
        now(),
        now()
      );
    end if;
  end loop;

  return jsonb_build_object(
    'status', 'submitted',
    'event_id', v_event_id,
    'total', v_total,
    'correct', v_correct
  );
end;
$$;

revoke all on function public.submit_quiz_attempt(uuid, uuid, jsonb, jsonb, jsonb)
  from public, anon, authenticated;
grant execute on function public.submit_quiz_attempt(uuid, uuid, jsonb, jsonb, jsonb)
  to service_role;

-- ============================================================================
-- 4. Index for the mistake-pattern lookup (audit M-6)
-- ============================================================================

create index if not exists mistake_patterns_lookup_idx
  on public.mistake_patterns (user_id, topic_id, category)
  where status in ('tentative', 'confirmed');
