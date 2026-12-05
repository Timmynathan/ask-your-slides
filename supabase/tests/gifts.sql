-- Gift passes and hardship places (migration 20261205000001, owner 5 Dec 2026): only paid Finals students
-- get passes (2), each pass works once, a student receives one gift ever, never while on Finals, gifted
-- students get no passes (no chains); hardship approvals stop at the cap and decline never grants.
-- Run: npm run test:db (rolled back at the end).
\set ON_ERROR_STOP 1
\set QUIET 1
set client_min_messages = notice;
begin;

insert into auth.users (id, email, aud, role, created_at, updated_at) values
  ('00000000-0000-0000-0000-0000000000c1', 'gift.payer@pau.edu.ng',  'authenticated', 'authenticated', now(), now()),
  ('00000000-0000-0000-0000-0000000000c2', 'gift.friend1@pau.edu.ng', 'authenticated', 'authenticated', now(), now()),
  ('00000000-0000-0000-0000-0000000000c3', 'gift.friend2@pau.edu.ng', 'authenticated', 'authenticated', now(), now()),
  ('00000000-0000-0000-0000-0000000000c4', 'gift.free@pau.edu.ng',    'authenticated', 'authenticated', now(), now()),
  ('00000000-0000-0000-0000-0000000000c5', 'gift.hard1@pau.edu.ng',   'authenticated', 'authenticated', now(), now()),
  ('00000000-0000-0000-0000-0000000000c6', 'gift.hard2@pau.edu.ng',   'authenticated', 'authenticated', now(), now());

do $$
declare
  payer   constant uuid := '00000000-0000-0000-0000-0000000000c1';
  friend1 constant uuid := '00000000-0000-0000-0000-0000000000c2';
  friend2 constant uuid := '00000000-0000-0000-0000-0000000000c3';
  free    constant uuid := '00000000-0000-0000-0000-0000000000c4';
  hard1   constant uuid := '00000000-0000-0000-0000-0000000000c5';
  hard2   constant uuid := '00000000-0000-0000-0000-0000000000c6';
  ends    constant timestamptz := now() + interval '20 days';
  req uuid;
  c1 text;
  c2 text;
  h1 uuid;
  h2 uuid;
  n int;
  o text;
begin
  -- A Free student has no passes.
  select count(*) into n from gift_passes_for(free, 2);
  if n <> 0 then raise exception 'FAIL: a Free student got % passes', n; end if;

  -- The payer: an approved transfer, then two passes, made once.
  insert into payment_requests (user_id, email, reference, amount_naira) values (payer, 'gift.payer@pau.edu.ng', 'AYS-TEST', 5000) returning id into req;
  perform approve_payment_request(req, ends, 'owner@test');
  select count(*) into n from gift_passes_for(payer, 2);
  if n <> 2 then raise exception 'FAIL: expected 2 passes, got %', n; end if;
  perform gift_passes_for(payer, 2);
  select count(*) into n from gift_passes where giver_id = payer;
  if n <> 2 then raise exception 'FAIL: passes were made twice (% rows)', n; end if;
  select code into c1 from gift_passes where giver_id = payer and slot = 1;
  select code into c2 from gift_passes where giver_id = payer and slot = 2;
  if c1 !~ '^[A-HJKMNP-Z2-9]{8}$' then raise exception 'FAIL: bad code %', c1; end if;

  -- The giver can't claim their own pass.
  o := claim_gift_pass(c1, payer, ends);
  if o <> 'self' then raise exception 'FAIL: expected self, got %', o; end if;

  -- A friend claims (lower case, spaces): Finals until the end date.
  o := claim_gift_pass('  ' || lower(c1) || ' ', friend1, ends);
  if o <> 'claimed' then raise exception 'FAIL: expected claimed, got %', o; end if;
  if not exists (select 1 from entitlements where user_id = friend1 and source = 'gift' and ends_at = ends) then
    raise exception 'FAIL: no gift entitlement';
  end if;
  o := claim_gift_pass(c1, friend1, ends);
  if o <> 'already_yours' then raise exception 'FAIL: expected already_yours, got %', o; end if;
  o := claim_gift_pass(c1, friend2, ends);
  if o <> 'taken' then raise exception 'FAIL: expected taken, got %', o; end if;

  -- The gifted friend has no passes of their own, and can't take a second gift.
  select count(*) into n from gift_passes_for(friend1, 2);
  if n <> 0 then raise exception 'FAIL: a gifted student got % passes', n; end if;
  o := claim_gift_pass(c2, friend1, ends);
  if o <> 'already_finals' then raise exception 'FAIL: expected already_finals, got %', o; end if;
  update entitlements set ends_at = now() - interval '1 minute', starts_at = now() - interval '2 days' where user_id = friend1;
  o := claim_gift_pass(c2, friend1, ends);
  if o <> 'had_gift' then raise exception 'FAIL: expected had_gift, got %', o; end if;

  -- Unknown codes, and a pass whose giver's plan has ended.
  o := claim_gift_pass('NOPENOPE', friend2, ends);
  if o <> 'unknown' then raise exception 'FAIL: expected unknown, got %', o; end if;
  update entitlements set ends_at = now() - interval '1 minute', starts_at = now() - interval '2 days' where user_id = payer;
  o := claim_gift_pass(c2, friend2, ends);
  if o <> 'giver_inactive' then raise exception 'FAIL: expected giver_inactive, got %', o; end if;

  -- Hardship: one request per student; decline never grants; the cap stops approvals.
  insert into hardship_requests (user_id, email, reason) values (hard1, 'gift.hard1@pau.edu.ng', 'partial scholarship, cannot pay') returning id into h1;
  insert into hardship_requests (user_id, email, reason) values (hard2, 'gift.hard2@pau.edu.ng', 'cannot pay this month, sorry') returning id into h2;
  begin
    insert into hardship_requests (user_id, email, reason) values (hard1, 'gift.hard1@pau.edu.ng', 'second request here');
    raise exception 'FAIL: a second request was allowed';
  exception when unique_violation then
    null;
  end;
  o := decline_hardship_request(h2, ' places went quickly ', 'owner@test');
  if o <> 'declined' then raise exception 'FAIL: expected declined, got %', o; end if;
  if exists (select 1 from entitlements where user_id = hard2) then raise exception 'FAIL: decline granted Finals'; end if;
  o := approve_hardship_request(h2, ends, 'owner@test', 1000);
  if o <> 'declined' then raise exception 'FAIL: a declined request was approved (%)', o; end if;

  select count(*) into n from hardship_requests where status = 'approved';
  o := approve_hardship_request(h1, ends, 'owner@test', n);   -- cap already reached
  if o <> 'full' then raise exception 'FAIL: expected full, got %', o; end if;
  o := approve_hardship_request(h1, ends, 'owner@test', n + 1);
  if o <> 'approved' then raise exception 'FAIL: expected approved, got %', o; end if;
  if not exists (select 1 from entitlements where user_id = hard1 and source = 'hardship' and ends_at = ends) then
    raise exception 'FAIL: no hardship entitlement';
  end if;
  o := approve_hardship_request(h1, ends, 'owner@test', n + 1);
  if o <> 'already_approved' then raise exception 'FAIL: expected already_approved, got %', o; end if;
  select count(*) into n from gift_passes_for(hard1, 2);
  if n <> 0 then raise exception 'FAIL: a hardship student got % passes', n; end if;

  raise notice 'gifts.sql: all checks passed';
end $$;

rollback;
