-- Study sets (new version, 10 Dec 2026; flag study_sets). A student's own course: a name and, optionally, the
-- school. Their uploads, notes, flashcards and quizzes hang off a set in later steps. Additive only.
create table if not exists public.study_sets (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null references public.profiles(id) on delete cascade,
  title text not null check (char_length(btrim(title)) between 1 and 120),
  school text check (school is null or char_length(school) <= 120),
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);

create index if not exists study_sets_user_idx on public.study_sets (user_id, created_at desc);

alter table public.study_sets enable row level security;

-- Students see, rename and delete only their own sets. Creating goes through the server
-- (POST /api/study-sets) so the plan's limit is checked first.
create policy "own study sets: read" on public.study_sets for select to authenticated using (user_id = (select auth.uid()));
create policy "own study sets: rename" on public.study_sets for update to authenticated using (user_id = (select auth.uid())) with check (user_id = (select auth.uid()));
create policy "own study sets: delete" on public.study_sets for delete to authenticated using (user_id = (select auth.uid()));

revoke all on public.study_sets from anon, authenticated;
grant select, delete on public.study_sets to authenticated;
grant update (title, school, updated_at) on public.study_sets to authenticated;
