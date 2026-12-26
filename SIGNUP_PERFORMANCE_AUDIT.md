# Signup → dashboard performance audit

Date: 2026-12-26
Scope: `src/app/(auth)/signup`, `src/app/auth/actions.ts`, `src/lib/auth/session.ts`,
`src/proxy.ts`, `src/app/(app)/layout.tsx`, `src/app/(app)/home/page.tsx`,
`src/lib/learning/learner-context.ts`, the Supabase profile trigger and queries.

---

## 1. Summary

**Root cause.** Signing up was one Supabase Auth call, but rendering the
dashboard that follows was not: the request that renders `/home` re-verified the
session in the proxy *and* again in the app layout *and* again in the page,
every navigation link on the dashboard then prefetched a route that repeated the
same auth work, and the page body could not paint until six data queries had
all finished. On top of that, any of those steps failing in the wrong way turned
into a redirect loop (`/login` ↔ `/home`) or a page that loaded forever.

**Fixes.**

* One session lookup per request (shared by the layout and the page), one
  Supabase client per request.
* Nav links no longer prefetch every route on the dashboard (each prefetch was
  a full auth check).
* The page shell (greeting, onboarding, daily note, intention, focus timer)
  paints as soon as the session is known; the data cards stream in behind
  Suspense boundaries.
* Every awaited Supabase call has a timeout and an honest failure path: an
  inline **Try again** card for dashboard data, an error boundary with retry for
  a session check, and a clear message on signup.
* A missing profile row is repaired server-side (fixed `student` role) instead
  of bouncing the learner between `/login` and `/home`; migration `0008`
  re-creates the signup trigger idempotently and backfills existing users.
* No Sarvam API call happens during signup or dashboard rendering (verified);
  no credits are spent by this flow.

**Result (measured, see §5).** Auth calls per signup → dashboard: 23 → 6
(normal latency) and 28 → 11 (slow database); profile queries 3 → 1 (5 → 1).
Time to the first real dashboard render: 870 ms → 559 ms (fast database) and
1351 ms → 927 ms (slow database).

---

## 2. The flow, and every awaited operation in it

| # | Step | Await | Before |
| --- | --- | --- | --- |
| 1 | `POST /signup` (server action) | `createSupabaseServerClient()` + `resolveAppUrl()` + `supabase.auth.signUp()` | 1 Auth call |
| 2 | Next renders the redirect target `/home` in the same request | proxy `supabase.auth.getUser()` → layout `requireSession()` → `getUser()` → `profiles` select → page `requireSession()` → `getUser()` → `profiles` select | 3 Auth + 2 DB calls, two of them repeated |
| 3 | `loadLearnerSnapshot()` | `Promise.all` of 6 queries (flashcards, mistake_patterns, topic_mastery, topics, learning_events ×2) | 1 parallel batch — already parallel |
| 4 | Page paints | — | nothing paints until step 3 finishes |
| 5 | After paint, the router prefetches every nav link (`/ask`, `/recall`, `/practice`, `/journey`, `/settings`, `/playground`) | each prefetch: proxy `getUser()` + layout `getUser()` + page queries | 12–18 extra Auth calls per dashboard view |

Sarvam: none of these steps touches the Sarvam API. The dashboard components
(`focus-timer`, `daily-intention`, `onboarding-card`, `weekly-rhythm`,
`next-step-card`) make no network calls on mount.

---

## 3. Root causes

1. **Duplicate session checks.** `getSession()` ran in the layout *and* in the
   page, each doing `auth.getUser()` + a `profiles` select, and the proxy did
   another `getUser()` on the same request. Next's fetch memoisation only
   deduplicates some of these: in a prefetch render the same page paid for three
   separate `getUser()` calls. Measured: 23 `GET /auth/v1/user` and 3 profile
   queries for one signup → dashboard (28 / 5 with a slow database).
2. **Prefetch storm.** Every nav link in the sidebar/bottom nav prefetched its
   route as soon as the dashboard painted. Each prefetch re-ran the proxy's
   session check and the app layout's session check. Six extra routes × 2 auth
   checks, at exactly the moment the learner is waiting for their own page.
