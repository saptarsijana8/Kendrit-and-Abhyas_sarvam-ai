-- Kendrit & Abhyas starter schema.
-- Review and test all RLS policies before production.
-- Apply in a fresh Supabase project after checking compatibility.

create extension if not exists pgcrypto;

create type public.app_role as enum ('student', 'teacher', 'admin');
create type public.learning_event_type as enum (
  'tutor_question', 'tutor_feedback', 'quiz_answer',
  'flashcard_review', 'topic_completed', 'focus_session'
);

create table public.profiles (
  id uuid primary key references auth.users(id) on delete cascade,
  display_name text not null default 'Learner',
  role public.app_role not null default 'student',
  preferred_language text not null default 'en',
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);

create table public.subjects (
  id uuid primary key default gen_random_uuid(),
  name text not null,
  slug text not null unique,
  description text,
  created_at timestamptz not null default now()
);

create table public.topics (
  id uuid primary key default gen_random_uuid(),
  subject_id uuid not null references public.subjects(id) on delete cascade,
  parent_topic_id uuid references public.topics(id) on delete set null,
  name text not null,
  slug text not null,
  description text,
  created_at timestamptz not null default now(),
  unique(subject_id, slug)
);

create table public.topic_dependencies (
  topic_id uuid not null references public.topics(id) on delete cascade,
  prerequisite_topic_id uuid not null references public.topics(id) on delete cascade,
  primary key(topic_id, prerequisite_topic_id),
  check (topic_id <> prerequisite_topic_id)
);

create table public.learning_materials (
  id uuid primary key default gen_random_uuid(),
  topic_id uuid references public.topics(id) on delete set null,
  title text not null,
  body text not null,
  language text not null default 'en',
  source_name text,
  source_url text,
  license text,
  status text not null default 'draft' check (status in ('draft','reviewed','published','archived')),
  created_by uuid references public.profiles(id) on delete set null,
  reviewed_by uuid references public.profiles(id) on delete set null,
  created_at timestamptz not null default now(),
  published_at timestamptz
);

create table public.questions (
  id uuid primary key default gen_random_uuid(),
  topic_id uuid references public.topics(id) on delete set null,
  prompt text not null,
  options jsonb not null default '[]'::jsonb,
  explanation text,
  language text not null default 'en',
  difficulty smallint not null default 1 check (difficulty between 1 and 5),
  source_name text,
  license text,
  status text not null default 'draft' check (status in ('draft','reviewed','published','archived')),
  created_by uuid references public.profiles(id) on delete set null,
  reviewed_by uuid references public.profiles(id) on delete set null,
  created_at timestamptz not null default now()
);

-- Keep answer keys in a separate table so learner-facing question reads
-- cannot accidentally expose correct answers before grading.
create table public.question_answer_keys (
  question_id uuid primary key references public.questions(id) on delete cascade,
  answer_key jsonb not null,
  solution text,
  updated_at timestamptz not null default now()
);

create table public.conversations (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null references public.profiles(id) on delete cascade,
  title text,
  language text not null default 'en',
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);

create table public.messages (
  id uuid primary key default gen_random_uuid(),
  conversation_id uuid not null references public.conversations(id) on delete cascade,
  user_id uuid not null references public.profiles(id) on delete cascade,
  role text not null check (role in ('user','assistant','system')),
  content text not null,
  metadata jsonb not null default '{}'::jsonb,
  created_at timestamptz not null default now()
);

create table public.learning_events (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null references public.profiles(id) on delete cascade,
  event_type public.learning_event_type not null,
  topic_id uuid references public.topics(id) on delete set null,
  source_id uuid,
  observed_data jsonb not null default '{}'::jsonb,
  created_at timestamptz not null default now()
);

create index learning_events_user_created_idx
  on public.learning_events(user_id, created_at desc);

create table public.topic_mastery (
  user_id uuid not null references public.profiles(id) on delete cascade,
  topic_id uuid not null references public.topics(id) on delete cascade,
  evidence_count integer not null default 0,
  mastery_band text not null default 'getting_started'
    check (mastery_band in ('getting_started','building','comfortable','strong')),
  last_practiced_at timestamptz,
  updated_at timestamptz not null default now(),
  evidence_summary jsonb not null default '{}'::jsonb,
  primary key(user_id, topic_id)
);

