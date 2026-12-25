-- Kendrit & Abhyas — 0002 security and integrity fixes.
--
-- Apply AFTER 0001_initial_schema.sql. 0001 is preserved unchanged.
-- Every statement here answers a finding in docs/phase-0-assessment.md
-- (references such as S3 / S7 / C1 point at that report).
--
-- Design rule established in this migration:
--   * Reads of learner-owned rows are isolated by RLS (select own).
--   * Writes to authoritative learning evidence are SERVER-CONTROLLED:
--     the client role loses INSERT/UPDATE/DELETE on those tables and the
--     server writes through the service-role client after it has verified
--     the caller. A learner can never write their own score, correctness
--     or mastery.
--   * Privileged reads that must cross the learner boundary (teacher class
--     roster, class insights, join code) go through narrow SECURITY DEFINER
--     functions that re-check auth.uid() and class ownership on every call.

-- ============================================================================
-- 1. Shared helpers
-- ============================================================================

-- 1.1 updated_at trigger (S: updated_at columns never moved)
create or replace function public.set_updated_at()
returns trigger
language plpgsql
set search_path = ''
as $$
begin
  new.updated_at = now();
  return new;
end;
$$;

create trigger profiles_set_updated_at
  before update on public.profiles
  for each row execute function public.set_updated_at();

create trigger conversations_set_updated_at
  before update on public.conversations
  for each row execute function public.set_updated_at();

create trigger question_answer_keys_set_updated_at
  before update on public.question_answer_keys
  for each row execute function public.set_updated_at();

create trigger topic_mastery_set_updated_at
  before update on public.topic_mastery
  for each row execute function public.set_updated_at();

-- 1.2 Role helpers (SECURITY DEFINER avoids recursive profile RLS)
create or replace function public.is_teacher_or_admin()
returns boolean
language sql
stable
security definer
set search_path = public
as $$
  select exists (
    select 1 from public.profiles p
    where p.id = auth.uid() and p.role in ('teacher', 'admin')
  );
$$;

-- 1.3 Class-scoped helpers. These break the classes <-> class_members
--     policy cycle (finding S6): a policy may call a definer function that
--     reads the other table without re-entering RLS.
create or replace function public.is_class_teacher(p_class_id uuid)
returns boolean
language sql
stable
security definer
set search_path = public
as $$
  select exists (
    select 1 from public.classes c
    where c.id = p_class_id and c.teacher_id = auth.uid()
  );
$$;

create or replace function public.is_class_member(p_class_id uuid)
returns boolean
language sql
stable
security definer
set search_path = public
as $$
  select exists (
    select 1 from public.class_members m
    where m.class_id = p_class_id and m.student_id = auth.uid()
  );
$$;

-- True when the caller teaches a class that the given learner belongs to.
create or replace function public.is_teacher_of_student(p_student_id uuid)
returns boolean
language sql
stable
security definer
set search_path = public
as $$
  select exists (
    select 1
    from public.class_members m
    join public.classes c on c.id = m.class_id
    where m.student_id = p_student_id and c.teacher_id = auth.uid()
  );
$$;

-- 1.4 Function privileges (S15): helper functions are for signed-in users only.
revoke all on function public.current_app_role() from public, anon;
grant execute on function public.current_app_role() to authenticated, service_role;

revoke all on function public.is_teacher_or_admin() from public, anon;
grant execute on function public.is_teacher_or_admin() to authenticated, service_role;

revoke all on function public.is_class_teacher(uuid) from public, anon;
grant execute on function public.is_class_teacher(uuid) to authenticated, service_role;

revoke all on function public.is_class_member(uuid) from public, anon;
grant execute on function public.is_class_member(uuid) to authenticated, service_role;

revoke all on function public.is_teacher_of_student(uuid) from public, anon;
grant execute on function public.is_teacher_of_student(uuid) to authenticated, service_role;

-- ============================================================================
-- 2. Profiles: signup trigger, safe defaults, no role escalation (S1, S14)
-- ============================================================================

