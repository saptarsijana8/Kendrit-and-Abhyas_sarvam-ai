# Sarvam Evaluation Report

Date: 2026-12-25. Environment: the build sandbox. A `SARVAM_API_KEY` was supplied later the same
day, so **every integration was exercised once against the live API** (see §3).

## 1. What was run

| Check | Command | Result |
| --- | --- | --- |
| TypeScript | `npx tsc --noEmit` | PASS (0 errors) |
| ESLint | `npx eslint .` | PASS (0 problems) |
| Unit tests | `npx vitest run` | PASS — 16 files, 158 tests (Phase 1 adds 21: estimate, both flows, audio, budget edge cases) |
| Live API tests | `npm run test:live` (opt-in, real calls) | PASS — 9 tests, ~6 s |
| Production build | `npx next build` | PASS — 39 routes, playground pages static |
| Playground pages without Supabase | `next start` + HTTP GET on each page | PASS — all 9 pages return 200 |
| Demo-mode API flow | HTTP calls to `/api/sarvam/*` with `demo: true` | PASS |
| Real-mode API flow over HTTP | HTTP calls to `/api/sarvam/*` with the key | PASS — see §3 |
| Budget confirmation | Document AI extract advanced, 10 pages | PASS — `428 CONFIRMATION_REQUIRED` at ₹25, then proceeds when confirmed |
| `test:db` | — | NOT RUN (needs a database; no schema change in this work) |

Note: `npm test` could not start in this sandbox with the default worker pool because the process
has a 1.5 GB virtual-memory limit (`Fatal process OOM … CodeRange`). After `ulimit -v unlimited` and
`--no-file-parallelism` the same suite passed. That is a sandbox limit, not a code problem.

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

## 3. Live API results (2026-12-25, real calls, one small request per integration)

Run with `npm run test:live` (tests/live/sarvam-live.test.ts) and, for the route-level checks, over
HTTP against `next start` with the key on the server.

| Integration | Request | Result | Latency | Notes |
| --- | --- | --- | --- | --- |
| Token Factory chat | `sarvam-105b`, short prompt, `max_tokens` 64 | PASS — 87 tokens, content returned | 463 ms | `finish_reason: "length"` at 64: see the note below |
| Token Factory chat | `max_tokens` 200 | PASS — 116 tokens, `finish_reason: "stop"` | 340 ms | |
| Token Factory streaming | `stream: true`, `stream_options.include_usage` | PASS — deltas + final `done` with usage (118–140 tokens) | 396 ms | SSE parsed; the usage chunk arrived last |
| Token Factory structured | `response_format: json_schema` | PASS — valid JSON `{"fact": "…"}` | 161 ms | 26 prompt / 21 completion tokens |
| Saaras v4 | transcribe a WAV produced by Bulbul, `language_code: en-IN` | PASS — transcript exactly "The capital of India is New Delhi." | 190 ms | round trip Bulbul → Saaras |
| Bulbul v4 Flash | `shubh_enhi_ads`, `en-IN`, 34 chars, WAV | PASS — 84,716-byte RIFF/WAVE | 323 ms | |
| Mayura | `auto` → `hi-IN`, formal, 38 chars | PASS — "प्रकाश संश्लेषण पौधे के लिए भोजन बनाता है।" | 1,178 ms | detected source `en-IN` |
| Language ID | Devanagari input | PASS — `hi-IN` / `Deva` | 641 ms | |
| EmbeddingGemma 2 | 2 documents, task prefix applied | PASS — 768 dimensions, unit length | 104 ms | 28 prompt tokens |
| Sarvam Prism | one `noul` + one `choice` question | PASS — 0.92 "yes", `concept_gap` 0.95 | 104 ms | probabilities returned |
| Document AI Parse | 2-page PDF, `output_format: md`, `language: en-IN` | PASS — `pending` → `completed` in one poll, 2/2 pages | submit 190 ms, status 67 ms | result JSON: `documents[].pages[].blocks[]` with `text`, `layout_tag`, `reading_order`, `bbox_norm` |

`blocksToMarkdown()` was run against the captured live Parse result: 2 pages, 2 blocks, page markers
correct. That confirms the field names it reads (`page_num`, `blocks[].text`, `layout_tag`,
`reading_order`).

**Estimated spend for the whole verification:** about ₹2.5, almost all of it two Document AI Parse
jobs (₹1.00 + ₹0.50) — see `SARVAM_CREDIT_USAGE.md`. Estimates come from the published rates.

### Finding: `sarvam-105b` spends `max_tokens` on reasoning

With `max_tokens: 64` the reply was cut off (`finish_reason: "length"`) because the model used the
budget for `reasoning_content` before writing `content`. `sarvam-105b` runs with reasoning on by
default (effort `low`) and the docs list `reasoning_effort: "none"` as the way to turn it off. The
playground default is 512 tokens, which is enough for short answers; the Study Scanner asks for
2,048. For one-line answers set 200+ or `reasoning_effort: "none"`.

### Not verified live

- Extract, Split and Classify (only Parse was called, to keep the spend down).
- Sarvam-Translate (`sarvam-translate:v1`), transliteration.
- Hindi / Bengali / Tamil outputs beyond the one Hindi translation and the language-ID call.
- Quality judgements: answer correctness, OCR accuracy on real scans, WER. Nothing below is claimed.

## 4. Reproducible evaluation suite

The opt-in live suite (`tests/live/sarvam-live.test.ts`, `npm run test:live`) is the reproducible
core: one assertion per integration, a hand-built 1-page PDF, a Bulbul → Saaras round trip, and a
JSON-schema check. It skips itself when `SARVAM_API_KEY` is not set and never runs in `npm test`.

A quality benchmark (reference answers, WER, retrieval hit-rate, groundedness) is **not built** — it
needs reviewed reference data that does not exist in this repository. No accuracy percentage is
claimed anywhere.

## 5. Limitations

- Live results are from one small request per API on one day; they are not a benchmark.
- The usage ledger is per server process and in-memory; the spend above is summed from the runs.
- In the sandbox, Node's `fetch` ignores `HTTPS_PROXY`, so live calls there needed a local proxy
  shim (`--import` preload, not part of the repository). On a normal machine no shim is needed.


## 6. Phase 1 update — credit protection and the two demo flows (2026-12-25, later)

| Check | Result |
| --- | --- |
| `npx tsc --noEmit` | PASS |
| `npx eslint .` | PASS |
| `npx vitest run` | PASS — 16 files, 158 tests (21 new) |
| `npx next build` | PASS — 41 routes, including `/api/sarvam/estimate`, `/playground/voice-classroom`, `/playground/multilingual` |
| Pages on the built server | 200 for all 11 playground pages and `/setup` |
| `POST /api/sarvam/estimate` (live server) | 200, `Token Factory · sarvam-105b · chat · ₹0.0129 · budget ₹20 · left ₹20`; ledger stayed at 0 requests |
| Browser click test (headless Chromium) | Demo answer shown; real-mode click opened the estimate panel with API/model/operation/input/₹/budget; Cancel closed it; no page errors |
| Live Sarvam calls in this phase | **None** — the estimate route is pure; the flow tests stub `fetch` |

New tests: `tests/unit/sarvam-estimate.test.ts` (12), `tests/unit/sarvam-flows.test.ts` (5: both
demo flows with a stubbed upstream + the shared budget guard across all seven paid routes),
`tests/unit/sarvam-audio.test.ts` (2), and two extra cases in `tests/unit/sarvam-budget.test.ts`.
