-- Serialize admin deactivation checks so concurrent changes cannot remove every active administrator.
create or replace function public.protect_last_active_admin()
returns trigger
language plpgsql
security definer
set search_path = public
as $$
begin
  if old.role = 'admin' and old.status = 'active'
     and (new.role <> 'admin' or new.status <> 'active') then
    perform pg_advisory_xact_lock(hashtextextended('nanwang:last-active-admin', 0));
    if not exists (
      select 1 from public.profiles
      where id <> old.id and role = 'admin' and status = 'active'
    ) then
      raise exception '系统至少需要保留一名启用中的管理员';
    end if;
  end if;
  return new;
end;
$$;
revoke all on function public.protect_last_active_admin() from public, anon, authenticated;
grant execute on function public.protect_last_active_admin() to service_role;
drop trigger if exists profiles_protect_last_admin on public.profiles;
create trigger profiles_protect_last_admin
before update of role, status on public.profiles
for each row execute function public.protect_last_active_admin();
