-- 학습실 수료증. Supabase SQL Editor에서 한 번 실행한다. 기존 테이블은 바꾸지 않는다.
-- 접근은 서버(service_role)만 한다. 정책을 만들지 않으므로 공개 키로는 읽고 쓸 수 없다.

create table if not exists public.study_certificates (id text primary key, data jsonb not null);
create unique index if not exists study_certificates_no on public.study_certificates ((data->>'no'));
alter table public.study_certificates enable row level security;
revoke all on public.study_certificates from anon, authenticated;
grant select, insert, update, delete on public.study_certificates to service_role;

-- 확인: 결과에 anon, authenticated 행이 없어야 한다.
select table_name, grantee, privilege_type
from information_schema.role_table_grants
where table_schema = 'public' and table_name = 'study_certificates'
order by grantee, privilege_type;
