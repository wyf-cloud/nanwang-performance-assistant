-- Run once in the Supabase SQL Editor after creating the first Auth user in Dashboard > Authentication > Users.
-- Replace the email with the exact administrator email. The transaction raises an error unless exactly one profile is activated.
begin;
do $$
declare
  changed integer;
begin
  update public.profiles
  set role = 'admin',
      status = 'active',
      approved_at = now(),
      updated_at = now()
  where email = 'REPLACE_WITH_ADMIN_EMAIL'
    and id in (select id from auth.users where email = 'REPLACE_WITH_ADMIN_EMAIL');
  get diagnostics changed = row_count;
  if changed <> 1 then
    raise exception 'Expected exactly one administrator profile, updated % rows', changed;
  end if;
end;
$$;
commit;
