-- Kendrit & Abhyas — 0007 allow source_type 'study_scanner' on flashcards.
--
-- The Study Scanner's "Save to RECALL" inserts flashcards that came from an
-- uploaded study pack. 0001 limited flashcards.source_type to
-- ('personal','mistake','teacher','material'); 'material' would work, but the
-- origin of the card is worth keeping, so this migration adds the value.
--
-- Additive: one check constraint is replaced. No row is rewritten, no data is
-- changed. Apply AFTER 0005_flashcard_review_concurrency.sql.
--
-- Rollback (only safe when no study_scanner cards exist):
--   delete from public.flashcards where source_type = 'study_scanner';
--   alter table public.flashcards drop constraint if exists flashcards_source_type_check;
--   alter table public.flashcards
--     add constraint flashcards_source_type_check
--     check (source_type in ('personal','mistake','teacher','material'));

alter table public.flashcards
  drop constraint if exists flashcards_source_type_check;

alter table public.flashcards
  add constraint flashcards_source_type_check
  check (source_type in ('personal','mistake','teacher','material','study_scanner'));
