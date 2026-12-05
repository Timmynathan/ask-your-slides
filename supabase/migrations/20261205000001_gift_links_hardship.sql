-- Gift links and "Can't afford Finals?" places (owner, 5 Dec 2026).
--
-- Gift links: every student who PAID for Finals (an approved transfer: source 'manual') has one special
-- link (askyourslides.com/g/<code>) that works for up to GIFT_PASSES friends (2). A friend who claims it
-- gets Finals until the plan's end date (source 'gift'). Only students who have never had Finals (paid,
-- promo, gift or hardship) can claim, once; gifted students get no link of their own (no chains).
--
-- Hardship: a student who can't afford Finals writes a short note on /pay; the owner approves or
-- declines in /admin/payments (never automatic). At most p_cap approvals in all (HARDSHIP_PLACES, 20).

alter table public.entitlements drop constraint entitlements_source_check;
alter table public.entitlements add constraint entitlements_source_check check (source in ('manual', 'comp', 'promo', 'gift', 'hardship'));

create table public.gift_links (
  id          uuid primary key default gen_random_uuid(),
  code        text not null unique check (code ~ '^[A-Z0-9]{6,16}$'),
  giver_id    uuid not null unique references public.profiles(id) on delete cascade,
  created_at  timestamptz not null default now()
);

create table public.gift_claims (
  id              uuid primary key default gen_random_uuid(),
  link_id         uuid not null references public.gift_links(id) on delete cascade,
  -- One gift per student, ever.
  user_id         uuid not null unique references public.profiles(id) on delete cascade,
  entitlement_id  uuid references public.entitlements(id) on delete set null,
  claimed_at      timestamptz not null default now()
);
create index gift_claims_link_idx on public.gift_claims (link_id, claimed_at);

create table public.hardship_requests (
  id              uuid primary key default gen_random_uuid(),
  user_id         uuid not null unique references public.profiles(id) on delete cascade,
  email           text not null,
  reason          text not null check (char_length(reason) between 10 and 1000),
  status          text not null default 'pending' check (status in ('pending', 'approved', 'declined')),
  note            text,
  decided_by      text,
  decided_at      timestamptz,
  entitlement_id  uuid references public.entitlements(id) on delete set null,
  created_at      timestamptz not null default now()
);
create index hardship_requests_status_idx on public.hardship_requests (status, created_at desc);

alter table public.gift_links enable row level security;
alter table public.gift_claims enable row level security;
alter table public.hardship_requests enable row level security;
revoke all on public.gift_links, public.gift_claims, public.hardship_requests from anon, authenticated;
grant select, insert, update, delete on public.gift_links, public.gift_claims, public.hardship_requests to service_role;

-- True while the student has a paid Finals plan running.
create or replace function public.has_paid_finals(p_user_id uuid)
returns boolean
language sql stable security definer set search_path = '' as $$
  select exists (
    select 1 from public.entitlements e
    where e.user_id = p_user_id and e.source = 'manual' and e.starts_at <= now() and e.ends_at > now()
  );
$$;

-- The student's link code, made the first time it's asked for (paid Finals only, else null). Codes are
-- 8 characters that can't be misread (no 0/O, 1/I/L).
create or replace function public.gift_link_for(p_user_id uuid)
returns text
language plpgsql security definer set search_path = '' as $$
declare
  v_chars text := 'ABCDEFGHJKMNPQRSTUVWXYZ23456789';
  v_code text;
begin
  if not public.has_paid_finals(p_user_id) then return null; end if;
  select code into v_code from public.gift_links where giver_id = p_user_id;
  if v_code is not null then return v_code; end if;
  for i in 1..20 loop
    v_code := '';
    for k in 1..8 loop
      v_code := v_code || substr(v_chars, 1 + floor(random() * length(v_chars))::int, 1);
    end loop;
    begin
      insert into public.gift_links (code, giver_id) values (v_code, p_user_id) on conflict (giver_id) do nothing;
      return (select code from public.gift_links where giver_id = p_user_id);
    exception when unique_violation then
      -- code taken: try another
    end;
  end loop;
  return null;
end;
$$;

-- outcome: claimed | unknown | already_yours | self | used_up | giver_inactive | already_finals | tried_before
create or replace function public.claim_gift_link(p_code text, p_user_id uuid, p_ends_at timestamptz, p_max int)
returns text
language plpgsql security definer set search_path = '' as $$
declare
  v public.gift_links%rowtype;
  v_ent uuid;
