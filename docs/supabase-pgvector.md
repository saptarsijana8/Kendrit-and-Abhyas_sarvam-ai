# Persistent RAG — Supabase pgvector design

Status: **schema and migration ready and tested** (`supabase/migrations/0006_document_chunks.sql`,
`tests/db/pgvector.test.ts`, 6 tests pass). The Study Scanner still keeps its index in browser
memory; writing chunks to this table from the scanner is the next step (see "What is not built").

## Why

The playground indexes chunks in browser memory: it is private and free, but it disappears on
reload and cannot serve ASK, RECALL or a teacher's study pack. A persistent store lets a learner
upload notes once, search them later, and get grounded answers in the tutor.

## Vector dimension

**768** — the dimension returned by EmbeddingGemma 2. Verified from live `POST /v2/embeddings`
responses on 2026-12-25 (768 values, unit length, so cosine similarity = dot product) and from the
official model page (`embeddinggemma-2`: "768-dimension, unit-length float vector per input").
The column is `vector(768)`; a wrong-size vector is rejected by the database (tested).

## Table

```sql
create table public.document_chunks (
  id uuid primary key default gen_random_uuid(),
  document_id uuid not null,            -- logical id of the upload (one per scanned document)
  user_id uuid not null references public.profiles(id) on delete cascade,
  chunk_id text not null,               -- the chunk's id inside the document, e.g. "c1" (chunkText)
  content text not null,                -- chunk text, 1..20000 characters
  embedding vector(768) not null,       -- EmbeddingGemma 2 vector
  page_number integer,                  -- 1-based page from the Parse result, when known
  chunk_index integer not null,         -- 0-based order inside the document
  metadata jsonb not null default '{}', -- language, source file name, parse job id, …
  created_at timestamptz not null default now(),
  unique (user_id, document_id, chunk_id)
);
```

Indexes:

- `document_chunks_owner_document_idx (user_id, document_id)` — the lookup RLS filters through.
- `document_chunks_embedding_hnsw_idx` — HNSW, `vector_cosine_ops`, for similarity search.

## Security model

- RLS is enabled. `select`, `insert` and `delete` policies require `user_id = auth.uid()`;
  there is **no update policy** — a chunk is immutable (delete and insert again to change it).
- `anon` has no privilege on the table.
- `match_document_chunks(document_id, query_embedding, match_count)` is `security invoker`: the
  query runs under the caller's RLS, so a known `document_id` belonging to someone else returns
  **zero rows**. It is capped at 20 results.
- The app should still check ownership before embedding a query (cheap, and it keeps the API layer
  honest). The server uses the service-role client only for privileged writes, as elsewhere.

Tested in `tests/db/pgvector.test.ts`:

| Case | Result |
| --- | --- |
| Table exists, RLS on, `embedding` is `vector` | pass |
| Owner inserts and reads own chunks | pass |
| `match_document_chunks` returns the closest chunk first (similarity ≈ 1) | pass |
| Another user's direct select returns 0 rows | pass |
| Another user's `match_document_chunks` returns 0 rows | pass |
| Insert with someone else's `user_id` rejected (42501) | pass |
| Anonymous select rejected | pass |
| Wrong-dimension vector rejected; empty content rejected (23514) | pass |

## Retrieval flow (target)

1. Study Scanner: Parse → `chunkText()` (already in `src/lib/sarvam/rag.ts`, 700 chars, 100
   overlap, page markers kept) → `POST /api/sarvam/embeddings` (task prefix `document`).
2. Persist: one `document_chunks` row per chunk, `user_id` from the session, `document_id` = a uuid
   generated for the upload, `page_number` from `blocksToMarkdown`.
3. Question: embed the query with the `search_query` prefix, then
   `select … from match_document_chunks(document_id, query_embedding, 4)`.
4. Send only those passages to Token Factory with the grounded prompt already used by the scanner
   (`buildGroundedMessages`), keep the `[cN]` ids and page numbers in the answer.

## What is not built

- A server action that writes chunks to this table from the scanner (needs a session; the scanner
  is currently public and uses browser memory).
- A migration runner entry: apply `0006` on Supabase after `0005`, enable the `vector` extension
  in the dashboard (Database → Extensions) if your project does not have it.
- Re-indexing on edit, document deletion, and a `documents` table (the id is logical today).

## Applying the migration

1. Supabase dashboard → Database → Extensions → enable **vector** (or the `create extension` line
   in the migration does it).
2. SQL editor → run `supabase/migrations/0006_document_chunks.sql` in one go.
3. Verify: `select count(*) from public.document_chunks;` and try a select as a signed-in user.

Rollback: `drop function public.match_document_chunks(uuid, vector, integer); drop table
public.document_chunks;` — the extension can stay. The migration is additive: no existing table is
touched.
