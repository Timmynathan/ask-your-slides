-- End-of-semester feedback form (owner, 11 Dec 2026; behind FEEDBACK_FORM=1, off by default): a dashboard banner
-- opens an 8-question form at /feedback. One row per student (unique user_id), so each student submits once.
-- The same row remembers the banner being closed without answering (dismiss_count, dismissed_at): it shows once
-- more 3 days later, then never. Answers are in the row once submitted_at is set; the admin CSV
-- (/api/admin/feedback-survey) lists only submitted rows. The student's programme, level and plan are copied in
-- by the server at submit time. Only the server (service role) reads and writes: no grants to students.
-- Additive only: a new table, nothing else changes.
create table public.feedback_responses (
  id             uuid primary key default gen_random_uuid(),
  user_id        uuid not null unique references public.profiles(id) on delete cascade,
  -- Filled in automatically at submit time (never asked in the form).
  programme      text,
  level          smallint,
  plan           text,
  -- The answers (null until submitted).
  helped         smallint check (helped between 1 and 5),
  top_feature    text check (top_feature in ('questions', 'summaries', 'quiz', 'past', 'explain')),
  preferred_mode text check (preferred_mode in ('loaded', 'upload')),
  would_upload   text check (would_upload in ('free', 'finals', 'cash', 'no')),
  finals_worth   text check (finals_worth in ('yes', 'not_sure', 'no')),
  missing        text check (missing is null or char_length(missing) <= 2000),
  next_semester  text check (next_semester in ('yes', 'maybe', 'no')),
  contact        text check (contact is null or char_length(contact) <= 200),
  submitted_at   timestamptz,
  -- The banner: closed without answering.
  dismiss_count  smallint not null default 0,
  dismissed_at   timestamptz,
  created_at     timestamptz not null default now(),
  -- A submitted row has every required answer.
  constraint feedback_responses_complete check (
    submitted_at is null
    or (helped is not null and top_feature is not null and preferred_mode is not null and would_upload is not null and next_semester is not null)
  )
);
create index feedback_responses_submitted_idx on public.feedback_responses (submitted_at desc) where submitted_at is not null;

alter table public.feedback_responses enable row level security;
revoke all on public.feedback_responses from anon, authenticated;
