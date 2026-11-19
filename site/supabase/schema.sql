-- stockcash accounts, API keys and hosted credits.
-- Run in Supabase SQL editor. Safe to re-run.

create extension if not exists pgcrypto;

/* -------------------------------------------------------------------------- */
/* Profiles                                                                   */
/* -------------------------------------------------------------------------- */

create table if not exists public.profiles (
  id uuid primary key references auth.users on delete cascade,
  email text,
  plan text not null default 'free' check (plan in ('free', 'pro')),
  credits_total int not null default 20,
  credits_used int not null default 0,
  period_start timestamptz not null default now(),
  period_end timestamptz not null default (now() + interval '1 month'),
  stripe_customer_id text,
  updated_at timestamptz not null default now()
);

create or replace function public.handle_new_user()
returns trigger
language plpgsql
security definer
set search_path = public
as $$
begin
  insert into public.profiles (id, email)
  values (new.id, new.email)
  on conflict (id) do nothing;
  return new;
end;
$$;

drop trigger if exists on_auth_user_created on auth.users;
create trigger on_auth_user_created
  after insert on auth.users
  for each row execute function public.handle_new_user();

/* -------------------------------------------------------------------------- */
/* API keys                                                                   */
/* -------------------------------------------------------------------------- */

create table if not exists public.api_keys (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null references public.profiles(id) on delete cascade,
  key text not null unique,
  label text not null default 'default',
  revoked boolean not null default false,
  created_at timestamptz not null default now()
);

create index if not exists api_keys_user_idx on public.api_keys (user_id);

-- Returns the caller's active key, creating one on first use.
create or replace function public.ensure_api_key()
returns text
language plpgsql
security definer
set search_path = public, extensions
as $$
declare
  uid uuid := auth.uid();
  existing text;
begin
  if uid is null then
    raise exception 'not authenticated';
  end if;

  select key into existing
  from public.api_keys
  where user_id = uid and revoked = false
  order by created_at asc
  limit 1;

  if existing is not null then
    return existing;
  end if;

  insert into public.api_keys (user_id, key)
  values (uid, 'sc_live_' || encode(gen_random_bytes(24), 'hex'))
  returning key into existing;

  return existing;
end;
$$;

revoke all on function public.ensure_api_key() from public;
grant execute on function public.ensure_api_key() to authenticated;

create or replace function public.rotate_api_key()
returns text
language plpgsql
security definer
set search_path = public, extensions
as $$
declare
  uid uuid := auth.uid();
  fresh text;
begin
  if uid is null then raise exception 'not authenticated'; end if;
  update public.api_keys set revoked = true where user_id = uid and revoked = false;
  insert into public.api_keys (user_id, key, label)
  values (uid, 'sc_live_' || encode(gen_random_bytes(24), 'hex'), 'default')
  returning key into fresh;
  return fresh;
end;
$$;

revoke all on function public.rotate_api_key() from public;
grant execute on function public.rotate_api_key() to authenticated;

/* -------------------------------------------------------------------------- */
/* Local license mirror (shown in the dashboard)                              */
/* -------------------------------------------------------------------------- */

create table if not exists public.licenses (
  sub text primary key,
  email text,
  plan text not null default 'pro',
  credits int not null default 1000,
  period_start timestamptz,
  period_end timestamptz,
  stripe_customer_id text,
  key text,
  updated_at timestamptz not null default now()
);

create index if not exists licenses_email_idx on public.licenses (lower(email));

alter table public.licenses enable row level security;

drop policy if exists "read own license" on public.licenses;
create policy "read own license" on public.licenses
  for select using (lower(email) = lower(coalesce(auth.jwt() ->> 'email', '')));

/* -------------------------------------------------------------------------- */
/* Hosted usage                                                               */
/* -------------------------------------------------------------------------- */

-- The gateway calls this on every request to learn who the API key belongs to.
create or replace function public.resolve_api_key(p_key text)
returns jsonb
language plpgsql
security definer
set search_path = public
as $$
declare
  k public.api_keys;
  p public.profiles;
begin
  select * into k
  from public.api_keys
  where key = p_key and revoked = false
  limit 1;

  if k.user_id is null then
    return jsonb_build_object('ok', false, 'error', 'invalid_api_key');
  end if;

  select * into p from public.profiles where id = k.user_id;

  return jsonb_build_object(
    'ok', true,
    'user_id', p.id,
    'email', p.email,
    'plan', p.plan,
    'credits_remaining', greatest(0, p.credits_total - p.credits_used),
    'period_end', p.period_end
  );
