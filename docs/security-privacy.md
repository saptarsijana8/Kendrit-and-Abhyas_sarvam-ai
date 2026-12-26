# Security and privacy — Kendrit & Abhyas

**Status:** created during Phase 0 follow-up (the original document was not supplied).
**Basis:** `prd.md`, `architecture.md`, `token-factory-master-prompt.md`, the security
review in `phase-0-assessment.md`, and the code in this repository.
**Labels used below:** `VERIFIED` (checked in code or by a test), `RECOMMENDATION`
(a new decision made while building, not an original requirement), `UNRESOLVED`
(a decision still needed from the product owner).

This document describes what the application **actually enforces today**. It does not
claim production security that has not been tested against the real Supabase project.

---

## 1. Principles (from the source documents)

- Row Level Security on every user-owned table. (`prd.md` §10, `architecture.md` §1)
- Server-side authentication, ownership and role checks on every sensitive route.
- Protected quiz answer keys.
- Private storage and upload restrictions.
- Input validation and rate limits.
- Secure teacher / student access boundaries.
- No client-side service-role keys or Sarvam secrets.
- No self-promotion to teacher or admin.
- No real credentials or private student data in Git.
- Uploaded and retrieved content is untrusted data, never instructions.
- Never present an inference as a fact; store evidence and confidence.

---

## 2. Data inventory

| Table | Personal data | Who can read it (RLS) | Who can write it |
|---|---|---|---|
| `profiles` | display name, language, daily intention | own row | own row, 4 columns only |
| `conversations` | question titles, language | owner | owner |
| `messages` | full tutor conversation | owner | owner inserts `role='user'` only; server writes assistant rows |
| `learning_events` | observed activity | owner | server only |
| `topic_mastery` | mastery band + evidence summary | owner | server only |
| `mistake_patterns` | inferred pattern + confidence + evidence ids | owner | server only |
| `flashcards` | learner's own card text | owner | owner: insert (5 columns) and update front/back/suspended; FSRS state server only |
| `review_logs` | review history | owner | server only |
| `quiz_attempts` | attempts + result summary | owner | server only |
| `question_responses` | answers, confidence, mistake category | owner | server only |
| `study_recommendations` | suggestions + reason | owner | server only |
| `ai_reports` | reported excerpt + note | reporter; teacher of the reporter's class; admin | reporter inserts; teacher updates status columns only |
| `classes` | class name | owning teacher + members | owning teacher |
| `class_members` | membership | own row; owning teacher | server only (join by code) |
| `assignments` | class work | owning teacher + members | owning teacher |
| `subjects`, `topics`, `topic_dependencies` | — | any signed-in user | admin (service role) |
| `learning_materials` | — | published, or own drafts, or admin | authoring teacher (own rows) |
| `questions` | prompt + options | published, or own, or teacher/admin | authoring teacher (own rows) |
| `question_answer_keys` | answer + explanation | owning teacher only | owning teacher (own questions) |
| `rate_limits` | opaque bucket counters | nobody (server only) | server only |
| `storage.objects` (`learning-documents`) | uploaded files | owner, inside `<uid>/` folder | owner |

`VERIFIED` — every claim in the two right-hand columns is asserted by
`tests/db/rls.test.ts` against a real PostgreSQL 16 server with all migrations applied.

---

## 3. The access model

Three database roles, as on Supabase:

- `anon` — visitor. All table privileges were revoked in migration 0002 §14. A visitor
  reads nothing from the application schema.
- `authenticated` — a signed-in user. Row visibility and column privileges are
  granted narrowly per table.
- `service_role` — the server. Bypasses RLS. Used only inside Server Actions and Route
  Handlers after the caller has been authenticated and ownership verified.

### 3.1 Writes to learning evidence are server-controlled (decision 3)

`quiz_attempts`, `question_responses`, `topic_mastery`, `mistake_patterns`,
`review_logs`, `learning_events` and `study_recommendations` have **no** client write
privilege. A learner cannot insert a score, flip `is_correct`, set a mastery band or
fabricate a review. The server computes all of it from the answer key.

`RECOMMENDATION` — the server verifies ownership in code before every service-role
write (`user_id = auth.uid()`). There is no database constraint that can express
"this service-role insert is for the caller", so the code check is the boundary and
it is the place to review when adding a route.

