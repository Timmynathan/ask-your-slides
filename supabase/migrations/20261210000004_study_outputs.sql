-- Study tools (new version, 10 Dec 2026; flag study_tools): notes, flashcards and a quiz made from a study
-- set's files with one click. Additive only. Made by the server in the background (status generating →
-- ready/failed); students read and delete their own.

create table if not exists public.study_outputs (
  id uuid primary key default gen_random_uuid(),
  set_id uuid not null references public.study_sets(id) on delete cascade,
  user_id uuid not null references public.profiles(id) on delete cascade,
  kind text not null check (kind in ('notes', 'flashcards', 'quiz')),
  status text not null default 'generating' check (status in ('generating', 'ready', 'failed')),
  content jsonb,
  source_hashes text[] not null default '{}',
  error text,
  model text,
  cost_usd numeric,
  started_at timestamptz not null default now(),
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);
create index if not exists study_outputs_set_idx on public.study_outputs (set_id, kind, created_at desc);

alter table public.study_outputs enable row level security;
create policy "own study outputs: read" on public.study_outputs for select to authenticated using (user_id = (select auth.uid()));
create policy "own study outputs: delete" on public.study_outputs for delete to authenticated using (user_id = (select auth.uid()));
revoke all on public.study_outputs from anon, authenticated;
grant select, delete on public.study_outputs to authenticated;
