-- 학습실 시험을 접을 때 실행한다. 학습실 자료가 모두 지워진다.
drop table if exists public.study_lectures;
drop table if exists public.study_files;
drop table if exists public.study_progress;
drop table if exists public.study_posts;
drop table if exists public.study_labs;
drop table if exists public.study_quizzes;

-- 저장소 'study-room' 은 Supabase 대시보드의 Storage에서 비운 뒤 삭제한다.
