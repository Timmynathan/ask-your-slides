-- Share a past paper (owner, 7 Dec 2026): a student uploads an original exam or test paper for one of their
-- courses. The app reads it and an AI review checks it (right course, really a question paper, readable, not
-- one we have). If it passes, the paper is 'pending': its uploader can practise it at once (questions and
-- answers), and nobody else sees it until the owner approves it on /admin/past-shares (status 'ok'). A paper
-- that fails is 'rejected' and stays only as a record. Page photos stay in private storage for the owner.

alter table public.past_papers drop constraint past_papers_status_check;
alter table public.past_papers add constraint past_papers_status_check check (status in ('ok', 'needs_review', 'pending', 'rejected'));

alter table public.past_papers add column uploaded_by uuid references public.profiles(id) on delete set null;
alter table public.past_papers add column share jsonb;  -- the AI review report, page paths, cost (shared papers only)
create index past_papers_uploaded_by_idx on public.past_papers (uploaded_by) where uploaded_by is not null;
create index past_papers_status_idx on public.past_papers (status) where status in ('pending', 'rejected');

-- Students read reviewed papers of their own courses, plus their own shared ones while they wait.
drop policy "own programme: reviewed papers" on public.past_papers;
create policy "own programme: reviewed papers" on public.past_papers for select to authenticated
  using ((status = 'ok' and course_id = any ((select public.my_course_ids())::uuid[]))
         or (status = 'pending' and uploaded_by = (select auth.uid())));

-- Questions follow their paper. A definer function, because students can't read past_papers.uploaded_by (below).
create or replace function public.paper_open_to_me(p_paper_id uuid)
returns boolean
language sql stable security definer set search_path = '' as $$
  select exists (select 1 from public.past_papers p where p.id = p_paper_id
                 and (p.status = 'ok' or (p.status = 'pending' and p.uploaded_by = (select auth.uid()))));
$$;
revoke all on function public.paper_open_to_me(uuid) from public, anon;
grant execute on function public.paper_open_to_me(uuid) to authenticated, service_role;

drop policy "own programme: reviewed questions" on public.past_questions;
create policy "own programme: reviewed questions" on public.past_questions for select to authenticated
  using (course_id = any ((select public.my_course_ids())::uuid[])
         and (origin = 'generated' or public.paper_open_to_me(paper_id)));

-- The owner hears about each shared paper.
alter table public.admin_alerts drop constraint admin_alerts_kind_check;
alter table public.admin_alerts add constraint admin_alerts_kind_check check (kind in ('payment', 'feedback', 'failing', 'credit', 'paper'));

-- Students read paper rows directly (RLS above), but not who shared a paper or the review report: the table-wide
-- grant becomes the existing columns only, so uploaded_by and share are server-only.
revoke select on public.past_papers from authenticated;
grant select (id, course_id, session, type, code_on_paper, instructions, rules, duration, total_marks, pages, scanned,
  source_file, file_hash, status, problems, extraction_model, fingerprint, created_at) on public.past_papers to authenticated;
