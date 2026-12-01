-- Invite links (owner, 1 Dec 2026: referral features). Every student gets a personal code
-- (askyourslides.com/i/AMAKA4Q). A friend who opens the link and then signs up is recorded as invited by
-- them (invited_by), and the friend's Finals payment request carries the code in referral_code, so it is
-- counted with the other referral codes (referral_stats). No reward yet: the owner decides it later.

alter table public.profiles
  add column if not exists invite_code text unique check (invite_code ~ '^[A-Z0-9]{4,16}$'),
  add column if not exists invited_by uuid references public.profiles(id) on delete set null,
  add column if not exists invited_at timestamptz;

create index if not exists profiles_invited_by_idx on public.profiles (invited_by);

-- The student's code, made the first time it is asked for: up to 6 letters of their first name, then 3
-- characters that can't be misread (no 0/O, 1/I/L). Never the same as an influencer code in referral_codes.
create or replace function public.invite_code_for(p_user_id uuid)
returns text
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_code text;
  v_name text;
  v_try text;
  v_chars text := 'ABCDEFGHJKMNPQRSTUVWXYZ23456789';
begin
  select invite_code, upper(regexp_replace(coalesce(nullif(split_part(display_name, ' ', 1), ''), split_part(email, '.', 1), 'PAU'), '[^A-Za-z]', '', 'g'))
    into v_code, v_name
  from public.profiles where id = p_user_id;
  if not found then return null; end if;
  if v_code is not null then return v_code; end if;
  v_name := left(coalesce(nullif(v_name, ''), 'PAU'), 6);
  for i in 1..20 loop
    v_try := v_name
      || substr(v_chars, 1 + floor(random() * length(v_chars))::int, 1)
      || substr(v_chars, 1 + floor(random() * length(v_chars))::int, 1)
      || substr(v_chars, 1 + floor(random() * length(v_chars))::int, 1);
    if length(v_try) < 4 then v_try := 'PAU' || v_try; end if;
    if exists (select 1 from public.referral_codes r where r.code = v_try) then continue; end if;
    begin
      update public.profiles set invite_code = v_try where id = p_user_id and invite_code is null;
      return (select invite_code from public.profiles where id = p_user_id);
    exception when unique_violation then
      -- someone else has it: try another
    end;
  end loop;
  return null;
end;
$$;

-- Records who invited a new student. Only once, only for an account made in the last 14 days (an
-- existing student can't be "invited" later), and never by themselves.
create or replace function public.claim_invite(p_user_id uuid, p_code text)
returns text
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_inviter uuid;
  v_n int;
begin
  select id into v_inviter from public.profiles where invite_code = upper(trim(p_code));
  if v_inviter is null then return 'unknown_code'; end if;
  if v_inviter = p_user_id then return 'self'; end if;
  update public.profiles
     set invited_by = v_inviter, invited_at = now()
   where id = p_user_id and invited_by is null and created_at > now() - interval '14 days';
  get diagnostics v_n = row_count;
  return case when v_n = 1 then 'claimed' else 'not_new' end;
end;
$$;

revoke all on function public.invite_code_for(uuid) from public, anon, authenticated;
revoke all on function public.claim_invite(uuid, text) from public, anon, authenticated;
grant execute on function public.invite_code_for(uuid) to service_role;
grant execute on function public.claim_invite(uuid, text) to service_role;
