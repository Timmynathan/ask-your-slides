-- Feature flags for the new version (owner, 9 Dec 2026). Adds two tables; changes nothing that exists.
-- Every flag is off unless switched on. A per-student row (user_flags) wins over the flag's default,
-- except for site-wide flags (open_signup: sign-up happens before there is a student to switch on).
-- `new_version` is the master switch: every other new-version flag also needs it on (lib/flags.ts).
-- Service role only: students never read or write flags directly; the server decides.

create table public.feature_flags (
  key text primary key check (key ~ '^[a-z][a-z0-9_]{1,40}$'),
  description text not null default '',
  default_on boolean not null default false,
  site_wide boolean not null default false,
  updated_by text,
  updated_at timestamptz not null default now()
);

create table public.user_flags (
  user_id uuid not null references public.profiles(id) on delete cascade,
  key text not null references public.feature_flags(key) on delete cascade,
  enabled boolean not null,
  set_by text,
  created_at timestamptz not null default now(),
  primary key (user_id, key)
);
create index user_flags_key_idx on public.user_flags (key);

alter table public.feature_flags enable row level security;
alter table public.user_flags enable row level security;
revoke all on public.feature_flags from anon, authenticated;
revoke all on public.user_flags from anon, authenticated;

insert into public.feature_flags (key, description, site_wide) values
  ('new_version',  'Master switch for the new version (study sets). Off = everything below is off.', false),
  ('open_signup',  'Sign-up with Google or any email, not only @pau.edu.ng.', true),
  ('study_sets',   'Study sets: one per course, holding files, chats, notes, flashcards and quizzes.', false),
  ('study_uploads','Upload PDF, PowerPoint, Word and photos into a study set.', false),
  ('study_chat',   'Tutor chat that answers only from the study set''s own files.', false),
  ('study_tools',  'One-click notes, flashcards and quiz from a study set.', false)
on conflict (key) do nothing;
