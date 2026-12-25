# Sarvam API Integrations

What is wired, where the code is, and what is verified. Model ids and endpoints were read from
docs.sarvam.ai on **2026-12-25**.

## Integration matrix

| Product | Model / operation | Endpoint | Adapter | Route | Status |
| --- | --- | --- | --- | --- | --- |
| Token Factory | `sarvam-105b` chat, streaming, JSON mode, JSON schema | `POST /v2/chat/completions` | `src/lib/sarvam/token-factory.ts` | `/api/sarvam/chat`, `/api/tutor` | Implemented · Mock tested · **Real API tested 2026-12-25** |
| Saaras v4 | `saaras:v4` transcribe / translate / verbatim / translit / codemix | `POST /speech-to-text` | `src/lib/sarvam/saaras.ts` | `/api/sarvam/speech-to-text` | Implemented · Mock tested · **Real API tested 2026-12-25** (transcribe mode) |
| Bulbul v4 Flash | `bulbul:v4-flash` speech synthesis | `POST /text-to-speech` | `src/lib/sarvam/bulbul.ts` | `/api/sarvam/text-to-speech` | Implemented · Mock tested · **Real API tested 2026-12-25** |
| Document AI | `sarvam-vision-v1` Parse | `POST /doc-ai/v1/job/parse` | `src/lib/sarvam/document-ai.ts` | `/api/sarvam/document-ai` + `/job` | Implemented · Mock tested · **Real API tested 2026-12-25** (2-page PDF) |
| Document AI | Extract (basic / advanced) | `POST /doc-ai/v1/job/extract` | same | same | Implemented · Mock tested · Live: not called |
| Document AI | Split | `POST /doc-ai/v1/job/split` | same | same | Implemented · Mock tested · Live: not called |
| Document AI | Classify | `POST /doc-ai/v1/job/classify` | same | same | Implemented · Mock tested · Live: not called |
| Document AI | job status / results | `GET /doc-ai/v1/job/{id}/status`, `/results` | same | `/api/sarvam/document-ai/job` | Implemented · Mock tested · **Real API tested 2026-12-25** |
| Mayura | `mayura:v1` translate, 4 styles, script control, `auto` detect | `POST /translate` | `src/lib/sarvam/translation.ts` | `/api/sarvam/translate` | Implemented · Mock tested · **Real API tested 2026-12-25** (en → hi, auto) |
| Sarvam-Translate | `sarvam-translate:v1`, 22 languages, formal | `POST /translate` | same | same | Implemented · Mock tested · Live: not called |
| Transliteration | Indic ↔ Roman | `POST /transliterate` | same | same | Implemented · Mock tested · Live: not called |
| Language ID | language + script | `POST /text-lid` | same | same | Implemented · Mock tested · **Real API tested 2026-12-25** |
| EmbeddingGemma 2 | `embeddinggemma-2`, 768-dim, task prefixes | `POST /v2/embeddings` | `src/lib/sarvam/embeddings.ts` | `/api/sarvam/embeddings` | Implemented · Mock tested · **Real API tested 2026-12-25** |
| Sarvam Prism | `sarvam-prism` noul / choice / score | `POST /v2/systemone` | `src/lib/sarvam/prism.ts` | `/api/sarvam/decisions` | Implemented · Mock tested · **Real API tested 2026-12-25** |
| Instant Voice Cloning | — | — | — | — | **Planned** (needs an authorized voice sample + consent) |
| Dubbing | — | — | — | — | **Planned** (paid, disabled by default) |
| Voice Agents | — | — | — | — | **Not started** (availability for this account not verified) |
| Content Studio | — | — | — | — | **Not started** (no documented export API verified) |

"Mock tested" means a unit test stubs `global.fetch` and asserts the request shape and the
response parsing. "Real API tested 2026-12-25" means one small live call was made and parsed
successfully — results, latencies and the estimated spend are in `SARVAM_EVALUATION_REPORT.md` §3.
Re-run the live checks with `npm run test:live` (opt-in, needs `SARVAM_API_KEY`, about ₹1.20).

## Authentication

Every adapter sends `api-subscription-key: <SARVAM_API_KEY>` (the header the docs use for all of
these endpoints). The key is read on the server by `getSarvamConfig()` in `src/lib/env.ts` and never
leaves the server module. `SARVAM_BASE_URL` overrides the base URL.

