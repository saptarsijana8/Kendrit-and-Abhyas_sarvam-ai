# Security audit — Kendrit & Abhyas

**Date:** 2026-12-25
**Scope:** the repository after the hardening pass (branch `hardening`, migration 0004 added).
**Method:** manual review of every policy, function, Server Action and Route Handler;
automated tests against PostgreSQL 16 with Supabase-shaped stubs; targeted probes of
validation and headers.

This document states what is **verified** and what remains **open**. It does not
declare the application production-ready on the strength of unit tests.

---

## 1. Authentication and session

| Check | Result | Evidence |
|---|---|---|
| Email redirect uses a configured URL, not the client `Origin` header | **Fixed** (was H-1) | `resolveAppUrl()` in `src/app/auth/actions.ts`; `getAppUrl()` in `src/lib/env.ts` |
| Post-auth redirect cannot leave the site | **Fixed** | `safeNextPath()` in `src/lib/utils/redirect.ts`, used by `/auth/callback`; 8 unit tests |
| Password reset exists and does not reveal account existence | **Fixed** (was H-4) | `/forgot-password`, `/reset-password`, `requestPasswordResetAction`, `updatePasswordAction` |
| Recovery link is exchanged for a session | **Fixed** | callback handles `code` (PKCE) and `token_hash` + `type` (OTP) |
| Signup cannot choose a role | Verified | `handle_new_user` trigger; no INSERT privilege on `profiles` |
| `role` is not writable by the user | Verified | column-level grant; DB test |
| Protected routes redirect when signed out | Verified | `proxy.ts` + `requireSession()`; smoke test |
| Every Server Action re-checks the session | Verified | each action starts with `requireSession()` / `requireTeacher()` |
| Session refresh | Verified by design | `proxy.ts` uses `@supabase/ssr` `getUser()` on every request |

Not verified: the live Supabase Auth project (signup, email confirmation, recovery
email delivery) — `BLOCKED` on project access.

---

## 2. Authorization — Row Level Security

All 20 application tables have RLS enabled (checked in `tests/db/smoke.test.ts`), plus
`ai_reports`, `rate_limits` and `storage.objects` added later.

| Area | Control | Tested |
|---|---|---|
| Learner-owned reads | `select own` policies on conversations, messages, flashcards, events, mastery, mistakes, review logs, attempts, responses, recommendations | yes |
| Evidence writes | client role has **no** INSERT/UPDATE/DELETE on evidence tables; server writes through two new atomic RPCs | yes |
| Answer keys | separate table; no policy for learners; teacher sees only own questions | yes |
| `questions.explanation` | moved to the protected table; column no longer exists | yes |
| Messages | client may insert only `role='user'` into its own conversation; no UPDATE privilege | yes |
| Flashcard scheduler state | client may not set `fsrs_state`/`due_at` (column grants) | yes |
| Profile role escalation | no INSERT policy; UPDATE limited to 4 columns | yes |
| Teacher cross-class access | `is_class_teacher` / `is_class_member` helpers; four scoped RPCs re-check ownership | yes |
| Class roster / insights | aggregate-only RPCs; no learner id column in the result | yes |
| AI reports | reporter, teacher-of-reporter, admin only; teacher may change status columns only | yes |
| Join codes | column hidden from clients; server-only lookup with rate limit; generic error | yes |
| Anonymous role | all table privileges revoked; `anon` reads nothing | yes |

### 2.1 Function security

| Function | Caller | Notes |
|---|---|---|
| `current_app_role`, `is_teacher_or_admin`, `is_class_teacher`, `is_class_member`, `is_teacher_of_student` | `authenticated` | `SECURITY DEFINER`, fixed `search_path`, execute revoked from `anon`/`PUBLIC` |
| `get_class_join_code`, `get_class_roster`, `get_class_topic_insights`, `get_class_weekly_activity` | `authenticated` | re-check `auth.uid()` + class ownership; raise `42501` otherwise |
| `consume_rate_limit` | `service_role` only | atomic upsert |
| `record_card_review`, `submit_quiz_attempt` (new, 0004) | `service_role` only | `SECURITY DEFINER`, fixed `search_path`, `FOR UPDATE` lock, ownership re-checked |
| `mistake_confidence`, `mistake_status` (new, 0004) | internal | revoked from `anon`/`authenticated` |
| `handle_new_user`, `validate_assignment_questions`, `set_updated_at` | trigger functions | execute revoked from clients |

