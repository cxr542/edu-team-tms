# 학습실 전용 계정 Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** 관리자가 만든 학습실 계정으로 수강생이 `/study`와 `/yhkim`에서 로그인해 학습하게 한다.

**Architecture:** 새 테이블 `study_users`(`id` = 로그인 아이디, `data jsonb`)를 서버만 읽고 쓴다. 서명 쿠키에 계정 아이디를 담고 요청마다 계정을 다시 읽는다. 화면은 서버가 준 `me`·`names`·`learners`를 쓰고, 구성원 상수(A·B·C)에 더 기대지 않는다.

**Tech Stack:** React 18, Vite, Vitest(node 환경), supabase-js, `node:crypto` scrypt. 새 패키지 없음.

**Spec:** `docs/superpowers/specs/2026-12-23-study-room-accounts-design.md`

## Global Constraints

- 작업 위치는 이 워크트리, 브랜치는 `origin/main`에서 만든 `feat/study-room-accounts`. 커밋은 로컬만. push·PR·병합은 사용자가 말할 때만.
- `npm install` 금지. `git add .` 금지(파일을 지정해 add). `.impeccable/`은 커밋하지 않는다.
- 운영 Supabase에 쓰지 않는다. SQL은 사용자가 실행한다.
- 아이디: `^[a-z0-9_-]{3,20}$`, `admin` 불가. 이름: 1~30자. 비밀번호: 8~200자.
- 비밀번호 원문·해시는 응답, 화면 상태 저장, 로그에 나오지 않는다.
- 학습 기록 코드: 아이디 `yhkim`은 `A`, 그 밖은 아이디와 같다.
- 로그인 실패 문구는 아이디 없음·비밀번호 틀림·중지 계정이 모두 「아이디 또는 비밀번호가 올바르지 않습니다.」
- 화면 문구는 존댓말 문장과 마침표. 입력칸에는 `label`, 버튼 포커스 표시는 기존 `.study-room` 규칙을 따른다.

## Review Focus

1. 아이디를 대문자나 앞뒤 공백으로 입력해 로그인 → 소문자·공백 제거 후 로그인된다. (Task 2)
2. 같은 브라우저에서 A 로그아웃 뒤 B 로그인 → A의 진도·현황이 화면에 남지 않는다. (Task 3)
3. 같은 아이디로 계정을 두 번 추가 → 「이미 있는 아이디입니다.」이고 기존 비밀번호는 그대로다. (Task 1)
4. `study_users` 테이블을 만들기 전에 배포 → 관리자의 강의·현황 화면은 계속 열리고 「수강생」 작업만 실패한다. (Task 2)
5. 계정이 0개일 때 관리자 현황·강의 목록 → 오류 없이 0명으로 보인다. (Task 2, 4)

---

### Task 1: 계정 저장과 비밀번호

**Files:**
- Create: `server/api-utils/studyAccounts.js`, `supabase/study-users.sql`, `tests/studyAccounts.test.mjs`
- Modify: `tests/helpers/fakeSupabase.mjs`(pk에 `study_users: 'id'`), `tests/helpers/fakeStudySupabase.mjs`(`study_users: []`)

**Interfaces (Produces):**
- `normalizeLoginId(value): string` — trim + 소문자
- `userCodeOf(loginId): string`
- `hashPassword(password): string` (`salt:hash`, base64url), `checkPassword(password, stored): boolean`(`stored`가 없어도 scrypt를 한 번 돌리고 false)
- `getAccount(client, loginId): Promise<{id,name,passwordHash,active,createdAt}|null>`
- `listAccounts(client): Promise<Array<{id,name,active,userCode}>>` (만든 순서, 해시 없음. 테이블 오류는 throw)
- `createAccount(client, {loginId,name,password}, now = Date.now())`, `setAccountPassword(client, loginId, password)`, `setAccountActive(client, loginId, active)`
- 검사 실패는 화면에 보일 문구의 `Error`, DB 오류는 `TypeError`

