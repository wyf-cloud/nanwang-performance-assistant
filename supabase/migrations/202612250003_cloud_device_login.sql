-- Cloud-mediated device login. The connector receives a short-lived challenge from
-- the cloud channel and returns only a signature. No browser-to-loopback request is
-- needed for ordinary-account authentication.
alter table public.device_auth_challenges
  add column if not exists challenge text,
  add column if not exists verified_at timestamptz,
  add column if not exists session_token text,
  add column if not exists session_expires_at timestamptz;

do $$ begin
  if not exists(select 1 from pg_constraint where conname='device_auth_challenges_challenge_valid') then
    alter table public.device_auth_challenges add constraint device_auth_challenges_challenge_valid
      check(challenge is null or length(challenge) between 40 and 100);
  end if;
end $$;

create index if not exists device_auth_challenges_pending_idx
  on public.device_auth_challenges(user_id,expires_at,consumed_at,created_at desc);

-- These columns remain service-role only. They hold a short-lived challenge and
-- session token only until the challenge is cleaned up.
revoke all on public.device_auth_challenges from anon,authenticated;
grant all on public.device_auth_challenges to service_role;
