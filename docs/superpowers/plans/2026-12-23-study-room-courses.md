# 학습실 과정과 수강 Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** 관리자가 과정을 열고, 수강생이 배정받거나 신청해 내 과정의 강의만 학습하게 한다.

**Architecture:** 새 테이블 `study_courses`, `study_enrollments`를 서버만 읽고 쓴다. 계산 규칙(접근 가능 강의, 과정 진도, 기한)은 화면과 서버가 함께 쓰는 순수 함수에 둔다. 접근 제한은 서버가 모든 수강생 요청에서 확인한다.

**Tech Stack:** React 18, Vite, Vitest(node), supabase-js. 새 패키지 없음.

**Spec:** `docs/superpowers/specs/2026-12-23-study-room-courses-design.md`

## Global Constraints

- 이 워크트리에서 `origin/main`으로부터 `feat/study-room-courses` 브랜치를 만든다. 작업별 로컬 커밋만 하고 push·PR·병합은 사용자가 말할 때만.
- `npm install`, `git add .` 금지. `.impeccable/`은 커밋하지 않는다. 운영 Supabase에 쓰지 않는다. SQL은 사용자가 실행한다.
- 과정 이름 1~100자, 설명 2000자 이내, 강의 1개 이상, `kind`는 `'assigned'`(배정) 또는 `'open'`(신청), 정원은 1 이상의 정수 또는 `null`, 기한은 `YYYY-MM-DD` 또는 `''`.
- 수강 상태는 `'requested' | 'approved' | 'rejected'`. 수강 행 id는 `{courseId}:{userCode}`.
- 수강생 응답에는 다른 수강생의 수강 상태를 담지 않는다. 인원 수만 준다.
- 화면 문구는 존댓말과 마침표. 모든 조작은 `button`·`label`로 키보드가 된다.
- lint 경고는 4개를 넘지 않는다.

## Review Focus

1. 내 과정이 아닌 강의의 파일·글·진도를 API로 직접 요청 → 403이고 아무것도 바뀌지 않는다. (Task 2)
2. 강의를 보는 중에 과정에서 제외됨 → 다음 저장은 거부되고 화면은 오류 없이 과정 목록으로 돌아온다. (Task 2, 5)
3. 한 강의가 두 과정에 있고 하나에서만 제외됨 → 계속 볼 수 있다. (Task 1)
4. 기한 당일은 「기한 지남」이 아니고, 한국 시간으로 다음 날 0시부터다. (Task 1)
5. 「수강 신청」을 두 번 누름 → 행은 하나이고 두 번째는 「이미 신청한 과정입니다.」 (Task 1)

---

### Task 1: 계산 규칙과 저장

**Files:**
- Create: `src/utils/studyCourses.js`, `server/api-utils/studyCourses.js`, `supabase/study-courses.sql`, `tests/studyCourses.test.mjs`
- Modify: `tests/helpers/fakeSupabase.mjs`(pk에 `study_courses`, `study_enrollments` → `'id'`), `tests/helpers/fakeStudySupabase.mjs`(두 테이블 `[]`)

**Interfaces (Produces):**
- 순수(`src/utils/studyCourses.js`):
  - `accessMap(courses, enrollments): {[userCode]: string[]}` — `approved` 행의 과정 강의 ID 합집합(중복 없음)
  - `koreaDay(ms): 'YYYY-MM-DD'`
  - `courseProgress(course, progress, userCode, lectures, today): {percent, complete, overdue}` — 존재하는 강의만 세고, 강의 진도는 완료 1, 아니면 본 쪽/전체 쪽. 강의가 0개면 `percent 0, complete false`
- 서버(`server/api-utils/studyCourses.js`):
  - `listCourses(client): Promise<Course[]>`(만든 순서), `listEnrollments(client): Promise<Enrollment[]>`
  - `saveCourse(client, input, lectureIds /*존재하는 강의*/, now): Promise<id>`, `deleteCourse(client, id)`(수강 행도 삭제)
  - `assignCourse(client, courseId, userCode, activeCodes)`, `approveRequest(…같은 인자)`, `rejectRequest(client, courseId, userCode)`, `removeEnrollment(client, courseId, userCode)`
  - `requestCourse(client, courseId, userCode, activeCodes, now)`, `cancelRequest(client, courseId, userCode)`
  - `Course = {id,name,description,lectureIds,kind,capacity,dueDate,accepting,createdAt}`, `Enrollment = {id,courseId,userCode,status,at}`
  - 거절 문구는 `Error`, DB 오류는 `TypeError`. 쓰기는 한 번에 하나씩 처리한다(`studyStore`의 `serial`과 같은 방식).

