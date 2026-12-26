-- Kendrit & Abhyas — 0008 profile creation reliability.
--
-- Every auth user must have exactly one public.profiles row: it carries the
-- learner's role, language and onboarding state, and src/lib/auth/session.ts
-- treats "signed in but no profile" as "not usable". 0002 created the
-- on_auth_user_created trigger that inserts the row inside the signup
-- transaction. If that trigger is missing on a project (a migration applied
-- out of order, a trigger dropped by hand) or a row was removed, a signed-in
-- learner gets bounced between /login and /home.
--
-- This migration:
--   1. Re-creates the trigger and its function idempotently (same definition
--      as 0002 — role is always 'student', never taken from the request).
--   2. Backfills a profile for any existing auth user that has none.
--
-- Additive and idempotent. No existing profile row is changed.
--
-- Rollback:
--   drop trigger if exists on_auth_user_created on auth.users;
--   (rows created by the backfill are valid profiles; leave them.)

create or replace function public.handle_new_user()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
begin
  insert into public.profiles (id, display_name, role, preferred_language)
  values (
    new.id,
    left(coalesce(nullif(btrim(coalesce(new.raw_user_meta_data ->> 'display_name', '')), ''), 'Learner'), 80),
    'student',
    'en'
  )
  on conflict (id) do nothing;
  return new;
end;
$$;

revoke all on function public.handle_new_user() from public, anon, authenticated;

drop trigger if exists on_auth_user_created on auth.users;
create trigger on_auth_user_created
  after insert on auth.users
  for each row execute function public.handle_new_user();

-- Backfill: one student profile per auth user that has none.
insert into public.profiles (id, display_name, role, preferred_language)
select
  u.id,
  left(coalesce(nullif(btrim(coalesce(u.raw_user_meta_data ->> 'display_name', '')), ''), 'Learner'), 80),
  'student',
  'en'
from auth.users u
left join public.profiles p on p.id = u.id
where p.id is null
on conflict (id) do nothing;
