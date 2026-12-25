# Fixes and improvements — hardening pass

**Date:** 2026-12-25
**Branch:** `hardening` (on top of the delivered `34ebedb`)
**Finding IDs** refer to `AUDIT_REPORT.md`.

---

## A. What changed, by finding

### CRITICAL

| ID | Problem | Fix | Files | Verified by |
|---|---|---|---|---|
| C-1 | Flashcard review wrote card state, review log and event as three separate statements; two were unchecked; concurrent reviews could overwrite each other | New `record_card_review` RPC: `SELECT … FOR UPDATE` on the card, ownership check, all three writes in one transaction. The action now makes one call | `supabase/migrations/0004_atomic_learning_writes.sql`, `src/app/(app)/recall/actions.ts` | 5 DB tests incl. forced mid-function failure → nothing persisted |
| C-2 | Quiz submit wrote six things separately; a partial failure left an attempt impossible to finish; concurrent submits could double-grade | New `submit_quiz_attempt` RPC: locks the attempt, returns `already_submitted`, validates question ids, computes totals from the inserted rows, writes responses + result + event + mastery + mistakes atomically | `supabase/migrations/0004_atomic_learning_writes.sql`, `src/app/(app)/practice/actions.ts` | 8 DB tests incl. rollback test, idempotency, foreign attempt, out-of-attempt question |
| C-3 | The review RPC locked the row but accepted a state calculated from a snapshot it never compared — two tabs could lose an update | Migration 0005: `flashcards.fsrs_revision` counter + compare-and-swap on (revision, state); `conflict` returned and nothing written on mismatch; action + UI handle the conflict by reloading | `supabase/migrations/0005_flashcard_review_concurrency.sql`, `src/app/(app)/recall/actions.ts`, `src/components/recall/review-session.tsx`, `src/app/(app)/recall/page.tsx`, `src/lib/i18n/dictionary.ts` | 5 DB tests incl. two concurrent clients from the same snapshot |

### HIGH

| ID | Problem | Fix | Files |
|---|---|---|---|
| H-1 | `emailRedirectTo` built from the client `Origin` header | `resolveAppUrl()`: `NEXT_PUBLIC_APP_URL` when set, else Host/X-Forwarded-Host (never `Origin`). Callback redirects only to `safeNextPath()` | `src/app/auth/actions.ts`, `src/lib/env.ts`, `src/lib/utils/redirect.ts`, `src/app/auth/callback/route.ts`, `.env.example` |
| H-2 | Assignment due date always failed validation (`datetime-local` value rejected by `z.string().datetime()`) | Schema accepts the form string; `parseDueAt()` converts to an ISO instant and reports an unreadable value | `src/lib/validation/schemas.ts`, `src/app/(teacher)/teacher/actions.ts` |
| H-3 | Assignment without a topic could never be started (`topicId=""` rejected as uuid) | `startPracticeSchema` preprocesses `""` → `null` | `src/lib/validation/schemas.ts` |
| H-4 | No password reset | `/forgot-password` + `/reset-password` pages, two actions, callback handles `next` and `token_hash`, link on the login page | `src/app/auth/actions.ts`, `src/app/auth/callback/route.ts`, `src/app/(auth)/forgot-password/page.tsx`, `src/app/(auth)/reset-password/page.tsx`, `src/app/(auth)/login/page.tsx` |
| H-5 | Daily intention reported success when the write failed | Action returns `{ saved }` / `{ error }`; picker is a client component using `useActionState` | `src/app/(app)/home/actions.ts`, `src/components/student/daily-intention.tsx`, `src/app/(app)/home/page.tsx` |
| H-6 | Onboarding ignored the update error and still recorded completion | Action returns a state; the completion event is written only after a successful update; card shows the error | `src/app/(app)/home/actions.ts`, `src/components/student/onboarding-card.tsx` |
| H-7 | No error boundaries, no loading states | `error.tsx` at root + both app groups + `global-error.tsx`; shared `ErrorState`; 12 `loading.tsx` skeletons | `src/app/error.tsx`, `src/app/global-error.tsx`, `src/app/(app)/error.tsx`, `src/app/(teacher)/error.tsx`, `src/components/ui/error-state.tsx`, `src/components/ui/page-skeleton.tsx`, `src/app/**/loading.tsx` |

### MEDIUM

