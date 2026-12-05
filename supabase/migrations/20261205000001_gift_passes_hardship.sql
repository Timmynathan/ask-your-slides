-- Gift passes and "Can't afford Finals?" places (owner, 5 Dec 2026).
--
-- Gift passes: every student who PAID for Finals (an approved transfer: source 'manual') has GIFT_PASSES
-- passes (2), each its own link (askyourslides.com/g/<code>). A friend who claims one gets Finals until
-- the plan's end date (source 'gift'). A student receives at most one gift, never while already on
-- Finals, and gifted students get no passes of their own (passes don't chain).
--
-- Hardship: a student who can't afford Finals writes a short note on /pay; the owner approves or
-- declines in /admin/payments (never automatic). At most p_cap approvals in all (HARDSHIP_PLACES, 20).

alter table public.entitlements drop constraint entitlements_source_check;
alter table public.entitlements add constraint entitlements_source_check check (source in ('manual', 'comp', 'promo', 'gift', 'hardship'));

create table public.gift_passes (
  id              uuid primary key default gen_random_uuid(),
  code            text not null unique check (code ~ '^[A-Z0-9]{6,16}$'),
  giver_id        uuid not null references public.profiles(id) on delete cascade,
  slot            smallint not null check (slot between 1 and 10),
  claimed_by      uuid references public.profiles(id) on delete set null,
  claimed_at      timestamptz,
  entitlement_id  uuid references public.entitlements(id) on delete set null,
  created_at      timestamptz not null default now(),
  unique (giver_id, slot)
);
-- One gift per student, ever.
create unique index gift_passes_claimed_once on public.gift_passes (claimed_by) where claimed_by is not null;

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

alter table public.gift_passes enable row level security;
alter table public.hardship_requests enable row level security;
revoke all on public.gift_passes, public.hardship_requests from anon, authenticated;
grant select, insert, update, delete on public.gift_passes, public.hardship_requests to service_role;

-- True while the student has a paid Finals plan running.
create or replace function public.has_paid_finals(p_user_id uuid)
returns boolean
language sql stable security definer set search_path = '' as $$
  select exists (
    select 1 from public.entitlements e
    where e.user_id = p_user_id and e.source = 'manual' and e.starts_at <= now() and e.ends_at > now()
  );
$$;

-- The student's passes, made the first time they're asked for (paid Finals only). Codes are 8
-- characters that can't be misread (no 0/O, 1/I/L). A student without paid Finals gets no rows.
create or replace function public.gift_passes_for(p_user_id uuid, p_count int)
returns setof public.gift_passes
language plpgsql security definer set search_path = '' as $$
declare
  v_chars text := 'ABCDEFGHJKMNPQRSTUVWXYZ23456789';
  v_code text;
begin
  if not public.has_paid_finals(p_user_id) then return; end if;
  for s in 1..least(greatest(p_count, 0), 10) loop
    if exists (select 1 from public.gift_passes g where g.giver_id = p_user_id and g.slot = s) then continue; end if;
    for i in 1..20 loop
      v_code := '';
      for k in 1..8 loop
        v_code := v_code || substr(v_chars, 1 + floor(random() * length(v_chars))::int, 1);
      end loop;
      begin
        insert into public.gift_passes (code, giver_id, slot) values (v_code, p_user_id, s) on conflict (giver_id, slot) do nothing;
        exit;
      exception when unique_violation then
        -- code taken: try another
      end;
    end loop;
  end loop;
  return query select * from public.gift_passes g where g.giver_id = p_user_id and g.slot <= p_count order by g.slot;
end;
$$;

-- outcome: claimed | unknown | already_yours | taken | self | giver_inactive | already_finals | had_gift
create or replace function public.claim_gift_pass(p_code text, p_user_id uuid, p_ends_at timestamptz)
returns text
language plpgsql security definer set search_path = '' as $$
declare
  v public.gift_passes%rowtype;
  v_ent uuid;
begin
  select * into v from public.gift_passes g where g.code = upper(btrim(p_code)) for update;
  if not found then return 'unknown'; end if;
  if v.claimed_by = p_user_id then return 'already_yours'; end if;
  if v.claimed_by is not null then return 'taken'; end if;
  if v.giver_id = p_user_id then return 'self'; end if;
  if not public.has_paid_finals(v.giver_id) then return 'giver_inactive'; end if;
  if exists (select 1 from public.entitlements e where e.user_id = p_user_id and e.starts_at <= now() and e.ends_at > now()) then
    return 'already_finals';
  end if;
  if exists (select 1 from public.gift_passes g where g.claimed_by = p_user_id) then return 'had_gift'; end if;
  if p_ends_at <= now() then return 'giver_inactive'; end if;
  insert into public.entitlements (user_id, plan, ends_at, source, note)
  values (p_user_id, 'finals', p_ends_at, 'gift', 'gift pass ' || v.code)
  returning id into v_ent;
  update public.gift_passes set claimed_by = p_user_id, claimed_at = now(), entitlement_id = v_ent where id = v.id;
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
revoke all on function public.gift_passes_for(uuid, int) from public, anon, authenticated;
revoke all on function public.claim_gift_pass(text, uuid, timestamptz) from public, anon, authenticated;
revoke all on function public.approve_hardship_request(uuid, timestamptz, text, int) from public, anon, authenticated;
revoke all on function public.decline_hardship_request(uuid, text, text) from public, anon, authenticated;
grant execute on function public.has_paid_finals(uuid) to service_role;
grant execute on function public.gift_passes_for(uuid, int) to service_role;
grant execute on function public.claim_gift_pass(text, uuid, timestamptz) to service_role;
grant execute on function public.approve_hardship_request(uuid, timestamptz, text, int) to service_role;
grant execute on function public.decline_hardship_request(uuid, text, text) to service_role;
