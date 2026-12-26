-- Kendrit & Abhyas — 0009 API role grants for projects created without them.
--
-- Apply AFTER 0008_profile_creation_reliability.sql.
--
-- Why this exists
-- ---------------
-- Supabase used to grant select, insert, update and delete on every new table
-- in `public` to the anon, authenticated and service_role roles. Migrations
-- 0001, 0002 and 0006 were written against those defaults: they revoke or
-- narrow individual privileges (column-level grants on profiles, questions,
-- flashcards and classes; no client writes on learning evidence) and rely on
-- the rest being granted.
--
-- Projects created after Supabase's change (the "Tables not exposed to the
-- Data API automatically" rollout, 2026) do not grant those privileges any
-- more. On such a project every read through supabase-js fails with
-- 42501 permission denied for table ..., including the profiles read that
-- every signed-in page needs, and even the service-role key is refused.
--
-- This migration restores the old default grants for the existing tables and
-- then replays the same revokes and column-level grants the earlier
-- migrations made, so the final privilege state is identical to a project
-- that had the old defaults.
--
-- Idempotent: safe to run more than once.
--
-- Rollback: revoke the grants added here (not recommended — the app cannot
-- read its own tables without them).

-- ============================================================================
-- 1. The default grants Supabase used to give new tables in public
-- ============================================================================

grant usage on schema public to anon, authenticated, service_role;

grant select, insert, update, delete on all tables in schema public to anon, authenticated, service_role;
grant usage, select, update on all sequences in schema public to anon, authenticated, service_role;

-- ============================================================================
-- 2. Replay the revokes and column-level grants from 0001, 0002 and 0006
-- ============================================================================

-- 0001: profiles
revoke update on public.profiles from authenticated;
grant update (display_name, preferred_language) on public.profiles to authenticated;

-- 0002: profiles — the signup trigger is the only writer of a new row
revoke insert, update, delete on public.profiles from anon, authenticated;
grant update (display_name, preferred_language, daily_intention, onboarding_completed_at)
  on public.profiles to authenticated;

-- 0002: questions — learners read only the safe columns
revoke select on public.questions from anon, authenticated;
grant select (id, topic_id, prompt, options, language, difficulty, source_name, license, status, created_by, reviewed_by, created_at)
  on public.questions to authenticated;

-- 0002: answer keys — never readable without a policy (owners only)
revoke all on public.question_answer_keys from anon, authenticated;
grant select, insert, update, delete on public.question_answer_keys to authenticated;

-- 0002: messages are immutable to the client
revoke update on public.messages from anon, authenticated;

-- 0002: learning evidence is server-written (the client role reads its own rows)
revoke insert, update, delete on public.learning_events from anon, authenticated;
revoke insert, update, delete on public.topic_mastery from anon, authenticated;
revoke insert, update, delete on public.mistake_patterns from anon, authenticated;
revoke insert, update, delete on public.review_logs from anon, authenticated;
revoke insert, update, delete on public.quiz_attempts from anon, authenticated;
revoke insert, update, delete on public.question_responses from anon, authenticated;
revoke insert, update, delete on public.study_recommendations from anon, authenticated;

-- 0002: flashcards — the learner owns the content, the scheduler owns the state
revoke insert on public.flashcards from anon, authenticated;
grant insert (user_id, topic_id, front, back, source_type) on public.flashcards to authenticated;
revoke update on public.flashcards from anon, authenticated;
grant update (front, back, suspended) on public.flashcards to authenticated;

-- 0002: classes — the join code is a secret read through a function
revoke select on public.classes from anon, authenticated;
grant select (id, name, teacher_id, created_at, archived_at) on public.classes to authenticated;
grant update (name, join_code, join_code_expires_at, archived_at) on public.classes to authenticated;

-- 0002: ai_reports — a teacher moves only the review status
revoke update on public.ai_reports from anon, authenticated;
grant update (status, reviewed_by, reviewed_at) on public.ai_reports to authenticated;

-- 0002: rate limits are internal
revoke all on public.rate_limits from anon, authenticated;

-- 0002: the anonymous role keeps no table or sequence privileges
revoke all on all tables in schema public from anon;
revoke all on all sequences in schema public from anon;
alter default privileges in schema public revoke all on tables from anon;

-- 0006: document chunks — owner only, no update
revoke all on public.document_chunks from anon;
grant select, insert, delete on public.document_chunks to authenticated;

-- ============================================================================
-- 3. What the server (service_role) needs: every table, already granted above.
--    Function privileges are untouched: the earlier migrations grant or revoke
--    them explicitly.
-- ============================================================================
