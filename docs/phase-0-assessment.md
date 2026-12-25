# Kendrit & Abhyas — Phase 0 Assessment Report

**Date:** 2026-12-25
**Author:** lead architect / full-stack / QA (assessment only — no application code written)
**Status:** awaiting your approval before Phase 1

Evidence labels used below: **VERIFIED** (read in a document or tested), **ASSUMPTION** (not confirmed), **UNKNOWN** (not enough evidence), **BLOCKED** (needs your input or access).

---

## 1. Files inspected

All six attachments were read in full, line by line.

| File | Lines | Status |
|---|---|---|
| `prd.md` | 217 | Read fully |
| `architecture.md` | 251 | Read fully |
| `ui-ux-guidelines.md` | 192 | Read fully |
| `ai-and-sarvam-integrations.md` | 143 | Read fully |
| `token-factory-master-prompt.md` | 170 | Read fully |
| `0001_initial_schema.sql` | 395 | Read fully and parsed programmatically |

### Files referenced by the brief but NOT attached — BLOCKED

| Expected path | Why it matters |
|---|---|
| `docs/security-privacy.md` | The brief calls it the source of truth for security (Phase 2, Phase 9). Without it the security spec is UNKNOWN. |
| `docs/content-and-evaluation.md` | Defines evaluation rules — mastery bands, mistake categories, quiz scoring, difficulty adaptation (Phase 6). |
| `docs/implementation-roadmap.md` | Defines phase order and acceptance gates. |
| `README.md` | Setup reference. |
| `.env.example` | Variable names and contract. |

The brief requires me to follow these documents. I will not invent their contents. They are needed before Phase 2 (security) and Phase 6 (evaluation) at the latest — and ideally before Phase 1 so the environment variable contract is fixed.

### Repository state

There is no existing repository in this workspace — `/scratch/work` is empty. Nothing to preserve, nothing to overwrite. VERIFIED.

---

## 2. My understanding of the product

Kendrit & Abhyas is a multilingual, student-first AI learning web application. Its purpose is to help a learner keep a calm, consistent study habit without turning learning into a scoreboard: an adaptive AI tutor (ASK), spaced-repetition flashcards (RECALL), topic practice with mistake analysis (TEST), a lightweight teacher workspace (CLASS), and — the signature feature — an AI Learning Companion that keeps an application-owned, evidence-backed memory of the learner and recommends one useful next step with a stated reason.

What makes it distinct from a generic chatbot:

- The learner's memory lives in the database as structured records (observed events, learner-confirmed preferences, AI inferences with evidence and confidence, recommendations) — not in an LLM session.
- The student dashboard is deliberately quiet: greeting, one next step, continue learning, a gentle revision nudge, daily intention, optional focus timer, soft weekly rhythm. No ranks, no percentage tiles, no streak threats.
- Multilingual by design: English, Hindi, Bengali and Tamil interfaces; source text and locale stored separately; no claim of language coverage without verification.
- Teacher visibility is class-level and supportive, not a ranking; private learner conversations are not exposed to teachers by default.
- Security is non-negotiable: Supabase RLS, server-side authorisation, answer keys protected, private storage, no secrets in the browser.

Scope for the MVP (P0): auth + profile, language preference, student dashboard, Token Factory tutor with persisted conversations, learning event log, topic quizzes with mistake capture, FSRS flashcards, basic next-step recommendation, basic teacher class + assignment view, responsive accessible UI, RLS, deployed app. Speech, Document AI, focus timer and PWA are P1. Voice Agents, Content Studio, Cowork are P2 and must stay off the critical path.

---

## 3. External facts I verified today (not from memory)

I verified the Sarvam Token Factory surface against the live official documentation and a live endpoint probe:

