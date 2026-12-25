-- Kendrit & Abhyas — bootstrap the first administrator (manual, run once).
--
-- Run this in the Supabase SQL editor AFTER the user has signed up through
-- the app. There is no public admin-registration route on purpose.
--
-- Replace the email below with the address of the account that should become
-- the first admin. The statement is idempotent.
--
-- After this, that user can promote a teacher with:
--   update public.profiles set role = 'teacher'
--   where id = '<the user id shown in Authentication → Users>';

update public.profiles p
set role = 'admin'
from auth.users u
where u.id = p.id
  and u.email = 'you@example.com';

-- Confirm the change:
select p.id, p.display_name, p.role, u.email
from public.profiles p
join auth.users u on u.id = p.id
where p.role in ('admin', 'teacher')
order by p.role, p.created_at;