begin
  select * into v from public.gift_links g where g.code = upper(btrim(p_code)) for update;
  if not found then return 'unknown'; end if;
  if exists (select 1 from public.gift_claims c where c.link_id = v.id and c.user_id = p_user_id) then return 'already_yours'; end if;
  if v.giver_id = p_user_id then return 'self'; end if;
  if exists (select 1 from public.entitlements e where e.user_id = p_user_id and e.starts_at <= now() and e.ends_at > now()) then
    return 'already_finals';
  end if;
  if exists (select 1 from public.entitlements e where e.user_id = p_user_id)
     or exists (select 1 from public.gift_claims c where c.user_id = p_user_id) then
    return 'tried_before';
  end if;
  if (select count(*) from public.gift_claims c where c.link_id = v.id) >= p_max then return 'used_up'; end if;
  if not public.has_paid_finals(v.giver_id) or p_ends_at <= now() then return 'giver_inactive'; end if;
  insert into public.entitlements (user_id, plan, ends_at, source, note)
  values (p_user_id, 'finals', p_ends_at, 'gift', 'gift link ' || v.code)
  returning id into v_ent;
  insert into public.gift_claims (link_id, user_id, entitlement_id) values (v.id, p_user_id, v_ent);
  return 'claimed';
end;
$$;

-- outcome: approved | already_approved | declined | not_found | full | already_finals
create or replace function public.approve_hardship_request(p_id uuid, p_ends_at timestamptz, p_admin text, p_cap int)
returns text
language plpgsql security definer set search_path = '' as $$
declare
  v public.hardship_requests%rowtype;
  v_ent uuid;
begin
  -- One approval at a time, so two clicks can't both take the last place.
  perform pg_advisory_xact_lock(hashtext('hardship_requests'));
  select * into v from public.hardship_requests h where h.id = p_id for update;
  if not found then return 'not_found'; end if;
  if v.status = 'approved' then return 'already_approved'; end if;
  if v.status = 'declined' then return 'declined'; end if;
  if (select count(*) from public.hardship_requests h where h.status = 'approved') >= p_cap then return 'full'; end if;
  if exists (select 1 from public.entitlements e where e.user_id = v.user_id and e.starts_at <= now() and e.ends_at > now()) then
    return 'already_finals';
  end if;
  insert into public.entitlements (user_id, plan, ends_at, source, note)
  values (v.user_id, 'finals', p_ends_at, 'hardship', 'hardship request')
  returning id into v_ent;
  update public.hardship_requests set status = 'approved', decided_at = now(), decided_by = p_admin, entitlement_id = v_ent where id = v.id;
  return 'approved';
end;
$$;

-- outcome: declined | already_declined | already_approved | not_found
create or replace function public.decline_hardship_request(p_id uuid, p_note text, p_admin text)
returns text
language plpgsql security definer set search_path = '' as $$
declare
  v_status text;
begin
  select h.status into v_status from public.hardship_requests h where h.id = p_id for update;
  if v_status is null then return 'not_found'; end if;
  if v_status <> 'pending' then return 'already_' || v_status; end if;
  update public.hardship_requests
     set status = 'declined', note = nullif(btrim(p_note), ''), decided_at = now(), decided_by = p_admin
   where id = p_id;
  return 'declined';
end;
$$;

revoke all on function public.has_paid_finals(uuid) from public, anon, authenticated;
revoke all on function public.gift_link_for(uuid) from public, anon, authenticated;
revoke all on function public.claim_gift_link(text, uuid, timestamptz, int) from public, anon, authenticated;
revoke all on function public.approve_hardship_request(uuid, timestamptz, text, int) from public, anon, authenticated;
revoke all on function public.decline_hardship_request(uuid, text, text) from public, anon, authenticated;
grant execute on function public.has_paid_finals(uuid) to service_role;
grant execute on function public.gift_link_for(uuid) to service_role;
grant execute on function public.claim_gift_link(text, uuid, timestamptz, int) to service_role;
grant execute on function public.approve_hardship_request(uuid, timestamptz, text, int) to service_role;
grant execute on function public.decline_hardship_request(uuid, text, text) to service_role;