alter table public.profiles
  add column daily_intention text,
  add column onboarding_completed_at timestamptz;

alter table public.profiles
  add constraint profiles_daily_intention_check
  check (daily_intention is null or daily_intention in ('five_minutes', 'ten_minutes', 'one_concept', 'five_cards'));

alter table public.profiles
  add constraint profiles_preferred_language_check
  check (preferred_language in ('en', 'hi', 'bn', 'ta'));

alter table public.profiles
  add constraint profiles_display_name_length_check
  check (char_length(display_name) between 1 and 80);

-- Every new auth user gets a student profile. The trigger is the ONLY way a
-- profile row is created, so `role` can never be chosen by the signer-up.
create or replace function public.handle_new_user()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
begin
  insert into public.profiles (id, display_name, role, preferred_language)
  values (
    new.id,
    left(coalesce(nullif(btrim(coalesce(new.raw_user_meta_data ->> 'display_name', '')), ''), 'Learner'), 80),
    'student',
    'en'
  )
  on conflict (id) do nothing;
  return new;
end;
$$;

revoke all on function public.handle_new_user() from public, anon, authenticated;

drop trigger if exists on_auth_user_created on auth.users;
create trigger on_auth_user_created
  after insert on auth.users
  for each row execute function public.handle_new_user();

-- A signed-in user may edit only these columns of their own profile.
-- `role`, `id`, `created_at` are not grantable to the client role.
revoke insert, update, delete on public.profiles from anon, authenticated;
grant update (display_name, preferred_language, daily_intention, onboarding_completed_at)
  on public.profiles to authenticated;

-- ============================================================================
-- 3. Content catalogue: hide answer-revealing columns from clients (S5)
-- ============================================================================

-- 3.1 Move the explanation next to the answer key, then drop the public copy.
alter table public.question_answer_keys add column explanation text;

update public.question_answer_keys k
set explanation = q.explanation
from public.questions q
where q.id = k.question_id
  and q.explanation is not null;

alter table public.questions drop column explanation;

-- 3.2 Clients may read only learner-safe columns of a question.
revoke select on public.questions from anon, authenticated;
grant select (id, topic_id, prompt, options, language, difficulty, source_name, license, status, created_by, reviewed_by, created_at)
  on public.questions to authenticated;

-- 3.3 Teachers (and admins) may author their own draft content (S9).
create policy "questions_teacher_insert" on public.questions
for insert to authenticated
with check (created_by = auth.uid() and public.is_teacher_or_admin());

create policy "questions_teacher_update" on public.questions
for update to authenticated
using (created_by = auth.uid() and public.is_teacher_or_admin())
with check (created_by = auth.uid() and public.is_teacher_or_admin());

create policy "questions_teacher_delete" on public.questions
for delete to authenticated
using (created_by = auth.uid() and public.is_teacher_or_admin());

create policy "materials_teacher_insert" on public.learning_materials
for insert to authenticated
with check (created_by = auth.uid() and public.is_teacher_or_admin());

create policy "materials_teacher_update" on public.learning_materials
for update to authenticated
using (created_by = auth.uid() and public.is_teacher_or_admin())
with check (created_by = auth.uid() and public.is_teacher_or_admin());

create policy "materials_teacher_delete" on public.learning_materials
for delete to authenticated
using (created_by = auth.uid() and public.is_teacher_or_admin());

-- ============================================================================
-- 4. Answer keys: service-role only for reading; owner-only authoring (S7)
-- ============================================================================

drop policy if exists "answer_keys_teacher_admin_only" on public.question_answer_keys;

revoke all on public.question_answer_keys from anon, authenticated;
grant select, insert, update, delete on public.question_answer_keys to authenticated;

-- A teacher can see the key of a question they created, and nothing else.
-- Learners have no policy at all here: grading reads this table with the
-- service-role client inside the server action only.
create policy "answer_keys_select_owner" on public.question_answer_keys
for select to authenticated
using (
  exists (
    select 1 from public.questions q
    where q.id = question_id and q.created_by = auth.uid() and public.is_teacher_or_admin()
  )
);

