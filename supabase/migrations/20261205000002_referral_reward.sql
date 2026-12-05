-- Invite 5, get Finals (owner, 5 Dec 2026): a Free student whose invite link (askyourslides.com/i/<code>,
-- migration 20261201000002) brings REFERRAL_GOAL new students who sign up and finish setting up gets
-- Finals until the plan's end date (source 'referral'), once. A friend counts for one inviter only
-- (profiles.invited_by), and only new accounts can be invited (claim_invite).

alter table public.entitlements drop constraint entitlements_source_check;
alter table public.entitlements add constraint entitlements_source_check check (source in ('manual', 'comp', 'promo', 'gift', 'hardship', 'referral'));

-- outcome: claimed | not_enough | already_finals | already_claimed | not_found
create or replace function public.claim_referral_reward(p_user_id uuid, p_ends_at timestamptz, p_goal int)
returns text
language plpgsql security definer set search_path = '' as $$
declare
  v_joined int;
begin
  -- One claim at a time per student (a double tap grants once).
  perform 1 from public.profiles where id = p_user_id for update;
  if not found then return 'not_found'; end if;
  if exists (select 1 from public.entitlements e where e.user_id = p_user_id and e.source = 'referral') then return 'already_claimed'; end if;
  if exists (select 1 from public.entitlements e where e.user_id = p_user_id and e.starts_at <= now() and e.ends_at > now()) then
    return 'already_finals';
  end if;
  select count(*) into v_joined from public.profiles p where p.invited_by = p_user_id and p.onboarded;
  if v_joined < p_goal then return 'not_enough'; end if;
  if p_ends_at <= now() then return 'not_found'; end if;
  insert into public.entitlements (user_id, plan, ends_at, source, note)
  values (p_user_id, 'finals', p_ends_at, 'referral', 'invited ' || v_joined || ' friends');
  return 'claimed';
end;
$$;

revoke all on function public.claim_referral_reward(uuid, timestamptz, int) from public, anon, authenticated;
grant execute on function public.claim_referral_reward(uuid, timestamptz, int) to service_role;