### 3.1.1 Atomic multi-step writes (hardening pass, migration 0004)

Two flows used to run as several separate statements, which could leave a partial
write behind. They are now single `SECURITY DEFINER` functions, callable by
`service_role` only:

- `record_card_review` — locks the card row (`FOR UPDATE`), re-checks ownership, writes
  the card state, the review log and the learning event in one transaction.
- `submit_quiz_attempt` — locks the attempt, returns `already_submitted` if it was
  graded, validates every question id against the attempt, inserts the responses,
  counts the totals from those rows, then writes the result, the event, mastery and
  mistake patterns in one transaction.

A mid-function failure rolls everything back; two database tests prove it by forcing
an error with a temporary trigger.

`record_card_review` also uses **optimistic concurrency** (migration 0005): the caller
passes the `fsrs_revision` and the `fsrs_state` it calculated from; the function
compares both under the row lock and returns `conflict` — writing nothing — when they
no longer match. A stale calculation from another tab can therefore never overwrite a
newer FSRS state.

### 3.2 Answer keys and explanations (finding S5)

- `questions.explanation` was moved to `question_answer_keys.explanation` and the
  public column dropped.
- Learners cannot read `question_answer_keys` at all (no policy).
- Teachers read keys only for questions they created.
- Grading reads the key inside the Server Action with the service-role client, after
  the response is submitted.

### 3.3 Conversations (finding S3)

- A client may insert a message only with `role = 'user'`, for its own user id, into
  its own conversation.
- `assistant` and `system` rows are written by the server only.
- Messages are immutable to the client (no UPDATE privilege).

### 3.4 Teacher boundaries (findings S6, S7, C4, C5)

- Policies call `SECURITY DEFINER` helpers (`is_class_teacher`, `is_class_member`,
  `is_teacher_of_student`) instead of joining the other table inside a policy — this
  removes the `classes` ↔ `class_members` recursion.
- A teacher can read the join code, roster and class insights only through
  `get_class_join_code`, `get_class_roster`, `get_class_topic_insights` and
  `get_class_weekly_activity`, each of which re-checks `auth.uid()` and class
  ownership and raises `42501` otherwise.
- Class insights are aggregates only — no `student_id` or `user_id` column exists in
  the result.
- A teacher sees an AI report only for a learner in one of their own classes, and only
  the excerpt stored at report time — never the conversation.

### 3.5 Join codes (finding S10)

- 8 characters from a 32-symbol alphabet (no 0/O/1/I) → 40 bits, generated with
  `crypto.randomBytes` in the server action; the database enforces the shape.
- The code column is hidden from every client query; teachers read it through the RPC.
- Joining is a server action with a rate limit (10 attempts / 10 minutes per user).
- One generic error message, so a wrong code and a used code look identical.
- `RECOMMENDATION` — rotate the code with the "New code" button if it leaks.
- `UNRESOLVED` — automatic code expiry exists as a column (`join_code_expires_at`) but
  no UI sets it yet.

### 3.6 Role escalation (finding S1)

- A signup trigger (`handle_new_user`) creates the profile with `role = 'student'`.
- `authenticated` has no INSERT privilege on `profiles` and may UPDATE only
  `display_name`, `preferred_language`, `daily_intention`, `onboarding_completed_at`.
- There is no public admin-registration route.
- **First administrator** — manual SQL bootstrap, see `scripts/bootstrap-admin.sql`
  and README §6. `RECOMMENDATION`, documented in the same place.

### 3.7 Rate limiting (decision 7)

`public.consume_rate_limit(bucket, limit, window_seconds)` is one atomic
`INSERT … ON CONFLICT DO UPDATE`, so concurrent callers cannot both take the last slot.
Verified by a 20-way concurrent test. Only `service_role` may execute it.

| Bucket | Limit |
|---|---|
| `tutorBurst:<user>` | 6 / minute |
| `tutor:<user>` | 40 / hour |
| `quizSubmit:<user>` | 30 / hour |
| `cardReview:<user>` | 600 / hour |
| `joinClass:<user>` | 10 / 10 minutes |
| `report:<user>` | 20 / hour |
| `createConversation:<user>` | 30 / hour (added in the hardening pass) |
| `createCard:<user>` | 120 / hour |
| `startPractice:<user>` | 60 / hour |