create policy "answer_keys_insert_owner" on public.question_answer_keys
for insert to authenticated
with check (
  exists (
    select 1 from public.questions q
    where q.id = question_id and q.created_by = auth.uid() and public.is_teacher_or_admin()
  )
);

create policy "answer_keys_update_owner" on public.question_answer_keys
for update to authenticated
using (
  exists (
    select 1 from public.questions q
    where q.id = question_id and q.created_by = auth.uid() and public.is_teacher_or_admin()
  )
)
with check (
  exists (
    select 1 from public.questions q
    where q.id = question_id and q.created_by = auth.uid() and public.is_teacher_or_admin()
  )
);

create policy "answer_keys_delete_owner" on public.question_answer_keys
for delete to authenticated
using (
  exists (
    select 1 from public.questions q
    where q.id = question_id and q.created_by = auth.uid() and public.is_teacher_or_admin()
  )
);

-- ============================================================================
-- 5. Conversations and messages (S3)
-- ============================================================================

drop policy if exists "conversations_owner_all" on public.conversations;

create policy "conversations_select_own" on public.conversations
for select to authenticated using (user_id = auth.uid());

create policy "conversations_insert_own" on public.conversations
for insert to authenticated with check (user_id = auth.uid());

create policy "conversations_update_own" on public.conversations
for update to authenticated
using (user_id = auth.uid())
with check (user_id = auth.uid());

create policy "conversations_delete_own" on public.conversations
for delete to authenticated using (user_id = auth.uid());

drop policy if exists "messages_owner_all" on public.messages;

-- Reading your own thread.
create policy "messages_select_own" on public.messages
for select to authenticated
using (
  user_id = auth.uid()
  and exists (
    select 1 from public.conversations c
    where c.id = conversation_id and c.user_id = auth.uid()
  )
);

-- A client may only ever write a 'user' message, into its own conversation.
-- Assistant and system messages are written by the server (service role).
create policy "messages_insert_user_only" on public.messages
for insert to authenticated
with check (
  user_id = auth.uid()
  and role = 'user'
  and exists (
    select 1 from public.conversations c
    where c.id = conversation_id and c.user_id = auth.uid()
  )
);

create policy "messages_delete_own" on public.messages
for delete to authenticated using (user_id = auth.uid());

-- Messages are immutable to the client: no update privilege at all.
revoke update on public.messages from anon, authenticated;

-- ============================================================================
-- 6. Authoritative learning evidence is server-written (S2, S16)
-- ============================================================================

-- 6.1 Learners keep read access to their own rows.
drop policy if exists "events_owner_all" on public.learning_events;
create policy "events_select_own" on public.learning_events
for select to authenticated using (user_id = auth.uid());

drop policy if exists "mastery_owner_all" on public.topic_mastery;
create policy "mastery_select_own" on public.topic_mastery
for select to authenticated using (user_id = auth.uid());

drop policy if exists "mistakes_owner_all" on public.mistake_patterns;
create policy "mistakes_select_own" on public.mistake_patterns
for select to authenticated using (user_id = auth.uid());

drop policy if exists "review_logs_owner_all" on public.review_logs;
create policy "review_logs_select_own" on public.review_logs
for select to authenticated using (user_id = auth.uid());

drop policy if exists "quiz_attempts_owner_all" on public.quiz_attempts;
create policy "quiz_attempts_select_own" on public.quiz_attempts
for select to authenticated using (user_id = auth.uid());

drop policy if exists "responses_owner_all" on public.question_responses;
create policy "responses_select_own" on public.question_responses
for select to authenticated using (user_id = auth.uid());

drop policy if exists "recommendations_owner_all" on public.study_recommendations;
create policy "recommendations_select_own" on public.study_recommendations
for select to authenticated using (user_id = auth.uid());