`tests/db/atomic-writes.test.ts` asserts that `authenticated` gets `42501` on
`record_card_review`, `submit_quiz_attempt`, `mistake_confidence`.

### 2.2 Integrity of multi-step writes

Both multi-step flows are now single database functions (migration 0004):

- **`record_card_review`** — locks the card row, verifies ownership, writes
  `flashcards` + `review_logs` + `learning_events` in one transaction.
- **`submit_quiz_attempt`** — locks the attempt, returns `already_submitted` if it was
  graded, validates every question id against `attempt.question_ids`, inserts
  responses, computes `total`/`correct` **from the inserted rows**, writes the result,
  the learning event, mastery and mistake patterns in one transaction.

Two database tests prove atomicity by forcing a failure mid-function with a temporary
trigger and asserting that nothing from the failed call survived.

---

## 3. API security

| Check | Result |
|---|---|
| Every Server Action and route validates input with Zod | Verified |
| `/api/tutor` requires a session, validates the body, rate limits (burst + hourly), verifies conversation ownership | Verified by code + unit tests of the limiter |
| Answer keys are read only inside the server action, after submission | Verified |
| Malformed JSON / unknown fields | rejected (`safeParse`, 400) |
| Provider errors never reach the browser (codes only) | Verified in the route; client maps codes to calm copy |
| Rate limits | tutor 6/min + 40/h, quiz submit 30/h, card review 600/h, join 10/10min, report 20/h, new: conversation 30/h, card create 120/h, practice start 60/h |
| Rate limiter fails closed on the tutor route | Verified in code |
| Internal errors are not shown to users | Generic messages; error boundaries log only the digest |
| Structured logging without content | `src/lib/log.ts`; one line per tutor completion: model, mode, latency, tokens, outcome |

---

## 4. Configuration and secrets

- `.env*` is git-ignored; `.env.example` holds placeholders only.
- `SUPABASE_SERVICE_ROLE_KEY`, `SARVAM_API_KEY` are read only in `server-only` modules.
- New variable `NEXT_PUBLIC_APP_URL` (public by design — it is a URL, not a secret).
- `/api/health` returns booleans and the model name only.
- Headers: `X-Content-Type-Options`, `Referrer-Policy`, `X-Frame-Options`,
  `Permissions-Policy`, `X-DNS-Prefetch-Control`, `Strict-Transport-Security` (new).

---

## 5. AI-specific risks

| Risk | Control |
|---|---|
| Prompt injection through retrieved material | material quoted and marked as reference; learner content is never treated as instructions |
| Model output is untrusted | parsed as JSON, validated against the tutor contract, retried once, then a safe failure |
| Hint mode leaking the answer | contract check rejects a non-null `answer` in hint mode |
| Model output rendered as HTML | never — rendered as text nodes only |
| Provider outage | typed errors, calm UI message, the rest of the app keeps working |
| Cost abuse | per-learner burst + hourly limits; bounded history and context size |

---

## 6. Remaining risks and open items

| Item | Severity | Note |
|---|---|---|
| No Content-Security-Policy | MEDIUM | Next.js inline scripts need a nonce; a broken CSP is worse than none. Add with a nonce via `proxy.ts` when the app is deployed. |
| No audit log for role changes / teacher actions | MEDIUM | `RECOMMENDATION` from the first pass; still open. |
| Live Supabase project not tested | HIGH for confidence | RLS is verified on PostgreSQL 16 with Supabase-shaped stubs; run `npm run test:db` against the real project before launch. |
| No penetration test or fuzzing | — | Not performed. |
| Email confirmation / recovery delivery not exercised | MEDIUM | Code path written and unit-tested for its inputs; delivery needs the project. |
| `join_code_expires_at` never set by the UI | LOW | Column exists; rotating the code is manual. |
| Teacher can read every published question | LOW | By design for authoring; not a learner data exposure. |
| `proxy.ts` sends a signed-in teacher on `/login` to `/home` | LOW | Cosmetic; the sidebar links to the teacher workspace. |
| Login brute-force protection | LOW | Supabase Auth has its own rate limits; no extra app-level limit on the login action. |

---

## 7. Verification commands

```bash
npm run test:db     # 60 tests: RLS, authorization, atomic writes, rate limiter
npm run test:unit   # 84 tests: rules, contract, adapter, validation, redirects
npm run lint && npm run typecheck && npm run build
```