`RECOMMENDATION` — the tutor route fails closed (HTTP 503) when the limiter is
unreachable rather than calling the paid API unlimited.

### 3.8 Storage (migration 0003)

Bucket `learning-documents` is private, 10 MB cap, PDF/PNG/JPEG/WebP/plain text only.
Every policy checks `(storage.foldername(name))[1] = auth.uid()::text`, so a user can
only read, upload, replace or delete inside their own folder.
`UNRESOLVED` — nothing in the MVP uploads yet; this exists so the future Document AI
flow cannot be built on a public bucket by accident.

---

## 4. Untrusted input

- Every Server Action and Route Handler parses its input with a Zod schema
  (`src/lib/validation/schemas.ts`); nothing from the browser is trusted beyond it.
- The tutor prompt puts retrieved material inside quotes and tells the model it is
  reference, not instructions. Model output is parsed as JSON and validated against
  the tutor contract; a malformed reply is retried once, then the request fails
  safely. It is never rendered as raw HTML.
- Uploaded documents are not sent to any model in the MVP.

---

## 5. Secrets

| Variable | Where it may appear |
|---|---|
| `NEXT_PUBLIC_SUPABASE_URL`, `NEXT_PUBLIC_SUPABASE_ANON_KEY` | browser (protected by RLS) |
| `SUPABASE_SERVICE_ROLE_KEY` | server only — `src/lib/supabase/admin.ts` is `server-only` |
| `SARVAM_API_KEY`, `SARVAM_BASE_URL`, `SARVAM_CHAT_MODEL` | server only — `src/lib/sarvam/token-factory.ts` is `server-only` |

- `.env*` is git-ignored; `.env.example` holds placeholders only.
- Email links (confirmation, password reset) use `NEXT_PUBLIC_APP_URL` when set and
  otherwise the request Host — never the client-supplied `Origin` header. The auth
  callback only redirects to a same-site relative path (`safeNextPath`).
- `/api/health` reports only booleans and the model name — never a key or URL.
- Request logging stores model id, latency and token counts; it does not store message
  content or identifiers.

---

## 5.1 Hardening pass (2026-12-25)

See `AUDIT_REPORT.md`, `SECURITY_AUDIT.md` and `FIXES_AND_IMPROVEMENTS.md`. In short:
atomic learning writes, trusted auth redirect URL, password reset, honest failure
states on the intention and onboarding forms, error boundaries and loading states,
three more rate limits, structured tutor logging (no content), HSTS, skip link and
language attribute. A Content-Security-Policy and an audit-log table are still open.

## 6. What is NOT verified here

`UNRESOLVED` / not testable in the build environment:

1. The migration has been tested against plain PostgreSQL 16 with Supabase-shaped
   stubs (`tests/db/supabase-stubs.sql`), **not** against a live Supabase project.
   The stub reproduces `auth.uid()`, the three roles, default privileges and the
   `storage` schema; differences from the real platform remain possible.
2. Supabase Storage policies were tested against a stub `storage` schema.
3. No penetration test, no fuzzing of the API, no load test.
4. No error-monitoring or audit-log service is wired up (`RECOMMENDATION`: add one
   before production; the schema has no audit table yet).
5. Email confirmation, password reset and MFA depend on the Supabase project settings
   and have not been exercised end to end.
6. `RECOMMENDATION` — consider `pg_audit`-style logging for role changes; not built.

---

## 7. Deployment security checklist

1. Apply `supabase/migrations/0001` to `0008` in order, then `supabase/seed.sql`
   (demo content — replace before real learners).
2. Run `npm run test:db` against the project's database (or a copy) and confirm all
   tests pass before going live.
3. Set the server variables from `.env.example` in the hosting provider; never commit them.
4. Verify the Supabase redirect URL list includes `<site>/auth/callback`.
5. Create two student accounts and one teacher account; confirm from a second browser
   that one student cannot open the other's `/ask/<id>` or `/practice/<id>` URL.
6. Confirm `GET /api/health` reports `supabasePublic: true`, `supabaseServiceRole: true`
   and `sarvam: true` (if the tutor is wanted).
7. Rotate the Sarvam key if it has ever been pasted into a chat, a screenshot or a
   commit.
8. Keep the service-role key out of any `NEXT_PUBLIC_*` variable.
