# Sarvam Playground — Implementation Plan

Written after reading the actual repository files on 2026-12-25 (not from the earlier
reports alone).

## 1. Existing implementation (verified in code)

- Next.js 16 App Router, React 19, TypeScript, Tailwind v4 (`src/app/globals.css` `@theme` tokens).
- Supabase Auth + PostgreSQL with RLS. Auth boundary: `src/lib/auth/session.ts`, page/action-level
  checks, `src/proxy.ts` only does a coarse redirect for `PROTECTED_PREFIXES`.
- Student area: `src/app/(app)/{home,ask,recall,practice,journey,settings}`; teacher area:
  `src/app/(teacher)/teacher/*`.
- Existing Sarvam adapter: `src/lib/sarvam/token-factory.ts` — one function
  `createChatCompletion` calling `POST /v2/chat/completions` with the `api-subscription-key`
  header. Typed `SarvamError` with kinds `not_configured | timeout | http | invalid_response | network`.
- Tutor contract: `src/lib/sarvam/tutor-contract.ts` (zod), prompt builder
  `src/lib/sarvam/tutor-prompt.ts`, route `src/app/api/tutor/route.ts` (auth → validate → rate limit →
  call adapter → validate JSON → store).
- Env access in `src/lib/env.ts` (`getSarvamConfig`, `getSupabasePublicEnv`, `getAppUrl`).
- Validation in `src/lib/validation/schemas.ts`; rate limits in `src/lib/rate-limit.ts` (DB-backed).
- Unit tests in `tests/unit/*` (vitest, `server-only` stubbed), DB tests in `tests/db/*`.

## 2. Existing working integrations

- Token Factory chat completion for the ASK tutor (real endpoint, real model id `sarvam-105b`,
  structured JSON contract, retry-once validation).
- Everything else (STT, TTS, Document AI, translation, embeddings, Prism) is **not implemented**.

## 3. Missing integrations

Saaras v4 (STT), Bulbul v4 Flash (TTS), Sarvam Vision / Document AI (parse, extract, split,
classify), Mayura + Sarvam-Translate (translate, transliterate, text-lid), EmbeddingGemma 2,
Sarvam Prism (Decisions API `POST /v2/systemone`), a Playground UI, a Study Scanner, cost
accounting and budget guards, evaluation and the documents listed in the brief.

## 4. Reusable components

- `src/components/ui/{button,card,field,copy-button,icon,error-state,misc}.tsx` — design tokens already
  match the brief (ivory/navy/teal/lavender/apricot).
- `src/lib/log.ts` (`logEvent`), `src/lib/utils/format.ts` (`truncate`), `src/lib/utils/cn.ts`.
- `createChatCompletion` is reused by the playground chat route and by the Study Scanner.

## 5. Dependencies required

None added. The project already has `zod`, `react`, `next`. All new Sarvam calls use `fetch` so
the server bundle stays small and the adapters stay testable with a stubbed `fetch`.

## 6. API architecture

```
Browser (playground pages, client components)
   │  fetch JSON / multipart
   ▼
src/app/api/sarvam/*  (route handlers, nodejs runtime)
   │  validate (zod) → in-memory rate limit → budget guard → adapter
   ▼
src/lib/sarvam/*      (adapters — the only place that knows Sarvam URLs)
   │  api-subscription-key header, timeout, error mapping, usage accounting
   ▼
https://api.sarvam.ai
```

Routes: `status`, `chat`, `speech-to-text`, `text-to-speech`, `document-ai`,
`document-ai/job`, `translate`, `embeddings`, `decisions`.

Every response carries `mode: "real" | "demo"`. Demo responses are produced by
`src/lib/sarvam/demo.ts` and never touch the network. A real-mode failure is returned as an error —
never replaced by demo data.

Playground pages live outside the `(app)` group, so they render without Supabase credentials and
without a session. Student/teacher routes stay protected exactly as before.

## 7. Expected changes

- New: `src/lib/sarvam/{errors,config,client,pricing,saaras,bulbul,document-ai,translation,embeddings,prism,demo,rag}.ts`
- New: `src/lib/sarvam/playground/{usage-meter,budget-guard,temporary-storage,rate-limit,route-kit}.ts`
- New: `src/lib/validation/sarvam-schemas.ts`
- New: `src/app/api/sarvam/**`
- New: `src/app/playground/**`, `src/app/study-scanner/**`, `src/components/playground/**`
- New: `src/components/audio/{listen-button,use-recorder}.ts(x)` and a Listen button in the ASK tutor
- Changed: `src/lib/sarvam/token-factory.ts` (error class shared, streaming, model override,
  `response_format`), `.env.example`, `README.md`
- New tests under `tests/unit/sarvam-*.test.ts`
- New docs: this file, `SARVAM_PLAYGROUND_GUIDE.md`, `SARVAM_API_INTEGRATIONS.md`,
  `SARVAM_CREDIT_USAGE.md`, `SARVAM_EVALUATION_REPORT.md`, `SARVAM_SECURITY_REPORT.md`,
  `STUDY_SCANNER_GUIDE.md`

## 8. Security considerations

- `SARVAM_API_KEY` stays in server modules only; no `NEXT_PUBLIC_` prefix, never returned to the
  browser, never logged (log lines carry api, model, latency, cost only).
- Every request is validated with zod; sizes are capped (JSON body, file bytes, text lengths,
  page counts) before any paid call.
- Budget guard runs server-side from the server's own ledger; client-supplied cost numbers are
  ignored. Requests whose estimate exceeds `SARVAM_MAX_REQUEST_COST_INR` need `confirmed: true`.
- 402 (no credits) and 429 (rate limit) are distinct; neither is retried automatically.
- Uploaded documents are sent to Sarvam only when the user presses the button; nothing is kept
  server-side beyond the short-lived in-memory demo store (bounded, TTL) and nothing is written
  to browser storage.
- No new database tables, no RLS changes, no auth changes.

## 9. Status legend used in the docs

`Implemented` · `Real API tested` · `Mock tested` · `Blocked` · `Planned`.
In this environment no `SARVAM_API_KEY` is configured, so every live call is **Blocked** and the
demo path is what runs; the adapters are covered by unit tests against a stubbed `fetch`.