- [ ] **Step 1: 실패하는 테스트 작성**
  - `stores a salted hash, never the password` — `createAccount` 뒤 `JSON.stringify(db.tables.study_users)`에 비밀번호가 없고, 같은 비밀번호 두 계정의 해시가 다르다. `checkPassword` 맞음 true / 틀림 false.
  - `refuses bad ids, names and passwords` — `'ab'`, `'a b'`, `'admin'`, 21자 아이디, 빈 이름, 7자 비밀번호가 각각 reject. `' Test01 '`은 `test01`로 저장.
  - `refuses a duplicate id and keeps the first password` — 두 번째는 `'이미 있는 아이디입니다.'`
  - `maps yhkim to the old learner code` — `userCodeOf('yhkim') === 'A'`, `userCodeOf('test01') === 'test01'`
  - `lists accounts without hashes and changes password and state` — `listAccounts` 항목의 키는 `id,name,active,userCode`; `setAccountActive(…, false)`; 없는 아이디 변경은 `'계정을 찾을 수 없습니다.'`
- [ ] **Step 2:** `npx vitest run tests/studyAccounts.test.mjs` → FAIL (모듈 없음)
- [ ] **Step 3:** `studyAccounts.js` 구현. 추가는 `insert`(오류 코드 `23505` → 중복 문구), 변경은 읽은 `data`를 고쳐 `update().eq('id')`. SQL 파일은 `supabase/study-room.sql`의 한 테이블 블록과 같은 형식(RLS, revoke, service_role grant, 권한 확인 select).
- [ ] **Step 4:** 같은 명령 → PASS
- [ ] **Step 5:** 다섯 파일을 지정해 add, `feat(study-room): learner accounts with hashed passwords`

### Task 2: 세션과 API

**Files:**
- Modify: `server/api-utils/studySession.js`, `server/api-utils/studyRoom.js`, `tests/studyRoomApi.test.mjs`

**Interfaces:**
- Consumes: Task 1 전부
- Produces (`studySession.js`, `LEARNERS` 삭제): `isLearnerLoginConfigured(): boolean`(`TMS_ADMIN_SESSION_SECRET`), `createLearnerCookie(account): string|null`, `readLearnerCookie(req): {id,expiresAt,signature}|null`, `isValidLearnerSession(session, account): boolean`(중지·만료·비밀번호 변경이면 false), `clearLearnerCookie(): string`
- Produces (API):
  - `login {loginId,password}` / `logout {}` — 수강생 화면(`/study`, `/yhkim`)에서만
  - `users` → `listAccounts` 결과, `addUser {loginId,name,password}`, `setUserPassword {id,password}`, `setUserActive {id,active}` — 관리자만
  - `room` → 기존 값 + `me: {userCode,name}`, `names: {[userCode]: name}`, `learners: [{code,name}]`(관리자는 사용 중인 계정, 수강생은 본인). `progress`는 관리자는 전체, 수강생은 본인 것만
  - `dashboard` → 기존 값 + `names`; `learners`는 관리자는 사용 중인 계정 코드, 수강생은 본인
- 관리자 `room`·`dashboard`는 `listAccounts`가 실패하면 빈 목록으로 계속한다(Review Focus 4).

