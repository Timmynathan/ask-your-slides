-- First experience (new version, 10 Dec 2026): when a study set's first file is ready, the server makes
-- notes, a 5-question quiz and 3 suggested questions once. Additive only (two new columns).
-- welcome_started_at: claimed once, so the pack is never made twice. suggestions: ["…", "…", "…"].
alter table public.study_sets add column if not exists welcome_started_at timestamptz;
alter table public.study_sets add column if not exists suggestions jsonb;