3. **No progressive rendering.** `home/page.tsx` awaited `loadLearnerSnapshot()`
   before returning anything, so the route only streamed the `loading.tsx`
   skeleton until all six queries had answered; the greeting, the onboarding
   card and the focus timer (none of which need that data) waited with it.
   Measured with a 400 ms database: the shell and the data cards appeared at the
   same instant (1351 ms).
4. **Missing profile row = redirect loop.** `getSession()` returned
   `anonymous` when the `profiles` row was absent. The proxy then saw a valid
   user on `/login` and redirected to `/home`, which redirected back to
   `/login`. A missing trigger or a deleted row locked the learner out entirely.
5. **Auth failures were reported as "signed out".** The `error` from
   `auth.getUser()` was ignored, so a Supabase Auth outage or a timeout produced
   the same redirect loop; and because nothing had a timeout, a stalled request
   left the page loading indefinitely.
6. **Failed queries looked like empty data.** `loadLearnerSnapshot()` mapped
   `{ data: null, error }` to `[]`, so a database error showed "Nothing due
   right now" — a false success state.
7. **Signup could hang silently.** `signUpAction` awaited `signUp()` with no
   bound; a stalled request left the button on "Creating your account…" with no
   way out.
8. **Non-issue (checked).** No Sarvam call, no AI call and no extra write
   happens during signup or dashboard rendering. The profile row is created by
   the `on_auth_user_created` trigger inside the signup transaction — one
   insert, no client round trip. The snapshot queries were already running in
   parallel.

---

## 4. Files changed

| File | Change |
| --- | --- |
| `src/lib/auth/session.ts` | `getSession()` wrapped in React `cache()` (one lookup per request, shared by layout + page). Distinguishes "no session" from "Auth unreachable": a network error/timeout throws `SessionUnavailableError` so the error boundary can offer a retry instead of a redirect loop. Timeouts on `getUser()` and the profile select (8 s each). Missing profile → repaired server-side via the service-role client with a fixed `student` role, then re-read. |
| `src/lib/supabase/server.ts` | `createSupabaseServerClient()` memoised per request with React `cache()` — one client, one cookie read per request. |
| `src/lib/utils/with-timeout.ts` (new) | `withTimeout()` + `TimeoutError`. Small, dependency-free; clears its timer and never holds the process open. |
| `src/lib/learning/learner-context.ts` | The 6-query batch is wrapped in an 8 s timeout; any query error now throws `LearnerSnapshotError` (with the query name) instead of returning empty data. |
| `src/app/(app)/home/page.tsx` | Shell renders immediately from the cached session; the snapshot load starts without being awaited and four `Suspense` boundaries stream the cards (`CardSkeleton` fallback). |
| `src/app/(app)/home/dashboard-sections.tsx` (new) | The four data-driven cards as async server components sharing one snapshot promise; a failed/unavailable snapshot renders `<DataUnavailable>` / `<DashboardDataError>` instead of empty data. |
| `src/components/ui/dashboard-data-error.tsx` (new) | Inline error card with a **Try again** button (`router.refresh()`), so a failed card is retryable without losing the page. |
| `src/components/ui/page-skeleton.tsx` | Added `CardSkeleton` for the per-card Suspense fallbacks. |
| `src/components/navigation/app-nav.tsx` | Nav links (sidebar, bottom nav, logo) use `prefetch={false}` — no speculative auth checks on every page view. |
| `src/app/(app)/layout.tsx` | Playground link `prefetch={false}`. |
| `src/proxy.ts` | Skips the Auth round trip when the request carries no Supabase session cookie (signed-out visitors, the signup page itself); 5 s timeout on `getUser()` — on timeout it lets the page decide instead of redirecting on a guess. Session refresh and the coarse redirects are unchanged. |
| `src/app/auth/actions.ts` | 15 s timeout on `signUp()`; on timeout the form gets a retryable error message instead of spinning forever. |
| `src/app/error.tsx` (new) | Root error boundary (the `(app)` group already had one) so a failed session check on `/` also shows a retry. |
| `supabase/migrations/0008_profile_creation_reliability.sql` (new) | Re-creates `handle_new_user()` + `on_auth_user_created` idempotently (identical to `0002`) and backfills a `student` profile for any auth user that has none. |
| `tests/unit/with-timeout.test.ts`, `tests/unit/session.test.ts`, `tests/unit/learner-snapshot.test.ts` (new) | 15 tests covering the timeout helper, the session failure/repair paths and the snapshot error/timeout paths. |
| `scripts/perf/*` (new) | Reproducible measurement harness (stand-in Supabase + browser scripts). See `scripts/perf/README.md`. |

