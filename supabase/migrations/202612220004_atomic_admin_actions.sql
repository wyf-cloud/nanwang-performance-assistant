-- Apply account changes and their audit entry in the same transaction.
create or replace function public.admin_update_account(
 p_operator_id uuid,
 p_user_id uuid,
 p_action text,
 p_role text default null,
 p_reason text default null,
 p_active boolean default true
) returns public.profiles
language plpgsql
security definer
set search_path = public
as $$
declare
 target public.profiles;
 changed public.profiles;
begin
 perform pg_advisory_xact_lock(hashtextextended('nanwang:last-active-admin', 0));
 if not exists (select 1 from public.profiles where id=p_operator_id and role='admin' and status='active') then
  raise exception 'Admin permission required';
 end if;
 if p_action not in ('create','approve','disable','reject','restore','set-role','delete') or p_action is null then
  raise exception '无效的账号操作';
 end if;
 if p_action in ('create','set-role') and (p_role is null or p_role not in ('user','reviewer','admin')) then
  raise exception '无效的角色';
 end if;
 if p_operator_id=p_user_id and (p_action in ('create','disable','reject','delete') or (p_action='set-role' and p_role<>'admin')) then
  raise exception '请保留当前管理员的使用权限';
 end if;
 select * into strict target from public.profiles where id=p_user_id for update;
 if p_action='create' and (target.status<>'pending' or target.role<>'user') then
  raise exception '账号已经完成初始化';
 end if;
 update public.profiles set
  status=case
   when p_action='create' then (case when p_active then 'active' else 'pending' end)::public.profile_status
   when p_action in ('approve','restore') then 'active'::public.profile_status
   when p_action='disable' then 'disabled'::public.profile_status
   when p_action='reject' then 'rejected'::public.profile_status
   when p_action='delete' then 'deleted'::public.profile_status
   else status end,
  role=case when p_action in ('create','set-role') then p_role::public.profile_role else role end,
  approved_by=case when p_action in ('approve','restore') or (p_action='create' and p_active) then p_operator_id else approved_by end,
  approved_at=case when p_action in ('approve','restore') or (p_action='create' and p_active) then now() else approved_at end
 where id=p_user_id returning * into changed;
 insert into public.approval_logs(user_id,operator_id,action,reason)
 values(p_user_id,p_operator_id,p_action,left(p_reason,1000));
 return changed;
end;
$$;
revoke all on function public.admin_update_account(uuid,uuid,text,text,text,boolean) from public,anon,authenticated;
grant execute on function public.admin_update_account(uuid,uuid,text,text,text,boolean) to service_role;
