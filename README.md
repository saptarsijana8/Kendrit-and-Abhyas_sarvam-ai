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
| **Sarvam Playground** | `/playground` — a developer dashboard for every Sarvam API the project uses: Token Factory, Saaras v4, Bulbul v4 Flash, Document AI (Parse / Extract / Split / Classify), Mayura + Sarvam-Translate, EmbeddingGemma 2 and Sarvam Prism. Each page runs in **Real API mode** or **Demo mode** (a labelled local sample, no credits). Works without Supabase or a login. |
| **AI Study Scanner** | `/study-scanner` — upload a PDF or photo, edit the extracted text, get a revision pack (summary, concepts, definitions, notes, FAQs, practice questions, quiz, flashcards), a searchable passage index with grounded answers, a translation and a spoken summary. |
| **Voice in ASK** | A **Speak** button in the composer (Saaras v4 → transcript you review before sending) and **Listen to this answer** under every tutor reply (Bulbul v4 Flash). |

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
| `SARVAM_PLAYGROUND_IMPLEMENTATION_PLAN.md` | what existed before, what was missing, the architecture of the playground |
| `SARVAM_PLAYGROUND_GUIDE.md` | how to use `/playground`, real vs demo mode, how to add a call |
| `SARVAM_API_INTEGRATIONS.md` | endpoint, model, request/response shape and status of every Sarvam integration |
| `SARVAM_CREDIT_USAGE.md` | current rates in ₹, the budget shares, how the guard behaves |
| `SARVAM_EVALUATION_REPORT.md` | what was run, what passed, what is blocked, what was not verified |
| `SARVAM_SECURITY_REPORT.md` | key handling, input limits, cost abuse, uploads and privacy |
| `STUDY_SCANNER_GUIDE.md` | the Study Scanner steps, cost per run and limits |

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
│   │   ├── 0005_flashcard_review_concurrency.sql   compare-and-swap on every review
│   │   ├── 0006_document_chunks.sql                persistent RAG store (pgvector, RLS)
│   │   ├── 0007_flashcards_study_scanner_source.sql  source_type 'study_scanner'
│   │   ├── 0008_profile_creation_reliability.sql   signup trigger + profile backfill
│   │   └── 0009_api_role_grants.sql               table grants for new Supabase projects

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

- Node.js 24+ (`ts-fsrs` 6 requires it; the app also builds and passes its tests on 20.20.2, with an npm engine warning), npm 10
- A Supabase project (free tier is enough)
- For the AI tutor: a Sarvam API key with Token Factory access
- For the database tests: CPython 3.9–3.12 with `pgserver` installed (embedded
  PostgreSQL 16), or a PostgreSQL 16+ database you control via `DATABASE_URL`

---

## 5. Run it locally

```bash
npm install
cp .env.example .env.local      # then fill it in (see §6)
npm run dev                     # http://localhost:3000
```

Without Supabase env vars the app shows `/setup` with the steps below; nothing is
faked.

### 5.0 Quick local demo (no keys needed)

```bash
npm install
npm run local                   # http://localhost:3000
```

This starts an in-memory test database and the app with the right local values.
Saved data lives only in memory and disappears on restart. There is no AI tutor
in this mode (no Sarvam key). It is for clicking through the pages. For the
full app, use a real Supabase project and Sarvam key as described below.

### 5.1 Set up Supabase

1. Create a project at supabase.com.
2. In **SQL Editor**, run these files in order, each in one go:
   1. `supabase/migrations/0001_initial_schema.sql`
   2. `supabase/migrations/0002_security_and_integrity_fixes.sql`
   3. `supabase/migrations/0003_storage_policies.sql`
   4. `supabase/migrations/0004_atomic_learning_writes.sql`
   5. `supabase/migrations/0005_flashcard_review_concurrency.sql`
   6. `supabase/migrations/0006_document_chunks.sql` (needs the `vector` extension)
   7. `supabase/migrations/0007_flashcards_study_scanner_source.sql`
   8. `supabase/migrations/0008_profile_creation_reliability.sql`
   9. `supabase/migrations/0009_api_role_grants.sql`
   10. `supabase/seed.sql` — **demo content**, replace it with real curriculum later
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
| `SARVAM_API_KEY` | **server only** | optional; enables the tutor, the playground's real API mode and voice |
| `SARVAM_BASE_URL` | server | default `https://api.sarvam.ai` |
| `SARVAM_CHAT_MODEL` | server | default `sarvam-105b` |
| `SARVAM_ENABLE_PLAYGROUND` | server | default `true`; `false` turns off the playground pages, `/study-scanner`, every `/api/sarvam/*` route (speech included) and the Speak / Listen buttons in ASK |
| `SARVAM_DAILY_BUDGET_INR` | server | local daily budget in ₹ (IST); unset or empty = ₹20 (`DEFAULT_DAILY_BUDGET_INR`) |
| `SARVAM_MAX_REQUEST_COST_INR` | server | a request estimated above this asks for confirmation; default `5` |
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
| `npm test` | 206 unit tests in 23 files (no database, no network; one bundle check skips until `npm run build` has run) |
| `npm run test:db` | 80 database tests: RLS, authorization, atomic writes, review concurrency, rate limiter, Study Scanner cards (0007), pgvector ownership (0006) |
| `npm run verify` | typecheck → lint → unit tests → production build |