| ID | Fix | Files |
|---|---|---|
| M-1 | Join code normalised with `normaliseJoinCode` (spaces/dashes accepted). The normaliser no longer truncates — a 9-character code now fails validation instead of matching its first 8 | `src/lib/validation/schemas.ts`, `src/lib/utils/join-code.ts` |
| M-2 | A failed first-message insert now deletes the empty conversation | `src/app/(app)/ask/actions.ts` |
| M-3 | New rate-limit buckets: conversation 30/h, card create 120/h, practice start 60/h (also a new `rate_limited` message on `/practice`) | `src/lib/rate-limit.ts`, `src/app/(app)/ask/actions.ts`, `src/app/(app)/recall/actions.ts`, `src/app/(app)/practice/actions.ts`, `src/app/(app)/practice/page.tsx` |
| M-4 | Tutor route checks and logs the event-insert, title-update and assistant-store errors | `src/app/api/tutor/route.ts` |
| M-5 | `logEvent()` — one JSON line per tutor completion (model, mode, latency, tokens, outcome, retried). No content, no user id | `src/lib/log.ts`, `src/app/api/tutor/route.ts` |
| M-6 | `mistake_patterns_lookup_idx (user_id, topic_id, category) where status in (…)` | `supabase/migrations/0004_atomic_learning_writes.sql` |
| M-7 | Teacher actions check and log write errors (rotate code, delete class, remove member, delete assignment, publish material, question status) | `src/app/(teacher)/teacher/actions.ts` |
| M-8 | HSTS + `X-DNS-Prefetch-Control` headers | `next.config.ts` |
| M-9 | Skip link, `lang` attribute from the chosen language, `role="alert"` on the new errors | `src/app/(app)/layout.tsx`, `src/app/(teacher)/layout.tsx` |
| M-10, M-11 | Accepted and documented in the audit | — |

### LOW / IMPROVEMENT

- L-4: the conversation page finds the last user message in one reverse pass.
- L-6: the mistake-confidence rule now exists in SQL too; a DB test asserts it equals the TypeScript rule for 1–8 observations.
- I-1: `tests/unit/hardening.test.ts` — 19 tests for redirects, app URL, due date, empty topic, join code, reset schema.
- I-2: `tests/db/atomic-writes.test.ts` — 14 tests for the two RPCs and the helper functions.
- I-3: `src/lib/log.ts`.
- I-4: `NEXT_PUBLIC_APP_URL` in `.env.example` and `src/lib/env.ts`.
- I-5: `AUDIT_REPORT.md`, `SECURITY_AUDIT.md`, `FIXES_AND_IMPROVEMENTS.md`, `TESTING_REPORT.md`; README and docs updated.

---

## B. New files

| File | Purpose |
|---|---|
| `supabase/migrations/0004_atomic_learning_writes.sql` | `record_card_review`, `submit_quiz_attempt`, `mistake_confidence`, `mistake_status`, lookup index |
| `src/lib/log.ts` | structured logging helper |
| `src/lib/utils/redirect.ts` | `safeNextPath` |
| `src/components/ui/error-state.tsx` | shared error boundary UI |
| `src/components/ui/page-skeleton.tsx` | shared loading skeleton |
| `src/app/error.tsx`, `src/app/global-error.tsx`, `src/app/(app)/error.tsx`, `src/app/(teacher)/error.tsx` | route error boundaries |
| `src/app/(auth)/forgot-password/page.tsx`, `src/app/(auth)/reset-password/page.tsx` | password reset UI |
| `src/app/**/loading.tsx` (12 files) | loading states |
| `tests/db/atomic-writes.test.ts`, `tests/unit/hardening.test.ts` | regression tests |
| `AUDIT_REPORT.md`, `SECURITY_AUDIT.md`, `TESTING_REPORT.md`, `FIXES_AND_IMPROVEMENTS.md` | this pass's documents |

## C. Migration 0004 — reason, data safety, rollback

**Why:** C-1, C-2, M-6. **Data safety:** additive only — new functions and one index.
No table, column or row is changed or removed. Existing data is untouched.
**Rollback:**

```sql
drop function if exists public.submit_quiz_attempt(uuid, uuid, jsonb, jsonb, jsonb);
drop function if exists public.record_card_review(uuid, uuid, smallint, jsonb, timestamptz, jsonb, jsonb);
drop function if exists public.mistake_confidence(integer);
drop function if exists public.mistake_status(integer);
drop index if exists public.mistake_patterns_lookup_idx;
```

Rolling back the SQL alone would break the two server actions — roll back the code
commit together with it.

## D. Behaviour changes a user might notice

- A wrong join code typed with spaces now works (it used to fail).
- Assignments with a due date can now be created (they could not before).
- Practice on an assignment without a topic now starts (it could not before).
- "Forgot password?" link on the sign-in page.
- A failed intention save now shows an error instead of silently doing nothing.
- If a page throws, there is a "Try again" button instead of a blank error page.
- New limits: 30 conversations/hour, 120 new cards/hour, 60 practice starts/hour.

## E. Not changed

The architecture, stack, RLS model, feature set, design system, Sarvam adapter contract
and the existing 46 database + 65 unit tests are unchanged and still pass.
