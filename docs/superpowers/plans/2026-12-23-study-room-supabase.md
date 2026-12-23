# 학습실 Supabase 저장 Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** 학습실 자료를 Supabase에 저장해 같은 컴퓨터의 다른 브라우저에서 `yhkim`이 볼 수 있게 한다.

**Architecture:** 서버가 기존 `createStudyStore` 규칙을 그대로 쓰고 backend만 Supabase로 바꾼다. 화면은 같은 이름의 API 클라이언트를 호출한다. 파일은 서명 주소로 저장소에 직접 올리고 내려받는다.

**Tech Stack:** React 18, Vite dev middleware, Vercel function(`api/announcements.js`), supabase-js, Vitest.

**Spec:** `docs/superpowers/specs/2026-12-23-study-room-supabase-design.md`

## Global Constraints
- 브랜치 `feat/study-room`. 커밋만 한다. 푸시·머지·배포는 하지 않는다.
- 기존 Supabase 테이블·데이터를 바꾸지 않는다. SQL은 사용자가 SQL Editor에서 실행한다.
- 설정은 `STUDY_SUPABASE_URL`, `STUDY_SUPABASE_SERVICE_ROLE_KEY`. 키를 코드·로그·응답에 남기지 않는다.
- `npm install` 하지 않는다. `api/` 에 파일을 추가하지 않는다. CSP는 바꾸지 않는다.
- 파일당 50MB(52428800 바이트). 종류: 슬라이드 PDF, 영상 MP4, 원본 PPTX.
- 수강생은 화면 주소 첫 경로가 `yhkim` 인 요청만. 관리자는 `canUseAdminWrite`.

## 계획 변경 (사용자 승인: 운영 배포)
아래가 위 제약과 작업 내용보다 앞선다.
- 서버 설정은 기존 `SUPABASE_URL`·`SUPABASE_SERVICE_ROLE_KEY`. `STUDY_*` 는 쓰지 않는다(`getStudyClient` 불필요).
- `/yhkim` 수강생도 관리자 세션이 필요하다. 없으면 401.
- Task 5는 dev 플러그인에 `/api/study-room` 연결만 한다. Task 6의 `.env.local` 입력은 없다.
- 검사 통과 후 PR #361에 푸시한다. 머지는 사용자가 말할 때만.

## Review Focus
1. 관리자 로그인 없이 `/admin` 주소를 흉내 낸 요청 → 401, 저장소를 읽지도 않는다.
2. 빠르게 슬라이드를 넘김 → 본 쪽이 빠지지 않는다.
3. 업로드 중 실패·50MB 초과 → 화면에 이유가 보이고 강의는 만들어지지 않는다.
4. 영상만 교체·강의 삭제 → 옛 저장소 파일이 남지 않는다.
5. 설정 값이 없음 → 학습실만 "설정되지 않음"이 보이고 다른 메뉴는 그대로다.

## 설계에서 바꾼 점
- 테이블 5개는 열을 펼치지 않고 모두 `(id text primary key, data jsonb not null)` 로 둔다. 저장 객체가 그대로 들어간다.
- 외래 키 cascade를 쓰지 않는다. 진도·글·파일 삭제는 지금처럼 `studyStore` 가 직접 한다. 파일 행에 강의 ID를 두지 않는다.

---

### Task 1: SQL
**Files:** Create `supabase/study-room.sql`, `supabase/study-room-rollback.sql`

**Produces:** 테이블 `study_lectures`, `study_files`, `study_progress`, `study_posts`, `study_labs`, 비공개 버킷 `study-room`.

- [ ] Step 1: `study-room.sql` 작성. `create table if not exists public.<name> (id text primary key, data jsonb not null)`, 각 테이블 `enable row level security`, `revoke all ... from anon, authenticated`, 버킷 insert(`public=false`, `file_size_limit=52428800`, `on conflict do nothing`), 끝에 확인 조회(`role_table_grants` 에 anon·authenticated 행이 없어야 함).
- [ ] Step 2: `study-room-rollback.sql` 작성. 테이블 5개 `drop table if exists`. 버킷은 비운 뒤 대시보드에서 삭제하라는 주석.
- [ ] Step 3: 커밋 `feat(study-room): add Supabase schema`

### Task 2: 서버 backend
**Files:** Modify `src/utils/studyStore.js`; Create `server/api-utils/studyBackend.js`; Test `tests/studyBackend.test.mjs`, `tests/studyRoomStore.test.mjs`

**Produces:** `createSupabaseStudyBackend(client)` → `{ get(store,key), getAll(store), batch(ops) }`. store 이름 `lectures|files|progress|posts|lab`, `BUCKET = 'study-room'`.

- [ ] Step 1: 실패 테스트.
  - `saveLecture` 에 `slides: { storedId: 'f1', name: 'a.pdf' }` → `row.slidesId === 'f1'`.
  - backend: put 후 get 이 같은 객체를 돌려줌; 없는 키는 `undefined`; `files` put 은 기존 행의 `path` 를 유지하고 `blob` 을 저장하지 않음; `files` delete 는 저장소 `remove([path])` 를 먼저 호출하고 행을 지움; 저장소 삭제 실패 시 행이 남고 batch 가 거절.