create table public.mistake_patterns (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null references public.profiles(id) on delete cascade,
  topic_id uuid references public.topics(id) on delete set null,
  category text not null,
  description text not null,
  evidence_event_ids uuid[] not null default '{}',
  confidence numeric(4,3) check (confidence between 0 and 1),
  status text not null default 'tentative' check (status in ('tentative','confirmed','resolved','dismissed')),
  first_seen_at timestamptz not null default now(),
  last_seen_at timestamptz not null default now()
);

create table public.flashcards (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null references public.profiles(id) on delete cascade,
  topic_id uuid references public.topics(id) on delete set null,
  front text not null,
  back text not null,
  source_type text not null default 'personal' check (source_type in ('personal','mistake','teacher','material')),
  fsrs_state jsonb not null default '{}'::jsonb,
  due_at timestamptz,
  suspended boolean not null default false,
  created_at timestamptz not null default now()
);

create index flashcards_due_idx on public.flashcards(user_id, due_at)
  where suspended = false;

create table public.review_logs (
  id uuid primary key default gen_random_uuid(),
  card_id uuid not null references public.flashcards(id) on delete cascade,
  user_id uuid not null references public.profiles(id) on delete cascade,
  rating smallint not null check (rating between 1 and 4),
  reviewed_at timestamptz not null default now(),
  scheduler_result jsonb not null default '{}'::jsonb
);

create table public.classes (
  id uuid primary key default gen_random_uuid(),
  name text not null,
  join_code text not null unique,
  teacher_id uuid not null references public.profiles(id) on delete restrict,
  created_at timestamptz not null default now(),
  archived_at timestamptz
);

create table public.class_members (
  class_id uuid not null references public.classes(id) on delete cascade,
  student_id uuid not null references public.profiles(id) on delete cascade,
  joined_at timestamptz not null default now(),
  primary key(class_id, student_id)
);

create table public.assignments (
  id uuid primary key default gen_random_uuid(),
  class_id uuid not null references public.classes(id) on delete cascade,
  title text not null,
  instructions text,
  topic_id uuid references public.topics(id) on delete set null,
  question_ids uuid[] not null default '{}',
  due_at timestamptz,
  created_by uuid not null references public.profiles(id) on delete restrict,
  created_at timestamptz not null default now()
);

create table public.quiz_attempts (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null references public.profiles(id) on delete cascade,
  assignment_id uuid references public.assignments(id) on delete set null,
  topic_id uuid references public.topics(id) on delete set null,
  started_at timestamptz not null default now(),
  submitted_at timestamptz,
  result_summary jsonb not null default '{}'::jsonb,
  idempotency_key text,
  unique(user_id, idempotency_key)
);

create table public.question_responses (
  id uuid primary key default gen_random_uuid(),
  attempt_id uuid not null references public.quiz_attempts(id) on delete cascade,
  question_id uuid not null references public.questions(id) on delete restrict,
  user_id uuid not null references public.profiles(id) on delete cascade,
  answer jsonb,
  is_correct boolean,
  confidence smallint check (confidence between 1 and 5),
  hints_used smallint not null default 0,
  duration_seconds integer,
  mistake_category text,
  created_at timestamptz not null default now(),
  unique(attempt_id, question_id)
);

create table public.study_recommendations (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null references public.profiles(id) on delete cascade,
  topic_id uuid references public.topics(id) on delete set null,
  action_type text not null,
  title text not null,
  reason text,
  evidence_event_ids uuid[] not null default '{}',
  status text not null default 'pending' check (status in ('pending','completed','dismissed','expired')),
  created_at timestamptz not null default now(),
  expires_at timestamptz
);

-- Helper: current user's role. Security definer avoids recursive profile RLS.
create or replace function public.current_app_role()
returns public.app_role
language sql stable security definer
set search_path = public
as $$
  select role from public.profiles where id = auth.uid()
$$;

-- Enable RLS on all application tables.
alter table public.profiles enable row level security;
alter table public.subjects enable row level security;
alter table public.topics enable row level security;
alter table public.topic_dependencies enable row level security;
alter table public.learning_materials enable row level security;
alter table public.questions enable row level security;
alter table public.question_answer_keys enable row level security;
alter table public.conversations enable row level security;
alter table public.messages enable row level security;
alter table public.learning_events enable row level security;
alter table public.topic_mastery enable row level security;
alter table public.mistake_patterns enable row level security;
alter table public.flashcards enable row level security;
alter table public.review_logs enable row level security;
alter table public.classes enable row level security;
alter table public.class_members enable row level security;
alter table public.assignments enable row level security;
alter table public.quiz_attempts enable row level security;
alter table public.question_responses enable row level security;
alter table public.study_recommendations enable row level security;

