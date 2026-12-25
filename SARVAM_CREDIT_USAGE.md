# Sarvam Credit Usage and Budget Controls

## What one credit is worth

Sarvam's pricing page (read 2026-12-25) says: credits are in rupees — a ₹1,000 payment gives 1,000
credits, and every API draws from the same balance. So "400 credits" means roughly **₹400 of usable
API spend** (before GST), assuming the dashboard shows credits 1:1 with rupees.

**Confirm your own balance in the Sarvam dashboard.** This repository never reads or guesses an
account balance: Sarvam has no documented balance endpoint, so the playground only reports what
*this server* has spent today, from its own ledger.

## Current pay-as-you-go rates used for estimates

Source: <https://docs.sarvam.ai/api/getting-started/pricing> (read 2026-12-25, INR, excluding GST).

| API | Model | Rate |
| --- | --- | --- |
| Chat | `sarvam-105b` | ₹10 per 1M input · ₹25 per 1M output tokens |
| Chat | `glm5.3-flash` | ₹13.50 in · ₹45 out per 1M |
| Chat | `gemma4` | ₹35 in · ₹90 out per 1M |
| Chat | `deepseekv4.1-flash-1017` | ₹14 in · ₹55 out per 1M |
| Embeddings | `embeddinggemma-2` | ₹2 per 1M input tokens |
| Prism | `sarvam-prism` | ₹4 per 1M input tokens (output free) |
| Speech to text | `saaras:v4` | ₹0.49 per minute, billed per second |
| Text to speech | `bulbul:v4-flash` | ₹2.00 per 1,000 characters |
| Translate / transliterate | `mayura:v1`, `sarvam-translate:v1` | ₹2.00 per 1,000 characters |
| Language ID | — | ₹0.35 per 1,000 characters |
| Document AI | Parse | ₹0.50 per page |
| Document AI | Extract basic / advanced | ₹1.00 / ₹2.50 per page |
| Document AI | Split | ₹0.75 per page |
| Document AI | Classify | ₹0.50 per page |

`src/lib/sarvam/pricing.ts` holds these numbers. Token counts are estimated locally
(`estimateTokens`: ASCII ≈ 4 chars/token, Indic ≈ 1.5 chars/token) and the estimate always includes
the full `max_tokens` output budget, so it errs high.

## Budget configuration

```bash
SARVAM_DAILY_BUDGET_INR=20      # daily ceiling (IST); the code default is also 20
SARVAM_MAX_REQUEST_COST_INR=5   # a single request above this asks for confirmation
```

**The initial daily limit is ₹20**, confirmed by the project owner on 2026-12-25. It is the
default in `src/lib/sarvam/config.ts` (`DEFAULT_DAILY_BUDGET_INR`), so the guard applies even when
the variable is not set. Change the number only after confirming a new limit.

Shares of the daily budget (ceilings, not targets):

| Category | Share | Of ₹20 |
| --- | --- | --- |
| Token Factory | 15% | ₹3.00 |
| Saaras (speech to text) | 10% | ₹2.00 |
| Bulbul (text to speech) | 10% | ₹2.00 |
| Document AI | 25% | ₹5.00 |
| Translation | 10% | ₹2.00 |
| Embeddings | 5% | ₹1.00 |
| Prism | 5% | ₹1.00 |
| Reserve (never spent automatically) | 20% | ₹4.00 |

### Pre-request estimate (shown before you confirm)

Every lab and demo page asks `POST /api/sarvam/estimate` before a paid call. The route is a pure
calculation over `src/lib/sarvam/pricing.ts` and the server ledger — it **never calls Sarvam and
never records usage** (tested: `tests/unit/sarvam-estimate.test.ts` asserts `fetch` is not called
and the ledger stays at zero). The panel shows:

- API, model, operation
- input size (characters / pages / seconds / tokens)
- estimated cost in ₹
- daily budget, spent today, left, and what would remain after this request

Nothing is sent until the user presses **Confirm and send**; the request then carries
`confirmed: true`. Demo mode skips the panel because it costs nothing.

How the guard behaves (`src/lib/sarvam/playground/budget-guard.ts`, called from every paid route
through `guardPaidRequest` in `route-kit.ts`):

1. `BUDGET_EXCEEDED` (429) — today's total + this estimate is above the daily budget, or the
   budget is already fully spent (even a ₹0 estimate is refused once the budget is spent).
2. `CATEGORY_BUDGET_EXCEEDED` (429) — this API's share is used up. Unused shares of other APIs are
   not borrowed automatically; raise the budget or wait for the next IST day.
3. `CONFIRMATION_REQUIRED` (428) — the estimate is above `SARVAM_MAX_REQUEST_COST_INR`. The page
   shows a **Confirm and send** button which re-sends with `confirmed: true`.
4. Only the server's ledger counts. A client cannot send its own cost figure, and the estimate is
   computed on the server from the validated input.

The ledger (`usage-meter.ts`) is in-memory per server process, keyed by the IST calendar day. A
restart resets it — set `SARVAM_DAILY_BUDGET_INR` conservatively if you restart often.

## Duplicate work is not paid for twice

- Bulbul audio is cached in process memory (16 entries, 30 minutes) keyed by text, language,
  speaker, codec and voice parameters (`src/lib/sarvam/playground/audio-cache.ts`). A repeat
  "Listen" or the same sentence again returns the stored audio and costs ₹0.
- Embeddings: the Study Scanner embeds each chunk once and keeps the vectors in memory.

## What protects the balance

- Demo mode is the default whenever no API key is configured, and demo calls cost nothing.
- Nothing retries a billable call automatically. 402 and 429 are surfaced, not retried.
- Character, page, file-size and batch limits are enforced **before** the call:
  Bulbul 2,500 chars, Mayura 1,000, Sarvam-Translate 2,000, embeddings 64 texts, Document AI 10
  pages / 15 MB, audio 30 s / 10 MB, Prism 10 questions.
- The Study Scanner sends only the first four chunks (~2,800 chars) to Token Factory and embeds at
  most 32 chunks; the embedding index is reused for every search.
- Translation of a long summary is split into ≤ 900-character Mayura calls.
- The playground rate limit is 20 requests per minute per client (in-memory).

## Cheapest way to see everything

Use **Demo mode** (free) to walk through every page, then switch to **Real API mode** for one small
call per page:

| Page | Suggested first real call | Approx. cost |
| --- | --- | --- |
| Token Factory | 200-token answer to a short question | < ₹0.01 |
| Saaras | 5-second recording, transcribe | ₹0.04 |
| Bulbul | 80-character sentence | ₹0.16 |
| Translation | 100-character sentence | ₹0.20 |
| Embeddings | 3 short passages | < ₹0.01 |
| Prism | one state with two questions | < ₹0.01 |
| Document AI | Parse a 1-page PDF | ₹0.50 |

Total for that tour: about **₹1**, well inside the reserve.
