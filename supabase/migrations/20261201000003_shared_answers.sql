-- Share an answer (owner, 1 Dec 2026: referral features, "a link to an answer page"). A student's Share
-- button saves a copy of that answer here; askyourslides.com/a/<id> shows it to anyone with the link,
-- with a "Try it free" button through the student's invite link. A copy, so the page stays as it was
-- shared. Deleting the account (or the message) removes it. Read and written only by the server.
create table if not exists public.shared_answers (
  id text primary key check (id ~ '^[A-Za-z0-9]{10}$'),
  message_id uuid not null unique references public.messages(id) on delete cascade,
  user_id uuid not null references public.profiles(id) on delete cascade,
  question text,
  answer text not null,
  citations jsonb not null default '[]'::jsonb,
  course_title text,
  partner text,
  invite_code text,
  views integer not null default 0,
  created_at timestamptz not null default now()
);

create index if not exists shared_answers_user_idx on public.shared_answers (user_id);
alter table public.shared_answers enable row level security;
revoke all on public.shared_answers from anon, authenticated;

-- One view counted per page open (the page calls this; races only lose a count).
create or replace function public.count_share_view(p_id text)
returns void
language sql
security definer
set search_path = ''
as $$ update public.shared_answers set views = views + 1 where id = p_id $$;

revoke all on function public.count_share_view(text) from public, anon, authenticated;
grant execute on function public.count_share_view(text) to service_role;