### How the database tests work

`npm run test:db` starts an **embedded PostgreSQL 16** (`tests/db/embedded-postgres.py`,
needs `pgserver` installed in CPython 3.9–3.12), creates a fresh `kendrit_test` database, installs small
Supabase stand-ins (`tests/db/supabase-stubs.sql`: the `auth` and `storage` schemas,
`auth.uid()`, the `anon` / `authenticated` / `service_role` roles and default
privileges), applies 0001 → 0002 → 0003 → seed, then runs every test as a real
`authenticated` user, an `anon` visitor or `service_role`.

Install the test server with `py -3.11 -m pip install pgserver`. If that Python
isn't the `python3` on your `PATH`, set `PYTHON` to its executable path before
running `npm run test:db`.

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

1. Create the Supabase project; apply 0001–0009 in order and the seed; run `npm run test:db`
   against it.
2. Add `SARVAM_API_KEY`; make one real tutor call and check the reply and latency.
3. Promote the first admin (`scripts/bootstrap-admin.sql`).
4. Sign up two students and one teacher; walk ASK → save a card → RECALL → TEST →
   join a class → assignment → review queue on a phone.
5. Deploy to Vercel and set the redirect URL.
6. Decide the open product questions listed in `docs/content-and-evaluation.md`
   (`UNRESOLVED` items).

Not built (Phase 8, optional): Voice Agents, Content Studio, Dubbing and Instant Voice
Cloning. Speech in/out, Document AI, translation, embeddings and Prism are built in the
Sarvam Playground and the Study Scanner — they are **blocked only on `SARVAM_API_KEY`**.
The private storage bucket and its policies are in place so a future upload flow starts
from a safe base.

For the playground specifically:

7. Add `SARVAM_API_KEY` to the server and open `/playground`; run one small real call per
   page (the cheapest tour is in `SARVAM_CREDIT_USAGE.md`, about ₹1 in total).
8. Set `SARVAM_DAILY_BUDGET_INR` to your usable balance before the demo.

---

## 11. Verified here / not verified

**Ran and passed in the build environment**

- `tsc --noEmit` — clean
- `eslint .` — clean
- `npm test` — 206 unit tests (FSRS, mastery, mistakes, recommendations, tutor
  contract, Sarvam adapter with mocked fetch: 401 / empty / timeout / network,
  validation, i18n, join codes, safe redirects, due-date parsing)
- `npm run test:db` — 80 database tests against PostgreSQL 16 (cross-user isolation,
  role escalation, answer-key protection, message role rules, RLS recursion, teacher
  RPC scoping, join-code flow, rate-limit concurrency, storage policies, anon access,
  the two atomic write functions with forced-failure rollback tests, and the
  flashcard review compare-and-swap under concurrent callers)
- `npm run build` — production build, all routes dynamic where they need a session
- Runtime smoke test of the built server: `/`, `/login`, `/signup` return 200;
  `/home`, `/ask`, `/teacher` redirect to `/login` when signed out; `/api/health` OK
- Headless Chromium screenshots of the landing and login pages at 1440×900 and 390×844
- `npm run build` with the playground: 39 routes; `/playground`, its 7 module pages and
  `/study-scanner` render with **no Supabase env** (HTTP 200 each, checked on the built
  server)
- Playground demo flow over HTTP: status, chat, speech to text, text to speech,
  translate, embeddings, decisions, Document AI submit → status → results; and
  `503 SARVAM_NOT_CONFIGURED` for a real call with no key
- Budget guard over HTTP: a 10-page advanced Extract returns `428 CONFIRMATION_REQUIRED`
  (₹25 estimate) and proceeds once confirmed
- Unit tests for the new adapters, pricing, budget guard, chunking/retrieval and
  schemas: 41 tests (stubbed `fetch`)
- Phase 1 (credit protection + demos): pre-request estimate route, `/playground/voice-classroom`,
  `/playground/multilingual`, ₹20 default daily budget; 21 new tests (estimate, both flows with
  mocked Sarvam, audio duration, budget edge cases)
- `npm run test:live` — 9 live API tests passed (Token Factory chat / streaming / JSON schema,
  Mayura, language ID, EmbeddingGemma 2, Prism, Bulbul → Saaras round trip, Document AI Parse);
  about ₹2.5 of estimated spend for the whole verification

**Not verified (no access)**

- Sign-up / sign-in against a live Supabase Auth project
- The authenticated screens rendered with real data (they need a project)
- Model quality: answer correctness, OCR accuracy on real scans, WER, retrieval hit-rate —
  one small live call per API proves the wiring, not the quality
- Live calls for Extract / Split / Classify, Sarvam-Translate and transliteration
- The `test:db` suite for this change (no schema change was made)
- The migrations applied to a live Supabase project (tested on PostgreSQL 16 with
  Supabase-shaped stubs instead)
- Deployment

---

## 12. Sarvam Playground and Study Scanner

