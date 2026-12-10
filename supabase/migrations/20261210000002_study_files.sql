-- Study set files (new version, 10 Dec 2026; flag study_uploads). Additive only: the live uploads tables
-- (user_uploads, user_upload_chunks) are not touched.
--
-- study_files: one uploaded file (a PDF, Word, PowerPoint, or a batch of photos) in a study set, with its
--   reading status. The server sets content_hash from the stored bytes after upload.
-- study_reads + study_read_chunks: what a file says, read and embedded ONCE per content hash. A second
--   upload of identical bytes (by anyone) reuses the read: no AI cost, ready at once. Only the server reads
--   these tables; students reach them through their own study_files.

create table if not exists public.study_files (
  id uuid primary key default gen_random_uuid(),
  set_id uuid not null references public.study_sets(id) on delete cascade,
  user_id uuid not null references public.profiles(id) on delete cascade,
  title text not null check (char_length(btrim(title)) between 1 and 200),
  kind text not null check (kind in ('pdf', 'docx', 'pptx', 'photos')),
  paths text[] not null,
  bytes bigint not null default 0,
  content_hash text check (content_hash is null or content_hash ~ '^[0-9a-f]{64}$'),
  status text not null default 'uploading' check (status in ('uploading', 'reading', 'ready', 'failed')),
  error text,
  pages integer,
  reused boolean not null default false,
  cost_usd numeric,
  reading_started_at timestamptz,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);

create index if not exists study_files_set_idx on public.study_files (set_id, created_at);
create index if not exists study_files_user_idx on public.study_files (user_id);
create index if not exists study_files_hash_idx on public.study_files (content_hash);

alter table public.study_files enable row level security;
create policy "own study files: read" on public.study_files for select to authenticated using (user_id = (select auth.uid()));
create policy "own study files: delete" on public.study_files for delete to authenticated using (user_id = (select auth.uid()));
revoke all on public.study_files from anon, authenticated;
grant select, delete on public.study_files to authenticated;

create table if not exists public.study_reads (
  content_hash text primary key check (content_hash ~ '^[0-9a-f]{64}$'),
  kind text not null check (kind in ('pdf', 'docx', 'pptx', 'photos')),
  pages integer not null,
  page_text jsonb not null,
  read_model text,
  cost_usd numeric,
  created_at timestamptz not null default now()
);

create table if not exists public.study_read_chunks (
  id uuid primary key default gen_random_uuid(),
  content_hash text not null references public.study_reads(content_hash) on delete cascade,
  page integer not null,
  chunk_text text not null,
  embedding extensions.vector(1024) not null
);

create index if not exists study_read_chunks_hash_idx on public.study_read_chunks (content_hash, page);

alter table public.study_reads enable row level security;
alter table public.study_read_chunks enable row level security;
revoke all on public.study_reads from anon, authenticated;
revoke all on public.study_read_chunks from anon, authenticated;
