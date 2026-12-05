-- Invite 5, get Finals (migration 20261205000002, owner 5 Dec 2026): only friends who joined and finished
-- setting up count, the reward needs the goal, it is given once, never to a student already on Finals.
-- Run: npm run test:db (rolled back at the end).
\set ON_ERROR_STOP 1
\set QUIET 1
set client_min_messages = notice;
begin;

insert into auth.users (id, email, aud, role, created_at, updated_at) values
  ('00000000-0000-0000-0000-0000000000d0', 'ref.inviter@pau.edu.ng', 'authenticated', 'authenticated', now(), now()),
  ('00000000-0000-0000-0000-0000000000d9', 'ref.paid@pau.edu.ng',    'authenticated', 'authenticated', now(), now()),
  ('00000000-0000-0000-0000-0000000000d1', 'ref.f1@pau.edu.ng', 'authenticated', 'authenticated', now(), now()),
  ('00000000-0000-0000-0000-0000000000d2', 'ref.f2@pau.edu.ng', 'authenticated', 'authenticated', now(), now()),
  ('00000000-0000-0000-0000-0000000000d3', 'ref.f3@pau.edu.ng', 'authenticated', 'authenticated', now(), now()),
  ('00000000-0000-0000-0000-0000000000d4', 'ref.f4@pau.edu.ng', 'authenticated', 'authenticated', now(), now()),
  ('00000000-0000-0000-0000-0000000000d5', 'ref.f5@pau.edu.ng', 'authenticated', 'authenticated', now(), now());

do $$
declare
  me   constant uuid := '00000000-0000-0000-0000-0000000000d0';
  paid constant uuid := '00000000-0000-0000-0000-0000000000d9';
  ends constant timestamptz := now() + interval '20 days';
  o text;
begin
  -- Four friends set up, a fifth signed up but didn't finish: not enough.
  update profiles set invited_by = me, invited_at = now(), onboarded = true
   where id in ('00000000-0000-0000-0000-0000000000d1', '00000000-0000-0000-0000-0000000000d2', '00000000-0000-0000-0000-0000000000d3', '00000000-0000-0000-0000-0000000000d4');
  update profiles set invited_by = me, invited_at = now(), onboarded = false where id = '00000000-0000-0000-0000-0000000000d5';
  o := claim_referral_reward(me, ends, 5);
  if o <> 'not_enough' then raise exception 'FAIL: expected not_enough, got %', o; end if;

  -- The fifth finishes setting up: claimed, Finals until the end date, once.
  update profiles set onboarded = true where id = '00000000-0000-0000-0000-0000000000d5';
  o := claim_referral_reward(me, ends, 5);
  if o <> 'claimed' then raise exception 'FAIL: expected claimed, got %', o; end if;
  if not exists (select 1 from entitlements where user_id = me and source = 'referral' and ends_at = ends) then
    raise exception 'FAIL: no referral entitlement';
  end if;
  o := claim_referral_reward(me, ends, 5);
  if o <> 'already_claimed' then raise exception 'FAIL: expected already_claimed, got %', o; end if;

  -- A student already on Finals can't claim, whatever their count.
  update profiles set invited_by = paid where id in ('00000000-0000-0000-0000-0000000000d1', '00000000-0000-0000-0000-0000000000d2', '00000000-0000-0000-0000-0000000000d3', '00000000-0000-0000-0000-0000000000d4', '00000000-0000-0000-0000-0000000000d5');
  insert into entitlements (user_id, plan, starts_at, ends_at, source, note) values (paid, 'finals', now() - interval '1 day', ends, 'comp', 'test');
  o := claim_referral_reward(paid, ends, 5);
  if o <> 'already_finals' then raise exception 'FAIL: expected already_finals, got %', o; end if;

  raise notice 'referral.sql: all checks passed';
end $$;

rollback;