---

## 5. Before / after timings

### Method

No real Supabase project is reachable from the audit environment, so the app was
run as a **production build** (`next build` + `next start`) against a stand-in
GoTrue/PostgREST with a fixed latency per call: **auth 120 ms, database 60 ms**
("normal") and **auth 120 ms, database 400 ms** ("slow database"). A headless
Chromium signs up through the real form and the real server action, and the
scripts record browser timestamps and count every Supabase request the app
makes. Three runs per scenario, median reported. Reproduce with
`scripts/perf/README.md`.

These are *relative* numbers: the real project will differ by its own network
latency, but the call counts and the shape of the timeline are the same.

### Time to dashboard (browser, from clicking "Create account")

| Scenario | Metric | Before | After |
| --- | --- | --- | --- |
| Normal (auth 120 ms, DB 60 ms) | Page shell visible (greeting) | 870 ms | **559 ms** |
| Normal | Fully loaded (data cards) | 870 ms | 859 ms |
| Slow database (DB 400 ms) | Page shell visible | 1351 ms | **927 ms** |
| Slow database | Fully loaded | 1351 ms | 1307 ms |

The shell is what a new learner is looking at; before, it was held back by the
dashboard queries (with a slow database the shell and the cards arrived
together at 1351 ms).

### Supabase calls made during one signup → dashboard

| Scenario | `GET /auth/v1/user` | `profiles` select | snapshot queries | `POST /auth/v1/signup` |
| --- | --- | --- | --- | --- |
| Normal — before | 23 | 3 | 6 (parallel) | 1 |
| Normal — after | **6** | **1** | 6 (parallel) | 1 |
| Slow DB — before | 28 | 5 | 6 (parallel) | 1 |
| Slow DB — after | **11** | **1** | 6 (parallel) | 1 |

(The remaining auth calls in the "after" column are the proxy check plus the
page's own check on the navigation to `/home`; the count varies with how many
router requests the client makes.)

### Signup request and `/home` server render

| Scenario | Metric | Before | After |
| --- | --- | --- | --- |
| Normal | Signup request (`POST /signup`) | 316 ms | 329 ms |
| Normal | Time to authenticated session | 518 ms | 548 ms |
| Normal | `/home` document: time to first byte / total | 331 / 394 ms | 339 / 397 ms |
| Slow DB | `/home` document: time to first byte / total | 695 / 1102 ms | 685 / 1077 ms |

Signup itself is one Supabase Auth call and is unchanged — the win is in what
happens after it.

---

## 6. Security impact

* **No authorization check was removed.** The proxy still refreshes the session
  cookie and still performs the coarse redirects; it remains explicitly *not*
  the authorization boundary. Every page and server action still calls
  `requireSession()` → `getUser()` (user-scoped anon-key client, RLS applies)
  before reading anything. The only new shortcut is skipping the Auth call when
  the request has no Supabase session cookie at all — there is no session to
  verify or refresh in that case, and protected paths still redirect to
  `/login`.
* **The profile repair runs server-side** with the service-role client, writes
  only `{ id, display_name, role: 'student', preferred_language: 'en' }` with
  `on conflict do nothing`, and never takes the role or any other field from the
  request. A learner still cannot choose a role. Existing rows are untouched.
* **Migration 0008** re-creates the trigger with the same definition as 0002
  (role hard-coded to `student`) and only inserts rows that are missing.
* **Timeouts fail closed.** A stalled Auth call throws (error boundary with
  retry) or is ignored by the proxy (the page then re-checks and decides); it
  never becomes "allow" and never becomes "signed out" → no redirect loop.
* **Caching is per-request only.** React `cache()` is scoped to a single
  request; no session, profile or client is shared between requests or users.
* **`prefetch={false}`** only stops the browser fetching a route before it is
  opened; the navigation itself is still checked by the proxy and the page.
* No RLS policy, grant or column permission was changed.

