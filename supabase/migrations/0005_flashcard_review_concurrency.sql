-- Kendrit & Abhyas — 0005 optimistic concurrency for flashcard reviews.
--
-- Apply AFTER 0004_atomic_learning_writes.sql.
--
-- Final-review finding C-3. 0004 made a review atomic and locked the card row,
-- but record_card_review accepted whatever FSRS state the caller had computed.
-- Two tabs (or a double tap) could therefore both read revision N, both
-- calculate from it, and the second call would overwrite the first card's new
-- state with a state computed from the old one — a lost update.
--
-- Fix: a compare-and-swap on the row.
--   * flashcards.fsrs_revision is a counter, bumped on every review.
--   * the caller passes the revision AND the fsrs_state it read.
--   * the function locks the row, compares both, and returns
--       { status: 'conflict', revision, due_at }  without writing anything
--     when either differs.
--   * on success it returns the new revision.
--
-- Also in this migration: submit_quiz_attempt now upserts question_responses so
-- an attempt that the pre-0004 code left partially saved can still be finished.
--
-- Rollback: drop the new record_card_review signature and recreate the 0004 one;
-- the fsrs_revision column can stay (default 0) or be dropped.
-- The migration is additive: one column with a default, no row is rewritten.

-- ============================================================================
-- 1. Revision counter
-- ============================================================================

alter table public.flashcards
  add column if not exists fsrs_revision integer not null default 0;

comment on column public.flashcards.fsrs_revision is
  'Bumped by record_card_review on every review; used for compare-and-swap.';

-- ============================================================================
-- 2. record_card_review — compare-and-swap on (fsrs_revision, fsrs_state)
-- ============================================================================

-- The 0004 signature is replaced, not overloaded.
drop function if exists public.record_card_review(uuid, uuid, smallint, jsonb, timestamptz, jsonb, jsonb);

create or replace function public.record_card_review(
  p_user_id uuid,
  p_card_id uuid,
  p_rating smallint,
  p_expected_revision integer,
  p_expected_state jsonb,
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
  v_next_revision integer;
begin
  if p_user_id is null or p_card_id is null then
    raise exception 'user and card are required' using errcode = '22023';
  end if;

  if p_rating is null or p_rating < 1 or p_rating > 4 then
    raise exception 'rating must be between 1 and 4' using errcode = '22023';
  end if;

  if p_expected_revision is null or p_expected_state is null then
    raise exception 'expected revision and expected state are required' using errcode = '22023';
  end if;

  if p_fsrs_state is null or p_due_at is null then
    raise exception 'scheduler state and due date are required' using errcode = '22023';
  end if;

  -- Lock the card and verify ownership in the same statement. A concurrent
  -- review of the same card waits here; when it proceeds it sees the revision
  -- the first caller committed, which is what makes the compare below reliable.
  select * into v_card
  from public.flashcards
  where id = p_card_id and user_id = p_user_id
  for update;

  if not found then
    return jsonb_build_object('status', 'not_found');
  end if;

  -- Compare-and-swap. Both checks must pass:
  --   * the revision the caller read is still the current revision;
  --   * the state the caller calculated from is still the stored state
  --     (defence in depth if anything ever changes the state without bumping
  --     the revision).
  -- On a mismatch NOTHING is written: no state change, no review log, no event.
  if v_card.fsrs_revision <> p_expected_revision
     or v_card.fsrs_state is distinct from p_expected_state then
    return jsonb_build_object(
      'status', 'conflict',
      'revision', v_card.fsrs_revision,
      'due_at', v_card.due_at
    );
  end if;

  v_next_revision := v_card.fsrs_revision + 1;

  update public.flashcards
     set fsrs_state = p_fsrs_state,
         due_at = p_due_at,
         fsrs_revision = v_next_revision
   where id = p_card_id
     and user_id = p_user_id;

  insert into public.review_logs (card_id, user_id, rating, reviewed_at, scheduler_result)
  values (p_card_id, p_user_id, p_rating, now(), coalesce(p_scheduler_result, '{}'::jsonb))
  returning id into v_log_id;

  insert into public.learning_events (user_id, event_type, source_id, observed_data)
  values (p_user_id, 'flashcard_review', p_card_id, coalesce(p_observed_data, '{}'::jsonb))
  returning id into v_event_id;

  return jsonb_build_object(
    'status', 'ok',
    'review_log_id', v_log_id,
    'event_id', v_event_id,
    'revision', v_next_revision
  );
end;
$$;

revoke all on function public.record_card_review(uuid, uuid, smallint, integer, jsonb, jsonb, timestamptz, jsonb, jsonb)
  from public, anon, authenticated;
grant execute on function public.record_card_review(uuid, uuid, smallint, integer, jsonb, jsonb, timestamptz, jsonb, jsonb)
  to service_role;

-- ============================================================================
-- 3. submit_quiz_attempt — tolerate a partially saved attempt from before 0004
-- ============================================================================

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
  from jsonb_array_elements(p_responses) as i
  -- Compatibility with attempts left partially saved by the pre-0004 code
  -- (responses written, attempt never marked submitted): the learner's new
  -- answers replace those rows in place instead of failing on the unique key.
  on conflict (attempt_id, question_id) do update
    set answer = excluded.answer,
        is_correct = excluded.is_correct,
        confidence = excluded.confidence,
        hints_used = excluded.hints_used,
        mistake_category = excluded.mistake_category;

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