- [ ] **Step 1: 실패하는 테스트**
  - `opens lectures of approved courses only, without duplicates` (Review Focus 3)
  - `marks overdue from the day after the due date in Korea` — `koreaDay(Date.parse('2027-01-15T14:59:59Z')) === '2027-01-15'`, `15:00:00Z`는 `'2027-01-16'`; 완료한 과정은 overdue 아님
  - `averages the lectures that still exist` — 삭제된 강의 ID는 무시
  - `refuses an empty name, no lecture, an unknown lecture, a bad capacity or date`
  - `moves a request through approve, reject and reapply` / `cancels only a pending request`
  - `keeps one row when the same learner requests twice` — `'이미 신청한 과정입니다.'`
  - `never approves or assigns beyond capacity` — 사용 중 계정만 센다. 문구 `'정원이 찼습니다.'`
  - `refuses a request to an assigned course or one not accepting`
  - `deletes enrollments with the course and leaves progress`
- [ ] **Step 2:** `npx vitest run tests/studyCourses.test.mjs` → FAIL
- [ ] **Step 3:** 구현. SQL은 `supabase/study-users.sql`과 같은 형식으로 두 테이블.
- [ ] **Step 4:** 같은 명령 → PASS
- [ ] **Step 5:** 지정 파일 add, `feat(study-room): course and enrollment rules`

### Task 2: API와 접근 제한

**Files:** Modify `server/api-utils/studyRoom.js`, `tests/studyRoomApi.test.mjs`

**Interfaces:**
- Consumes: Task 1 전부
- Produces:
  - 관리자 actions `saveCourse`, `deleteCourse {id}`, `assignCourse|approveRequest|rejectRequest|removeEnrollment {courseId,userCode}`
  - 수강생 actions `requestCourse|cancelRequest {courseId}` — `userCode`는 로그인에서 정한다
  - 관리자 `room`: 기존 값 + `courses: Course[]`, `enrollments: Enrollment[]`, `access`
  - 수강생 `room`: `lectures`·`progress`는 접근 가능한 것만, `courses`: 내 수강 중 과정, `openCourses: [{id,name,description,dueDate,capacity,remaining,full,status: null|'requested'|'rejected'}]`(신청 과정 중 수강 중이 아닌 것; `accepting`이 꺼졌고 내 행이 없으면 제외; 강의 목록 없음)
  - `dashboard`: 기존 값 + `courses`, `enrollments`(수강생은 본인 것), `access`
- 수강생 접근 확인: `posts`, `addPost`, `markSeen`, `setDone`은 `args.lectureId`, `editPost`·`deletePost`는 그 글의 강의, `fileUrl`은 파일이 접근 가능한 강의의 것. 아니면 403. `labHtml`은 제한 없음.
- 관리자 `room`·`dashboard`는 과정 테이블을 읽지 못하면 빈 목록으로 계속한다.

- [ ] **Step 1: 테스트.** 기존 수강생 테스트는 `lecture()` 도우미가 만든 강의를 과정에 넣고 시험 계정을 배정하도록 바꾼다. 추가:
  - `hides lectures, files, posts and progress outside my courses` (Review Focus 1) — 6개 action이 403, 테이블 변화 없음, `room.lectures`에 없음
  - `closes access when removed and keeps progress` (Review Focus 2)
  - `lets a learner request and cancel only for themselves` — 본문에 다른 `userCode`를 보내도 본인 행
  - `keeps course management to the admin`
  - `never sends other learners' enrollments to a learner`
  - `keeps the admin room open before the course tables exist`
  - `ignores a stopped account for capacity and pending requests`
- [ ] **Step 2:** `npx vitest run tests/studyRoomApi.test.mjs` → FAIL
- [ ] **Step 3:** 구현.
- [ ] **Step 4:** `npx vitest run tests/studyRoomApi.test.mjs tests/studyCourses.test.mjs` → PASS
- [ ] **Step 5:** add 2 파일, `feat(study-room): enroll through courses and limit lectures to them`

### Task 3: 현황 계산과 강의 목록

**Files:** Modify `src/utils/studyDashboard.js`, `src/components/studyRoom/Dashboard.jsx`, `LectureList.jsx`, `src/utils/studyRoomSession.js`(`EMPTY_ROOM`에 `courses: [], openCourses: [], enrollments: [], access: {}`), `tests/studyDashboard.test.mjs`, `tests/studyUsersScreen.test.mjs`

**Interfaces:**
- Produces: `summarize({learners, lectures, progress, posts, access})` — `access`가 없으면 지금과 같다. 있으면 수강생별 `lectures`(볼 수 있는 수)·`done`·`percent`, 강의별 `learners`(볼 수 있는 수)·`done`·`percent`를 그 범위로 센다. 셀 것이 없으면 `percent: null`, 전체 평균에서 뺀다. `LectureList({lectures, progress, learners, access, onOpen, onNew})` — 관리자 전용

