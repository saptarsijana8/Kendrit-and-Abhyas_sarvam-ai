# Implementation roadmap — Kendrit & Abhyas

**Status:** created during Phase 0 follow-up (the original document was not supplied).
**Basis:** the phase list in the master prompt, and what was actually built and checked.

Labels: `DONE` (built and verified by a check named below), `PARTIAL`, `NOT BUILT`,
`BLOCKED` (needs an external account or credential).

---

## Phase 0 — Audit — DONE

Deliverable: `docs/phase-0-assessment.md` (also at the repository root as
`phase-0-assessment.md`). It contains the file inventory, the product summary, the
verification of the Sarvam surface, the list of conflicts, the SQL security review
(S1–S18, C1–C5) and the tool inventory.

---

## Phase 1 — Foundation — DONE

| Item | Evidence |
|---|---|
| Next.js 16.5.3 App Router, React 19, TypeScript 5.9 strict (`noUncheckedIndexedAccess`) | `tsc --noEmit` passes |
| Tailwind CSS 4 with the palette as theme tokens | `src/app/globals.css` |
| UI kit: Button, Card, Field, Badge, Skeleton, EmptyState, SubmitButton, Icon, CopyButton | `src/components/ui/*` |
| Typography stack with Devanagari / Bengali / Tamil fallbacks | `--font-sans` in `globals.css` |
| i18n: en / hi / bn / ta dictionaries with English fallback | `src/lib/i18n/dictionary.ts`, tested |
| `.env.example`, `.gitignore`, `next.config.ts` (security headers), `eslint.config.mjs` | files present |
| Scripts: `dev`, `build`, `lint`, `typecheck`, `test`, `test:db`, `verify` | `package.json` |

Note: Google Fonts is not used, because the build environment cannot reach it; the
font stack is system fonts. `RECOMMENDATION` — self-host Inter later if desired.

---

## Phase 2 — Database and auth — DONE (verified on PostgreSQL 16)

