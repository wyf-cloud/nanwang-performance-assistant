-- Account access windows apply to sign-in state, administrator functions, and RLS writes.
alter table public.profiles
  add column if not exists access_starts_at timestamptz,
  add column if not exists access_expires_at timestamptz;

do $$ begin
  if not exists (select 1 from pg_constraint where conname='profiles_access_window_valid') then
    alter table public.profiles add constraint profiles_access_window_valid
      check (access_starts_at is null or access_expires_at is null or access_starts_at < access_expires_at);
  end if;
end $$;

create or replace function public.has_current_access(p_user_id uuid default auth.uid()) returns boolean
language sql stable security definer set search_path=public as $$
  select exists(
    select 1 from public.profiles p
    where p.id=p_user_id and p.status='active'
      and (p.access_starts_at is null or p.access_starts_at<=now())
      and (p.access_expires_at is null or p.access_expires_at>now())
  );
$$;

create or replace function public.is_admin() returns boolean
language sql stable security definer set search_path=public as $$
  select exists(
    select 1 from public.profiles p where p.id=auth.uid() and p.role='admin'
      and p.status='active'
      and (p.access_starts_at is null or p.access_starts_at<=now())
      and (p.access_expires_at is null or p.access_expires_at>now())
  );
$$;

create or replace function public.touch_last_login() returns void
language sql security definer set search_path=public as $$
  update public.profiles set last_login_at=now() where id=auth.uid() and public.has_current_access(auth.uid());
$$;

drop policy if exists operation_logs_active_insert on public.operation_logs;
create policy operation_logs_active_insert on public.operation_logs for insert to authenticated
  with check (user_id=auth.uid() and public.has_current_access(auth.uid()));
drop policy if exists task_active_insert on public.task_summaries;
create policy task_active_insert on public.task_summaries for insert to authenticated
  with check (user_id=auth.uid() and public.has_current_access(auth.uid()));

revoke all on function public.has_current_access(uuid) from public,anon;
grant execute on function public.has_current_access(uuid) to authenticated,service_role;
revoke all on function public.is_admin() from public,anon;
grant execute on function public.is_admin() to authenticated;
revoke all on function public.touch_last_login() from public,anon;
grant execute on function public.touch_last_login() to authenticated;


create or replace function public.admin_set_account_validity(
  p_operator_id uuid,
  p_user_id uuid,
  p_access_starts_at timestamptz,
  p_access_expires_at timestamptz
) returns public.profiles
language plpgsql security definer set search_path=public as $$
declare changed public.profiles;
begin
  if not exists (
    select 1 from public.profiles p where p.id=p_operator_id and p.role='admin' and p.status='active'
      and (p.access_starts_at is null or p.access_starts_at<=now())
      and (p.access_expires_at is null or p.access_expires_at>now())
  ) then raise exception '当前账号没有管理员权限或管理员账号已过有效期'; end if;
  if p_access_starts_at is not null and p_access_expires_at is not null and p_access_starts_at>=p_access_expires_at then
    raise exception '到期时间必须晚于开始时间';
  end if;
  if p_operator_id=p_user_id and ((p_access_starts_at is not null and p_access_starts_at>now()) or (p_access_expires_at is not null and p_access_expires_at<=now())) then
    raise exception '管理员不能把自己的账号设置为当前不可用';
  end if;
  update public.profiles set access_starts_at=p_access_starts_at,access_expires_at=p_access_expires_at
    where id=p_user_id returning * into strict changed;
  insert into public.approval_logs(user_id,operator_id,action,reason)
    values(p_user_id,p_operator_id,'set-validity',
      '开始：'||coalesce(p_access_starts_at::text,'立即')||'；到期：'||coalesce(p_access_expires_at::text,'长期'));
  return changed;
end;
$$;
revoke all on function public.admin_set_account_validity(uuid,uuid,timestamptz,timestamptz) from public,anon,authenticated;
grant execute on function public.admin_set_account_validity(uuid,uuid,timestamptz,timestamptz) to service_role;
