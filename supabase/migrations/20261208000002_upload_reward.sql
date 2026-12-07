-- Share a past paper, phase 2 (owner, 7 Dec 2026): "anybody who uploads a past question [for a course where we don't
-- have past questions] should get Finals completely free". When the owner approves a shared paper and the course had
-- no visible past paper before it, its sharer gets Finals until the plan's end date, source 'upload' (granted by
-- /api/admin/past-shares; never automatic on the AI check alone).
alter table public.entitlements drop constraint entitlements_source_check;
alter table public.entitlements add constraint entitlements_source_check check (source in ('manual', 'comp', 'promo', 'gift', 'hardship', 'referral', 'upload'));
