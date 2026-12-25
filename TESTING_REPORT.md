# Testing report — Kendrit & Abhyas (hardening pass)

**Date:** 2026-12-25
**Status words used:** `PASS` — executed and verified · `FAIL` — executed and failed ·
`BLOCKED` — could not execute (missing access/credential) · `NOT RUN` — not attempted.

All commands below were run in this environment, on the code in branch `hardening`.

---

## 1. Commands and results

| Command | Result | Detail |
|---|---|---|
| `npm install` | `PASS` | 408 packages installed from the lockfile (Node 20.20.2) |
| `npm run typecheck` (`tsc --noEmit`) | `PASS` | 0 errors, strict mode |
| `npm run lint` (`eslint .`) | `PASS` | 0 errors, 0 warnings |
| `npm run test:unit` | `PASS` | **84 tests** in 8 files |
| `npm run test:db` | `PASS` | **70 tests** in 4 files, PostgreSQL 16.2 |
| `npm run build` | `PASS` | Next.js 16.5.3 production build; 22 routes |
| Runtime smoke test of the built server | `PASS` | see §4 |
| Headless Chromium screenshots | `PASS` | `/login`, `/forgot-password` at 390×844 |

### Unit tests — 84 (was 65, +19)

| File | Tests | Covers |
|---|---|---|
| `fsrs.test.ts` | 7 | scheduling order, jsonb round-trip, corrupt state, due check |
| `mastery.test.ts` | 8 | score/band rules, clamping, row rebuild |
| `mistakes.test.ts` | 6 | category suggestion, confidence progression |
| `recommendations.test.ts` | 8 | priority order, evidence ids, no invented traits |
| `tutor-contract.test.ts` | 14 | JSON extraction, hint-mode answer rule, prompt contents |
| `sarvam-adapter.test.ts` | 7 | **mocked fetch**: endpoint, header, model from env, 401, empty content, timeout, network |
| `i18n-and-validation.test.ts` | 15 | dictionary completeness, input validation, join-code generation |
| `hardening.test.ts` | **19** | `safeNextPath`, `getAppUrl`, due date parsing, empty topic id, join-code spaces, reset schema |

### Database tests — 70 (was 60 before the final review)

| File | Tests | Covers |
|---|---|---|
| `smoke.test.ts` | 3 | migrations 0001–0005 + seed apply; RLS enabled; signup trigger |
| `rls.test.ts` | 43 | isolation, role escalation, answer keys, message roles, recursion, teacher RPCs, assignments, reports, rate limiter, anon, storage |
| `atomic-writes.test.ts` | **21** | `record_card_review` (atomic, ownership, rollback, **compare-and-swap / concurrency**) and `submit_quiz_attempt` (atomic, idempotent, ownership, rollback, partial-attempt upsert, confidence growth, SQL↔TypeScript rule parity) |
| `quiz-consistency.test.ts` | **3** | detection + recovery of pre-0004 partial quiz attempts; idempotent recovery; RPC completion |

These run against a real PostgreSQL 16 with Supabase-shaped stubs
(`tests/db/supabase-stubs.sql`). They are integration tests of the SQL, not of a live
Supabase project.

---

## 2. Bugs fixed and the test that proves it

| Finding | Proof |
|---|---|
| C-1 partial review write | `atomic-writes.test.ts` › "rolls everything back when the review log write fails mid-function" |
| C-1 lost update | row lock in the RPC (`FOR UPDATE`); behaviour is structural, not separately timed |
| C-2 partial quiz submit | `atomic-writes.test.ts` › "rolls everything back when a later step fails mid-function" |
| C-2 duplicate submit | `atomic-writes.test.ts` › "returns already_submitted on a second call and writes nothing more" |
| C-2 foreign attempt / foreign question | "refuses another learner's attempt", "rejects a response for a question that is not in the attempt" |
| H-1 untrusted Origin | `hardening.test.ts` › `safeNextPath` (8), `getAppUrl` (3) |
| H-2 due date | `hardening.test.ts` › "assignment due date" (5) |
| H-3 assignment without topic | `hardening.test.ts` › "startPractice — assignment without a topic" (3) |
| M-1 join code spaces | `hardening.test.ts` › "join code normalisation" (2) |
| M-6 index / rule parity | `atomic-writes.test.ts` › "the SQL helper and the TypeScript rule agree" |
| **C-3 stale review** | `atomic-writes.test.ts` › "rejects a stale revision and writes nothing at all" — a second caller holding revision 0 cannot overwrite revision 1 (state, due date, log and event all unchanged) |
| **C-3 state mismatch** | › "rejects a matching revision whose state does not match (defence in depth)" |
| **C-3 concurrent reviews** | › "two concurrent reviews from the same snapshot: exactly one wins" — two PostgreSQL sessions, same snapshot, result `['conflict', 'ok']`, one review log, revision 1 |
| **C-3 fresh review** | › "accepts the next review when it is calculated from the fresh state" — revision 2 succeeds |

The fixes that are UI behaviour (H-4 reset pages, H-5 intention state, H-6 onboarding
state, H-7 boundaries and skeletons) are verified by typecheck, lint, build and the
runtime smoke test — **not** by a browser E2E test, because no live Supabase project
is available here.

---

## 3. User journeys

The journeys below were specified for this pass. None can be executed end to end
without a Supabase project (auth, database) and a Sarvam key, so every one is
`BLOCKED` for the live run. What *is* verified for each is listed.

### Student journey

