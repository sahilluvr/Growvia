-- v080: uptime monitoring for Sentinel and Agency plans (checked every 15 minutes). Safe to run more than once.
create table if not exists public.site_uptime (
  business_id  uuid primary key references public.businesses(id) on delete cascade,
  owner_id     uuid not null references auth.users(id) on delete cascade,
  url          text not null,
  status       text not null default 'up',      -- up | down
  since        timestamptz not null default now(),
  fails        int  not null default 0,         -- consecutive failed checks
  last_checked timestamptz,
  last_ms      int,
  last_code    int,
  month        text,                            -- YYYY-MM the counters below belong to
  checks       int  not null default 0,
  up_checks    int  not null default 0,
  updated_at   timestamptz not null default now()
);
alter table public.site_uptime enable row level security;  -- no policies: server (service role) only
grant all on public.site_uptime to service_role;
