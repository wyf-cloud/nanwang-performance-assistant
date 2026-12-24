begin;
insert into auth.users(id,email) values
 ('00000000-0000-0000-0000-000000000001','admin@fixture.test'),
 ('00000000-0000-0000-0000-000000000002','user@fixture.test');
update public.profiles set status='active';
update public.profiles set role='admin' where id='00000000-0000-0000-0000-000000000001';
select public.admin_set_device_binding('00000000-0000-0000-0000-000000000001','00000000-0000-0000-0000-000000000002',' abcd1234 ',array['aa-bb-cc-dd-ee-ff','00:11:22:33:44:55','AA:BB:CC:DD:EE:FF']);

do $$ begin
 if not exists(select 1 from public.profiles where id='00000000-0000-0000-0000-000000000002' and device_cpu_serial='ABCD1234' and device_mac_addresses=array['001122334455','AABBCCDDEEFF']) then raise exception 'normalization failed'; end if;
 if not exists(select 1 from public.approval_logs where action='set-device-binding') then raise exception 'audit missing'; end if;
 if public.has_current_access('00000000-0000-0000-0000-000000000002') then raise exception 'missing device headers allowed'; end if;
 if not public.has_current_access('00000000-0000-0000-0000-000000000001') then raise exception 'unbound existing administrator locked out'; end if;
 begin
  perform public.admin_set_device_binding('00000000-0000-0000-0000-000000000002','00000000-0000-0000-0000-000000000001','ABC',array['001122334455']);
  raise exception 'non-admin update allowed';
 exception when others then
  if sqlerrm='non-admin update allowed' then raise; end if;
 end;
 begin
  perform public.admin_set_device_binding('00000000-0000-0000-0000-000000000001','00000000-0000-0000-0000-000000000002','ABC',array['invalid']);
  raise exception 'invalid MAC allowed';
 exception when others then
  if sqlerrm='invalid MAC allowed' then raise; end if;
 end;
 begin
  perform public.admin_set_device_binding('00000000-0000-0000-0000-000000000001','00000000-0000-0000-0000-000000000002',null,array['001122334455']);
  raise exception 'partial binding allowed';
 exception when others then
  if sqlerrm='partial binding allowed' then raise; end if;
 end;
 if has_function_privilege('authenticated','public.admin_set_device_binding(uuid,uuid,text,text[])','execute') then raise exception 'authenticated role can bypass Edge administrator validation'; end if;
end $$;

set local role authenticated;
select set_config('request.jwt.claim.sub','00000000-0000-0000-0000-000000000002',true);
select set_config('request.headers','{"x-nw-device-cpu":"ABCD1234","x-nw-device-macs":"AABBCCDDEEFF"}',true);
do $$ begin
 if not public.has_current_access() then raise exception 'matching bound device denied'; end if;
end $$;
insert into public.operation_logs(action) values ('device-match-success');
select set_config('request.headers','{"x-nw-device-cpu":"FFFF1234","x-nw-device-macs":"AABBCCDDEEFF"}',true);
do $$ begin
 if public.has_current_access() then raise exception 'wrong CPU allowed'; end if;
 if exists(select 1 from public.operation_logs) then raise exception 'bound log read allowed without device'; end if;
 if not exists(select 1 from public.profiles where id=auth.uid()) then raise exception 'login profile bootstrap denied'; end if;
 begin
  insert into public.operation_logs(action) values ('should-be-blocked');
  raise exception 'wrong device write allowed';
 exception when insufficient_privilege then null;
 end;
end $$;
select set_config('request.headers','{"x-nw-device-cpu":"ABCD1234","x-nw-device-macs":"FFFFFFFFFFFE"}',true);
do $$ begin if public.has_current_access() then raise exception 'wrong MAC allowed'; end if; end $$;
select set_config('request.headers','{"x-nw-device-cpu":"ABCD1234","x-nw-device-macs":"00-11-22-33-44-55"}',true);
do $$ begin if not public.has_current_access() then raise exception 'second registered MAC denied'; end if; end $$;
reset role;

update public.profiles set access_expires_at=now()-interval '1 minute' where id='00000000-0000-0000-0000-000000000002';
do $$ begin if public.has_current_access('00000000-0000-0000-0000-000000000002') then raise exception 'expired bound account allowed'; end if; end $$;
update public.profiles set access_expires_at=null where id='00000000-0000-0000-0000-000000000002';
select public.admin_set_device_binding('00000000-0000-0000-0000-000000000001','00000000-0000-0000-0000-000000000002',null,null) is not null;
select set_config('request.headers','{}',true);
do $$ begin if not public.has_current_access('00000000-0000-0000-0000-000000000002') then raise exception 'unbind failed'; end if; end $$;
rollback;
select 'PASS - normalization, audit, administrator restrictions, empty/wrong/matching device, RLS read/write, expiry and unbind' as result;
