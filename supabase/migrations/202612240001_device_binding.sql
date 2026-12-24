-- Store device binding on the account and validate administrator changes atomically.
alter table public.profiles
  add column if not exists device_cpu_serial text,
  add column if not exists device_mac_addresses text[];

do $$ begin
  if not exists (select 1 from pg_constraint where conname='profiles_device_binding_pair_valid') then
    alter table public.profiles add constraint profiles_device_binding_pair_valid
      check ((device_cpu_serial is null and device_mac_addresses is null) or
        (device_cpu_serial is not null and length(btrim(device_cpu_serial)) between 1 and 128 and
         device_mac_addresses is not null and coalesce(cardinality(device_mac_addresses),0) between 1 and 32));
  end if;
end $$;

create or replace function public.admin_set_device_binding(
  p_operator_id uuid,
  p_user_id uuid,
  p_device_cpu_serial text,
  p_device_mac_addresses text[]
) returns public.profiles
language plpgsql security definer set search_path=public as $$
declare
  changed public.profiles;
  normalized_serial text;
  normalized_macs text[];
begin
  if not exists (
    select 1 from public.profiles p where p.id=p_operator_id and p.role='admin' and p.status='active'
      and (p.access_starts_at is null or p.access_starts_at<=now())
      and (p.access_expires_at is null or p.access_expires_at>now())
  ) then raise exception '当前账号没有管理员权限或管理员账号已过有效期'; end if;

  if p_device_cpu_serial is null and p_device_mac_addresses is null then
    normalized_serial:=null; normalized_macs:=null;
  else
    normalized_serial:=upper(regexp_replace(btrim(coalesce(p_device_cpu_serial,'')),'\s+','','g'));
    if normalized_serial !~ '^[0-9A-Z._-]{1,128}$' then raise exception 'CPU序列号格式无效'; end if;
    if p_device_mac_addresses is null then raise exception '至少需要一个网卡MAC地址'; end if;
    select array_agg(mac order by mac) into normalized_macs
      from (select distinct upper(regexp_replace(btrim(value),'[:-]','','g')) as mac
        from unnest(p_device_mac_addresses) as item(value) where btrim(value)<>'') normalized;
    if coalesce(cardinality(normalized_macs),0) not between 1 and 32 then raise exception '至少需要一个网卡MAC地址，最多支持32个'; end if;
    if exists(select 1 from unnest(normalized_macs) as item(mac) where mac !~ '^[0-9A-F]{12}$' or mac in ('000000000000','FFFFFFFFFFFF')) then
      raise exception 'MAC地址格式无效';
    end if;
  end if;

  update public.profiles set device_cpu_serial=normalized_serial,device_mac_addresses=normalized_macs
    where id=p_user_id returning * into strict changed;
  insert into public.approval_logs(user_id,operator_id,action,reason)
    values(p_user_id,p_operator_id,'set-device-binding',case when normalized_serial is null then '已解除电脑设备绑定' else '已设置电脑设备绑定' end);
  return changed;
end;
$$;
revoke all on function public.admin_set_device_binding(uuid,uuid,text,text[]) from public,anon,authenticated;
grant execute on function public.admin_set_device_binding(uuid,uuid,text,text[]) to service_role;

-- Own profile reads stay available for the login bootstrap. Privileged reads and
-- writes additionally require the current connector's device headers.
create or replace function public.device_access_allowed(p_user_id uuid default auth.uid()) returns boolean
language sql stable security definer set search_path=public as $$
  select exists(
    select 1 from public.profiles p
    cross join lateral (select coalesce(nullif(current_setting('request.headers',true),''),'{}')::jsonb as value) h
    where p.id=p_user_id and (
      (p.device_cpu_serial is null and p.device_mac_addresses is null)
      or (
        p.device_cpu_serial=upper(regexp_replace(btrim(coalesce(h.value->>'x-nw-device-cpu','')),'\s+','','g'))
        and exists(select 1 from unnest(p.device_mac_addresses) registered(mac)
          where registered.mac=any(string_to_array(upper(regexp_replace(coalesce(h.value->>'x-nw-device-macs',''),'[-:[:space:]]','','g')),',')))
      )
    )
  );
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
create or replace function public.is_admin() returns boolean
language sql stable security definer set search_path=public as $$
  select exists(select 1 from public.profiles p where p.id=auth.uid() and p.role='admin')
    and public.has_current_access(auth.uid());
$$;

drop policy if exists operation_logs_self_read on public.operation_logs;
create policy operation_logs_self_read on public.operation_logs for select to authenticated
  using ((user_id=auth.uid() and public.has_current_access(auth.uid())) or public.is_admin());
drop policy if exists task_self_read on public.task_summaries;
create policy task_self_read on public.task_summaries for select to authenticated
  using ((user_id=auth.uid() and public.has_current_access(auth.uid())) or public.is_admin());