-- 6.2 No client write privilege on any evidence table.
revoke insert, update, delete on public.learning_events from anon, authenticated;
revoke insert, update, delete on public.topic_mastery from anon, authenticated;
revoke insert, update, delete on public.mistake_patterns from anon, authenticated;
revoke insert, update, delete on public.review_logs from anon, authenticated;
revoke insert, update, delete on public.quiz_attempts from anon, authenticated;
revoke insert, update, delete on public.question_responses from anon, authenticated;
revoke insert, update, delete on public.study_recommendations from anon, authenticated;

-- 6.3 Flashcards: the learner owns the content, the scheduler owns the state.
drop policy if exists "flashcards_owner_all" on public.flashcards;

create policy "flashcards_select_own" on public.flashcards
for select to authenticated using (user_id = auth.uid());

create policy "flashcards_insert_own" on public.flashcards
for insert to authenticated with check (user_id = auth.uid());

create policy "flashcards_update_own" on public.flashcards
for update to authenticated
using (user_id = auth.uid())
with check (user_id = auth.uid());

create policy "flashcards_delete_own" on public.flashcards
for delete to authenticated using (user_id = auth.uid());

-- A client insert cannot set fsrs_state / due_at; an update cannot touch them.
revoke insert on public.flashcards from anon, authenticated;
grant insert (user_id, topic_id, front, back, source_type) on public.flashcards to authenticated;

revoke update on public.flashcards from anon, authenticated;
grant update (front, back, suspended) on public.flashcards to authenticated;

-- ============================================================================
-- 7. Classes and membership (S6, S8, S10, S11)
-- ============================================================================

drop policy if exists "classes_teacher_or_member_read" on public.classes;

create policy "classes_select_teacher_or_member" on public.classes
for select to authenticated
using (teacher_id = auth.uid() or public.is_class_member(id));

create policy "classes_teacher_delete" on public.classes
for delete to authenticated using (teacher_id = auth.uid());

alter table public.classes
  add column join_code_expires_at timestamptz;

alter table public.classes
  add constraint classes_join_code_format_check
  check (join_code ~ '^[A-Z0-9]{8}$');

-- The join code is a secret. Clients cannot select it; a teacher reads their
-- own code through public.get_class_join_code() (section 10).
revoke select on public.classes from anon, authenticated;
grant select (id, name, teacher_id, created_at, archived_at) on public.classes to authenticated;
grant update (name, join_code, join_code_expires_at, archived_at) on public.classes to authenticated;

drop policy if exists "class_members_read_related" on public.class_members;

create policy "class_members_select_own_or_teacher" on public.class_members
for select to authenticated
using (student_id = auth.uid() or public.is_class_teacher(class_id));

create policy "class_members_teacher_delete" on public.class_members
for delete to authenticated using (public.is_class_teacher(class_id));

-- No client INSERT policy on class_members exists on purpose. Joining is a
-- server action that validates the code, the expiry and a rate limit.

-- ============================================================================
-- 8. Assignments (S: ownership via helper, validated question list)
-- ============================================================================

drop policy if exists "assignments_read_class_members" on public.assignments;
drop policy if exists "assignments_teacher_manage" on public.assignments;

create policy "assignments_select_class" on public.assignments
for select to authenticated
using (public.is_class_teacher(class_id) or public.is_class_member(class_id));

create policy "assignments_teacher_insert" on public.assignments
for insert to authenticated
with check (public.is_class_teacher(class_id) and created_by = auth.uid());

create policy "assignments_teacher_update" on public.assignments
for update to authenticated
using (public.is_class_teacher(class_id))
with check (public.is_class_teacher(class_id));

create policy "assignments_teacher_delete" on public.assignments
for delete to authenticated
using (public.is_class_teacher(class_id));