- [ ] **Step 1: 테스트** — `counts each learner over their own lectures`, `shows null when there is nothing to count`, `LectureList`는 못 보는 칸이 「-」. 수강생 열 테스트는 지운다.
- [ ] **Step 2:** `npx vitest run tests/studyDashboard.test.mjs tests/studyUsersScreen.test.mjs` → FAIL
- [ ] **Step 3:** 구현. 관리자 현황에 「승인 대기」 건수 카드(사용 중 계정만)와 과정별 `수강 인원 / 완료 인원` 표. 「-」 표시.
- [ ] **Step 4:** 같은 명령 → PASS
- [ ] **Step 5:** add 6 파일, `feat(study-room): count progress within courses`

### Task 4: 관리자 「과정」 탭

**Files:**
- Create: `src/components/studyRoom/CoursePanel.jsx`, `CourseForm.jsx`, `CourseRoster.jsx`, `tests/studyCourseScreens.test.mjs`
- Modify: `src/utils/studyApi.js`, `src/pages/StudyRoomPage.jsx`, `src/pages/StudyRoomPage.css`, `tests/studyApi.test.mjs`

**Interfaces:**
- Produces: `studyStore.saveCourse(input)`, `.deleteCourse(id)`, `.assignCourse(courseId,userCode)`, `.approveRequest(…)`, `.rejectRequest(…)`, `.removeEnrollment(…)`, `.requestCourse(courseId)`, `.cancelRequest(courseId)`
- `CoursePanel({courses, enrollments, lectures, learners, names, progress, onChanged})`, `CourseForm({course, lectures, onSave, onCancel})`, `CourseRoster({course, enrollments, learners, names, progress, lectures, onAct})`

- [ ] **Step 1: 테스트** — api 8종의 action·args. `renderToStaticMarkup`: 목록에 방식·`수강/정원`·대기·기한; 폼에 이름·방식·정원·기한 label과 강의 선택, 선택한 강의에 「위로」「아래로」 버튼; 명단에 대기 [승인][반려], 수강생 [제외]; 과정이 없으면 「아직 과정이 없습니다. 과정을 만들어 주세요.」
- [ ] **Step 2:** `npx vitest run tests/studyCourseScreens.test.mjs tests/studyApi.test.mjs` → FAIL
- [ ] **Step 3:** 구현. 삭제와 「제외」는 `ConfirmDialog`. 저장·처리 중에는 버튼을 `disabled`. 성공하면 `onChanged()`.
- [ ] **Step 4:** 같은 명령 + `tests/a11yGuards.test.mjs` → PASS
- [ ] **Step 5:** 지정 파일 add, `feat(study-room): course management tab`

### Task 5: 수강생 「과정」 탭

**Files:**
- Create: `src/components/studyRoom/MyCourses.jsx`
- Modify: `src/pages/StudyRoomPage.jsx`, `tests/studyCourseScreens.test.mjs`

**Interfaces:** `MyCourses({courses, openCourses, lectures, progress, userCode, today, onOpen, onRequest, onCancel})`

- [ ] **Step 1: 테스트** — 내 과정에 기한·진도·「기한 지남」·순서 있는 강의 버튼; 신청 목록의 네 상태(「수강 신청」, 「승인 대기 중」+「신청 취소」, 「반려되었습니다.」+「다시 신청」, 「정원이 찼습니다.」); 둘 다 비면 「아직 수강 중인 과정이 없습니다.」
- [ ] **Step 2:** `npx vitest run tests/studyCourseScreens.test.mjs` → FAIL
- [ ] **Step 3:** 구현. 수강생 탭은 [내 현황][과정][실험실]. 강의에서 「목록」은 과정 탭으로. 보던 강의가 목록에서 사라지면 과정 탭을 보여 준다(Review Focus 2).
- [ ] **Step 4:** 같은 명령 + `tests/a11yGuards.test.mjs` → PASS
- [ ] **Step 5:** 지정 파일 add, `feat(study-room): learner course list and requests`

### Task 6: 문서와 전체 확인

- [ ] **Step 1:** `docs/sot-map.md` 학습실 행에 과정 설계서와 두 테이블을 더한다.
- [ ] **Step 2:** `npm test` 전부 통과, `npm run lint` 오류 0(경고 4 이하), `npm run build` 성공, `git diff --check` 출력 없음
- [ ] **Step 3: 로컬 화면 확인** — scratchpad의 임시 서버(가짜 저장소)에서 과정 개설 → 배정·신청·승인 → 강의 열람 → 과정 진도 → 제외 뒤 차단, Tab 포커스. 띄운 서버는 끝낸다.
- [ ] **Step 4:** `docs/sot-map.md`, 설계서, 계획서 add, `docs(study-room): course design and plan`

## 배포 때 사용자가 할 일

1. 병합 전에 `supabase/study-courses.sql` 실행.
2. 병합 승인.
3. `/admin` → 학습실 → 과정에서 과정을 만들어 `CMP핵심기술`을 넣고 `yhkim`을 배정.