| Fact | Evidence | Label |
|---|---|---|
| Chat endpoint is `POST /v2/chat/completions`, OpenAI-compatible; `/v1/chat/completions` is legacy | docs.sarvam.ai → Chat completions | VERIFIED |
| `GET https://api.sarvam.ai/v2/models` returns HTTP 200 with a model list even without a key | live `curl` probe from the sandbox | VERIFIED |
| Model IDs served on `/v2/chat/completions` include `sarvam-105b`, `sarvam-105b-conversations`, `glm5.3`, `glm5.3-flash`, `gemma4`, `deepseekv4.1-flash-1017`, `deepseekv4.1-flash-1214`, `qwen38-27b`; provisioned-throughput models need per-organisation access | docs.sarvam.ai → Chat completions, Models | VERIFIED |
| `sarvam-105b`: 128K context, 10 most-spoken Indian languages + English, native script, romanized and code-mixed input; `sarvam-105b-conversations`: 32K context, reasoning off | docs.sarvam.ai → Sarvam-105B page | VERIFIED |
| Authentication header is `api-subscription-key`; `/v2/chat/completions` also accepts `Authorization: Bearer <key>` | docs.sarvam.ai → Chat completions | VERIFIED |
| Model IDs are case-sensitive; an unknown ID returns `404 not_found_error` | docs.sarvam.ai | VERIFIED |
| `docs.sarvam.ai` is reachable from the sandbox (HTTP 200) | live probe | VERIFIED |
| Speech (Saaras/Bulbul), Document AI, Voice Agents, Content Studio endpoints and limits | not checked yet — Phase 8 item | UNKNOWN |

Note: the documentation also shows model IDs that are not in the brief (e.g. `qwen38-27b`, `deepseekv4.1-flash-1017-interactive`). Model selection is a config decision (`SARVAM_CHAT_MODEL`), so no code should hard-code one. My recommendation: default `sarvam-105b` for the tutor, subject to your approval and a real key test.

---

## 4. Conflicts, gaps and unclear requirements

### 4.1 Conflicts between documents

**C1 — `ai_reports` exists in the architecture's data model, but not in the starter SQL.** `architecture.md` §6 lists `ai_reports` among core entities. The SQL migration has no such table. The PRD requires "Report an incorrect or unsafe response" (ASK) and a teacher "Flagged tutor responses queue". There is currently nowhere to store a report. → Needs your decision: add the table in a new migration (Phase 2 or Phase 4).

**C2 — The architecture entity list omits `quiz_attempts` and `question_responses`, which the SQL has.** The SQL is a superset. I read the SQL as authoritative for the data model and will treat the architecture list as a summary — please confirm.

**C3 — `questions.explanation` is readable by any authenticated user before submission.** The architecture says "Fetch only learner-safe question fields; never send answer keys before submission", but `explanation` sits on the `questions` table, which is readable when `status = 'published'`. A learner could read the explanation (which usually states the answer) without answering. → Fix: move explanation behind `question_answer_keys` (or a second protected table). Needs approval as a schema change.

**C4 — Teachers cannot aggregate class insights under the current RLS.** `learning_events`, `topic_mastery`, `mistake_patterns` are owner-only. The PRD wants class-level topic needs and participation for the teacher. Options: a `SECURITY DEFINER` RPC that returns class-level aggregates only (recommended), or service-role queries in server routes. Needs your decision — it is an access-boundary design choice.

**C5 — Teachers cannot see learner names in their class roster.** `profiles_select_own` restricts profiles to the owner, and `class_members` only exposes `student_id`. A roster needs a policy or an RPC that returns display name for students in the teacher's class. Same decision as C4.

### 4.2 Gaps in the SQL against the PRD

| Gap | PRD reference | Severity |
|---|---|---|
| No `profiles` INSERT policy and no `auth.users` → `profiles` trigger. A signup creates an auth user but no profile row; every `user_id` foreign key then fails. | Auth + profile (P0) | **Blocker for Phase 2** |
| No way to become a teacher: `role` is not writable by the user (correct), but no admin workflow exists to set it. | Teacher sign-in and role-based access | Needs a defined bootstrap |
| No `ai_reports` table (see C1) | Report an unsafe response; flagged queue | High |
| No table or event for daily intention, focus session, quotes, onboarding state | Dashboard requirements; focus timer (P1) | Medium — could live in `learning_events.observed_data` |
| `learning_event_type` enum lacks events the companion needs (`material_viewed`, `card_created`, `recommendation_completed`, …) | Companion memory | Medium — needs an enum extension |
| No Storage bucket or storage policies | Document upload, private storage | Medium — Phase 8 |
| No rate-limit storage or mechanism | Rate limits on expensive routes | High for Phase 4 |
| No `updated_at` triggers; `updated_at` columns never move | — | Low |
| Missing indexes: `class_members(student_id)`, `messages(conversation_id)`, `question_responses(attempt_id)`, `assignments(class_id)`, `learning_events(topic_id)` | — | Low/medium (performance) |
| `mistake_patterns.category` is free text, while the PRD names fixed categories (concept gap, calculation slip, misread, uncertain guess, other) | TEST | Low |
| `preferred_language` is free text with no check against `en/hi/bn/ta` | Multilingual | Low |
| `assignments.question_ids` is `uuid[]` with no referential integrity | — | Low |