-- question_ids is a uuid[] without a foreign key. Validate it on write so a
-- teacher cannot attach another author's unpublished question.
create or replace function public.validate_assignment_questions()
returns trigger
language plpgsql
security definer
set search_path = public
as $$
begin
  if new.question_ids is not null and array_length(new.question_ids, 1) > 0 then
    if exists (
      select 1
      from unnest(new.question_ids) as qid
      where not exists (
        select 1 from public.questions q
        where q.id = qid
          and (q.status = 'published' or q.created_by = auth.uid())
      )
    ) then
      raise exception 'assignment references unknown or unauthorised questions'
        using errcode = '23514';
    end if;
  end if;
  return new;
end;
$$;

revoke all on function public.validate_assignment_questions() from public, anon, authenticated;

drop trigger if exists assignments_validate_questions on public.assignments;
create trigger assignments_validate_questions
  before insert or update of question_ids on public.assignments
  for each row execute function public.validate_assignment_questions();

-- ============================================================================
-- 9. Data integrity constraints
-- ============================================================================

-- Mistake categories are a fixed vocabulary (PRD section 5, TEST).
alter table public.mistake_patterns
  add constraint mistake_patterns_category_check
  check (category in ('concept_gap', 'calculation_slip', 'misread', 'uncertain_guess', 'other'));

alter table public.question_responses
  add constraint question_responses_mistake_category_check
  check (mistake_category is null or mistake_category in ('concept_gap', 'calculation_slip', 'misread', 'uncertain_guess', 'other'));

-- Idempotency key is always supplied by the server (S12: NULLs are distinct).
alter table public.quiz_attempts
  alter column idempotency_key set not null;

-- A conversation may be tied to a topic (used for context and class insights).
alter table public.conversations
  add column topic_id uuid references public.topics(id) on delete set null;

-- An attempt records exactly which questions it presented, so grading and the
-- result screen read the same list even if a question is edited later.
alter table public.quiz_attempts
  add column question_ids uuid[] not null default '{}';

-- More learning event types for the companion (PRD section 5).
alter type public.learning_event_type add value if not exists 'material_viewed';
alter type public.learning_event_type add value if not exists 'card_created';
alter type public.learning_event_type add value if not exists 'recommendation_completed';
alter type public.learning_event_type add value if not exists 'onboarding_completed';
alter type public.learning_event_type add value if not exists 'quiz_submitted';
alter type public.learning_event_type add value if not exists 'intention_set';

-- ============================================================================
-- 10. Teacher read paths (C4, C5) — narrow SECURITY DEFINER functions
-- ============================================================================

create or replace function public.get_class_join_code(p_class_id uuid)
returns text
language plpgsql
stable
security definer
set search_path = public
as $$
declare
  v_code text;
begin
  if auth.uid() is null then
    raise exception 'not authenticated' using errcode = '42501';
  end if;

  select c.join_code into v_code
  from public.classes c
  where c.id = p_class_id and c.teacher_id = auth.uid();

  if not found then
    raise exception 'class not found or not owned by caller' using errcode = '42501';
  end if;

  return v_code;
end;
$$;

create or replace function public.get_class_roster(p_class_id uuid)
returns table (student_id uuid, display_name text, joined_at timestamptz)
language plpgsql
stable
security definer
set search_path = public
as $$
begin
  if auth.uid() is null or not public.is_class_teacher(p_class_id) then
    raise exception 'class not found or not owned by caller' using errcode = '42501';
  end if;

  return query
    select m.student_id, p.display_name, m.joined_at
    from public.class_members m
    join public.profiles p on p.id = m.student_id
    where m.class_id = p_class_id
    order by m.joined_at asc;
end;
$$;