-- Profiles: own profile. Role must be assigned through a trusted server/admin workflow.
create policy "profiles_select_own" on public.profiles
for select using (id = auth.uid());

create policy "profiles_update_own" on public.profiles
for update using (id = auth.uid()) with check (id = auth.uid());

-- Prevent users from promoting themselves by editing their role.
revoke update on public.profiles from authenticated;
grant update (display_name, preferred_language) on public.profiles to authenticated;

-- Public catalogue: only published content is visible to authenticated users.
create policy "subjects_read_authenticated" on public.subjects
for select to authenticated using (true);

create policy "topics_read_authenticated" on public.topics
for select to authenticated using (true);

create policy "topic_dependencies_read_authenticated" on public.topic_dependencies
for select to authenticated using (true);

create policy "materials_read_published" on public.learning_materials
for select to authenticated using (
  status = 'published'
  or created_by = auth.uid()
  or public.current_app_role() = 'admin'
);

create policy "questions_read_published_safe" on public.questions
for select to authenticated using (
  status = 'published'
  or created_by = auth.uid()
  or public.current_app_role() in ('teacher','admin')
);

create policy "answer_keys_teacher_admin_only" on public.question_answer_keys
for select to authenticated using (
  public.current_app_role() in ('teacher','admin')
);

-- Private learner-owned records.
create policy "conversations_owner_all" on public.conversations
for all using (user_id = auth.uid()) with check (user_id = auth.uid());

create policy "messages_owner_all" on public.messages
for all using (user_id = auth.uid()) with check (user_id = auth.uid());

create policy "events_owner_all" on public.learning_events
for all using (user_id = auth.uid()) with check (user_id = auth.uid());

create policy "mastery_owner_all" on public.topic_mastery
for all using (user_id = auth.uid()) with check (user_id = auth.uid());

create policy "mistakes_owner_all" on public.mistake_patterns
for all using (user_id = auth.uid()) with check (user_id = auth.uid());

create policy "flashcards_owner_all" on public.flashcards
for all using (user_id = auth.uid()) with check (user_id = auth.uid());

create policy "review_logs_owner_all" on public.review_logs
for all using (user_id = auth.uid()) with check (user_id = auth.uid());

create policy "quiz_attempts_owner_all" on public.quiz_attempts
for all using (user_id = auth.uid()) with check (user_id = auth.uid());

create policy "responses_owner_all" on public.question_responses
for all using (user_id = auth.uid()) with check (user_id = auth.uid());

create policy "recommendations_owner_all" on public.study_recommendations
for all using (user_id = auth.uid()) with check (user_id = auth.uid());

-- Class visibility: teacher owns class or student is member.
create policy "classes_teacher_or_member_read" on public.classes
for select to authenticated using (
  teacher_id = auth.uid()
  or exists (
    select 1 from public.class_members cm
    where cm.class_id = id and cm.student_id = auth.uid()
  )
);

create policy "classes_teacher_insert" on public.classes
for insert to authenticated with check (
  teacher_id = auth.uid() and public.current_app_role() in ('teacher','admin')
);

create policy "classes_teacher_update" on public.classes
for update to authenticated using (teacher_id = auth.uid())
with check (teacher_id = auth.uid());

create policy "class_members_read_related" on public.class_members
for select to authenticated using (
  student_id = auth.uid()
  or exists (
    select 1 from public.classes c
    where c.id = class_id and c.teacher_id = auth.uid()
  )
);

-- Do not allow direct class membership inserts. Implement a server-side
-- join-by-code operation that validates the join code and inserts membership.

create policy "assignments_read_class_members" on public.assignments
for select to authenticated using (
  exists (
    select 1 from public.classes c
    where c.id = class_id
      and (c.teacher_id = auth.uid()
        or exists (select 1 from public.class_members cm where cm.class_id = c.id and cm.student_id = auth.uid()))
  )
);

create policy "assignments_teacher_manage" on public.assignments
for all to authenticated using (
  exists (select 1 from public.classes c where c.id = class_id and c.teacher_id = auth.uid())
) with check (
  exists (select 1 from public.classes c where c.id = class_id and c.teacher_id = auth.uid())
);

-- IMPORTANT:
-- Use a server-side grading operation to read question_answer_keys. Do not
-- grant learners direct access to answer keys. The current policy allows
-- teacher/admin reads; tighten teacher scope to their own content/classes
-- before production. Implement join-by-code on the server; do not allow
-- arbitrary client inserts into class_members.
-- Review all policies with separate student, teacher and admin accounts.