---

## 5. Security review of `0001_initial_schema.sql`

I parsed the file: 20 tables, RLS enabled on all 20, 25 policies, 1 function, 0 triggers, 2 grant statements. The file itself says it is a starter and must be reviewed before production — this review is that first pass. **I am not claiming the schema is production-safe.**

### Critical / High

| # | Finding | Why it matters | Suggested fix |
|---|---|---|---|
| S1 | **No profile creation path.** No insert policy, no trigger. | Signup leaves an auth user with no profile; FK inserts fail. | Add a `handle_new_user` trigger (SECURITY DEFINER, fixed `search_path`) that inserts a profile with `role = 'student'` only. |
| S2 | **Learner-owned evidence tables are fully client-writable** — `quiz_attempts`, `question_responses`, `topic_mastery`, `mistake_patterns`, `review_logs`, `learning_events` all use `for all using (user_id = auth.uid())`. A learner can insert `is_correct = true`, set `result_summary`, invent mastery, or fabricate review logs. | The companion's promise is "evidence-backed". If the learner can forge the evidence, mastery and recommendations are not trustworthy. | Decide: (a) server writes with service role + explicit ownership checks in code (recommended for `quiz_attempts`, `question_responses`, `topic_mastery`, `mistake_patterns`), or (b) keep the user-scoped client but revoke column-level UPDATE on server-owned fields (`is_correct`, `result_summary`, `mastery_band`, `confidence`). |
| S3 | **`messages` insert allows `role = 'assistant'` or `'system'`** and does not check that `conversation_id` belongs to the user. | A learner could inject a system/assistant message into their own thread that later enters the prompt (self prompt-injection), or insert a row into another learner's conversation id. | Split the policy: select where own; insert with `role = 'user'` and `exists (select 1 from conversations c where c.id = conversation_id and c.user_id = auth.uid())`. |
| S4 | **`question_responses.attempt_id` ownership is not checked** — the policy only checks `user_id`. | A learner can attach a response row to another learner's attempt id. | Add an ownership `exists` check on `quiz_attempts` in the insert policy, or write via server only. |
| S5 | **`questions.explanation` leaks before submission** (see C3). | Answer leak. | Move `explanation` into `question_answer_keys`, or a second protected table. |
| S6 | **Potential RLS recursion between `classes` and `class_members`.** The `classes` select policy queries `class_members`; the `class_members` select policy queries `classes`. | In PostgreSQL this cyclic policy dependency is likely to raise "infinite recursion detected in policy for relation". **ASSUMPTION — must be tested on a real Postgres before Phase 2 closes.** | Break the cycle with a SECURITY DEFINER helper, or restructure policies. |
| S7 | **`answer_keys_teacher_admin_only` lets any teacher read every answer key, including other teachers' drafts.** | Over-broad; a teacher of class A can read keys for content they do not own. | Scope to own content / own class assignments. |

### Medium

| # | Finding | Fix |
|---|---|---|
| S8 | `class_members` has no update/delete policy: a learner cannot leave a class and a teacher cannot remove a member. | Add teacher-managed delete; leave via server. |
| S9 | No policy lets a teacher or admin create `learning_materials` or `questions` — only SELECT policies exist. Content authoring is impossible under RLS as written. | Add teacher/admin insert/update policies scoped to `created_by = auth.uid()` and `status` transitions. |
| S10 | `classes.join_code` is `text unique` with no entropy rule, no expiry, no attempt throttle. | High-entropy code (≥ 40 bits), optional expiry, server-side throttling, rotate capability. |
| S11 | `classes` has no delete policy; a teacher cannot delete a class. | Add or document as archive-only. |
| S12 | `quiz_attempts` `unique(user_id, idempotency_key)` does not enforce uniqueness when the key is NULL (NULLs are distinct in Postgres). | Make the column NOT NULL on submission, or use a partial unique index. |
| S13 | Policies written without `to authenticated` apply to PUBLIC (includes `anon`). They currently evaluate false for anon because `auth.uid()` is null, but this is implicit. | Add `to authenticated` explicitly. |
| S14 | `revoke update on profiles` only targets `authenticated`; `anon` retains default privileges. | Also revoke from `anon`; verify the project's default privileges. |
| S15 | `current_app_role()` is SECURITY DEFINER and executable by PUBLIC. | Revoke execute from `anon`/PUBLIC, keep `authenticated`. `search_path` is already fixed — good. |
| S16 | `study_recommendations` and `learning_events` are client-writable; a learner can insert a recommendation or event with arbitrary `evidence_event_ids`. | Server-write these, or validate in code. |
| S17 | No admin read path for `profiles` (admin console cannot list users). | Add an admin-scoped policy/RPC. |
| S18 | No audit log for role changes or teacher actions. | Add if the missing `security-privacy.md` requires it. |