| Step | Live E2E | Covered by |
|---|---|---|
| 1. Signup | `BLOCKED` | action code + `signUpSchema`; trigger tested in DB |
| 2. Login | `BLOCKED` | action code + `signInSchema`; role redirect logic |
| 3. Select language | `BLOCKED` | settings/onboarding actions; `preferredLanguage` validation; dictionary tests |
| 4. Ask the tutor | `BLOCKED` | route unit-tested with mocked fetch; contract tests |
| 5. Receive an explanation | `BLOCKED` | tutor contract + prompt tests; structured rendering component |
| 6. Create / review flashcards | `BLOCKED` | FSRS unit tests; `record_card_review` DB tests; column grants tested |
| 7. Complete a quiz | `BLOCKED` | `submit_quiz_attempt` DB tests; mastery unit tests |
| 8. View results | `BLOCKED` | result page reads responses + keys server-side (code review) |
| 9. View progress | `BLOCKED` | `loadLearnerSnapshot` + recommendation unit tests |

### Teacher journey

| Step | Live E2E | Covered by |
|---|---|---|
| 1. Teacher login | `BLOCKED` | `homePathFor(role)`, `requireTeacher` |
| 2. Create class | `BLOCKED` | insert policy + join-code format constraint (DB tests) |
| 3. Enroll students | `BLOCKED` | join is server-only; no client insert policy (DB test) |
| 4. Create assignment | `BLOCKED` | assignment policies + question-list trigger (DB tests); due date now parses (unit test) |
| 5. Review submissions | `BLOCKED` | review queue policy (DB test); report status update (DB test) |
| 6. View class progress | `BLOCKED` | aggregate-only RPCs (DB tests) |

### Security journey (all server-side, all tested)

| Scenario | Result |
|---|---|
| Student reads another student's records | `PASS` — rejected / 0 rows (`rls.test.ts`) |
| Student attempts teacher-only operations | `PASS` — `42501` (`rls.test.ts`) |
| Teacher reads another teacher's class, roster, insights, join code | `PASS` — rejected (`rls.test.ts`) |
| Unauthenticated user calls protected operations | `PASS` — `anon` has no privileges; routes redirect (`rls.test.ts`, smoke test) |
| User tries to write a score, mastery, `is_correct`, `fsrs_state` | `PASS` — `42501` (`rls.test.ts`) |
| User calls an atomic RPC directly | `PASS` — `42501` (`atomic-writes.test.ts`) |

---

## 4. Runtime smoke test (built server, placeholder Supabase URL)

| Request | Result |
|---|---|
| `GET /api/health` | 200, `{supabasePublic:true, supabaseServiceRole:false, sarvam:false}` |
| `GET /login`, `/signup`, `/forgot-password`, `/reset-password` | 200 |
| `GET /home`, `/ask`, `/teacher` when signed out | 307 → `/login` |
| `GET /setup` when configured | 307 → `/` |
| `Strict-Transport-Security` and `X-DNS-Prefetch-Control` headers | present |
| Login page shows "Forgot password?" | present |
| Screenshot `/login` 390×844 | link renders correctly beside the password label |
| Screenshot `/forgot-password` 390×844 | renders correctly |

---

## 5. Not run

| Item | Status | Why |
|---|---|---|
| Live Supabase signup / login / email confirmation / recovery email | `BLOCKED` | no project access |
| One real Sarvam completion (any language) | `BLOCKED` | no `SARVAM_API_KEY` |
| Multilingual live test (en / hi / bn / ta) | `BLOCKED` | needs the API; only the prompt's language instruction and the dictionaries are tested |
| Browser E2E of authenticated screens | `BLOCKED` | needs a project with seeded data |
| Deployment | `BLOCKED` | no Vercel access |
| Load test, penetration test | `NOT RUN` | out of scope for this pass |

---

## 6. How to re-run everything

```bash
npm install
npm run verify      # typecheck → lint → unit tests → production build
npm run test:db     # needs `pip install pgserver` or DATABASE_URL
```


---

## 7. Final review run (2026-12-25, after migration 0005)

| Check | Result |
|---|---|
| `npm run typecheck` | `PASS` — 0 errors |
| `npm run lint` | `PASS` — 0 errors, 0 warnings |
| `npm run test:unit` | `PASS` — 84 tests |
| `npm run test:db` | `PASS` — 70 tests (21 atomic-write, 43 RLS, 3 smoke, 3 quiz-consistency) |
| `npm run build` | `PASS` — production build |

### How the concurrency fix is proven

The concurrency tests use **two separate PostgreSQL connections** (`serviceClient()`
× 2) issuing `record_card_review` in `Promise.all` with the same expected revision 0.
The database serialises them on the row lock; the first commits revision 1, the second
compares its stale revision and returns `conflict`. The test asserts:

- exactly one call returned `ok`, one returned `conflict`;
- `flashcards.fsrs_revision` is 1 (not 2);
- exactly one `review_logs` row exists, and its rating is the winner's;
- the stored state is the winner's (the loser's state was not written).

A second test drives the same path sequentially: review from revision 0 → ok; a stale
call with revision 0 → conflict, card unchanged; a review that re-reads revision 1 →
ok, revision 2. This is the behaviour the UI depends on after `router.refresh()`.

### Not exercised

- The UI path (conflict message + reload) is covered by typecheck, lint and build only —
  a live browser session with a Supabase project is still `BLOCKED`.
- The recovery script was run against the test database only, not a production one.
