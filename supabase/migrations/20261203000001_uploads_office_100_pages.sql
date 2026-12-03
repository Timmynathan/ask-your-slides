-- Own uploads, 3 Dec 2026 (owner): Word (.docx) and PowerPoint (.pptx) files as well as photos and PDFs, and
-- files up to 100 pages / 30 MB (all 8 failed uploads so far were PDFs over the old 20-page limit).
alter table public.user_uploads drop constraint if exists user_uploads_kind_check;
alter table public.user_uploads add constraint user_uploads_kind_check check (kind in ('photos', 'pdf', 'docx', 'pptx'));

update storage.buckets set file_size_limit = 31457280 where id = 'uploads';