- [ ] **Step 1: 테스트 수정·추가.** 기존 테스트는 `beforeEach`에서 `createAccount(db, {loginId:'yhkim', name:'김윤형', password})`를 만들고 그 계정의 쿠키를 쓰도록 바꾼다(`TMS_STUDY_PASSWORD_YHKIM` 삭제). 추가:
  - `logs in with the account and continues the old record` — `loginId: ' YHKIM '`로 성공, `Set-Cookie`가 `HttpOnly`; `room.me.userCode === 'A'`
  - `answers the same way for an unknown id, a wrong password and a stopped account` — 셋 모두 401, 같은 문구
  - `ends the session when the account is stopped or the password changes` — 기존 쿠키로 `room`이 401 `learner-login`
  - `allows /study and /yhkim only` — `/study` 성공, `/wschoi` 403
  - `keeps account management to the admin` — 수강생의 `users`·`addUser`·`setUserActive`는 403; 관리자 `users` 응답 문자열에 `passwordHash`가 없다
  - `shows a learner only their own progress` — `test01`과 `yhkim`이 각각 `markSeen`, `test01`의 `room`·`dashboard` progress 키에 `:A`가 없다
  - `shows posts to every learner with names` — `test01`의 `posts`에 `yhkim`의 글, `room.names.A === '김윤형'`
  - `leaves stopped accounts out of the learner list` — 관리자 `dashboard.learners`에 없고 `names`에는 있다
  - `keeps the admin room open before the users table exists` — `study_users` 조회가 오류인 client로 `room` 200, `learners` 빈 배열; `users`는 500
  - `clears the cookie on logout` — `Set-Cookie`에 `Max-Age=0`
- [ ] **Step 2:** `npx vitest run tests/studyRoomApi.test.mjs` → FAIL
- [ ] **Step 3:** 구현. 쿠키 값은 `id.expiresAt.signature`, 서명은 `study:{id}:{expiresAt}:{passwordHash}`. `resolveRole`은 async가 되고 수강생이면 `getAccount`로 확인한다. 로그인 횟수 제한은 지금 코드를 그대로 쓴다. `logout`은 로그인 없이도 성공한다. `TEAM_KPI_MEMBERS` import는 지운다.
- [ ] **Step 4:** `npx vitest run tests/studyRoomApi.test.mjs tests/studyAccounts.test.mjs tests/studyDashboard.test.mjs` → PASS
- [ ] **Step 5:** add 3 파일, `feat(study-room): sign in with accounts and admin account actions`

### Task 3: 로그인 화면, `/study`, 로그아웃

**Files:**
- Create: `src/pages/StudyOnlyPage.jsx`, `src/utils/studyEntry.js`, `tests/studyLoginScreen.test.mjs`
- Modify: `src/utils/studyApi.js`, `src/hooks/useStudyRoom.js`, `src/pages/StudyRoomPage.jsx`, `src/components/studyRoom/LearnerLogin.jsx`, `src/main.jsx`, `tests/studyApi.test.mjs`

**Interfaces:**
- Consumes: Task 2 API
- Produces: `studyStore.login(loginId, password)`, `.logout()`, `.listUsers()`, `.addUser({loginId,name,password})`, `.setUserPassword(id, password)`, `.setUserActive(id, active)`; `useStudyRoom()`가 `me`, `names`, `learners`를 함께 준다; `isStudyOnlyPath(pathname): boolean`

- [ ] **Step 1: 테스트.** `studyApi`: `login` 본문이 `{loginId,password}`, 계정 호출 4종의 action·args. `studyLoginScreen`: `renderToStaticMarkup(<LearnerLogin />)`에 「아이디」·「비밀번호」 label, `autocomplete="username"`·`"current-password"`; `isStudyOnlyPath('/study')`·`('/study/')` true, `('/yhkim')`·`('/studyx')` false.
- [ ] **Step 2:** `npx vitest run tests/studyApi.test.mjs tests/studyLoginScreen.test.mjs` → FAIL
- [ ] **Step 3:** 구현.
  - `StudyRoomPage`: 수강생의 `role.userCode`는 `me.userCode`를 쓴다. 상단에 `{me.name}`과 「로그아웃」. 로그아웃은 `logout()` 뒤 `reload()`.
  - 로그인 화면으로 갈 때 `useStudyRoom`은 lectures·lab·progress·me·names를 비우고, `view`는 현황으로 되돌린다(Review Focus 2).
  - `main.jsx`: `isStudyOnlyPath`면 `App` 대신 `React.lazy`의 `StudyOnlyPage`(`project-app theme-tms` 틀, `StudyRoomPage.css`, `role={{isAdmin:false}}`). `vercel.json`은 이미 모든 경로를 `index.html`로 보내므로 바꾸지 않는다.
