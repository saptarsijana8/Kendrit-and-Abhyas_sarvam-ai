# Sarvam Evaluation Report

Date: 2026-12-25. Environment: the build sandbox for this repository. No `SARVAM_API_KEY` was
available, so **no live Sarvam call was made** and no accuracy or latency claim about Sarvam models
is made here.

## 1. What was run

| Check | Command | Result |
| --- | --- | --- |
| TypeScript | `npx tsc --noEmit` | PASS (0 errors) |
| ESLint | `npx eslint .` | PASS (0 problems) |
| Unit tests | `npx vitest run` | PASS — 13 files, 137 tests (existing 96 + new 41) |
| Production build | `npx next build` | PASS — 39 routes, playground pages static |
| Playground pages without Supabase | `next start` + HTTP GET on each page | PASS — all 9 pages return 200 |
| Demo-mode API flow | HTTP calls to `/api/sarvam/*` with `demo: true` | PASS (see §2) |
| Real-mode API flow | HTTP calls to `/api/sarvam/*` without a key | PASS as designed — `503 SARVAM_NOT_CONFIGURED`, never demo data |
| Budget confirmation | Document AI extract advanced, 10 pages | PASS — `428 CONFIRMATION_REQUIRED` at ₹25, then reaches the key check when confirmed |
| Live Sarvam API | — | **NOT RUN — blocked: no API key** |

Note: `npm run test:unit` could not start in this sandbox with the default worker pool because the
process has a 1.5 GB virtual-memory limit (`Fatal process OOM … CodeRange`). Running the same suite
after `ulimit -v unlimited` and `--no-file-parallelism` passed. This is a sandbox limit, not a code
problem.

## 2. Demo-mode flows verified over HTTP (running `next start`)

| Request | Observed |
| --- | --- |
| `GET /api/sarvam/status` | `configured:false`, model ids, empty ledger, budget `null` ceilings |
| `POST /api/sarvam/chat {demo:true}` | `mode:"demo"`, `[DEMO]` reply, null token usage, cost estimate |
| `POST /api/sarvam/chat` (real, no key) | `503 {"error":"SARVAM_NOT_CONFIGURED"}` |
| `POST /api/sarvam/text-to-speech {demo:true}` | `mode:"demo"`, `audio/wav`, 10,728-byte base64 WAV |
| `POST /api/sarvam/speech-to-text` (wav, demo) | `mode:"demo"`, transcript, `languageCode` |
| `POST /api/sarvam/translate {demo:true}` | `mode:"demo"`, `translatedText`, ₹0.01 estimate for 5 chars |
| `POST /api/sarvam/embeddings {demo:true}` | `mode:"demo"`, 768 dimensions, 2 vectors |
| `POST /api/sarvam/decisions {demo:true}` | `mode:"demo"`, choice answer with probabilities summing to 1 |
| `POST /api/sarvam/document-ai` (PDF, demo) → `…/job` status → results | job id, `completed`, Parse result with 2 pages of blocks |

## 3. Unit tests added

| File | Tests | What they prove |
| --- | --- | --- |
| `tests/unit/sarvam-pricing.test.ts` | 7 | token estimate, chat/STT/TTS/translation/embedding/Prism/Document AI cost formulas |
| `tests/unit/sarvam-budget.test.ts` | 7 | ledger totals, IST day key, allocation shares sum to 100, daily cap, category cap, confirmation, no-cap mode |
| `tests/unit/sarvam-adapters.test.ts` | 18 | request URL, header, body/fields for every adapter; 402 vs 429 mapping; local limit guards; Document AI job paths |
| `tests/unit/sarvam-rag.test.ts` | 12 | chunking with overlap and page markers, cosine/dot, ranking, duplicate pairs, Parse blocks → Markdown, grounded prompt rules |
| `tests/unit/sarvam-schemas.test.ts` | 10 | validation limits per API and the demo-mode responses |

These tests stub `global.fetch`; they prove the request shape we send and the parsing we do, **not**
that Sarvam accepts it.

## 4. Reproducible evaluation suite (for when a key is available)

The brief asks for a small evaluation suite with manually verified reference examples. That part
is **not built** — it needs real API responses to mean anything. Planned shape:

| Case | Input | Reference | Metrics |
| --- | --- | --- | --- |
| Chat, English | 3 short questions from a verified textbook page | hand-written answer | success rate, latency, estimated cost, answer match |
| Chat, Hindi / Bengali / Tamil | the same questions | native-language answer | language correctness, script correctness |
| Code-mixed | "photosynthesis ka formula batao" | expected reply language | code-mix handling |
| OCR | one printed page + one handwritten line | manually typed text | character error rate, page count |
| Translation | 5 sentences × 4 languages | reviewed translations | BLEU or human rating |
| Transcription | 5 clips (en/hi/bn/ta) | manual transcript | WER |
| Audio | 5 sentences | — | duration, latency, ₹ per 100 chars |
| Retrieval | 10 questions over a 2-page note | known answer page | top-4 hit rate |
| Grounded answer | same 10 questions | reference answer | groundedness (cited passage contains the answer) |

No accuracy percentage is claimed anywhere in this repository.

## 5. Limitations

- Every live integration is **BLOCKED** on `SARVAM_API_KEY`. Setting the key on the server is the
  only step needed; no code change is required.
- `test:db` (Supabase/Postgres tests) was not run — it needs a database, and this work added no
  schema changes.
- The Document AI result parsing for `blocksToMarkdown()` is written against the documented JSON
  shape and tested with a fixture; the exact key names in a live Parse response are unverified.
- Model behaviour (answer quality, OCR accuracy, transcription accuracy) was not observed.