A dedicated, Supabase-free area for the whole Sarvam AI ecosystem. Open
`http://localhost:3000/playground` (no login, no database).

![Playground overview](docs/screenshots/playground-overview.png)

### Architecture

```text
Browser — /playground/*, /study-scanner, ASK voice buttons
   │   fetch JSON / multipart (never sees SARVAM_API_KEY)
   ▼
src/app/api/sarvam/*            guard (rate limit) → zod → cost estimate → budget guard
   │                            → adapter → recordUsage → JSON with mode: "real" | "demo"
   ▼
src/lib/sarvam/*  (adapters)    client.ts (timeout, error map, Retry-After), pricing.ts,
   │                            token-factory, saaras, bulbul, document-ai, translation,
   │                            embeddings, prism, rag, demo
   ▼
https://api.sarvam.ai           header: api-subscription-key
```

- Playground pages live outside the `(app)` route group: no session, no Supabase.
- `src/lib/sarvam/playground/` holds the local usage ledger, budget guard, in-memory rate
  limit and the bounded demo-job store.
- The usage ledger is a **local estimate** of what this server sent today; it is not the
  Sarvam account balance.

### API integration matrix

| Product | Model / operation | Status |
|---|---|---|
| Token Factory chat | `sarvam-105b` (+ streaming, JSON mode, JSON schema) | Implemented · Mock tested · **Real API tested** |
| Saaras v4 | `saaras:v4` 5 output modes | Implemented · Mock tested · **Real API tested** (transcribe) |
| Bulbul v4 Flash | `bulbul:v4-flash` persona voices | Implemented · Mock tested · **Real API tested** |
| Document AI | `sarvam-vision-v1` Parse / Extract / Split / Classify + job polling | Implemented · Mock tested · **Parse: real API tested**; Extract/Split/Classify: not called live |
| Mayura | `mayura:v1` | Implemented · Mock tested · **Real API tested** |
| Sarvam-Translate | `sarvam-translate:v1` | Implemented · Mock tested · live: not called |
| Transliteration · Language ID | `/transliterate`, `/text-lid` | Implemented · Mock tested · **Language ID: real API tested**; transliteration: not called live |
| EmbeddingGemma 2 | `embeddinggemma-2` | Implemented · Mock tested · **Real API tested** |
| Sarvam Prism | `sarvam-prism` | Implemented · Mock tested · **Real API tested** |
| Instant Voice Cloning · Dubbing · Voice Agents · Content Studio | — | **Planned / not started** |

"Mock tested" = a unit test with a stubbed `fetch`. "Real API tested" = one small live call per
integration on 2026-12-25 (`npm run test:live`); results and latencies are in
`SARVAM_EVALUATION_REPORT.md` §3. The full endpoint list, request shapes and error mapping are in
`SARVAM_API_INTEGRATIONS.md`.

### Demo instructions

1. `npm run dev`, open `/playground`. With no key the status card says *No API key* and the
   labs start in **Demo mode** — every answer is labelled `DEMO MODE` and nothing is charged.
2. Walk `/playground/token-factory` → `/playground/saaras` → `/playground/bulbul` →
   `/playground/document-ai` → `/playground/translation` → `/playground/embeddings` →
   `/playground/prism`.
3. Open `/study-scanner` and run Scan → Generate revision pack → Index for search →
   Search passages → Answer with sources → Translate summary → Listen to summary.
4. Add `SARVAM_API_KEY` (and optionally `SARVAM_DAILY_BUDGET_INR`) to `.env.local`, restart,
   and switch one page to **Real API mode**. The cheapest first tour (about ₹1) is in
   `SARVAM_CREDIT_USAGE.md`.

![Token Factory playground](docs/screenshots/playground-token-factory.png)

![Study Scanner on a phone](docs/screenshots/study-scanner-mobile.png)

### Three demonstration workflows

| Demo | Steps | APIs |
|---|---|---|
| Voice classroom (`/playground/voice-classroom`) | Speak or upload → transcript (editable) → answer → Listen, each step with status, latency and cost | Saaras v4 → Token Factory → Bulbul v4 Flash |
| AI Study Scanner | Upload PDF → Parse → revision pack + quiz + flashcards → index → search → grounded answer → translate → audio | Document AI → Token Factory → EmbeddingGemma 2 → Mayura → Bulbul |
| Multilingual learning (`/playground/multilingual`) | Ask in Hindi → answer → translate to Bengali → listen to both versions side by side | Token Factory → Mayura → Bulbul |

### Cost controls

- Before a paid call the page shows a cost estimate (API, model, operation, input size, ₹,
  remaining daily budget) from `POST /api/sarvam/estimate`; nothing is sent until you confirm.
- The daily ceiling is ₹20 by default (`SARVAM_DAILY_BUDGET_INR`), with shares of
  15 / 10 / 10 / 25 / 10 / 5 / 5 % and a 20 % reserve.
- Above `SARVAM_MAX_REQUEST_COST_INR` (default ₹5) the page asks to confirm (`428`).
- No automatic retries; 402 and 429 are shown, not retried. Limits are enforced before the
  call. Details: `SARVAM_CREDIT_USAGE.md`.
