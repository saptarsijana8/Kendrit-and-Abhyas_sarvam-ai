# Remaining phases — implementation report (2026-12-25)

Continues from `eba357e`. Three commits on branch `phase-1-playground-credits`
(`abc6dca` Phase 1, `5198f2f` playground gaps + security tests, `0585310` RECALL/TEST
integration, plus the pgvector commit). Nothing was pushed or deployed.

## Milestones

| Milestone | Status |
| --- | --- |
| PLAYGROUND COMPLETE | yes — including the disabled state and the security test suite |
| INTEGRATIONS LIVE-VERIFIED | yes (2026-12-25 live run, 9/9 live tests; not repeated this phase) |
| EDUCATIONAL WORKFLOWS COMPLETE | partial — Study Scanner → RECALL and → TEST are wired; teacher pack and companion are not |
| DATABASE AND SECURITY VERIFIED | yes — 80 DB tests pass on embedded PostgreSQL 16, including 0006 and 0007 |
| READY FOR STAGING | not yet — teacher pack, companion, benchmark and tool calling are open |
| READY FOR PRODUCTION | no |

## What changed

### 1. Playground gaps (commit 5198f2f)

- `SARVAM_ENABLE_PLAYGROUND=false` now closes everything: `src/app/playground/layout.tsx` and
  `src/app/study-scanner/page.tsx` render a "switched off" panel instead of the labs, every
  `/api/sarvam/*` route returns `403 PLAYGROUND_DISABLED` (speech routes included), and the ASK
  tutor hides its Speak/Listen buttons (`voiceEnabled` prop from `ask/[id]/page.tsx`).
- `tests/unit/sarvam-security.test.ts` (12 tests): no `NEXT_PUBLIC_SARVAM*`, no key literal, the
  key is read only in `src/lib/env.ts`, no client component imports a Sarvam server module, no
  `console.*` in Sarvam server code, no secret in the usage ledger, the built client bundle has no
  `api-subscription-key` (skipped when `.next/static` is absent), 403 from all routes when
  disabled, malformed JSON → 400, invalid fields → 400, oversized body → 413, wrong upload type
  → 415, oversized upload → 413, 428 confirmation over HTTP then success.
- Prism requests must carry at least one question (schema refine).

### 2. Study Scanner → RECALL and TEST (commit 0585310)

- `supabase/migrations/0007_flashcards_study_scanner_source.sql` — adds `'study_scanner'` to the
  `flashcards.source_type` check. Additive; rollback in the file header.
- `src/app/(app)/study-scanner/actions.ts`
  - `saveStudyPackAction` — session-checked (`getSession`), zod-validated (1–40 cards), rate
    limited (`createCard`), `user_id` from the session, `fsrs_state = {}`, `due_at = now`,
    `learning_events` rows, recommendation refresh. Never trusts a client user id.
  - `createPracticeTestAction` — validates the questions (`src/lib/study-pack/questions.ts`),
    inserts `questions` (draft, `created_by = student`, `topic_id null`) + `question_answer_keys`
    (`{ correct_index }`) + a `quiz_attempts` row, returns the attempt id. Grading stays with the
    existing server-side `submit_quiz_attempt`.
- Study Scanner UI: **Save to RECALL** on the flashcards (result message + link), and a
  **Generate practice test** block (difficulty 1–5, count 3/5/10, Token Factory JSON-schema
  call with the estimate gate, then `/practice/{attemptId}`).
- RECALL: **Listen** on each card (`ReviewSession` → `ListenButton`), and an in-memory audio
  cache in the TTS route (`src/lib/sarvam/playground/audio-cache.ts`, 16 entries, 30 min, keyed
  by text/language/speaker/codec/voice params) so a repeated Listen costs ₹0.
- Tests: `tests/unit/study-pack-questions.test.ts` (8), `tests/unit/sarvam-audio-cache.test.ts`
  (3), `tests/db/study-scanner.test.ts` (4).

### 3. Persistent RAG (this commit)

- `supabase/migrations/0006_document_chunks.sql` — `document_chunks` table (vector(768), owner
  RLS, HNSW cosine index, `match_document_chunks` security-invoker function).
- `docs/supabase-pgvector.md` — schema, security model, retrieval flow, how to apply, rollback.
- `tests/db/pgvector.test.ts` (6) — owner read/write, nearest-chunk ordering, cross-user
  isolation (direct and via the function), forged insert rejected, anon rejected, dimension and
  content checks.
- Not built: a server action that writes scanner chunks to this table (the scanner is public and
  keeps its index in browser memory).

## Test results (actual)

| Check | Result |
| --- | --- |
| `npx tsc --noEmit` | PASS |
| `npx eslint .` | PASS |
| `npx vitest run` | PASS — 19 files, 181 tests |
| `npx vitest run --config vitest.db.config.mts` | PASS — 6 files, 80 tests (embedded PostgreSQL 16 + pgvector 0.6.2) |
| `npx next build` | PASS — 41 routes |
| Live Sarvam calls this phase | none (no spend) |

## Remaining gaps

1. Teacher Study Pack Generator (`src/app/(teacher)`) — not started.
2. Learning Companion integration — not started.
3. Token Factory tool calling (tools / tool_choice) — not started; the model's support for it has
   not been verified against the live API yet.
4. Benchmark suite and `SARVAM_BENCHMARK_REPORT.md` — not started.
5. Product investigation (Voice Agents, Dubbing, Voice Cloning, Content Studio) — not started.
6. The Study Scanner's earlier steps (parse → pack) still call the API without the estimate
   panel; only the new practice-test step has it.
7. Persisting scanner chunks into `document_chunks` (see `docs/supabase-pgvector.md`).