---

## 7. Tests performed

| Check | Result |
| --- | --- |
| `npx tsc --noEmit` | pass |
| `npx eslint .` | pass |
| `npx next build` | pass (production build) |
| `npm run test:unit` (vitest) | **196 passed**, 22 files — includes 15 new tests |
| New tests | `with-timeout` (resolve / reject / timeout / timer cleanup); `session` (anonymous, authenticated, invalid token, Auth unreachable → throws, profile query error → throws, missing profile repaired with role `student`, repair failure → anonymous, hung Auth request times out); `learner-snapshot` (healthy load, query error → throws with the query name, hung query times out) |
| Browser: full signup → dashboard, normal latency | 3 runs, see §5 |
| Browser: full signup → dashboard, slow database | 3 runs, see §5 |
| Browser: **database failure** (`MOCK_FAIL_TABLES=flashcards`) | Shell renders (greeting, onboarding, note, nav); each affected card shows "This part of your dashboard did not load" with a working **Try again** button; no false "Nothing due right now" |
| Browser: **Supabase Auth hangs** (9 s) | Ends on the error boundary with **Try again** after ~13 s; not stuck on `/login`, not an endless skeleton |
| Browser: **profile row deleted after signup**, then `/home` reloaded | Row repaired by one server-side insert (`POST /rest/v1/profiles`), dashboard renders at `/home`; no `/login` ↔ `/home` loop |
| Browser: **Auth unreachable** (network error) | Session check throws → error boundary with retry (covered by unit test; not re-run in the browser) |
| Sarvam calls during signup / dashboard | none — confirmed by grep and by the stand-in's request log |

### Not checked here

* **A real Supabase project.** No credentials exist in this environment, so
  every measurement uses the stand-in described above. To confirm on the real
  project: apply `supabase/migrations/0008_profile_creation_reliability.sql`,
  deploy, then sign up with a fresh address and watch the Network tab — you
  should see one `POST /auth/v1/signup`, then a single `GET /auth/v1/user` per
  request instead of several, and the greeting should paint before the cards
  fill in. Also check the Supabase logs for `auth.profile_repaired` /
  `home.snapshot_failed` events (the app logs these as JSON lines).
* **`npm run test:db`** (embedded PostgreSQL) could not run here: the
  `pgserver` Python package is not installed in this environment. Migration
  0008 is a re-statement of the trigger from 0002 plus an idempotent backfill;
  it was not executed against a real database.
* **Dev mode (`next dev`)**: route compilation on first visit adds seconds to
  the first `/home` render. All numbers above are from a production build.
* Mobile viewports: the browser checks ran at 1280×900.

---

## 8. Remaining bottlenecks

1. **Two Auth round trips per page view are inherent to the current design**:
   the proxy's `getUser()` (which also refreshes the token) and the page's own
   authoritative `getUser()`. Cutting one safely needs either a proxy that
   verifies the JWT locally (`supabase.auth.getClaims()` when the project uses
   asymmetric signing keys — still keeping the page check), or a Supabase region
   closer to the users. Both are behaviour changes worth their own test pass.
2. **The profile lookup is sequential** after `getUser()` (it needs the user
   id). Folding it into a single RPC, or returning role/language in a JWT claim,
   would remove one round trip from every page.
3. **Signup latency itself** (~300 ms in the stand-in, more on a real project
   because Supabase hashes the password) cannot be reduced from the app. The
   redirect target is rendered in the same response, so the click-to-shell time
   is signup + auth + profile + snapshot.
4. **Client navigation to `/home` costs an extra hop**: the router's first
   request is answered with a 307 that adds the `_rsc` parameter, and that hop
   goes through the proxy (one more auth check). Pre-seeding the router cache
   or returning the payload with the action would remove it.
5. **The snapshot still runs six queries**; they are parallel, but `topics`
   loads the whole topics table for the recommendation. Paginate or filter it
   if the catalogue grows.
6. **No caching of the profile across requests.** A short-lived server-side
   cache keyed by user id would save one query per page view, at the cost of
   staleness for role changes — deliberately not added here.
7. **Auth outages** now produce a retry screen rather than a broken loop, but
   there is no automatic retry/backoff; the learner has to press **Try again**.