end;
$$;

revoke all on function public.resolve_api_key(text) from public;
grant execute on function public.resolve_api_key(text) to service_role;


create table if not exists public.usage_events (
  id bigint generated always as identity primary key,
  user_id uuid not null references public.profiles(id) on delete cascade,
  api_key text not null,
  tool text not null,
  credits int not null,
  created_at timestamptz not null default now()
);

create index if not exists usage_user_time_idx on public.usage_events (user_id, created_at desc);

-- Called by the gateway with the service role. Charges only if the balance covers it.
create or replace function public.charge_credits(p_key text, p_tool text, p_cost int)
returns jsonb
language plpgsql
security definer
set search_path = public
as $$
declare
  k public.api_keys;
  p public.profiles;
  remaining int;
begin
  if p_cost < 0 then raise exception 'negative cost'; end if;

  select * into k
  from public.api_keys
  where key = p_key and revoked = false
  limit 1;

  if k.user_id is null then
    return jsonb_build_object('ok', false, 'error', 'invalid_api_key');
  end if;

  select * into p from public.profiles where id = k.user_id for update;

  -- Roll the free monthly allowance forward when the period has passed.
  if now() >= p.period_end then
    p.credits_used := 0;
    p.period_start := now();
    p.period_end := now() + interval '1 month';
  end if;

  if p.credits_used + p_cost > p.credits_total then
    update public.profiles
    set credits_used = p.credits_used, period_start = p.period_start, period_end = p.period_end, updated_at = now()
    where id = p.id;
    return jsonb_build_object(
      'ok', false,
      'error', 'insufficient_credits',
      'credits_total', p.credits_total,
      'credits_used', p.credits_used,
      'period_end', p.period_end
    );
  end if;

  update public.profiles
  set credits_used = p.credits_used + p_cost,
      period_start = p.period_start,
      period_end = p.period_end,
      updated_at = now()
  where id = p.id
  returning credits_total - credits_used into remaining;

  insert into public.usage_events (user_id, api_key, tool, credits)
  values (p.id, p_key, p_tool, p_cost);

  return jsonb_build_object(
    'ok', true,
    'plan', p.plan,
    'credits_remaining', remaining,
    'period_end', p.period_end
  );
end;
$$;

revoke all on function public.charge_credits(text, text, int) from public;
grant execute on function public.charge_credits(text, text, int) to service_role;

-- Compensate a charge when the backend request failed before doing any work.
create or replace function public.refund_credits(p_key text, p_tool text, p_cost int)
returns void
language plpgsql
security definer
set search_path = public
as $$
declare
  uid uuid;
begin
  select user_id into uid from public.api_keys where key = p_key and revoked = false limit 1;
  if uid is null then return; end if;
  update public.profiles
  set credits_used = greatest(0, credits_used - p_cost), updated_at = now()
  where id = uid;
  insert into public.usage_events (user_id, api_key, tool, credits)
  values (uid, p_key, p_tool || ':refund', -p_cost);
end;
$$;

revoke all on function public.refund_credits(text, text, int) from public;
grant execute on function public.refund_credits(text, text, int) to service_role;

-- Used by the Stripe webhook for credit packs.
create or replace function public.add_credits(p_user uuid, p_amount int)
returns void
language plpgsql
security definer
set search_path = public
as $$
begin
  if p_amount <= 0 then return; end if;
  update public.profiles
  set credits_total = credits_total + p_amount, updated_at = now()
  where id = p_user;
end;
$$;

revoke all on function public.add_credits(uuid, int) from public;
grant execute on function public.add_credits(uuid, int) to service_role;

/* -------------------------------------------------------------------------- */
/* Row level security                                                         */
/* -------------------------------------------------------------------------- */

alter table public.profiles enable row level security;
alter table public.api_keys enable row level security;
alter table public.usage_events enable row level security;

drop policy if exists "read own profile" on public.profiles;
create policy "read own profile" on public.profiles
  for select using (auth.uid() = id);

drop policy if exists "read own keys" on public.api_keys;
create policy "read own keys" on public.api_keys
  for select using (auth.uid() = user_id);

drop policy if exists "read own usage" on public.usage_events;
create policy "read own usage" on public.usage_events
  for select using (auth.uid() = user_id);

-- No client-side inserts/updates: profiles are written by the Stripe webhook
-- (service role) and keys by the security-definer functions above.
