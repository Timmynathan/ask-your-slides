-- Email alerts to the owner (3 Dec 2026): new payment requests, feedback, the app failing, Anthropic credit
-- running out (lib/alerts.ts). admin_alerts logs every alert sent; dedupe_key stops repeats (one "failing"
-- email an hour, one "credit" email every six hours). app_errors collects chat and upload failures for the
-- hourly health check. Server only: RLS on, no policies.
create table if not exists public.admin_alerts (
  id bigint generated always as identity primary key,
  kind text not null check (kind in ('payment', 'feedback', 'failing', 'credit')),
  dedupe_key text unique,
  subject text not null,
  created_at timestamptz not null default now()
);
create index if not exists admin_alerts_kind_created_idx on public.admin_alerts (kind, created_at desc);
alter table public.admin_alerts enable row level security;
revoke all on public.admin_alerts from anon, authenticated;

create table if not exists public.app_errors (
  id bigint generated always as identity primary key,
  area text not null,
  message text not null,
  created_at timestamptz not null default now()
);
create index if not exists app_errors_created_idx on public.app_errors (created_at desc);
alter table public.app_errors enable row level security;
revoke all on public.app_errors from anon, authenticated;
