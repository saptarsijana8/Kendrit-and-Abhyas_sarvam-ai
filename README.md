# Kendrit & Abhyas

A calm, multilingual AI learning companion for students — ask a question, revise gently,
practise with purpose. Built with Next.js 16 (App Router), TypeScript strict, Tailwind
CSS 4, Supabase (Auth, PostgreSQL with Row Level Security, Storage), `ts-fsrs` for
spaced repetition, Zod for validation and Sarvam Token Factory as the LLM.

> **Status:** the complete MVP (P0) is implemented and checked locally. It has **not**
> been deployed, and no live Supabase project or Sarvam key has been connected yet —
> see [What still needs a human](#10-what-still-needs-a-human).

---

## 1. What is in it

| Area | What a learner can do |
|---|---|
| **ASK** | Ask a question; the tutor gives a **hint first**, then explains once you switch mode. Structured replies (restatement, idea, hint, steps, answer, uncertainty note). Conversations are saved. Save any answer as a revision card, or report a bad one. |
| **RECALL** | A daily queue of due flashcards, FSRS scheduling, Again / Hard / Good / Easy, a full review history. Add your own cards, or turn a tutor answer or a missed question into one. |
| **TEST** | Topic quizzes and teacher assignments, one question per screen, optional confidence, **server-side grading**, an explanation for every question, and a mistake category you can correct. |
| **CLASS** | A teacher creates a class with a generated 8-character join code, sees a roster, class-level topic insights (counts, never names), weekly class activity, assignments, materials and practice questions, and a queue of reported tutor answers. |
| **Companion** | The dashboard shows one next small step with an honest reason taken from your own history; `/journey` shows what you have done, what has been *noticed* (labelled as a guess, with confidence), your confirmed preferences and past suggestions. |
| **Home** | Greeting, a daily note, "continue learning", a gentle review reminder, a quiet 7-dot weekly rhythm, a daily intention and a focus timer. No ranks, no percentages, no streak warnings. |
| **Languages** | English, हिन्दी, বাংলা, தமிழ் for the interface and for tutor replies (per-conversation). |
| **Account** | Sign up, sign in, sign out, and password reset (email link → new password). |

Design follows `docs/ui-ux-guidelines.md`: warm ivory, deep navy, muted teal, subtle
lavender and apricot, generous whitespace, restrained motion, WCAG AA contrast.

---

## 2. Documentation

Everything in `docs/` is the source of truth:

| File | What it covers |
|---|---|
| `docs/prd.md`, `docs/architecture.md`, `docs/ui-ux-guidelines.md`, `docs/ai-and-sarvam-integrations.md`, `docs/token-factory-master-prompt.md` | the original project documents (unchanged) |
| `docs/phase-0-assessment.md` | the audit: file inventory, conflicts, the SQL security review (findings S1–S18, C1–C5) |
| `docs/security-privacy.md` | what the app actually enforces, the access model, what is not verified |
| `docs/content-and-evaluation.md` | scoring, mastery, mistake analysis, FSRS and recommendation rules |
| `docs/implementation-roadmap.md` | what is done, what is partial, what is blocked |
| `AUDIT_REPORT.md` | the hardening audit: findings C-1 … I-5 with severity |
| `SECURITY_AUDIT.md` | the security posture after the hardening pass, and remaining risks |
| `FIXES_AND_IMPROVEMENTS.md` | each finding → the fix → the file → the test |
| `TESTING_REPORT.md` | every command run, with PASS / FAIL / BLOCKED / NOT RUN |

---

## 3. Project structure

```text
kendrit-abhyas/
├── docs/                              source-of-truth documents
├── supabase/
│   ├── migrations/
│   │   ├── 0001_initial_schema.sql           starter schema (unchanged)
│   │   ├── 0002_security_and_integrity_fixes.sql
│   │   ├── 0003_storage_policies.sql
│   │   ├── 0004_atomic_learning_writes.sql   review + quiz submit in one transaction
│   │   └── 0005_flashcard_review_concurrency.sql   compare-and-swap on every review
│   └── seed.sql                       clearly labelled demo content
├── scripts/bootstrap-admin.sql        manual first-admin step
├── src/
│   ├── proxy.ts                       Next 16 proxy: session refresh + coarse redirect
│   ├── app/
│   │   ├── page.tsx                   landing
│   │   ├── setup/page.tsx             shown while env vars are missing
│   │   ├── (auth)/login, signup       auth pages
│   │   ├── auth/actions.ts            sign up / in / out server actions
│   │   ├── auth/callback/route.ts     email-confirmation callback
│   │   ├── (app)/                     student area (layout = app shell)
│   │   │   ├── home/                  dashboard + actions
│   │   │   ├── ask/                   tutor: list, new question, [id] conversation
│   │   │   ├── recall/                flashcards + review
│   │   │   ├── practice/              topics, [attemptId] runner + results
│   │   │   ├── journey/               companion view
│   │   │   └── settings/              preferences, join a class
│   │   ├── (teacher)/teacher/         dashboard, classes/[id], content, review
│   │   └── api/tutor/route.ts         tutor endpoint
│   │   └── api/health/route.ts        readiness probe
│   ├── components/                    ui, navigation, student, tutor, recall, practice, teacher
│   └── lib/
│       ├── env.ts                     environment access
│       ├── supabase/{server,client,admin}.ts
│       ├── auth/session.ts            getSession / requireSession / requireTeacher
│       ├── validation/schemas.ts      every Zod schema
│       ├── sarvam/                    token-factory adapter, tutor contract, prompt
│       ├── learning/                  fsrs, mastery, mistakes, recommendations, learner-context
│       ├── rate-limit.ts              PostgreSQL-backed limiter
│       ├── i18n/dictionary.ts         en / hi / bn / ta
│       └── utils/                     join-code, greeting, format, cn
├── tests/
│   ├── unit/                          84 pure-logic tests
│   └── db/                            70 RLS / authorization / atomic-write tests on PostgreSQL 16
├── .env.example
└── package.json
```

---

## 4. Requirements

- Node.js 20.19+ (tested on 20.20.2), npm 10
- A Supabase project (free tier is enough)
- For the AI tutor: a Sarvam API key with Token Factory access
- For the database tests: `pip install pgserver` (embedded PostgreSQL 16), or a
  PostgreSQL 16+ database you control via `DATABASE_URL`

---

## 5. Run it locally

```bash
npm install
cp .env.example .env.local      # then fill it in (see §6)
npm run dev                     # http://localhost:3000
```

Without Supabase env vars the app shows `/setup` with the steps below; nothing is
faked.

### 5.1 Set up Supabase

1. Create a project at supabase.com.
2. In **SQL Editor**, run these files in order, each in one go:
   1. `supabase/migrations/0001_initial_schema.sql`
   2. `supabase/migrations/0002_security_and_integrity_fixes.sql`
   3. `supabase/migrations/0003_storage_policies.sql`
   4. `supabase/migrations/0004_atomic_learning_writes.sql`
   5. `supabase/migrations/0005_flashcard_review_concurrency.sql`
   6. `supabase/seed.sql` — **demo content**, replace it with real curriculum later
3. In **Authentication → URL Configuration**, add `http://localhost:3000/auth/callback`
   (and the production equivalent) to the redirect URLs.
4. Copy the three keys from **Project Settings → API** into `.env.local`:
   `NEXT_PUBLIC_SUPABASE_URL`, `NEXT_PUBLIC_SUPABASE_ANON_KEY`,
   `SUPABASE_SERVICE_ROLE_KEY`.

### 5.2 Optional: turn on the tutor

Add `SARVAM_API_KEY` to `.env.local`. `SARVAM_CHAT_MODEL` defaults to `sarvam-105b`
(verified against the official model list on 2026-12-25) — set it to any other model ID
from `GET https://api.sarvam.ai/v2/models` to switch. `SARVAM_BASE_URL` defaults to
`https://api.sarvam.ai`.

Without the key the tutor route answers `503 AI_NOT_CONFIGURED` and the UI shows
"The AI tutor is not available right now. Your saved cards still work." Everything else
keeps working.

---

## 6. Environment variables

| Variable | Where | Notes |
|---|---|---|
| `NEXT_PUBLIC_APP_URL` | browser + server | public URL of the app, used in auth emails; falls back to the request Host header when unset |
| `NEXT_PUBLIC_SUPABASE_URL` | browser + server | project URL |
| `NEXT_PUBLIC_SUPABASE_ANON_KEY` | browser + server | protected by RLS |
| `SUPABASE_SERVICE_ROLE_KEY` | **server only** | bypasses RLS; required for any saved data |
| `SARVAM_API_KEY` | **server only** | optional; enables the tutor |
| `SARVAM_BASE_URL` | server | default `https://api.sarvam.ai` |
| `SARVAM_CHAT_MODEL` | server | default `sarvam-105b` |
| `DATABASE_URL` | tests only | a PostgreSQL the db tests may reset |

Never prefix a secret with `NEXT_PUBLIC_`. `GET /api/health` tells you which pieces are
configured (booleans only).

### First administrator (manual, once)

1. Sign up through the app with the account that should be admin.
2. Edit the email in `scripts/bootstrap-admin.sql` and run it in the SQL editor.
3. A teacher is promoted the same way: `update public.profiles set role = 'teacher'
   where id = '<user id>';`

There is no public admin-registration route.

---

## 7. Scripts

| Command | What it does |
|---|---|
| `npm run dev` | dev server |
| `npm run build` / `npm start` | production build / serve |
| `npm run typecheck` | `tsc --noEmit` (strict) |
| `npm run lint` | ESLint (Next core-web-vitals + TypeScript) |
| `npm test` | 84 unit tests (no database, no network) |
| `npm run test:db` | 70 database tests: RLS, authorization, atomic writes, review concurrency, rate limiter |
| `npm run verify` | typecheck → lint → unit tests → production build |

### How the database tests work

`npm run test:db` starts an **embedded PostgreSQL 16** (`tests/db/embedded-postgres.py`,
needs `pip install pgserver`), creates a fresh `kendrit_test` database, installs small
Supabase stand-ins (`tests/db/supabase-stubs.sql`: the `auth` and `storage` schemas,
`auth.uid()`, the `anon` / `authenticated` / `service_role` roles and default
privileges), applies 0001 → 0002 → 0003 → seed, then runs every test as a real
`authenticated` user, an `anon` visitor or `service_role`.

Set `DATABASE_URL` to run the same tests against your own PostgreSQL instead. The
database is dropped and recreated — never point it at production.

---

## 8. How the security model works (short version)

- Reads of learner-owned rows are isolated by **RLS** (`select own`).
- Writes to authoritative evidence — quiz attempts, responses, mastery, mistake
  patterns, review logs, learning events, recommendations — are **server-controlled**:
  the client role has no write privilege on those tables; Server Actions authenticate
  the caller, verify ownership, and only then write with the service-role client.
- The two multi-step writes (a flashcard review, a quiz submission) are single
  PostgreSQL functions — `record_card_review` and `submit_quiz_attempt` — that lock the
  row and commit everything together, so a partial write cannot happen.
- A review is compare-and-swap: the caller sends the `fsrs_revision` and state it
  calculated from; the function rejects a stale calculation with `conflict` and writes
  nothing (migration 0005).
- Answer keys and explanations live in a separate table that learners cannot read;
  grading happens server-side.
- Teacher reads that must cross the learner boundary go through narrow
  `SECURITY DEFINER` functions (`get_class_roster`, `get_class_topic_insights`,
  `get_class_weekly_activity`, `get_class_join_code`) that re-check `auth.uid()` and
  class ownership.
- Rate limits are atomic rows in PostgreSQL (`consume_rate_limit`).
- The full detail, including what is **not** verified, is in `docs/security-privacy.md`.

---

## 9. Deploy (Vercel + Supabase)

1. Push this repository to GitHub.
2. Import it in Vercel; framework preset: Next.js. No build changes needed.
3. Add the environment variables from §6 in Vercel → Project → Settings → Environment
   Variables (mark the service role key and Sarvam key as sensitive).
4. Add `https://<your-domain>/auth/callback` to the Supabase redirect URLs.
5. Deploy, then open `/api/health` and confirm the checks are `true`.
6. Follow the deployment checklist in `docs/security-privacy.md` §7 — in particular,
   run `npm run test:db` against the production database and test with two student
   accounts and one teacher account.

---

## 10. What still needs a human

Nothing in this list can be done from the build environment (no access to Supabase,
Sarvam or Vercel there):

1. Create the Supabase project; apply 0001–0003 and the seed; run `npm run test:db`
   against it.
2. Add `SARVAM_API_KEY`; make one real tutor call and check the reply and latency.
3. Promote the first admin (`scripts/bootstrap-admin.sql`).
4. Sign up two students and one teacher; walk ASK → save a card → RECALL → TEST →
   join a class → assignment → review queue on a phone.
5. Deploy to Vercel and set the redirect URL.
6. Decide the open product questions listed in `docs/content-and-evaluation.md`
   (`UNRESOLVED` items).

Not built (Phase 8, optional): speech in/out, Document AI uploads, Voice Agents,
Content Studio. The private storage bucket and its policies are in place so a future
upload flow starts from a safe base.

---

## 11. Verified here / not verified

**Ran and passed in the build environment**

- `tsc --noEmit` — clean
- `eslint .` — clean
- `npm test` — 84 unit tests (FSRS, mastery, mistakes, recommendations, tutor
  contract, Sarvam adapter with mocked fetch: 401 / empty / timeout / network,
  validation, i18n, join codes, safe redirects, due-date parsing)
- `npm run test:db` — 70 database tests against PostgreSQL 16 (cross-user isolation,
  role escalation, answer-key protection, message role rules, RLS recursion, teacher
  RPC scoping, join-code flow, rate-limit concurrency, storage policies, anon access,
  the two atomic write functions with forced-failure rollback tests, and the
  flashcard review compare-and-swap under concurrent callers)
- `npm run build` — production build, all routes dynamic where they need a session
- Runtime smoke test of the built server: `/`, `/login`, `/signup` return 200;
  `/home`, `/ask`, `/teacher` redirect to `/login` when signed out; `/api/health` OK
- Headless Chromium screenshots of the landing and login pages at 1440×900 and 390×844

**Not verified (no access)**

- Sign-up / sign-in against a live Supabase Auth project
- The authenticated screens rendered with real data (they need a project)
- One real Sarvam completion
- The migrations applied to a live Supabase project (tested on PostgreSQL 16 with
  Supabase-shaped stubs instead)
- Deployment
