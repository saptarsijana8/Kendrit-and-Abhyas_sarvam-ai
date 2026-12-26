# Signup → dashboard performance harness

Reproducible measurements for `SIGNUP_PERFORMANCE_AUDIT.md`. They run the real
production build (`next build && next start`) in a real browser against a
stand-in Supabase (GoTrue + PostgREST) with a fixed, known latency per call, so
the timings and the Supabase call counts can be compared between commits.

Nothing here is used by the app. No real Supabase project or Sarvam key is
needed, and no Sarvam credits are spent.

## 1. Build and start the app against the stand-in

```bash
# terminal 1 — stand-in Supabase on :54321 (auth 120 ms, DB 60 ms per request)
node scripts/perf/mock-supabase.mjs

# terminal 2 — build and serve the app pointed at it
NEXT_PUBLIC_SUPABASE_URL=http://127.0.0.1:54321 \
NEXT_PUBLIC_SUPABASE_ANON_KEY=anon-key-placeholder \
SUPABASE_SERVICE_ROLE_KEY=service-role-placeholder \
NEXT_PUBLIC_APP_URL=http://127.0.0.1:3100 \
  npx next build && npx next start -p 3100
```

Latency knobs (environment variables of `mock-supabase.mjs`):

| Variable | Default | Meaning |
| --- | --- | --- |
| `MOCK_AUTH_LATENCY_MS` | 120 | delay per `/auth/v1/*` call |
| `MOCK_DB_LATENCY_MS` | 60 | delay per `/rest/v1/*` call |
| `MOCK_FAIL_TABLES` | – | comma list of tables that answer HTTP 500 (e.g. `flashcards`) |
| `MOCK_AUTH_HANG_MS` | 0 | delay `/auth/v1/user` past the app's timeout (e.g. `9000`) |

`MOCK_DB_LATENCY_MS=400` reproduces a slow database.

## 2. Run a measurement

`puppeteer-core` and a Chromium binary are needed (`PUPPETEER_EXECUTABLE_PATH`).

```bash
PUPPETEER_EXECUTABLE_PATH=/usr/bin/chromium node scripts/perf/measure.mjs before
PUPPETEER_EXECUTABLE_PATH=/usr/bin/chromium node scripts/perf/timeline.mjs before
PUPPETEER_EXECUTABLE_PATH=/usr/bin/chromium node scripts/perf/ssr-measure.mjs before
```

| Script | What it records |
| --- | --- |
| `measure.mjs` | full signup → dashboard flow: signup request, time to authenticated session, time to first paint, time to fully loaded, and every Supabase call made on the way |
| `timeline.mjs` | when the page shell (the greeting) is visible vs when the data cards are visible, plus Supabase call counts |
| `ssr-measure.mjs` | server render of `/home` for a signed-in user: time to first byte and total time |
| `failure-check.mjs` | with `MOCK_FAIL_TABLES` set: the shell still renders and the cards show a retry state |
| `hang-check.mjs` | with `MOCK_AUTH_HANG_MS` set: the page ends on a retry state instead of spinning |
| `repair-check.mjs` | drops the profile row after signup and reloads `/home`: it is repaired instead of looping `/login` ↔ `/home` |

Each script prints JSON and writes it next to the current directory
(`PERF_OUT` overrides the directory).