### Verified as sound

- RLS is enabled on all 20 tables. VERIFIED by parse.
- Column-level protection of `profiles.role` (revoke + column grant) blocks self-promotion to teacher. VERIFIED.
- Answer keys are in a separate table and have no learner-readable policy. VERIFIED.
- `topic_dependencies` self-reference check constraint is correct. VERIFIED.
- `current_app_role()` sets `search_path`. VERIFIED.
- Ownership checks on `conversations`, `flashcards`, `review_logs`, `study_recommendations` are structurally correct. VERIFIED.

---

## 6. Tools I actually have (confirmed in this environment)

| Capability | Status | Evidence |
|---|---|---|
| Read/write/edit files | Yes | files in `/scratch/work`, `/scratch/output` |
| Shell / terminal | Yes | bash, 300 s foreground, background jobs up to 7200 s |
| Node.js | Yes | 20.20.2 |
| Python | Yes | 3.12.16 |
| npm registry | Yes | `registry.npmjs.org` allowlisted |
| PyPI | Yes | `pypi.org` allowlisted |
| git | Yes | 2.39.5 |
| `gh` CLI | Installed (2.108.0) but **not authenticated** — `gh auth status` returns 401 | GitHub App not connected |
| GitHub read (public HTTPS) | Yes | allowed |
| GitHub write (create repo, push, PR) | **No — BLOCKED** | GitHub App not authorized for this user |
| Headless Chromium | Yes | `chromium` and `chromium-headless-shell` present — responsive/a11y screenshot checks possible |
| Local PostgreSQL server | **No** | `psql` client 15.20 present; no `postgres`/`pg_ctl` binary. RLS tests need an embedded Postgres (e.g. PGlite, or an npm-embedded Postgres) — ASSUMPTION that it installs here; to be verified in Phase 2 |
| Supabase CLI / hosted project access | **No — BLOCKED** | `supabase.com`, `supabase.co`, `api.supabase.com` are NOT on the sandbox egress allowlist. I cannot run migrations or query the project. |
| Vercel deployment | **No — BLOCKED** | `vercel.com`, `api.vercel.com` not allowlisted, `*.vercel.app` denylisted. |
| Sarvam API network | Yes | `.sarvam.ai` allowlisted; `docs.sarvam.ai` 200; `api.sarvam.ai/v2/models` 200 |
| Sarvam API key in sandbox | **No — BLOCKED** | No `SARVAM_API_KEY` present. Real tutor calls need the key stored as an API credential or in the deployment environment. |
| Disk | 56 GB free | `df -h /scratch` |
| Memory limit | 1607 MiB | sandbox header — a Next.js production build may need `NODE_OPTIONS=--max-old-space-size` tuning; flag as a risk for Phase 1 |

---

## 7. Accounts, credentials and permissions needed (never paste secrets in chat)

1. **Sarvam API key** with access to Token Factory (chat completions). Store it as a server-side environment variable in the deployment (`SARVAM_API_KEY`) and, for live tests here, as an API credential on the platform. Also confirm the base URL variable (`SARVAM_BASE_URL`) and chosen `SARVAM_CHAT_MODEL`.
2. **Supabase project** — project URL, anon key (safe for the browser) and service-role key (server only). Plus a way for me to apply migrations: either you run the SQL in the Supabase SQL editor, or you give the sandbox egress to Supabase, or we use a direct database connection string.
3. **Vercel account / project** for deployment (not reachable from here).
4. **GitHub App authorization** for this user, and a repository to push to (or permission to create one).
5. **Admin bootstrap decision** — who becomes the first teacher/admin and by what mechanism.
6. **Optional:** speech/Document AI access if Phase 8 is approved later.

---

## 8. Phased implementation plan

Dependencies are noted; phases run in order. Nothing in Phase 1+ starts until you approve this report.