- [ ] **Step 4:** 같은 명령 + `npm run build` → PASS, build 성공
- [ ] **Step 5:** add 9 파일, `feat(study-room): id/password screen, /study entry and logout`

### Task 4: 관리자 「수강생」 탭과 이름 표시

**Files:**
- Create: `src/components/studyRoom/UserPanel.jsx`, `tests/studyUsersScreen.test.mjs`
- Modify: `src/pages/StudyRoomPage.jsx`, `src/components/studyRoom/LectureList.jsx`, `Dashboard.jsx`, `PostList.jsx`, `LectureDetail.jsx`(names 전달), `src/pages/StudyRoomPage.css`

**Interfaces:**
- Consumes: `studyStore` 계정 호출, `learners`, `names`
- Produces: `UserTable({ users, onReset, onToggle })`(표시만), `UserPanel({ onChanged })`(불러오기·추가·재설정·중지), `LectureList`에 `learners` prop, `PostList`에 `names` prop

- [ ] **Step 1: 테스트**(`renderToStaticMarkup`)
  - `UserTable`: 사용 계정은 「사용」·「중지」 버튼, 중지 계정은 「중지」 상태·「재개」 버튼; 빈 배열이면 「아직 계정이 없습니다. 계정을 추가해 주세요.」
  - `LectureList` 관리자: `learners` 이름이 열 제목. 수강생: 열 제목 「내 상태」 하나, 다른 이름 없음. `learners=[]`인 관리자도 렌더된다.
- [ ] **Step 2:** `npx vitest run tests/studyUsersScreen.test.mjs` → FAIL
- [ ] **Step 3:** 구현.
  - 「수강생」 탭은 관리자만. 추가 폼은 이름·아이디·비밀번호(`autocomplete="new-password"`). 「비밀번호 재설정」은 행 아래 입력칸 한 개와 저장·취소. 「중지」는 기존 `ConfirmDialog`로 확인, 「재개」는 바로. 성공하면 목록을 다시 읽고 `onChanged()`.
  - 작성자 이름은 `names[code] || code`, 관리자는 「관리자」.
  - 글 입력칸 아래 `study-hint`로 「다른 수강생도 볼 수 있습니다.」
- [ ] **Step 4:** `npx vitest run tests/studyUsersScreen.test.mjs tests/a11yGuards.test.mjs` → PASS
- [ ] **Step 5:** add 지정 파일, `feat(study-room): account management tab and account names`

### Task 5: 문서와 전체 확인

**Files:**
- Modify: `docs/sot-map.md`(학습실 행에 계정 설계서, `/study`, `study_users`)

- [ ] **Step 1:** `docs/sot-map.md` 학습실 행 수정.
- [ ] **Step 2:** `npm test` → 전부 통과 / `npm run lint` → 오류 0(기존 경고 4) / `npm run build` 성공 / `git diff --check` 출력 없음
- [ ] **Step 3: 로컬 화면 확인.** 로컬에는 Supabase 설정이 없으므로 scratchpad의 임시 서버(저장소 밖)로 vite를 띄우고 `/api/study-room`에 `makeFakeStudySupabase()`를 연결한다. 시험 비밀번호는 임시로 만든 값만 쓴다. 계정 추가 → `/study` 로그인 → 강의 열람 → 관리자 현황에 이름·진도 → 중지 → 로그인 차단 → Tab 포커스 확인. 화면 캡처를 남기고 띄운 서버를 끝낸다.
- [ ] **Step 4:** add `docs/sot-map.md`, 설계서, 이 계획서, `docs(study-room): account design and plan`

## 배포 때 사용자가 할 일

1. Supabase SQL Editor에서 `supabase/study-users.sql` 실행(병합 전).
2. 병합 승인.
3. `/admin` → 학습실 → 수강생에서 `yhkim` 계정 생성.
