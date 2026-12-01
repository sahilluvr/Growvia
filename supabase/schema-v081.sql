-- v081: allow the Scale and Sentinel plans (added in v080) in subscriptions.
-- Only widens the list of allowed plan names: no existing row is read, changed or locked for long. Safe to run more than once.
alter table public.subscriptions drop constraint if exists subscriptions_plan_check;
alter table public.subscriptions add constraint subscriptions_plan_check
  check (plan in ('free','pro','growth','scale','sentinel','agency'));
