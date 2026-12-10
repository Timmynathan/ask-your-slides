-- Study set tutor chat (new version, 10 Dec 2026; flag study_chat). Additive only: the live chat tables
-- (conversations, messages, traces) are not touched.
--
-- study_chats: a chat in one study set. study_messages: its questions and answers; answers keep their
--   citations (file, page) and what they cost. Written by the server; students read their own.
-- match_study_chunks: hybrid search (meaning + words, reciprocal rank fusion) over the chunks of the given
--   content hashes. Called only by the server, with the hashes of the student's own ready files.

create table if not exists public.study_chats (
  id uuid primary key default gen_random_uuid(),
  set_id uuid not null references public.study_sets(id) on delete cascade,
  user_id uuid not null references public.profiles(id) on delete cascade,
  title text not null default 'New chat',
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);
create index if not exists study_chats_set_idx on public.study_chats (set_id, updated_at desc);

create table if not exists public.study_messages (
  id uuid primary key default gen_random_uuid(),
  chat_id uuid not null references public.study_chats(id) on delete cascade,
  user_id uuid not null references public.profiles(id) on delete cascade,
  role text not null check (role in ('user', 'assistant')),
  content text not null,
  citations jsonb not null default '[]'::jsonb,
  model text,
  input_tokens integer,
  output_tokens integer,
  cost_usd numeric,
  latency_ms integer,
  errors jsonb,
  created_at timestamptz not null default now()
);
create index if not exists study_messages_chat_idx on public.study_messages (chat_id, created_at);

alter table public.study_chats enable row level security;
alter table public.study_messages enable row level security;
create policy "own study chats: read" on public.study_chats for select to authenticated using (user_id = (select auth.uid()));
create policy "own study chats: delete" on public.study_chats for delete to authenticated using (user_id = (select auth.uid()));
create policy "own study messages: read" on public.study_messages for select to authenticated using (user_id = (select auth.uid()));
revoke all on public.study_chats from anon, authenticated;
revoke all on public.study_messages from anon, authenticated;
grant select, delete on public.study_chats to authenticated;
grant select on public.study_messages to authenticated;

create or replace function public.match_study_chunks(
  p_hashes text[],
  p_embedding extensions.vector(1024),
  p_query text,
  p_count integer default 8
)
returns table (content_hash text, page integer, chunk_text text, score double precision)
language sql
stable
set search_path = ''
as $$
  with pool as (
    select c.id, c.content_hash, c.page, c.chunk_text, c.embedding
    from public.study_read_chunks c
    where c.content_hash = any (p_hashes)
  ),
  by_meaning as (
    select id, row_number() over (order by embedding operator(extensions.<=>) p_embedding) as r
    from pool
    order by embedding operator(extensions.<=>) p_embedding
    limit 40
  ),
  by_words as (
    select id, row_number() over (order by ts_rank_cd(to_tsvector('english', chunk_text), q) desc) as r
    from pool, websearch_to_tsquery('english', coalesce(p_query, '')) q
    where to_tsvector('english', chunk_text) @@ q
    order by ts_rank_cd(to_tsvector('english', chunk_text), q) desc
    limit 40
  )
  select p.content_hash, p.page, p.chunk_text,
         coalesce(1.0 / (60 + m.r), 0) + coalesce(1.0 / (60 + w.r), 0) as score
  from pool p
  left join by_meaning m on m.id = p.id
  left join by_words w on w.id = p.id
  where m.id is not null or w.id is not null
  order by score desc
  limit greatest(1, least(p_count, 30));
$$;

revoke all on function public.match_study_chunks(text[], extensions.vector, text, integer) from public, anon, authenticated;
