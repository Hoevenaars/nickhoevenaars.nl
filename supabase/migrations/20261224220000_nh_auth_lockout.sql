-- Server-side admin login attempts, IP lockouts, sessions and audit log.
-- Apply this in the Fluweel SQL editor after merge. Do not apply from CI or from this agent.
-- RLS is on and forced. anon/authenticated have no grants; only the service role writes.

create table if not exists public.nh_auth_attempts (
  id uuid primary key default gen_random_uuid(),
  ip text not null,
  email text,
  success boolean not null,
  failure_reason text,
  user_agent text,
  created_at timestamptz not null default now()
);

create table if not exists public.nh_auth_lockouts (
  id uuid primary key default gen_random_uuid(),
  ip text not null,
  locked_at timestamptz not null default now(),
  locked_until timestamptz not null,
  lifted_at timestamptz,
  email_sent_at timestamptz,
  email_error text,
  created_at timestamptz not null default now()
);

create table if not exists public.nh_auth_sessions (
  id uuid primary key default gen_random_uuid(),
  token_hash text not null unique,
  user_id uuid not null references auth.users (id) on delete cascade,
  ip text,
  user_agent text,
  expires_at timestamptz not null,
  revoked_at timestamptz,
  created_at timestamptz not null default now()
);

create table if not exists public.nh_auth_audit (
  id uuid primary key default gen_random_uuid(),
  event text not null,
  ip text,
  email text,
  user_id uuid,
  detail jsonb not null default '{}'::jsonb,
  created_at timestamptz not null default now()
);

create index if not exists nh_auth_attempts_ip_created_idx
  on public.nh_auth_attempts (ip, created_at desc);
create index if not exists nh_auth_lockouts_ip_active_idx
  on public.nh_auth_lockouts (ip, locked_until desc)
  where lifted_at is null;
create unique index if not exists nh_auth_lockouts_one_active_ip
  on public.nh_auth_lockouts (ip)
  where lifted_at is null;
create index if not exists nh_auth_sessions_user_idx
  on public.nh_auth_sessions (user_id, expires_at desc);
create index if not exists nh_auth_audit_created_idx
  on public.nh_auth_audit (created_at desc);

do $$
declare
  t text;
begin
  foreach t in array array[
    'nh_auth_attempts', 'nh_auth_lockouts', 'nh_auth_sessions', 'nh_auth_audit'
  ]
  loop
    execute format('alter table public.%I enable row level security', t);
    execute format('alter table public.%I force row level security', t);
    execute format('revoke all on table public.%I from public, anon, authenticated', t);
    execute format('grant select, insert, update, delete on table public.%I to service_role', t);
  end loop;
end $$;

create or replace function public.nh_lift_expired_lockouts(p_ip text)
returns void
language plpgsql
security invoker
set search_path = ''
as $$
begin
  update public.nh_auth_lockouts
     set lifted_at = now()
   where ip = p_ip
     and lifted_at is null
     and locked_until <= now();
end;
$$;

revoke all on function public.nh_lift_expired_lockouts(text) from public, anon, authenticated;
grant execute on function public.nh_lift_expired_lockouts(text) to service_role;
