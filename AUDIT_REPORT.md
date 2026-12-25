# Audit report — Kendrit & Abhyas

**Date:** 2026-12-25
**Scope:** the complete repository as delivered (commit `34ebedb`), 123 files, ~7.6k lines of TypeScript.
**Method:** manual review of every route, Server Action, database migration and library module;
targeted checks of validation behaviour with Node; the existing test suites re-run.

Each finding has an ID used in `FIXES_AND_IMPROVEMENTS.md`.

---

## Summary

| Severity | Count | Fixed in this pass |
|---|---|---|
| CRITICAL | 3 | 3 |
| HIGH | 7 | 7 |
| MEDIUM | 11 | 9 (2 documented as accepted) |
| LOW | 7 | 5 (2 accepted, documented) |
| IMPROVEMENT | 5 | 5 |

The architecture, stack and feature set are sound and were preserved. The serious
defects were concentrated in **multi-step database writes** (not transactional) and in
**two validation mismatches** that broke assignment due dates and assignment practice.

---

## CRITICAL

### C-1 — Flashcard review is not atomic; two of three writes are unchecked
`src/app/(app)/recall/actions.ts` (`reviewCardAction`)

The action performs three separate writes with the service-role client:

1. `flashcards.update({ fsrs_state, due_at })`
2. `review_logs.insert(...)`
3. `learning_events.insert(...)`

Errors from (2) and (3) are discarded. If (2) or (3) fails the card has already been
rescheduled while the history is missing — FSRS state and review log disagree, and the
learner is told the review was saved. There is also no guard against two concurrent
reviews of the same card: both read the same `fsrs_state`, both compute a next state
from it, and the second update silently overwrites the first (lost update).

**Fix:** one `SECURITY DEFINER` RPC `record_card_review` that locks the card row
(`SELECT … FOR UPDATE`), verifies ownership, and writes card state, review log and
learning event in a single transaction.

### C-2 — Quiz submission is not atomic; a partial failure bricks the attempt
`src/app/(app)/practice/actions.ts` (`submitAttemptAction`)

Six separate writes: insert `question_responses`, update `quiz_attempts`, insert the
learning event, upsert `topic_mastery`, insert/update `mistake_patterns`. If anything
after the first insert fails, the responses exist but `submitted_at` is still null.
The learner retries, the unique constraint `(attempt_id, question_id)` rejects the
insert, and the code returns "Could not save your answers" **forever** — the attempt
can never be completed. Two concurrent submits can also both grade.

**Fix:** one RPC `submit_quiz_attempt` that locks the attempt, checks ownership and
`submitted_at`, validates every question id against `attempt.question_ids`, and
writes responses, result summary, event, mastery and mistake patterns atomically.
Re-submitting returns `already_submitted` instead of an error.

---

## HIGH

### H-1 — Auth email redirect is built from the request `Origin` header
`src/app/auth/actions.ts` (`originFromHeaders`)

`emailRedirectTo` is `${Origin header}/auth/callback`. The `Origin` header is supplied
by the client, so a crafted request can make the confirmation email point at another
host (open redirect / phishing). The fallback also trusts `Host`.

**Fix:** a new `getAppUrl()` helper: `NEXT_PUBLIC_APP_URL` (validated URL) if set;
otherwise derived from `Host`/`X-Forwarded-Host` with a protocol, never from `Origin`.
The callback route only ever redirects to a fixed relative path (or a validated
relative `next` parameter).

### H-2 — Assignment due date always fails validation
`src/lib/validation/schemas.ts` (`createAssignmentSchema.dueAt: z.string().datetime()`)

The form field is `<input type="datetime-local">`, which submits `2026-12-31T10:00`
(no seconds, no zone). Zod's `datetime()` rejects it. Verified with Node:
`z.string().datetime().safeParse("2026-12-31T10:00").success === false`.
Creating an assignment with a due date is therefore impossible.

**Fix:** accept the local datetime form and normalise to an ISO instant in the action
(`parseDueAt`), rejecting unparseable values with a clear message.

### H-3 — Practice on an assignment without a topic always fails
`src/app/(app)/practice/page.tsx` sends `<input name="topicId" value={assignment.topic_id ?? ""}>`.
`startPracticeSchema` declares `topicId` as `z.uuid().nullable().optional()`, and `""`
is not a valid uuid → the action redirects to `/practice?error=invalid`. Verified with
Node. Assignments created without a topic (allowed by the form) can never be started.

**Fix:** normalise empty strings to `null` in the schema before validation.

### H-4 — No password reset flow
There is no "forgot password" page, no `resetPasswordForEmail` call, and the callback
route does not handle a recovery link. A learner who forgets their password is locked
out.

**Fix:** `/forgot-password` and `/reset-password` pages with Server Actions, a
`next` parameter on the callback route (validated relative path only), and links from
the login page.

