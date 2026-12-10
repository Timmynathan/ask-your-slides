-- Topics inside a course (new version, 10 Dec 2026; owner: course → topics → chats, like the live site). Additive
-- only. A topic groups a course's materials (e.g. "Lecture 3 – Alkenes": the slides, the recording, the photos of
-- notes). The server sorts each new material into a topic with a small AI call; students can rename topics and
-- move materials. Chats and study tools can belong to a topic (null = the whole course).

create table if not exists public.study_topics (
  id uuid primary key default gen_random_uuid(),
  set_id uuid not null references public.study_sets(id) on delete cascade,
  user_id uuid not null references public.profiles(id) on delete cascade,
  title text not null check (char_length(btrim(title)) between 1 and 120),
  sort_order integer not null default 0,
  created_at timestamptz not null default now()
);
create index if not exists study_topics_set_idx on public.study_topics (set_id, sort_order, created_at);

alter table public.study_topics enable row level security;
create policy "own study topics: read" on public.study_topics for select to authenticated using (user_id = (select auth.uid()));
create policy "own study topics: rename" on public.study_topics for update to authenticated using (user_id = (select auth.uid())) with check (user_id = (select auth.uid()));
create policy "own study topics: delete" on public.study_topics for delete to authenticated using (user_id = (select auth.uid()));
revoke all on public.study_topics from anon, authenticated;
grant select, delete on public.study_topics to authenticated;
grant update (title, sort_order) on public.study_topics to authenticated;

alter table public.study_files add column if not exists topic_id uuid references public.study_topics(id) on delete set null;
alter table public.study_chats add column if not exists topic_id uuid references public.study_topics(id) on delete set null;
alter table public.study_outputs add column if not exists topic_id uuid references public.study_topics(id) on delete set null;
create index if not exists study_files_topic_idx on public.study_files (topic_id);
