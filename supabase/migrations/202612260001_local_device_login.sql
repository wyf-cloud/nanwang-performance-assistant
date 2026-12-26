-- End remote automatic approvals and revoke grants issued by the old transport.
alter table public.device_auth_challenges
 add column if not exists protocol_version integer not null default 1,
 add column if not exists public_key_hash text,
 add column if not exists failure_code text;
delete from public.device_auth_challenges;
delete from public.device_auth_sessions;

-- Lock the binding while claiming the challenge so rebind and login serialize.
create or replace function public.complete_local_device_login(
 p_user_id uuid,p_challenge_hash text,p_public_key_hash text,
 p_token_hash text,p_session_token text,p_expires_at timestamptz
) returns void language plpgsql security definer set search_path=public,extensions as $$
declare bound public.profiles; claimed integer;
begin
 select * into strict bound from public.profiles where id=p_user_id for update;
 if bound.role='admin' or bound.status<>'active' or bound.device_public_key is null
  or (bound.access_starts_at is not null and bound.access_starts_at>now())
  or (bound.access_expires_at is not null and bound.access_expires_at<=now())
  or encode(extensions.digest(bound.device_public_key,'sha256'),'hex')<>p_public_key_hash then
  raise exception '设备绑定或账号状态已变化，请重新登录';
 end if;
 update public.device_auth_challenges set consumed_at=now(),verified_at=now(),
  session_token=p_session_token,session_expires_at=p_expires_at
 where user_id=p_user_id and challenge_hash=p_challenge_hash and protocol_version=2
  and public_key_hash=p_public_key_hash and consumed_at is null and expires_at>now();
 get diagnostics claimed=row_count;
 if claimed<>1 then raise exception '设备认证已过期或已使用，请重新登录'; end if;
 insert into public.device_auth_sessions(user_id,token_hash,public_key_hash,expires_at)
 values(p_user_id,p_token_hash,p_public_key_hash,p_expires_at);
end;
$$;
revoke all on function public.complete_local_device_login(uuid,text,text,text,text,timestamptz) from public,anon,authenticated;
grant execute on function public.complete_local_device_login(uuid,text,text,text,text,timestamptz) to service_role;
