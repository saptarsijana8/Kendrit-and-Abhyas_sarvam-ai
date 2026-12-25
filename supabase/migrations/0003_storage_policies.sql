-- Kendrit & Abhyas — 0003 storage policies.
--
-- Creates the private bucket for learner / teacher uploads and locks every
-- object to its owner. Files are stored under "<auth user id>/<file name>",
-- so the first path segment is the owner. Nothing in the MVP reads this
-- bucket yet; the policies exist so the Document AI flow (Phase 8) cannot be
-- built on a public bucket by accident.
--
-- Requires the Supabase `storage` schema (present in every Supabase project).

insert into storage.buckets (id, name, public, file_size_limit, allowed_mime_types)
values (
  'learning-documents',
  'learning-documents',
  false,
  10485760, -- 10 MB
  array['application/pdf', 'image/png', 'image/jpeg', 'image/webp', 'text/plain']
)
on conflict (id) do nothing;

-- Read: owner only, and only inside their own folder.
create policy "learning_documents_select_own"
  on storage.objects
  for select
  to authenticated
  using (
    bucket_id = 'learning-documents'
    and (storage.foldername(name))[1] = auth.uid()::text
  );

-- Upload: owner only, into their own folder, with a size and type cap.
create policy "learning_documents_insert_own"
  on storage.objects
  for insert
  to authenticated
  with check (
    bucket_id = 'learning-documents'
    and (storage.foldername(name))[1] = auth.uid()::text
  );

-- Replace: owner only.
create policy "learning_documents_update_own"
  on storage.objects
  for update
  to authenticated
  using (
    bucket_id = 'learning-documents'
    and (storage.foldername(name))[1] = auth.uid()::text
  )
  with check (
    bucket_id = 'learning-documents'
    and (storage.foldername(name))[1] = auth.uid()::text
  );

-- Delete: owner only.
create policy "learning_documents_delete_own"
  on storage.objects
  for delete
  to authenticated
  using (
    bucket_id = 'learning-documents'
    and (storage.foldername(name))[1] = auth.uid()::text
  );
