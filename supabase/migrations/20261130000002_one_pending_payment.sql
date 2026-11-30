-- One pending payment request per student (owner, 30 Nov 2026). Students tapped "Verify Payment"
-- again after coming back from WhatsApp, and the admin had to approve one request and reject the copy.
-- Now a student with a pending request gets THAT request back (its id; its amount stays the locked
-- price): no new row. A new request is only made once the last one was approved or rejected.
-- The daily cap (p_max_pending) still applies to new rows. Same signature, so the app works on either
-- version of this function.
create or replace function public.create_payment_request(
  p_user_id uuid, p_email text, p_reference text, p_amount int, p_referral text,
  p_since timestamptz, p_max_pending int)
returns table (allowed boolean, request_id uuid, pending_today int)
language plpgsql security definer set search_path = '' as $$
declare
  v_pending int;
  v_id uuid;
begin
  -- One lock per student, so two taps at the same moment can't both insert.
  perform pg_advisory_xact_lock(hashtextextended('payreq:' || p_user_id::text, 0));
  select r.id into v_id from public.payment_requests r
  where r.user_id = p_user_id and r.status = 'pending'
  order by r.created_at desc limit 1;
  if v_id is not null then
    -- A referral code typed on the second tap is kept if the first had none.
    update public.payment_requests r set referral_code = coalesce(r.referral_code, p_referral) where r.id = v_id;
    return query select true, v_id, 1;
    return;
  end if;
  select count(*) into v_pending from public.payment_requests r
  where r.user_id = p_user_id and r.created_at >= p_since;
  if v_pending >= p_max_pending then
    return query select false, null::uuid, v_pending;
    return;
  end if;
  insert into public.payment_requests (user_id, email, reference, amount_naira, referral_code)
  values (p_user_id, p_email, p_reference, p_amount, p_referral)
  returning id into v_id;
  return query select true, v_id, v_pending + 1;
end $$;

revoke execute on function public.create_payment_request(uuid, text, text, int, text, timestamptz, int) from anon, authenticated, public;
grant execute on function public.create_payment_request(uuid, text, text, int, text, timestamptz, int) to service_role;