-- Class-level, aggregate-only insight. No learner-level rows are returned.
create or replace function public.get_class_topic_insights(p_class_id uuid)
returns table (
  topic_id uuid,
  topic_name text,
  learners_asking bigint,
  learners_with_mistakes bigint,
  learners_practising bigint
)
language plpgsql
stable
security definer
set search_path = public
as $$
begin
  if auth.uid() is null or not public.is_class_teacher(p_class_id) then
    raise exception 'class not found or not owned by caller' using errcode = '42501';
  end if;

  return query
    with members as (
      select m.student_id from public.class_members m where m.class_id = p_class_id
    ),
    asking as (
      select e.topic_id, count(distinct e.user_id) as n
      from public.learning_events e
      join members mb on mb.student_id = e.user_id
      where e.event_type = 'tutor_question' and e.topic_id is not null
      group by e.topic_id
    ),
    mistakes as (
      select mp.topic_id, count(distinct mp.user_id) as n
      from public.mistake_patterns mp
      join members mb on mb.student_id = mp.user_id
      where mp.status in ('tentative', 'confirmed') and mp.topic_id is not null
      group by mp.topic_id
    ),
    practising as (
      select e.topic_id, count(distinct e.user_id) as n
      from public.learning_events e
      join members mb on mb.student_id = e.user_id
      where e.topic_id is not null
      group by e.topic_id
    )
    select t.id, t.name,
           coalesce(a.n, 0)::bigint,
           coalesce(mi.n, 0)::bigint,
           coalesce(pr.n, 0)::bigint
    from public.topics t
    left join asking a on a.topic_id = t.id
    left join mistakes mi on mi.topic_id = t.id
    left join practising pr on pr.topic_id = t.id
    where coalesce(a.n, 0) > 0 or coalesce(mi.n, 0) > 0 or coalesce(pr.n, 0) > 0
    order by coalesce(a.n, 0) desc, coalesce(mi.n, 0) desc, t.name asc;
end;
$$;

-- Weekly activity for the class as a whole: one row per day, no learner rows.
create or replace function public.get_class_weekly_activity(p_class_id uuid)
returns table (day date, active_learners bigint)
language plpgsql
stable
security definer
set search_path = public
as $$
begin
  if auth.uid() is null or not public.is_class_teacher(p_class_id) then
    raise exception 'class not found or not owned by caller' using errcode = '42501';
  end if;

  return query
    select (e.created_at at time zone 'UTC')::date as day,
           count(distinct e.user_id)::bigint as active_learners
    from public.learning_events e
    join public.class_members m on m.student_id = e.user_id and m.class_id = p_class_id
    where e.created_at >= now() - interval '7 days'
    group by 1
    order by 1 asc;
end;
$$;

revoke all on function public.get_class_join_code(uuid) from public, anon;
grant execute on function public.get_class_join_code(uuid) to authenticated, service_role;

revoke all on function public.get_class_roster(uuid) from public, anon;
grant execute on function public.get_class_roster(uuid) to authenticated, service_role;

revoke all on function public.get_class_topic_insights(uuid) from public, anon;
grant execute on function public.get_class_topic_insights(uuid) to authenticated, service_role;

revoke all on function public.get_class_weekly_activity(uuid) from public, anon;
grant execute on function public.get_class_weekly_activity(uuid) to authenticated, service_role;

-- ============================================================================
-- 11. AI reports (C1) — flagged tutor answers, without exposing conversations
-- ============================================================================

create table public.ai_reports (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null references public.profiles(id) on delete cascade,
  conversation_id uuid references public.conversations(id) on delete set null,
  message_id uuid references public.messages(id) on delete set null,
  category text not null default 'incorrect'
    check (category in ('incorrect', 'unsafe', 'unclear', 'other')),
  details text,
  -- Snapshot of the flagged answer, taken by the server at report time.
  -- A teacher reads this excerpt; they never get access to the conversation.
  message_excerpt text,
  status text not null default 'open'
    check (status in ('open', 'reviewing', 'resolved', 'dismissed')),
  reviewed_by uuid references public.profiles(id) on delete set null,
  reviewed_at timestamptz,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);

alter table public.ai_reports enable row level security;

create index ai_reports_status_idx on public.ai_reports (status, created_at desc);
create index ai_reports_user_idx on public.ai_reports (user_id, created_at desc);

create trigger ai_reports_set_updated_at
  before update on public.ai_reports
  for each row execute function public.set_updated_at();

