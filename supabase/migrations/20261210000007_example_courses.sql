-- Example courses (new version, 10 Dec 2026; owner): a new student outside PAU says what they study and their
-- level, and gets three example course folders (greyed out, to rename to their real courses). Additive only.
alter table public.study_sets add column if not exists placeholder boolean not null default false;
alter table public.profiles add column if not exists study_programme text check (study_programme is null or char_length(study_programme) <= 120);
alter table public.profiles add column if not exists study_level integer check (study_level is null or study_level between 100 and 900);