### H-5 — Daily intention reports success even when the write fails
`src/app/(app)/home/actions.ts` (`setIntentionAction`)

The `profiles.update` result is ignored and the page is revalidated unconditionally.
A failed write looks exactly like a successful one.

**Fix:** the action returns a state (`{ saved } | { error }`), the picker is a client
component using `useActionState`, and the UI shows the error instead of pretending.

### H-6 — Onboarding ignores write failures
`completeOnboardingAction` performs a `profiles.update` and ignores the error; it then
inserts the event and revalidates. A failed update leaves the user on the onboarding
card with no explanation.

**Fix:** check the error and surface it through `useActionState`; only record the event
when the profile update succeeded.

### H-7 — No error boundaries and no loading states
Any thrown error (for example a Supabase outage) falls through to Next's default error
page; slow server components show nothing until they resolve.

**Fix:** `error.tsx` for the root and both app groups with a retry action, plus
`loading.tsx` skeletons for the main pages.

---

## MEDIUM

### M-1 — Join code not normalised on the server
`joinClassSchema` only trims and upper-cases. `"ABCD 2345"` (typed with a space) fails
the regex, although `normaliseJoinCode` exists and is tested. **Fix:** preprocess with
`normaliseJoinCode`.

### M-2 — New conversation can be left empty
`createConversationAction` inserts the conversation and then the first message; if the
second insert fails the conversation stays with no message. **Fix:** delete the
conversation on failure (compensating write) and return the error.

### M-3 — Missing rate limits on three write paths
`createConversationAction`, `createFlashcardAction` and `startPracticeAction` have no
limit, so a client can create unlimited rows. **Fix:** add `createConversation`
(30/h), `createCard` (120/h) and `startPractice` (60/h) buckets to the existing
PostgreSQL limiter.

### M-4 — Tutor route ignores two write errors
The `learning_events` insert and the conversation title update are not checked.
**Fix:** check and log a structured line (without content) when either fails; the reply
is still returned because the conversation itself was saved.

### M-5 — No request logging
The architecture asks for request id, provider, model, latency and token usage.
Nothing is logged. **Fix:** a small `src/lib/log.ts` emitting one JSON line per tutor
call with those fields only — no message content, no user id.

### M-6 — Mistake-pattern lookup has no index
`submit_quiz_attempt` and the old code look up
`(user_id, topic_id, category, status)`. Only `(user_id, last_seen_at)` exists.
**Fix:** add `mistake_patterns_lookup_idx`.

### M-7 — Teacher actions swallow errors
`rotateJoinCodeAction`, `deleteClassAction`, `removeMemberAction`,
`deleteAssignmentAction`, `publishMaterialAction` and `setQuestionStatusAction` ignore
the result of the write. **Fix:** check the error and log it; the affected page is
revalidated either way so the teacher sees the true state.

### M-8 — Missing security headers
No HSTS. **Fix:** add `Strict-Transport-Security` in production, `X-DNS-Prefetch-Control`.
A full CSP is **not** added: Next.js inline scripts need a nonce, and adding a broken
CSP would be worse than none — documented as a follow-up.

### M-9 — Accessibility gaps
No skip link; the document `lang` never reflects the chosen language; the tutor
"thinking" line is announced but the error alert is not always in a live region.
**Fix:** skip link in both shells, `lang` attribute on the app wrapper, `role="alert"`
on errors.

### M-10 — Accepted: `practice/page.tsx` loads every published question id to count
Fine at MVP scale (a few hundred rows). Left as is; documented.

### M-11 — Accepted: the tutor retry message uses the `user` role
It is a server correction appended to the prompt, not shown to the learner. Left as is;
documented in `docs/ai-and-sarvam-integrations.md` context.

---

## LOW

| ID | Finding | Status |
|---|---|---|
| L-1 | `proxy.ts` sends a signed-in teacher visiting `/login` to `/home` rather than `/teacher` | accepted — the page still loads, the sidebar links to the teacher workspace |
| L-2 | `loadLearnerSnapshot` runs six queries per dashboard render | accepted — indexed, small; measured cost is negligible at MVP scale |
| L-3 | `formatDate` on a `date` column string parses as UTC midnight | accepted — display only |
| L-4 | `src/app/(app)/ask/[id]/page.tsx` scans the message list twice for the last user message | fixed by a single pass while touching the file |
| L-5 | Duplicate "Save for revision" label logic in the chat page | already simplified in the previous pass |
| L-6 | `mistakes.ts` rule (0.4 / 0.6 / 0.8 → confirmed at 3) now also lives in SQL | fixed: one DB test asserts SQL and TypeScript agree |
| L-7 | `README` did not mention `NEXT_PUBLIC_APP_URL` | fixed with the new variable |