create policy "ai_reports_select_own" on public.ai_reports
for select to authenticated using (user_id = auth.uid());

create policy "ai_reports_select_teacher_or_admin" on public.ai_reports
for select to authenticated
using (public.is_teacher_of_student(user_id) or public.current_app_role() = 'admin');

create policy "ai_reports_insert_own" on public.ai_reports
for insert to authenticated
with check (user_id = auth.uid());

create policy "ai_reports_update_teacher_or_admin" on public.ai_reports
for update to authenticated
using (public.is_teacher_of_student(user_id) or public.current_app_role() = 'admin')
with check (public.is_teacher_of_student(user_id) or public.current_app_role() = 'admin');

-- A teacher may only move the review status, never rewrite the report.
revoke update on public.ai_reports from anon, authenticated;
grant update (status, reviewed_by, reviewed_at) on public.ai_reports to authenticated;

-- ============================================================================
-- 12. PostgreSQL-backed rate limiting (decision 7)
-- ============================================================================

create table public.rate_limits (
  bucket text not null,
  window_start timestamptz not null,
  hits integer not null default 0,
  primary key (bucket, window_start)
);

alter table public.rate_limits enable row level security;
revoke all on public.rate_limits from anon, authenticated;

-- Atomic: one INSERT ... ON CONFLICT DO UPDATE per call. Concurrent callers
-- serialize on the row, so the counter cannot be lost under load.
create or replace function public.consume_rate_limit(
  p_bucket text,
  p_limit integer,
  p_window_seconds integer
)
returns boolean
language plpgsql
security definer
set search_path = public
as $$
declare
  v_window timestamptz;
  v_hits integer;
begin
  if p_limit is null or p_limit < 1 or p_window_seconds is null or p_window_seconds < 1 then
    raise exception 'invalid rate limit arguments' using errcode = '22023';
  end if;
  if p_bucket is null or length(p_bucket) = 0 or length(p_bucket) > 200 then
    raise exception 'invalid rate limit bucket' using errcode = '22023';
  end if;

  v_window := to_timestamp(floor(extract(epoch from now()) / p_window_seconds) * p_window_seconds);

  insert into public.rate_limits (bucket, window_start, hits)
  values (p_bucket, v_window, 1)
  on conflict (bucket, window_start)
  do update set hits = public.rate_limits.hits + 1
  returning hits into v_hits;

  return v_hits <= p_limit;
end;
$$;

revoke all on function public.consume_rate_limit(text, integer, integer) from public, anon, authenticated;
grant execute on function public.consume_rate_limit(text, integer, integer) to service_role;

-- ============================================================================
-- 13. Indexes (S: missing indexes)
-- ============================================================================

create index if not exists class_members_student_idx on public.class_members (student_id);
create index if not exists messages_conversation_idx on public.messages (conversation_id, created_at);
create index if not exists question_responses_attempt_idx on public.question_responses (attempt_id);
create index if not exists question_responses_user_idx on public.question_responses (user_id, created_at desc);
create index if not exists assignments_class_idx on public.assignments (class_id);
create index if not exists learning_events_topic_idx on public.learning_events (topic_id);
create index if not exists learning_events_user_type_idx on public.learning_events (user_id, event_type, created_at desc);
create index if not exists flashcards_topic_idx on public.flashcards (topic_id);
create index if not exists review_logs_card_idx on public.review_logs (card_id, reviewed_at desc);
create index if not exists mistake_patterns_user_idx on public.mistake_patterns (user_id, last_seen_at desc);
create index if not exists study_recommendations_user_idx on public.study_recommendations (user_id, status, created_at desc);
create index if not exists questions_topic_status_idx on public.questions (topic_id, status);

-- ============================================================================
-- 14. Remove the anonymous role's blanket table privileges (S13)
-- ============================================================================

revoke all on all tables in schema public from anon;
revoke all on all sequences in schema public from anon;
alter default privileges in schema public revoke all on tables from anon;
