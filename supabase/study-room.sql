-- 학습실(study room) 저장소. Supabase SQL Editor에서 한 번 실행한다. 기존 테이블은 바꾸지 않는다.
-- 접근은 서버(service_role)만 한다. 정책을 만들지 않으므로 공개 키로는 읽고 쓸 수 없다.

create table if not exists public.study_lectures (id text primary key, data jsonb not null);
alter table public.study_lectures enable row level security;
revoke all on public.study_lectures from anon, authenticated;
grant select, insert, update, delete on public.study_lectures to service_role;

create table if not exists public.study_files (id text primary key, data jsonb not null);
alter table public.study_files enable row level security;
revoke all on public.study_files from anon, authenticated;
grant select, insert, update, delete on public.study_files to service_role;

create table if not exists public.study_progress (id text primary key, data jsonb not null);
alter table public.study_progress enable row level security;
revoke all on public.study_progress from anon, authenticated;
grant select, insert, update, delete on public.study_progress to service_role;

create table if not exists public.study_posts (id text primary key, data jsonb not null);
alter table public.study_posts enable row level security;
revoke all on public.study_posts from anon, authenticated;
grant select, insert, update, delete on public.study_posts to service_role;

create table if not exists public.study_labs (id text primary key, data jsonb not null);
alter table public.study_labs enable row level security;
revoke all on public.study_labs from anon, authenticated;
grant select, insert, update, delete on public.study_labs to service_role;

insert into storage.buckets (id, name, public, file_size_limit)
values ('study-room', 'study-room', false, 52428800)
on conflict (id) do nothing;

-- 확인: 결과에 anon, authenticated 행이 없어야 한다.
select table_name, grantee, privilege_type
from information_schema.role_table_grants
where table_schema = 'public' and table_name in ('study_lectures', 'study_files', 'study_progress', 'study_posts', 'study_labs')
order by table_name, grantee, privilege_type;
