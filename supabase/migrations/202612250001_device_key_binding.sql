-- Bind each ordinary account to one connector-held signing key.
create extension if not exists pgcrypto with schema extensions;

alter table public.profiles add column if not exists device_public_key text;

do $$ begin
  if not exists(select 1 from pg_constraint where conname='profiles_device_public_key_valid') then
    alter table public.profiles add constraint profiles_device_public_key_valid
      check(device_public_key is null or device_public_key ~ '^[A-Za-z0-9+/]{80,512}={0,2}$');
  end if;
end $$;

create table if not exists public.device_auth_challenges (
  user_id uuid not null references public.profiles(id) on delete cascade,
  challenge_hash text not null check(challenge_hash ~ '^[0-9a-f]{64}$'),
  expires_at timestamptz not null,
  consumed_at timestamptz,
  created_at timestamptz not null default now(),
  primary key(user_id,challenge_hash)
);
create index if not exists device_auth_challenges_expiry_idx on public.device_auth_challenges(expires_at);

create table if not exists public.device_auth_sessions (
  user_id uuid not null references public.profiles(id) on delete cascade,
  token_hash text primary key check(token_hash ~ '^[0-9a-f]{64}$'),
  public_key_hash text not null check(public_key_hash ~ '^[0-9a-f]{64}$'),
  expires_at timestamptz not null,
  created_at timestamptz not null default now()
);
create index if not exists device_auth_sessions_user_expiry_idx on public.device_auth_sessions(user_id,expires_at);
alter table public.device_auth_challenges enable row level security;
alter table public.device_auth_sessions enable row level security;
revoke all on public.device_auth_challenges,public.device_auth_sessions from anon,authenticated;
grant all on public.device_auth_challenges,public.device_auth_sessions to service_role;

create or replace function public.admin_set_device_public_key(
  p_operator_id uuid,p_user_id uuid,p_device_public_key text
) returns public.profiles
language plpgsql security definer set search_path=public,extensions as $$
declare changed public.profiles; normalized_key text;
begin
  if not exists(select 1 from public.profiles p where p.id=p_operator_id and p.role='admin' and p.status='active'
    and (p.access_starts_at is null or p.access_starts_at<=now())
    and (p.access_expires_at is null or p.access_expires_at>now())) then
    raise exception '当前账号没有管理员权限或管理员账号已过有效期';
  end if;
  normalized_key:=nullif(regexp_replace(btrim(coalesce(p_device_public_key,'')),'[[:space:]]','','g'),'');
  if normalized_key is not null and normalized_key !~ '^[A-Za-z0-9+/]{80,512}={0,2}$' then
    raise exception '设备公钥格式无效，请粘贴连接器导出的完整设备绑定码';
  end if;
  update public.profiles set device_public_key=normalized_key,device_cpu_serial=null,device_mac_addresses=null
    where id=p_user_id returning * into strict changed;
  delete from public.device_auth_sessions where user_id=p_user_id;
  delete from public.device_auth_challenges where user_id=p_user_id;
  insert into public.approval_logs(user_id,operator_id,action,reason)
    values(p_user_id,p_operator_id,'set-device-public-key',case when normalized_key is null then '已解除电脑密钥绑定' else '已设置电脑密钥绑定' end);
  return changed;
end;
$$;
revoke all on function public.admin_set_device_public_key(uuid,uuid,text) from public,anon,authenticated;
grant execute on function public.admin_set_device_public_key(uuid,uuid,text) to service_role;

create or replace function public.device_access_allowed(p_user_id uuid default auth.uid()) returns boolean
language sql stable security definer set search_path=public,extensions as $$
  select exists(select 1 from public.profiles p where p.id=p_user_id and (
    p.role='admin' or (
      p.device_public_key is not null and exists(
        select 1 from public.device_auth_sessions s
        cross join lateral (select coalesce(nullif(current_setting('request.headers',true),''),'{}')::jsonb as value) h
        where s.user_id=p_user_id and s.expires_at>now()
          and s.token_hash=encode(extensions.digest(coalesce(h.value->>'x-nw-device-session',''),'sha256'),'hex')
          and s.public_key_hash=encode(extensions.digest(p.device_public_key,'sha256'),'hex')
      )
    )
  ));
$$;
revoke all on function public.device_access_allowed(uuid) from public,anon;
grant execute on function public.device_access_allowed(uuid) to authenticated,service_role;

create or replace function public.has_current_access(p_user_id uuid default auth.uid()) returns boolean
language sql stable security definer set search_path=public as $$
  select exists(select 1 from public.profiles p where p.id=p_user_id and p.status='active'
    and (p.access_starts_at is null or p.access_starts_at<=now())
    and (p.access_expires_at is null or p.access_expires_at>now()))
    and public.device_access_allowed(p_user_id);
$$;
revoke all on function public.has_current_access(uuid) from public,anon;
grant execute on function public.has_current_access(uuid) to authenticated,service_role;

-- Existing self-read policy remains available for login bootstrap. Business RLS gates use has_current_access.
drop policy if exists operation_logs_self_read on public.operation_logs;
create policy operation_logs_self_read on public.operation_logs for select to authenticated
  using ((user_id=auth.uid() and public.has_current_access(auth.uid())) or public.is_admin());
drop policy if exists task_self_read on public.task_summaries;
create policy task_self_read on public.task_summaries for select to authenticated
  using ((user_id=auth.uid() and public.has_current_access(auth.uid())) or public.is_admin());
