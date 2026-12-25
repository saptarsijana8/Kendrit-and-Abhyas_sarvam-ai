-- Kendrit & Abhyas — 0006 persistent RAG: document chunks with pgvector.
--
-- Apply AFTER 0005_flashcard_review_concurrency.sql.
-- Requires the pgvector extension (available on Supabase; enable it once with
-- the statement below, which is a no-op when it already exists).
--
-- What it adds:
--   public.document_chunks — one row per embedded chunk of a learner's document.
--   Embedding dimension is 768: the dimension returned by EmbeddingGemma 2
--   (verified against live POST /v2/embeddings responses on 2026-12-25).
--   Row Level Security: a learner reads/inserts/deletes only their own chunks.
--   match_document_chunks() — cosine-similarity search inside ONE document,
--   running as the caller (security invoker) so RLS applies to the query.
--
-- Design notes: docs/supabase-pgvector.md
-- Rollback: drop function match_document_chunks; drop table public.document_chunks;
-- (the vector extension can stay).

create extension if not exists vector;

create table if not exists public.document_chunks (
  id uuid primary key default gen_random_uuid(),
  -- The document this chunk belongs to. No documents table exists yet, so this
  -- is a logical id chosen by the app (for the Study Scanner: one id per upload).
  document_id uuid not null,
  user_id uuid not null references public.profiles(id) on delete cascade,
  -- The chunk's own id inside the document (e.g. "c1"), as produced by chunkText().
  chunk_id text not null,
  content text not null check (char_length(content) between 1 and 20000),
  embedding vector(768) not null,
  page_number integer check (page_number is null or page_number > 0),
  chunk_index integer not null check (chunk_index >= 0),
  metadata jsonb not null default '{}'::jsonb,
  created_at timestamptz not null default now(),
  unique (user_id, document_id, chunk_id)
);

comment on table public.document_chunks is
  'Embedded chunks of a learner''s study document (EmbeddingGemma 2, 768 dimensions). RLS: owner only.';

-- Look-ups by owner and document (also the index RLS filters through).
create index if not exists document_chunks_owner_document_idx
  on public.document_chunks (user_id, document_id);

-- Approximate nearest-neighbour index for cosine distance (the vectors are unit length).
create index if not exists document_chunks_embedding_hnsw_idx
  on public.document_chunks using hnsw (embedding vector_cosine_ops);

alter table public.document_chunks enable row level security;

-- A learner sees only their own chunks.
create policy "document_chunks_select_own" on public.document_chunks
  for select to authenticated using (user_id = auth.uid());

-- A learner may add chunks only for themselves.
create policy "document_chunks_insert_own" on public.document_chunks
  for insert to authenticated with check (user_id = auth.uid());

-- Chunks are immutable: changing one means deleting it and inserting again.
create policy "document_chunks_delete_own" on public.document_chunks
  for delete to authenticated using (user_id = auth.uid());

revoke all on public.document_chunks from anon;
grant select, insert, delete on public.document_chunks to authenticated;

-- Cosine-similarity search inside one document, as the signed-in user.
-- security invoker: the select below runs under the caller's RLS, so another
-- user's document_id returns zero rows even if the id is known.
create or replace function public.match_document_chunks(
  p_document_id uuid,
  p_query_embedding vector(768),
  p_match_count integer default 4
)
returns table (
  chunk_id text,
  content text,
  page_number integer,
  chunk_index integer,
  similarity double precision
)
language sql
stable
security invoker
set search_path = public
as $$
  select
    c.chunk_id,
    c.content,
    c.page_number,
    c.chunk_index,
    1 - (c.embedding <=> p_query_embedding) as similarity
  from public.document_chunks c
  where c.document_id = p_document_id
  order by c.embedding <=> p_query_embedding
  limit greatest(1, least(coalesce(p_match_count, 4), 20))
$$;

revoke all on function public.match_document_chunks(uuid, vector, integer) from public;
grant execute on function public.match_document_chunks(uuid, vector, integer) to authenticated;