| Phase | Deliverables | Depends on |
|---|---|---|
| **0 — Assessment** | This report | — |
| **1 — Foundation** | Next.js App Router + TypeScript strict + Tailwind; design tokens from the palette (ivory `#F7F6F2`, navy `#172B3A`, teal `#3E8278`, lavender `#8D83B8`, apricot `#F1D9C5`); typography stack with Devanagari/Bengali/Tamil fallbacks; base UI components (Button, Card, Input, Dialog, Skeleton, EmptyState, Toast); `i18n/` skeleton for en/hi/bn/ta; `.env.example`; `next.config.ts`; lint/typecheck scripts; Vitest setup | missing `.env.example` + `README.md` (can draft from the brief if you approve) |
| **2 — Database & Auth** | Reviewed and corrected migration set (fixes S1–S18, C1, C3); profile-creation trigger; role bootstrap; auth pages; middleware; separate student/teacher authorization tests run against a real Postgres; RLS test matrix (student A, student B, teacher, admin, anon) | the missing `security-privacy.md`; Supabase project access |
| **3 — Student experience** | App shell (sidebar desktop, bottom nav mobile), onboarding, language selection, dashboard in the brief's order (greeting → note → continue → next step → gentle review nudge → weekly rhythm → optional timer/intention), loading/empty/error states, responsive at 360/390/768/1024/1440 | Phase 1, 2 |
| **4 — AI Tutor (ASK)** | `lib/sarvam/token-factory.ts` adapter (endpoint, auth header, timeout, error mapping, model from env); Zod-validated tutor contract (restatement, concept, hint, steps, answer, language, topic_tags, uncertainty_note, suggested_next_action); hint/explain/full-solution modes; conversation persistence; rate limits; safe fallback on provider failure | Phase 2, 3; Sarvam key; rate-limit decision |
| **5 — Learning Companion** | Structured learning events; memory record separation (observed / confirmed / inferred / recommendation) with evidence + confidence; retrieval of recent relevant events; transparent next-step recommendation with reason; stale-inference expiry | Phase 2, 4; decision on embeddings (my recommendation: no embeddings for MVP) |
| **6 — RECALL & TEST** | `ts-fsrs` scheduling with full card state; due queue; review log; quiz flow with server-side grading and protected answer keys; mistake categories; missed question → flashcard; conservative difficulty adaptation | Phase 2; missing `content-and-evaluation.md` for scoring and mastery rules |
| **7 — Teacher workspace (CLASS)** | Class creation, join code (high entropy, throttled), roster, assignments, class-level insights via aggregate-only RPC, flagged-response queue (needs `ai_reports`) | Phase 2, 6; decisions C4, C5 |
| **8 — Optional Sarvam integrations** | Speech STT/TTS adapter; Document AI with private storage + review screen; Voice Agents and Content Studio evaluated only | Phase 4; separate verification of each API; explicit go-ahead per service |
| **9 — QA & deployment** | Typecheck, lint, unit + RLS tests, responsive screenshots, failure handling, secret scan, deployment checklist, deployment steps | Phases 1–7; Vercel access |

---

## 9. Questions I need answered before Phase 1

1. **Missing documents.** Can you attach `security-privacy.md`, `content-and-evaluation.md`, `implementation-roadmap.md`, `README.md` and `.env.example`? Should I wait for them, or draft Phase 1 on the brief alone?
2. **Schema changes.** Do you approve: (a) adding `ai_reports`; (b) moving `questions.explanation` to the protected side; (c) the profile-creation trigger; (d) the S2–S18 fixes — as a new migration `0002_*` rather than editing `0001`?
3. **Evidence write path.** Should learner evidence tables (`quiz_attempts`, `question_responses`, `topic_mastery`, `mistake_patterns`, `review_logs`, `learning_events`) be written only by the server with the service-role client, or stay user-scoped with column-level protection?
4. **Teacher insight access.** Do you approve a `SECURITY DEFINER` RPC that returns class-level aggregates only (no raw learner events), plus a roster RPC returning display names for the teacher's own class?
5. **Role bootstrap.** How does the first teacher/admin get the role — manual SQL by you, a server-side admin route, or an invite flow?
6. **Model choice.** Default `SARVAM_CHAT_MODEL=sarvam-105b`?
7. **Rate limiting.** No extra service is in the architecture. Do you approve a Postgres-backed rate-limit table (no new dependency), or do you want an external service?
8. **Embeddings.** For Phase 5, do you approve recent-event retrieval without embeddings for the MVP?
9. **Access.** Can you provide Supabase project access (or run migrations yourself), the Sarvam key, and GitHub authorization? Without them, Phases 2, 4, 9 are partially blocked.
10. **`0001` handling.** Do I keep `0001_initial_schema.sql` unchanged and put all fixes in `0002`, or rewrite `0001` before it has ever been applied?
