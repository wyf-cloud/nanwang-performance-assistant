create extension if not exists pgcrypto;

create type public.profile_status as enum ('pending','active','disabled','rejected','deleted');
create type public.profile_role as enum ('user','reviewer','admin');

create table public.profiles (
  id uuid primary key references auth.users(id) on delete cascade,
  email text not null,
  display_name text not null default '',
  department text,
  phone text,
  status public.profile_status not null default 'pending',
  role public.profile_role not null default 'user',
  approved_by uuid references public.profiles(id) on delete set null,
  approved_at timestamptz,
  last_login_at timestamptz,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);

create table public.approval_logs (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null references public.profiles(id) on delete cascade,
  operator_id uuid not null references public.profiles(id),
  action text not null,
  reason text,
  created_at timestamptz not null default now()
);

create table public.operation_logs (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null default auth.uid() references public.profiles(id) on delete cascade,
  action text not null,
  library_name text,
  task_id text,
  result text,
  metadata jsonb not null default '{}'::jsonb,
  created_at timestamptz not null default now()
);

create table public.task_summaries (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null default auth.uid() references public.profiles(id) on delete cascade,
  library_name text not null,
  task_type text not null,
  status text not null,
  total_count integer not null default 0,
  success_count integer not null default 0,
  failed_count integer not null default 0,
  error_summary text,
  started_at timestamptz,
  finished_at timestamptz,
  created_at timestamptz not null default now()
);

create index profiles_status_idx on public.profiles(status);
create index profiles_role_idx on public.profiles(role);
create index operation_logs_user_created_idx on public.operation_logs(user_id,created_at desc);
create index task_summaries_user_created_idx on public.task_summaries(user_id,created_at desc);

create or replace function public.set_updated_at() returns trigger
language plpgsql security invoker set search_path=public as $$
begin new.updated_at=now(); return new; end;
$$;
drop trigger if exists profiles_updated_at on public.profiles;
create trigger profiles_updated_at before update on public.profiles for each row execute function public.set_updated_at();

create or replace function public.handle_new_user() returns trigger
language plpgsql security definer set search_path=public as $$
begin
  insert into public.profiles(id,email,display_name,department)
  values(new.id,coalesce(new.email,''),coalesce(new.raw_user_meta_data->>'display_name',''),new.raw_user_meta_data->>'department');
  return new;
end;
$$;
drop trigger if exists on_auth_user_created on auth.users;
create trigger on_auth_user_created after insert on auth.users for each row execute function public.handle_new_user();

create or replace function public.is_admin() returns boolean
language sql stable security definer set search_path=public as $$
  select exists(select 1 from public.profiles where id=auth.uid() and role='admin' and status='active');
$$;

create or replace function public.touch_last_login() returns void
language sql security definer set search_path=public as $$
  update public.profiles set last_login_at=now() where id=auth.uid() and status='active';
$$;

alter table public.profiles enable row level security;
alter table public.approval_logs enable row level security;
alter table public.operation_logs enable row level security;
alter table public.task_summaries enable row level security;

create policy profiles_self_read on public.profiles for select to authenticated
  using (id=auth.uid() or public.is_admin());
create policy approval_logs_admin_read on public.approval_logs for select to authenticated
  using (public.is_admin());
create policy operation_logs_active_insert on public.operation_logs for insert to authenticated
  with check (user_id=auth.uid() and exists(select 1 from public.profiles p where p.id=auth.uid() and p.status='active'));
create policy operation_logs_self_read on public.operation_logs for select to authenticated
  using (user_id=auth.uid() or public.is_admin());
create policy task_active_insert on public.task_summaries for insert to authenticated
  with check (user_id=auth.uid() and exists(select 1 from public.profiles p where p.id=auth.uid() and p.status='active'));
create policy task_self_read on public.task_summaries for select to authenticated
  using (user_id=auth.uid() or public.is_admin());

revoke all on table public.profiles, public.approval_logs, public.operation_logs, public.task_summaries from anon;
revoke all on table public.profiles, public.approval_logs, public.operation_logs, public.task_summaries from authenticated;
grant select on table public.profiles to authenticated;
grant select on table public.approval_logs to authenticated;
grant select,insert on table public.operation_logs to authenticated;
grant select,insert on table public.task_summaries to authenticated;
grant execute on function public.touch_last_login() to authenticated;
revoke all on function public.is_admin() from public;
grant execute on function public.is_admin() to authenticated;

-- 首个管理员由 Supabase Dashboard > Authentication > Users 创建后执行以下语句。
-- update public.profiles set role='admin', status='active', approved_at=now() where email='admin@example.com';