| Item | Evidence |
|---|---|
| `0001_initial_schema.sql` preserved unchanged | file |
| `0002_security_and_integrity_fixes.sql` — every Phase 0 finding | file, applied in tests |
| `0004_atomic_learning_writes.sql` — review + quiz submit in one transaction (hardening pass) | file, 14 tests |
| `0005_flashcard_review_concurrency.sql` — compare-and-swap on every review (final review) | file, 7 new tests |
| `0003_storage_policies.sql` | file, applied in tests |
| `supabase/seed.sql` (demo content, labelled) | file, applied in tests |
| Profile trigger, role protection, RLS fixes, RPCs, rate limiter, indexes, triggers | 46 tests in `tests/db/` |
| RLS / authorization tests on real PostgreSQL 16 | `npm run test:db` — 46 passed |
| Cross-user isolation, role escalation, recursion, answer-key, join-code, rate-limit concurrency tests | inside `tests/db/rls.test.ts` |
| Auth pages, sign-up / sign-in / sign-out actions, email callback route, session guards | `src/app/(auth)/*`, `src/app/auth/*`, `src/lib/auth/session.ts` |
| `proxy.ts` (Next 16's middleware) session refresh + coarse redirect | `src/proxy.ts` |

Not verified here: sign-up / sign-in against a live Supabase Auth project (no project
available). `BLOCKED`.

---

## Phase 3 — Student experience — DONE (design verified by screenshot)

App shell (sidebar + bottom nav), dashboard with greeting, daily note, next-step card,
continue learning, gentle review reminder, weekly rhythm dots, daily intention picker,
focus timer. Settings (name, language, intention, join a class). Journey page.
Onboarding card on first run. Loading/empty/error states.

Checks: production build; landing and login rendered in headless Chromium at 1440×900
and 390×844; contrast of the palette computed (WCAG AA, two tokens adjusted — see
`docs/security-privacy.md` and the comments in `globals.css`).

Not verified: authenticated screens could not be rendered without a Supabase project.

---

## Phase 4 — AI tutor (ASK) — DONE (unit-tested; live call BLOCKED)

- `src/lib/sarvam/token-factory.ts` — server-only adapter: `POST /v2/chat/completions`,
  `api-subscription-key`, `model` from `SARVAM_CHAT_MODEL`, timeout, typed errors.
- `src/lib/sarvam/tutor-contract.ts` — Zod contract + mode rules (hint mode must not
  reveal the answer).
- `src/lib/sarvam/tutor-prompt.ts` — bounded prompt; retrieved material quoted and
  marked as reference.
- `src/app/api/tutor/route.ts` — auth → validate → rate limit → ownership → context →
  call → validate (one corrective retry) → store messages + event.
- UI: conversation list, new-question form, chat with structured replies, "Save for
  revision", "Report this answer".
- Tests: `tests/unit/tutor-contract.test.ts` (14), `tests/unit/sarvam-adapter.test.ts`
  (7, fetch mocked: 401, empty content, timeout, network failure, model from env).

Not verified: one real completion against the Sarvam API. `BLOCKED` on `SARVAM_API_KEY`.

---

## Phase 5 — Learning Companion — DONE

`learner-context.ts` (recent events, mastery, mistakes, due cards, weekly rhythm),
`recommendations.ts` (5 ordered rules, evidence ids), `persist-recommendation.ts`,
`/journey` with observed / noticed / preferences / recommendations.
Tests: `tests/unit/recommendations.test.ts` (8). Embeddings deliberately not used
(decision 8); the retrieval module is the single extension point.

---

## Phase 6 — RECALL and TEST — DONE (logic tested; UI not exercised live)

- RECALL: FSRS via `ts-fsrs` 6.0.1, due queue, review session, review log, event,
  manual card creation, "save from tutor answer", "save from mistake".
- TEST: attempt runner (one question per screen, confidence), server-side grading,
  result screen with explanation, mistake category selector, missed question → card.
- Tests: `tests/unit/fsrs.test.ts` (7), `mastery.test.ts` (8), `mistakes.test.ts` (6).

---

## Phase 7 — Teacher workspace — DONE (policies tested)

Teacher dashboard, create class with generated join code, rotate code, roster with
names (RPC), class insights (aggregate RPC), weekly class activity (RPC), assignments
create / remove, materials create / publish, questions create (key + explanation),
question status, review queue with status updates.

Policies and RPCs covered by `tests/db/rls.test.ts` (class scope, roster, insights,
assignment trigger, report visibility).

---

## Phase 8 — Optional Sarvam integrations — NOT BUILT

Speech (Saaras / Bulbul), Document AI, Voice Agents, Content Studio are not
implemented. Only the private storage bucket and its policies exist, so a future
upload flow starts from a safe base. Each needs a separate verification of endpoint,
authentication, language coverage and access before coding.

---

## Hardening pass (after Phase 9) — DONE

Independent audit of the delivered MVP: `AUDIT_REPORT.md` (2 critical, 7 high, 11 medium,
7 low, 5 improvements), fixes in `FIXES_AND_IMPROVEMENTS.md`, posture in
`SECURITY_AUDIT.md`, results in `TESTING_REPORT.md`. Unit tests 65 → 84, database tests
46 → 60.

## Phase 9 — QA and deployment — PARTIAL

Done: `tsc --noEmit`, ESLint, 65 unit tests, 46 database tests, production build,
runtime smoke test of the built server (`/`, `/login`, `/signup`, `/setup`,
`/api/health`, redirects for `/home`, `/ask`, `/teacher`), headless screenshots.

Not done: deployment (`BLOCKED` — no Vercel/Supabase access from the build
environment), end-to-end browser flows with real accounts, load test, audit log.

---

## Remaining work, in priority order

1. Create the Supabase project, apply 0001–0009 in order + seed, run `npm run test:db` against
   it, create the first admin (README §6).
2. Add `SARVAM_API_KEY` and make one real tutor call; check latency and token usage.
3. Sign up two students and one teacher and walk the flows once on a phone.
4. Decide the `UNRESOLVED` items listed in `docs/content-and-evaluation.md` and
   `docs/security-privacy.md` (pass mark, difficulty weighting, pattern dismissal,
   join-code expiry, audit logging).
5. Deploy to Vercel; verify redirect URLs and secrets in the host settings.
