-- PostgreSQL rejects the old {80,512} repetition bound. Keep the same
-- base64-like validation while expressing length separately.
alter table public.profiles drop constraint if exists profiles_device_public_key_valid;
alter table public.profiles add constraint profiles_device_public_key_valid
  check(device_public_key is null or (
    length(device_public_key) between 80 and 512 and
    (device_public_key ~ '^[A-Za-z0-9+/]+$'
      or device_public_key ~ '^[A-Za-z0-9+/]+=$'
      or device_public_key ~ '^[A-Za-z0-9+/]+==$')
  ));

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
  if normalized_key is not null and (
    length(normalized_key) not between 80 and 512 or
    not (
      normalized_key ~ '^[A-Za-z0-9+/]+$' or
      normalized_key ~ '^[A-Za-z0-9+/]+=$' or
      normalized_key ~ '^[A-Za-z0-9+/]+==$'
    )
  ) then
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