---

## IMPROVEMENT

| ID | Improvement |
|---|---|
| I-1 | New unit tests for the validation fixes (due date, empty topic id, spaced join code) |
| I-2 | New DB tests for both RPCs: atomic result, ownership, `authenticated` cannot execute, confidence rule parity |
| I-3 | Structured tutor request log (`src/lib/log.ts`) |
| I-4 | `NEXT_PUBLIC_APP_URL` added to `.env.example`, `env.ts` and the README |
| I-5 | New documents: `SECURITY_AUDIT.md`, `FIXES_AND_IMPROVEMENTS.md`, `TESTING_REPORT.md`; README updated |

---

## Things checked and found sound (no change)

- RLS enabled on all 20 tables; ownership predicates on every learner-owned table.
- `question_answer_keys` unreachable by learners; explanation moved off the public table.
- Client cannot write `role`, `is_correct`, mastery, `fsrs_state` or `due_at`.
- `messages` insert policy requires `role = 'user'` and an own conversation.
- Teacher reads cross the boundary only through four scoped `SECURITY DEFINER` RPCs that
  re-check `auth.uid()` and class ownership; no recursion between policies.
- `consume_rate_limit` is atomic; only `service_role` can execute it.
- All Server Actions re-validate their input with Zod; no `select('*')` on
  column-restricted tables (`questions`, `classes`).
- Sarvam adapter: endpoint, header, model from env, timeout, typed errors — covered by
  seven mocked tests.
- Secrets: none in the repository; `.env*` ignored; `/api/health` returns booleans only.


---

## Final review — flashcard review concurrency (2026-12-25)

### C-3 — The review RPC accepted a state calculated from a snapshot it never compared

`src/app/(app)/recall/actions.ts` reads the card (`fsrs_state`), computes the next
FSRS state in TypeScript, and sends the **result** to `record_card_review`.
Migration 0004 locks the card row (`SELECT … FOR UPDATE`), but the function had no
idea what state the caller had calculated from: it wrote whatever it was given.

Two tabs (or a double tap, or a retry after a slow response) both read revision N,
both compute from it, and the second call overwrites the card's new state with a
state computed from the old one. The row lock prevents interleaved writes; it does
**not** prevent a lost update from a stale calculation.

**Fix (migration 0005):** compare-and-swap.

- `flashcards.fsrs_revision` — a counter, bumped on every successful review.
- The caller passes both the revision **and** the `fsrs_state` it read.
- Under the row lock the function compares both with the stored values. If either
  differs it returns `{ status: 'conflict', revision, due_at }` and writes **nothing**
  — no state change, no review log, no learning event.
- On success it returns the new revision.
- The action returns `{ ok: false, conflict: true }`; the review screen shows a calm
  message, resets the card, and calls `router.refresh()` so the next rating is
  calculated from the current state.

**Proof:** `tests/db/atomic-writes.test.ts` — five new tests (stale revision,
state mismatch at the same revision, two concurrent clients from the same snapshot,
revision bump, next review from the fresh state).

### Migration compatibility — quiz attempts written before 0004

The pre-0004 `submitAttemptAction` inserted `question_responses` first and only then
updated `quiz_attempts`. A failure between the two could leave an attempt with saved
responses and `submitted_at IS NULL`. Such rows are possible.

- **Detection:** `scripts/check-quiz-attempt-consistency.sql` (read only) — three
  queries: unsubmitted attempts with responses; submitted attempts whose
  `result_summary` disagrees with the stored responses; submitted attempts with no
  `quiz_answer` learning event.
- **Recovery:** `scripts/recover-quiz-attempts.sql` — manual, additive, idempotent,
  never deletes. It marks the attempt submitted from the responses already stored and
  inserts the missing event (`recovered: true`). It does **not** recompute
  `topic_mastery` or `mistake_patterns`; those self-correct on the next practice.
- **Code path:** `submit_quiz_attempt` now upserts `question_responses`
  (`ON CONFLICT (attempt_id, question_id) DO UPDATE`), so a learner who simply
  re-submits a partial attempt completes it without any script.
- No production data was touched; the recovery file is not run by the application.

**Proof:** `tests/db/quiz-consistency.test.ts` — 3 tests (detection, recovery +
idempotency, RPC completion of a partial attempt).

### Git readiness

- `tsconfig.tsbuildinfo` and `next-env.d.ts` removed from the working tree; both are
  ignored (`*.tsbuildinfo`, `next-env.d.ts`). `.gitignore` now ignores every `.env*`
  except `.env.example`, plus `.vercel` and the test's `.pg-test-uri`.
- No git remote is configured; nothing was pushed. History: 3 commits preserved,
  this pass adds a fourth.
- Secret scan: no key or token in any tracked file (only `.env.example` placeholders).
