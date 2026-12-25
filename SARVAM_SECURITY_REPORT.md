# Sarvam Integration — Security Report

Scope: the new playground (`src/app/playground`, `src/app/study-scanner`, `src/app/api/sarvam/*`) and
the new voice buttons in ASK. Date: 2026-12-25.

## 1. Secret handling

| Check | Result |
| --- | --- |
| `SARVAM_API_KEY` has no `NEXT_PUBLIC_` prefix and is read only in `src/lib/env.ts` (server) | PASS |
| Every adapter module imports `server-only`, so importing one from a client component fails the build | PASS |
| Built client chunks contain the header name `api-subscription-key` | PASS — 0 files (only server chunks do) |
| Built client chunks contain the string `SARVAM_API_KEY` | Only inside a user-facing error message ("SARVAM_API_KEY is not set on the server"); no value |
| `/api/sarvam/status` returns the key | No — it returns `configured: true/false` only |
| Keys or request bodies written to logs | No — the playground records `{api, model, operation, ok, estimatedCostInr, latencyMs, status, errorKind}` only |
| Real credentials in tracked files | None — `.env.example` has placeholders only; `.env.local` is git-ignored |

## 2. Input validation and limits

All JSON bodies go through zod (`src/lib/validation/sarvam-schemas.ts`); multipart fields are parsed
with the same schemas. Limits enforced **before** any paid call:

| Limit | Value | Where |
| --- | --- | --- |
| JSON body | 200 KB | `readJsonBody` |
| Chat prompt | 8,000 chars user, 4,000 system, `max_tokens` ≤ 8,192 | `sarvamChatSchema` |
| Bulbul text | 2,500 chars | `sarvamTtsSchema` + `bulbul.ts` |
| Translate | Mayura 1,000 / Sarvam-Translate 2,000 chars | `sarvamTranslateSchema` + `translation.ts` |
| Transliterate / language ID | 1,000 chars | same |
| Embeddings | 1–64 texts, 20,000 chars each | `sarvamEmbeddingsSchema` |
| Prism | ≤ 10 questions, choice ≥ 2 options, score 2–10 levels | schema + `prism.ts` |
| Document AI | PDF/PNG/JPEG/TIFF/WebP, 15 MB, 10 pages, 20 categories | route + `document-ai.ts` |
| Audio | WAV/MP3/M4A/OGG/FLAC/AAC/WebM, 10 MB, 30 s | route + `saaras.ts` |
| Model ids, voice ids, language codes | allow-listed (unknown values rejected) | `catalogue.ts` |

## 3. Cost abuse

- The budget guard reads the **server's** ledger; the request body has no cost or spend field, and
  client-supplied numbers are ignored.
- A request above `SARVAM_MAX_REQUEST_COST_INR` needs `confirmed: true` (HTTP 428 first).
- The ledger records the refusal too, so a client cannot hide attempts.
- 20 requests per minute per client IP (in-memory). This is a cost guard, not an auth boundary.
- No route retries a billable call. 402 and 429 are returned as errors.

## 4. Authorization boundary

- The playground pages are public by design (no login) — same posture as `/login`. They expose no
  user data: there is no database access at all.
- Student and teacher routes keep their existing checks (`requireSession`, RLS, `PROTECTED_PREFIXES`
  in `src/proxy.ts`). The two speech routes are reachable without a session, like the playground,
  and return only the transcript/audio for the audio the caller just sent — no stored data.
- The ASK voice buttons call those routes from an authenticated page; they do not weaken the tutor
  route's auth, ownership or rate-limit checks, which are untouched.

## 5. Uploads and privacy

- A file is sent to Sarvam only after the user presses Scan / Transcribe / Submit.
- Uploaded bytes are forwarded to Sarvam in the same request and are never written to disk.
- No document text, audio or embedding is written to `localStorage` or `sessionStorage`; the
  embedding index lives in React state and is lost on reload.
- The only server-side store is the bounded in-memory demo job store (50 entries, 30-minute TTL),
  used for demo-mode Document AI jobs; it holds the fixed demo text, not user documents.
- The Saaras page states the recording is sent only when Transcribe is pressed; the ASK voice button
  requires a second press (Stop → Transcribe) before anything is uploaded.

## 6. Errors and information disclosure

- Provider error messages are passed through as a short message. The API key is never part of an
  error, and `mapSarvamError` returns a fixed code plus message.
- 402 is shown as "credits are exhausted"; 429 shows `Retry-After`; both are distinct from a generic
  502.

## 7. Findings / open items

| Item | Severity | Note |
| --- | --- | --- |
| Playground routes are unauthenticated | Low | Intended: no user data, local budget guard. For a public deployment set `SARVAM_ENABLE_PLAYGROUND=false` or put the routes behind a shared secret. |
| In-memory rate limit / ledger | Low | Per process, resets on restart; not shared across serverless instances. |
| Speech routes bypass the playground flag | Low | Deliberate, because ASK uses them. They are still rate-limited and budget-guarded. |
| Prompt-injection via uploaded documents | Medium (by design) | The grounded-answer prompt tells the model to treat passages as data and to admit when the context is missing; the model output is never executed. |
| Prism output is a probability | Info | Labelled as a model estimate in the UI; not used for grading. |
