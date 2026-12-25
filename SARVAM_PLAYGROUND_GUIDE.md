# Sarvam Playground — Guide

The playground lives at `/playground` and needs **no Supabase setup and no login**. It is the
fastest way to see every Sarvam integration the project uses, with the exact request and the exact
response.

## Pages

| Page | What it does | API |
| --- | --- | --- |
| `/playground` | Connection status, model ids, local budget and usage ledger | — |
| `/playground/token-factory` | Chat completions: system + user prompt, temperature, max tokens, streaming, JSON mode, JSON-schema structured output | `POST /v2/chat/completions` |
| `/playground/saaras` | Record (≤ 30 s) or upload audio, pick language and output mode, edit the transcript, send it to the tutor | `POST /speech-to-text` |
| `/playground/bulbul` | Text → speech with a v4 persona voice, play and download the audio | `POST /text-to-speech` |
| `/playground/document-ai` | Parse / Extract / Split / Classify a PDF or image, poll the job, read and download the result | `POST /doc-ai/v1/job/{op}` |
| `/playground/translation` | Translate (Mayura or Sarvam-Translate), transliterate, identify language | `POST /translate`, `/transliterate`, `/text-lid` |
| `/playground/embeddings` | Embed texts, compare similarity, search a passage index, find near-duplicates | `POST /v2/embeddings` |
| `/playground/prism` | Yes/no, choice and score questions with probabilities | `POST /v2/systemone` |
| `/playground/voice-classroom` | Record or upload speech → transcript → AI answer → spoken answer, step by step with status, latency and cost | `POST /speech-to-text` → `POST /v2/chat/completions` → `POST /text-to-speech` |
| `/playground/multilingual` | Ask in Hindi → answer → translate to Bengali → listen to both versions side by side | `POST /v2/chat/completions` → `POST /translate` → `POST /text-to-speech` |
| `/study-scanner` | Upload notes → revision pack → searchable index → translation → audio | all of the above |

## When the playground is switched off

`SARVAM_ENABLE_PLAYGROUND=false` closes the playground and the Study Scanner: the pages show a
short "switched off" explanation instead of the labs, and every `/api/sarvam/*` route (including
speech-to-text and text-to-speech) answers `403 PLAYGROUND_DISABLED`. The ASK tutor hides its
Speak and Listen buttons in that case. The rest of the app is unaffected.

## Cost estimate before every paid call

Pressing an action button in **Real API mode** first calls `POST /api/sarvam/estimate` (free, no
Sarvam call) and shows a panel: API, model, operation, input size, estimated ₹, the daily budget
with what is left, and what would remain after this request. The call happens only after
**Confirm and send**. Demo mode skips the panel. See `SARVAM_CREDIT_USAGE.md` for the budget rules.

## Real API mode and Demo mode

Every page has one switch:

- **Real API mode** — the browser calls `/api/sarvam/*`; the server adds `SARVAM_API_KEY` and calls
  Sarvam. Responses are labelled **REAL API**.
- **Demo mode** — the route returns a locally generated sample labelled **DEMO MODE**, with
  `mode: "demo"` in the JSON. No network call, no credits.

Rules the code enforces:

- A demo response is never shown as a real one: the badge and the `mode` field always come from the
  server.
- A failed real call returns an error (`SARVAM_NOT_CONFIGURED`, `SARVAM_INSUFFICIENT_QUOTA`, …).
  It is never replaced by demo data.
- With no `SARVAM_API_KEY` the labs start in Demo mode automatically (after `/api/sarvam/status`
  reports `configured: false`).

## Running it

```bash
cp .env.example .env.local     # add SARVAM_API_KEY
npm install
npm run dev                    # http://localhost:3000/playground
```

The playground works with `NEXT_PUBLIC_SUPABASE_URL` unset: it is outside the `(app)` route group
and uses no session.

## Budget and cost display

- Every response shows the processing time and an **estimated** cost in ₹ from the published
  pay-as-you-go rates (`src/lib/sarvam/pricing.ts`).
- `SARVAM_DAILY_BUDGET_INR` sets a local daily ceiling; the shares are Token Factory 15%, Saaras 10%,
  Bulbul 10%, Document AI 25%, Translation 10%, Embeddings 5%, Prism 5%, and a 20% reserve.
- A request estimated above `SARVAM_MAX_REQUEST_COST_INR` (default ₹5) returns
  `CONFIRMATION_REQUIRED` (HTTP 428); the page then offers a **Confirm and send** button.
- The dashboard says "local estimate" everywhere. No account balance is invented — Sarvam has no
  documented balance endpoint.

## Adding a new Sarvam call

1. Put the HTTP call in `src/lib/sarvam/<product>.ts` and use `sarvamCall()` from `client.ts`.
2. Add a zod schema in `src/lib/validation/sarvam-schemas.ts`.
3. Add a route under `src/app/api/sarvam/<name>/route.ts`: `guardPlayground` → `readJsonBody` →
   parse → cost estimate → `checkBudget` → adapter → `recordUsage`.
4. Add a demo branch (`demo: true`) in `src/lib/sarvam/demo.ts`.
5. Add a unit test with a stubbed `fetch`.

## Known limits

- Every integration has been called once against the live API (2026-12-25) and parsed correctly;
  the results are in `SARVAM_EVALUATION_REPORT.md` §3. Quality was not benchmarked.
- `sarvam-105b` runs with reasoning on by default and the reasoning tokens count towards
  `max_tokens`: with a small budget the answer can be cut off (`finish_reason: "length"`). Keep
  `max_tokens` at 200+ for short answers, 512 (the default here) or more for explanations.
- The usage ledger is per server process and in-memory; it resets on restart.
- The passage index in `/playground/embeddings` and `/study-scanner` lives in browser memory only.