## Request/response shapes used

**Chat** `POST /v2/chat/completions`
`{ model, messages: [{role, content}], temperature?, max_tokens?, response_format?, stream?,
stream_options?: {include_usage: true} }`
→ `{ model, choices[0].message.content, choices[0].finish_reason, usage }`
Streaming is SSE ending with `data: [DONE]`; the usage chunk may have an empty `choices` array.

**Speech to text** `POST /speech-to-text` (multipart)
`file`, `model=saaras:v4`, `mode`, `language_code` (`unknown` = auto)
→ `{ request_id, transcript, language_code, language_probability? }`
REST limit: 30 seconds per request.

**Text to speech** `POST /text-to-speech`
`{ text (≤2500 chars), language_code, model="bulbul:v4-flash", speaker, pace?, pitch?, output_audio_codec?, speech_sample_rate? }`
→ `{ request_id, audios: [base64] }`
A v3 speaker name (e.g. `shubh`) on v4 returns 400. `opus` needs a sample rate other than 22050.

**Document AI** `POST /doc-ai/v1/job/{parse|extract|split|classify}` (multipart)
Parse: `file`, `language`, `output_format` (`md` | `html` | `json`), `content_type?`
Extract: + `schema` (JSON string) or `config_id`, `mode` (`basic` | `advanced`), `instructions?`
Split / Classify: + `request` = `{"config": {…}}` (JSON string)
→ `{ job_id, status, run_id }`, then `GET …/status` until a terminal status and `GET …/results`.
`Idempotency-Key` header supported on submit. The default model is `sarvam-vision-v1` — the adapter
does not send `model`.

**Translate** `POST /translate`
`{ input, source_language_code, target_language_code, model, mode?, output_script?, numerals_format?, speaker_gender? }`
→ `{ request_id, translated_text, source_language_code }`
Mayura: 1,000 chars, 11 languages, all modes, `auto` source. Sarvam-Translate: 2,000 chars, 22
languages, formal only.

**Transliterate** `POST /transliterate` → `{ transliterated_text, source_language_code }`
**Language ID** `POST /text-lid` → `{ language_code, script_code }`

**Embeddings** `POST /v2/embeddings`
`{ model: "embeddinggemma-2", input: string | string[] }`
→ `{ data: [{ index, embedding }], usage }` — 768 values, unit length.
The task prefix is added by the adapter: `task: search result | query: ` for queries,
`title: none | text: ` (or `title: <title> | text: `) for documents. `dimensions` is not supported.

**Decisions** `POST /v2/systemone`
`{ model: "sarvam-prism", state, questions: { id: { type: "noul" | "choice" | "score", instructions?, criteria? } } }`
→ `{ answers: { id: { … } } }`. `temperature`, `max_tokens`, `stream` and `images` are refused (422)
on `sarvam-prism` and are never sent.

## Error handling

| Status / condition | Kind | What the UI shows |
| --- | --- | --- |
| 402 | `insufficient_quota` | "Sarvam credits are exhausted (HTTP 402)…" — not retried |
| 429 | `rate_limited` | message + `Retry-After` in seconds — not retried automatically |
| 401 / 403 | `http` | provider message |
| timeout | `timeout` | "Sarvam did not answer in time" |
| no key | `not_configured` | "SARVAM_API_KEY is not set on the server" |
| local guard | `budget_exceeded` / `confirmation_required` | see `SARVAM_CREDIT_USAGE.md` |

No automatic retries of billable calls anywhere in the playground.

## Where the tutor fits

`src/app/api/tutor/route.ts` is unchanged in contract: it still calls `createChatCompletion` from
`token-factory.ts`. The only change there is that `SarvamError` now comes from
`src/lib/sarvam/errors.ts` (re-exported from `token-factory.ts`, so existing imports keep working)
and the adapter accepts an optional `model` and `responseFormat`.

The ASK page now also has:

- a **Speak** button in the composer (`VoiceInputButton` → `/api/sarvam/speech-to-text`, then the
  transcript goes into the text box for review before sending);
- a **Listen to this answer** button under each tutor reply (`ListenButton` → `/api/sarvam/text-to-speech`).
