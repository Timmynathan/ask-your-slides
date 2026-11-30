-- Addresses Resend couldn't deliver to (owner, 30 Nov 2026): students typed their PAU email wrong (no full stop,
-- misspelt names), the code bounced, and they thought the app was broken. Resend's webhook (email.bounced,
-- email.suppressed) adds a row; the sign-in code screen asks /api/auth/otp/delivery and tells the student
-- to check the spelling. Server only: no policies, so only the service role reads or writes it.
create table if not exists public.email_bounces (
  id bigint generated always as identity primary key,
  email text not null,
  event text not null,
  detail text,
  created_at timestamptz not null default now()
);
create index if not exists email_bounces_email_idx on public.email_bounces (lower(email), created_at desc);
alter table public.email_bounces enable row level security;
