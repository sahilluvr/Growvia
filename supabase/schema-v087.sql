-- Growvia v087 — run once in Supabase → SQL Editor before deploying. Safe to run again.
-- Nothing here changes existing subscriptions, plans or data.

-- 1. Private payment links (/pay/…): one-time payments, readable only by the server.
create table if not exists public.paylink_payments (
  id text primary key,
  provider text not null check (provider in ('razorpay','dodo')),
  currency text not null check (currency in ('USD','INR')),
  amount integer not null check (amount > 0),
  status text not null default 'pending' check (status in ('pending','paid','failed')),
  name text, email text, phone text, note text, method text,
  provider_ref text, provider_payment_id text,
  paid_at timestamptz,
  created_at timestamptz not null default now()
);
create index if not exists paylink_payments_created on public.paylink_payments (created_at desc);
alter table public.paylink_payments enable row level security; -- no policies: only the service role reads or writes
grant all on public.paylink_payments to service_role;
revoke all on public.paylink_payments from anon, authenticated;

-- 2. Outreach safety.
-- Business address printed in campaign emails (US CAN-SPAM). address_asked_at starts a 14-day grace period.
alter table public.businesses add column if not exists mailing_address text;
alter table public.businesses add column if not exists address_asked_at timestamptz;
-- One-time "I'll email businesses, not consumers, and honour opt-outs" confirmation before the first cold campaign.
alter table public.profiles add column if not exists outreach_terms_at timestamptz;

-- Addresses that must never be emailed by this account again (unsubscribed, bounced, complained).
create table if not exists public.email_suppressions (
  owner_id uuid not null references auth.users(id) on delete cascade,
  email text not null,
  reason text not null check (reason in ('unsubscribe','bounce','complaint','manual')),
  created_at timestamptz not null default now(),
  primary key (owner_id, email)
);
alter table public.email_suppressions enable row level security;
drop policy if exists "team_read" on public.email_suppressions;
drop policy if exists "team_write" on public.email_suppressions;
drop policy if exists "team_delete" on public.email_suppressions;
create policy "team_read" on public.email_suppressions for select to authenticated using (public.gv_can(owner_id, null, 'read'));
create policy "team_write" on public.email_suppressions for insert to authenticated with check (public.gv_can(owner_id, null, 'write'));
create policy "team_delete" on public.email_suppressions for delete to authenticated using (public.gv_can(owner_id, null, 'write'));
grant select, insert, delete on public.email_suppressions to authenticated;
grant all on public.email_suppressions to service_role;
-- Start the list from what's already known: unsubscribed and bounced leads.
insert into public.email_suppressions (owner_id, email, reason)
  select distinct on (owner_id, lower(email)) owner_id, lower(email), case when unsubscribed then 'unsubscribe' else 'bounce' end
  from public.leads where email is not null and (unsubscribed or email_status = 'bounced')
on conflict do nothing;
-- How a reply was sorted in the inbox: interested · not_now · unsubscribe.
alter table public.threads add column if not exists reply_label text;

-- 3. Lead finder: saved searches (re-run only when clicked).
create table if not exists public.finder_saved_searches (
  id uuid primary key default gen_random_uuid(),
  owner_id uuid not null references auth.users(id) on delete cascade,
  what text not null, "where" text not null,
  created_at timestamptz not null default now(),
  unique (owner_id, what, "where")
);
alter table public.finder_saved_searches enable row level security;
grant all on public.finder_saved_searches to service_role;
revoke all on public.finder_saved_searches from anon, authenticated;

-- 4. Campaigns: A/B subject lines, each lead's local time zone, AI-written first lines.
alter table public.sequence_steps add column if not exists subject_b text;
alter table public.sequence_steps add column if not exists ab_winner text check (ab_winner in ('a','b'));
alter table public.messages add column if not exists variant text;
alter table public.leads add column if not exists timezone text;
alter table public.leads add column if not exists icebreaker text;

-- 5. Prospect audits (shareable one-page audit of a lead's website) and the free audit tool on the website.
create table if not exists public.prospect_audits (
  id uuid primary key default gen_random_uuid(),
  owner_id uuid references auth.users(id) on delete cascade,   -- null = made with the free tool on the website
  business_id uuid,
  lead_id uuid references public.leads(id) on delete set null,
  host text not null,
  visitor text,                                                -- hashed IP, free tool only (1 a day each)
  data jsonb not null,
  views int not null default 0,
  created_at timestamptz not null default now()
);
create index if not exists prospect_audits_owner on public.prospect_audits (owner_id, created_at desc);
create index if not exists prospect_audits_free on public.prospect_audits (created_at desc) where owner_id is null;
alter table public.prospect_audits enable row level security;
grant all on public.prospect_audits to service_role;
revoke all on public.prospect_audits from anon, authenticated;

-- 6. Funnel and health cards in admin (counts only, read when the page is opened).
create table if not exists public.app_events (
  id bigint generated always as identity primary key,
  owner_id uuid references auth.users(id) on delete cascade,
  name text not null,      -- signup · mailbox_connected · campaign_launched · first_reply · paid · cancelled · error
  detail text,
  created_at timestamptz not null default now()
);
create index if not exists app_events_name_at on public.app_events (name, created_at desc);
create unique index if not exists app_events_once on public.app_events (owner_id, name) where name in ('signup','mailbox_connected','campaign_launched','first_reply','paid');
alter table public.app_events enable row level security;
grant all on public.app_events to service_role;
revoke all on public.app_events from anon, authenticated;