- [ ] Step 2: `npx vitest run tests/studyBackend.test.mjs tests/studyRoomStore.test.mjs` → FAIL.
- [ ] Step 3: 구현. `replaceFile` 의 ID는 `file.storedId || newId()`. 저장 실패 문구는 `'저장하지 못했습니다. 잠시 후 다시 시도해 주세요.'`. 테스트의 저장소 mock은 `tests/studyBackend.test.mjs` 안에서 `makeFakeSupabase` 에 `storage` 를 덧붙인다.
- [ ] Step 4: 같은 명령 → PASS.
- [ ] Step 5: 커밋 `feat(study-room): add Supabase backend`

### Task 3: API
**Files:** Create `server/api-utils/studyRoom.js`; Modify `api/announcements.js`(학습실 분기는 `getServiceClient()` 보다 앞), `vercel.json`(리라이트 `/api/study-room`); Test `tests/studyRoomApi.test.mjs`

**Produces:** `handleStudyRoom(req, res, client)`, `getStudyClient(env)`. `POST /api/study-room` `{ action, args }` → `{ ok: true, data }` 또는 `{ ok: false, message }`.
action: `room`(lectures, lab, progress 맵) · `posts` · `fileUrl`(1시간) · `sign` · `register` · `saveLecture` · `deleteLecture` · `markSeen` · `setDone` · `addPost` · `editPost` · `deletePost` · `addLab` · `editLab` · `deleteLab`.

- [ ] Step 1: 실패 테스트.
  - 설정 없음 → 501 `'학습실 저장소가 설정되지 않았습니다.'`
  - 출처 불허, `/wschoi`, `/yhkim` 아닌 `?member=A` → 403. 세션 없는 `/admin` → 401, DB 로그 0건.
  - `/yhkim` 은 `room`·`posts`·`fileUrl`·진도·글 가능, `saveLecture`·`sign` 403. 본문의 `role` 은 무시.
  - `sign`: 51MB·확장자 불일치 400. `register`: 파일 없음 409, 크기 불일치 409, 성공 시 `{ fileId }`.
  - 1MB 넘는 실험 HTML → 400. 알 수 없는 action → 400. 내부 오류 → 500 일반 문구.
- [ ] Step 2: `npx vitest run tests/studyRoomApi.test.mjs` → FAIL.
- [ ] Step 3: 구현. 패턴은 `csrAttachments.js`. store는 client당 하나만 만든다. 저장 경로 `<uuid>/<안전한 파일명>`.
- [ ] Step 4: `npm test` → 학습실·vercel 테스트 PASS(실패는 기존 CSR 1건뿐).
- [ ] Step 5: 커밋 `feat(study-room): add study room API`

### Task 4: 화면 연결
**Files:** Create `src/utils/studyApi.js`; Modify `src/hooks/useStudyRoom.js`, `src/pages/StudyRoomPage.jsx`; Delete `src/utils/studyIdb.js`; Test `tests/studyApi.test.mjs`

**Produces:** `createStudyApi(fetchFn)` — 지금 `studyStore` 와 같은 메서드 이름과 인자(role 인자는 보내지 않음) + `loadRoom()`.

- [ ] Step 1: 실패 테스트.
  - 연속 `markSeen` 두 번: 첫 요청이 끝난 뒤 두 번째를 보냄.
  - `saveLecture` 에 파일: `sign` → `PUT` → `register` → `saveLecture({ slides: { storedId, name } })` 순서. `PUT` 실패 시 `saveLecture` 를 부르지 않음.
  - `getFile` 은 `{ blob }` 을 돌려줌. `ok: false` 는 그 `message` 로 거절.
- [ ] Step 2: FAIL 확인. Step 3: 구현하고 화면의 읽기 실패 문구를 서버 `message` 로 보인다. Step 4: PASS, `npm run build`, `npm run lint`(경고 4건 이하).
- [ ] Step 5: 커밋 `feat(study-room): use the server store`

### Task 5: 로컬 개발 서버
**Files:** Modify `scripts/vite-kakao-api-plugin.js`; Test `tests/studyDevApi.test.mjs`

- [ ] Step 1: 실패 테스트: 플러그인 미들웨어가 `/api/admin-session` POST 본문 `{ password }` 를 `req.body` 로 넘겨 200과 `Set-Cookie` 를 돌려줌; `/api/study-room` 을 announcements 처리기로 보냄.
- [ ] Step 2: FAIL. Step 3: `STUDY_*`, `TMS_ADMIN_*` 만 `process.env` 로 복사. Step 4: PASS.
- [ ] Step 5: 커밋 `chore(study-room): serve study APIs in dev`

### Task 6: 실제 확인 (사용자 작업 뒤)
- [ ] 사용자: SQL 실행, 작업 폴더 `.env.local` 에 값 4개 입력.
- [ ] 관리자 로그인 → PDF·MP4 올리기 → 다른 브라우저 창의 `/yhkim` 에서 보기·완료·질문 → 관리자에서 확인 → 강의 삭제 후 저장소가 비었는지 확인.
