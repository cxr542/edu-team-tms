# 아카데미 스튜디오 1단계 — TMS 구현 계획

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** 관리자 전용 메뉴 "아카데미 스튜디오 (베타)"를 추가한다. PPT 업로드 → 대본 확인 → MP4 내려받기를 엔진 `/lecture/*` API로 처리한다.

**Architecture:**
- TMS 서버리스 함수 `api/academizer.js`에 `studio-token` 액션을 추가한다. 관리자 세션을 확인하고 짧은 수명의 토큰을 발급한다.
- 브라우저는 그 토큰을 `Authorization: Bearer` 헤더에 실어 엔진을 직접 호출한다. 기존 아카데미화와 같은 CORS 직접 업로드 방식이다.
- 화면 로직은 순수 함수(`studioReview.js`)와 API 클라이언트(`studioApi.js`)로 나눠 vitest로 검증한다. `StudioPage.jsx`는 이 둘을 엮기만 한다.

**Tech Stack:** React(Vite), Vercel 서버리스 함수(Node), vitest, lucide-react

**Spec:** `docs/superpowers/specs/2026-11-27-academy-studio-lecture-video-design.md`
**선행 계획:** `docs/superpowers/plans/2026-11-27-academy-studio-engine.md`. 엔진 API 경로·상태값·토큰 형식은 그 계획의 Task 6~8을 따른다.

## Global Constraints

- 새 모듈 키는 `studio`다. 관리자 전용(`LEADER_ONLY_MODULES`)이다. 사이드바 이름은 `'아카데미 스튜디오 (베타)'`다.
- 기존 `academizer` 모듈(이름 "PPT 아카데미화", `TEAM_COMMON_MODULES`)과 `AcademizerPage.jsx`는 **바꾸지 않는다**.
- 토큰
  - 형식: `v1.<만료 epoch ms>.<hex HMAC-SHA256(secret, "v1.<만료 epoch ms>")>`
  - 비밀키: Vercel 환경변수 `STUDIO_TOKEN_SECRET`
  - 유효 기간: **2시간**
  - 테스트 벡터: secret `test-secret`, 만료 `1767225600000` → `v1.1767225600000.2f940389caeb8198e5d5bf6960cdbc4215924f58a95021f65e45d0123feb57ba`
- 엔진 작업 상태값: `queued | preparing | scripts_ready | rendering | done | failed`
- 대본은 브라우저 메모리에만 둔다. 서버(Supabase/Blob)나 localStorage에 저장하지 않는다.
- **모든 슬라이드를 확인해야** 영상 만들기 버튼이 열린다. 대본이 빈 슬라이드도 확인해야 한다(영상에서는 3초 무음).
- `npm install` 금지. 새 의존성은 없다. 아이콘은 이미 있는 `lucide-react`의 `Clapperboard`를 쓴다.
- AGENTS.md Git 규칙을 따른다(대상 파일만 `git add`).

## Review Focus

1. **작업 도중 관리자 세션이나 토큰이 만료됨**: 대본 확인에 2시간 넘게 걸리는 경우다. 고친 대본을 잃지 않고 토큰을 다시 받아 이어서 진행한다. 다시 받을 수 없으면(로그아웃) 안내 문구를 보여 준다. → Task 2 테스트
2. **엔진 작업이 `failed`가 됨**(Ollama·tts 꺼짐): 무한 폴링하지 않는다. 오류 코드를 담은 안내를 보여 주고 "처음부터 다시"를 제공한다. → Task 2 테스트
3. **엔진이 재시작돼 작업이 404가 됨**: "작업을 찾을 수 없어요. 다시 올려 주세요"를 보여 준다. → Task 2 테스트
4. **대본을 고친 상태에서 탭을 닫음**: 브라우저 경고를 띄운다. 영상을 내려받은 뒤에는 띄우지 않는다. → Task 3 테스트(`shouldWarnBeforeUnload`)
5. **확인한 뒤 다시 돌아와 대본을 고침**: 확인 표시는 유지한다(강사가 직접 고친 것이므로). 고친 내용은 영상에 들어간다. → Task 3 테스트

---

### Task 1: 스튜디오 토큰 발급 (`studio-token` 액션)

**Files:**
- Create: `server/api-utils/studioToken.js`
- Modify: `api/academizer.js`. `action === 'studio-token'` 분기를 health 분기 앞에 추가한다.
- Test: `tests/studioToken.test.mjs`

**Interfaces:**
- Produces:
  - `STUDIO_TOKEN_TTL_MS = 2 * 60 * 60 * 1000`
  - `createStudioToken(secret: string, expiresAt: number): string`
  - `GET /api/academizer?action=studio-token` → 200 `{ token, expiresAt, apiBase }`

- [ ] **Step 1: 실패하는 테스트를 쓴다.**
  - 관리자 쿠키는 기존 테스트처럼 만든다. `TMS_ADMIN_SESSION_SECRET`을 넣고 `createAdminSessionCookie().split(';')[0]`을 쓴다.
  - 요청 출처는 `referer: ${ORIGIN}/admin`이다. `isAllowedPublishOrigin`을 통과하는 값으로, 기존 `tests/announcementArchive.test.mjs`의 `ORIGIN`과 같다.

```js
it('matches the shared vector', () => {
  expect(createStudioToken('test-secret', 1767225600000)).toBe(
    'v1.1767225600000.2f940389caeb8198e5d5bf6960cdbc4215924f58a95021f65e45d0123feb57ba');
});
it('401 without admin session', async () => { /* status 401, body.token undefined */ });
it('503 when STUDIO_TOKEN_SECRET is missing', async () => { /* env 없음 → 503 */ });
it('issues a 2h token with apiBase for admins', async () => {
  // env: { STUDIO_TOKEN_SECRET: 'test-secret', PPT_ACADEMIZER_API_URL: 'https://engine.example' }
  expect(body.apiBase).toBe('https://engine.example');
  expect(body.expiresAt - now).toBeGreaterThan(STUDIO_TOKEN_TTL_MS - 5000);
  expect(body.token).toBe(createStudioToken('test-secret', body.expiresAt));
});
it('keeps health action unchanged', async () => { /* 기존 health 응답 그대로 */ });
```

- [ ] **Step 2: 실패를 확인한다.**
  - 실행: `npx vitest run tests/studioToken.test.mjs`
  - 기대: FAIL

- [ ] **Step 3: 구현한다.**
  - `node:crypto`의 `createHmac('sha256', secret)`를 쓴다.
  - 분기 순서: 출처 검사(`canUse`) → `hasValidAdminSession(req)` → 비밀키 → upstream 설정을 확인한다.
  - 응답에는 `Cache-Control: no-store`를 붙인다.
  - 환경변수는 `options.env || process.env`에서 읽는다. 기존 handler의 테스트 주입 방식과 같다.

- [ ] **Step 4: 통과를 확인한다.**
  - 실행: `npx vitest run tests/studioToken.test.mjs tests/academizerApi.test.mjs`
  - 기대: PASS

- [ ] **Step 5: 커밋한다.**

```bash
git add server/api-utils/studioToken.js api/academizer.js tests/studioToken.test.mjs
git commit -m "feat(studio): issue short-lived studio tokens to admin sessions"
```

### Task 2: 엔진 강의영상 API 클라이언트

**Files:**
- Create: `src/utils/studioApi.js`
- Test: `tests/studioApi.test.mjs`

**Interfaces:**
- Consumes: Task 1 응답. 엔진 `/lecture/*`(엔진 계획 Task 8). `src/utils/academizerApi.js`의 `CONNECTION_ERROR_MESSAGE`
- Produces:
  - `createStudioSession({ fetchImpl = fetch, now = Date.now } = {})` → `{ request(path, init) }`
    - 토큰을 받아 두고, 만료 5분 전이면 다시 받는다.
    - 401을 받으면 한 번만 다시 받아 재시도한다.
  - `createLectureJob(session, file: File) => Promise<{ job_id }>`
  - `getLectureJob(session, jobId) => Promise<Job>`
  - `fetchSlideImage(session, jobId, n) => Promise<Blob>`
  - `startRender(session, jobId, scripts: string[]) => Promise<void>`
  - `downloadLectureVideo(session, jobId) => Promise<Blob>`
  - `pollLectureJob(session, jobId, { until: (job) => boolean, intervalMs = 2000, onUpdate, sleep }) => Promise<Job>`
    - `failed`면 `StudioError('job_failed', job.error_code)`를 던진다.
  - `class StudioError extends Error`: `code`는 `'session_expired' | 'job_missing' | 'job_failed' | 'connection' | 'rejected'`, `detail`이 붙는다.
  - `studioErrorMessage(err) => string`
    - `session_expired` → `'관리자 로그인이 만료됐어요. 다시 로그인한 뒤 이어서 진행해 주세요.'`
    - `job_missing` → `'작업을 찾을 수 없어요. 서버가 다시 시작됐을 수 있어요. 파일을 다시 올려 주세요.'`
    - `job_failed` → `'영상 서버에서 처리하다 멈췄어요. (오류 코드: <detail>) 잠시 뒤 처음부터 다시 해 주세요.'`
    - `connection` → `CONNECTION_ERROR_MESSAGE`

- [ ] **Step 1: 실패하는 테스트를 쓴다.** `fetchImpl`은 가짜다.

```js
it('sends bearer token to the engine and reuses it', async () => { /* 토큰 요청 1회, 엔진 요청 2회, Authorization 일치 */ });
it('refreshes the token when it expires within 5 minutes', async () => { /* now 조작 → 토큰 요청 2회 */ });
it('retries once on 401 then throws session_expired when token endpoint says 401', async () => {});
it('maps 404 on job to job_missing', async () => {});
it('stops polling on failed with job_failed and error code', async () => {
  await expect(pollLectureJob(s, 'j', { until: (j) => j.status === 'scripts_ready', sleep: async () => {} }))
    .rejects.toMatchObject({ code: 'job_failed', detail: 'script_failed' });
});
it('maps fetch TypeError to connection', async () => {});
it('posts scripts as JSON to render', async () => { /* body = {"scripts":["a",""]} */ });
```

- [ ] **Step 2: 실패를 확인한다.**
  - 실행: `npx vitest run tests/studioApi.test.mjs`
  - 기대: FAIL

- [ ] **Step 3: 구현한다.**
  - 토큰은 `GET /api/academizer?action=studio-token`으로 받는다. `credentials: 'same-origin'`이다.
  - 엔진 주소는 토큰 응답의 `apiBase`를 쓴다.
  - 업로드는 `FormData`의 `file` 필드로 보낸다.

- [ ] **Step 4: 통과를 확인한다.**
  - 실행: `npx vitest run tests/studioApi.test.mjs`
  - 기대: PASS

- [ ] **Step 5: 커밋한다.**

```bash
git add src/utils/studioApi.js tests/studioApi.test.mjs
git commit -m "feat(studio): engine lecture API client with token refresh"
```

### Task 3: 대본 확인 상태 (순수 함수)

**Files:**
- Create: `src/utils/studioReview.js`
- Test: `tests/studioReview.test.mjs`

**Interfaces:**
- Produces (모든 함수는 새 상태를 돌려준다):
  - `initReview(slides: {index, has_notes, script}[]) => ReviewState`
    - `ReviewState = { slides, scripts: string[], confirmed: boolean[], current: number, edited: boolean, downloaded: boolean }`
  - `editScript(state, i, text)`: `edited`를 true로 하고, `confirmed[i]`는 그대로 둔다.
  - `confirmAndNext(state)`: 현재 장을 확인 처리하고, 다음 미확인 장(없으면 마지막 장)으로 옮긴다.
  - `goTo(state, i)`, `goPrev(state)`
  - `confirmedCount(state) => number`, `canRender(state) => boolean`
  - `markDownloaded(state)`, `shouldWarnBeforeUnload(state) => boolean`

- [ ] **Step 1: 실패하는 테스트를 쓴다.**

```js
const slides = [1, 2, 3].map((i) => ({ index: i, has_notes: i === 2, script: `대본${i}` }));
it('cannot render until every slide is confirmed, including empty ones', () => {
  let s = initReview(slides);
  s = editScript(s, 2, '');
  s = confirmAndNext(s); s = confirmAndNext(s);
  expect(canRender(s)).toBe(false); expect(confirmedCount(s)).toBe(2);
  s = confirmAndNext(s);
  expect(canRender(s)).toBe(true);
});
it('editing a confirmed slide keeps it confirmed and keeps the edit', () => {
  let s = confirmAndNext(initReview(slides));
  s = editScript(goTo(s, 0), 0, '고친 대본');
  expect(s.confirmed[0]).toBe(true); expect(s.scripts[0]).toBe('고친 대본');
});
it('confirmAndNext jumps to the next unconfirmed slide', () => {
  let s = confirmAndNext(goTo(initReview(slides), 1));
  expect(s.current).toBe(2);
  s = confirmAndNext(s);
  expect(s.current).toBe(0);
});
it('warns before unload only while there is unsaved work', () => {
  let s = initReview(slides);
  expect(shouldWarnBeforeUnload(s)).toBe(true);
  expect(shouldWarnBeforeUnload(markDownloaded(s))).toBe(false);
});
```

- [ ] **Step 2: 실패를 확인한다.**
  - 실행: `npx vitest run tests/studioReview.test.mjs`
  - 기대: FAIL

- [ ] **Step 3: 구현한다.**

- [ ] **Step 4: 통과를 확인한다.**
  - 실행: `npx vitest run tests/studioReview.test.mjs`
  - 기대: PASS

- [ ] **Step 5: 커밋한다.**

```bash
git add src/utils/studioReview.js tests/studioReview.test.mjs
git commit -m "feat(studio): script review state with all-confirmed gate"
```

### Task 4: 관리자 메뉴 연결

**Files:**
- Modify: `src/constants/teamAccess.js`. `LEADER_ONLY_MODULES`에 `'studio'`를 넣는다.
- Modify: `src/utils/appRoute.js`. `APP_MODULES`에 `'studio'`를 넣는다.
- Modify: `src/constants/navLabels.js`. `NAV_LABEL_IDS`와 `DEFAULT_NAV_LABELS`에 `studio: '아카데미 스튜디오 (베타)'`를 넣는다.
- Modify: `src/utils/navOrder.js`. `leader` 배열 끝에 `'studio'`를 넣는다.
- Modify: `src/components/AppShell.jsx`. 아이콘 맵(약 248행)에 `studio: Clapperboard`를 넣고 import한다.
- Test: `tests/studioAccess.test.mjs`

**Interfaces:**
- Produces: 모듈 키 `studio`. Task 5가 `App.jsx`에서 이 키로 화면을 고른다.

- [ ] **Step 1: 실패하는 테스트를 쓴다.** `tests/automationAccess.test.mjs`의 방식을 따른다.

```js
it('studio is routable and admin-only', () => {
  expect(resolveAppModuleId('studio')).toBe('studio');
  expect(canAccessTeamModule({ isAdmin: true, isMemberScope: false }, 'studio')).toBe(true);
  expect(canAccessTeamModule({ isAdmin: false, isMemberScope: true, scopedMember: 'B' }, 'studio')).toBe(false);
  expect(canAccessTeamModule({ isAdmin: false, isMemberScope: false }, 'studio')).toBe(false);
});
it('sits in the leader nav group with the beta label', () => {
  expect(NAV_GROUP_DEFAULT_ORDER.leader).toContain('studio');
  expect(DEFAULT_NAV_LABELS.studio).toBe('아카데미 스튜디오 (베타)');
});
it('leaves the existing academizer module unchanged', () => {
  expect(TEAM_COMMON_MODULES.has('academizer')).toBe(true);
  expect(DEFAULT_NAV_LABELS.academizer).toBe('PPT 아카데미화');
});
```

- [ ] **Step 2: 실패를 확인한다.**
  - 실행: `npx vitest run tests/studioAccess.test.mjs`
  - 기대: FAIL

- [ ] **Step 3: 위 파일들을 수정한다.**

- [ ] **Step 4: 통과와 회귀를 확인한다.**
  - 실행: `npx vitest run tests/studioAccess.test.mjs tests/appRoute.test.mjs tests/appShellSidebar.test.mjs tests/academizerAccess.test.mjs`
  - 기대: PASS. 메뉴 개수나 목록을 고정해 둔 기존 테스트가 깨지면, 그 목록에 `studio`를 더한다.

- [ ] **Step 5: 커밋한다.**

```bash
git add src/constants/teamAccess.js src/utils/appRoute.js src/constants/navLabels.js src/utils/navOrder.js src/components/AppShell.jsx tests/studioAccess.test.mjs
git commit -m "feat(studio): admin-only Academy Studio (beta) menu"
```

### Task 5: 스튜디오 화면

**Files:**
- Create: `src/pages/StudioPage.jsx`, `src/pages/StudioPage.css`
- Modify: `src/App.jsx`. `AcademizerPage` 옆에 lazy import를 추가하고, `displayModule === 'studio' && !isViewer` 분기를 추가한다.

**Interfaces:**
- Consumes: Task 2의 `createStudioSession`, `createLectureJob`, `pollLectureJob`, `getLectureJob`, `fetchSlideImage`, `startRender`, `downloadLectureVideo`, `studioErrorMessage`. Task 3의 상태 함수 전부

화면 구성 (설계 6.2)
- 상단 단계 표시: `1. 업로드` · `2. 대본 확인 n/N` · `3. 영상`
- **업로드**
  - .pptx만 받는다(`accept=".pptx"`).
  - 올리면 `pollLectureJob(until: scripts_ready)`로 진행률 막대를 보여 준다. 문구는 "슬라이드 그림과 대본을 만드는 중… (k/N)"이다.
- **대본 확인**
  - 왼쪽에 슬라이드 그림(`fetchSlideImage` → `URL.createObjectURL`, 장이 바뀌면 이전 URL을 해제), 오른쪽에 대본 `<textarea>`가 있다.
  - 아래에는 번호 목록(확인한 장은 체크 표시, 노트로 쓴 장은 "노트" 배지)과 `[이전]` `[확인, 다음]` 버튼이 있다.
  - 대본이 빈 장에는 "이 슬라이드는 3초 동안 소리 없이 보여요"라는 안내를 붙인다.
- **영상**
  - `canRender`가 false면 버튼을 비활성화하고 "모든 슬라이드를 확인하면 영상을 만들 수 있어요 (n/N)"를 보여 준다.
  - 누르면 `startRender` → `pollLectureJob(until: done)` → `downloadLectureVideo`로 파일 이름 `<원본 이름>-강의영상.mp4`를 내려받는다. 그다음 `markDownloaded`를 호출한다.
- 오류는 `studioErrorMessage`로 보여 준다. `job_missing`과 `job_failed` 때는 "처음부터 다시" 버튼을 둔다.
- `shouldWarnBeforeUnload(state)`가 true인 동안 `beforeunload` 경고를 건다.
- 스타일은 `AcademizerPage.css`의 색·간격 토큰을 따른다.

- [ ] **Step 1: 화면과 App 분기를 구현한다.**

- [ ] **Step 2: 빌드와 전체 테스트를 확인한다.**
  - 실행: `npm test && npm run build && git diff --check`
  - 기대: 모두 성공
  - 로컬 도구가 없어서 실패하면 환경 제약으로 보고한다(AGENTS.md).

- [ ] **Step 3: 수동으로 확인한다.**
  - 로컬 Vite + 서버에 올린 엔진(또는 로컬 엔진)으로 CMP 덱(9장)을 끝까지 영상으로 만든다.
  - 확인할 것
    - 모든 장을 확인하기 전에는 영상 버튼이 비활성인지
    - 팀원 URL(`?member=B`)에 메뉴가 보이지 않는지
    - 기존 "PPT 아카데미화"가 그대로 동작하는지

- [ ] **Step 4: 커밋한다.**

```bash
git add src/pages/StudioPage.jsx src/pages/StudioPage.css src/App.jsx
git commit -m "feat(studio): upload, review and render screen"
```

### Task 6: 접속 URL 문서

**Files:**
- Modify: `docs/reference-source/TMS-접속URL-북마크.md`. 관리자 항목에 `https://edu-team-tms-ten.vercel.app/admin?module=studio`(아카데미 스튜디오 베타, 관리자 전용)를 추가한다.

- [ ] **Step 1: 문서를 수정한다.** `docs/sot-map.md`의 규칙을 확인한다. `public/docs/*`는 건드리지 않는다.
- [ ] **Step 2: 확인한다.**
  - 실행: `git diff --check && git diff --name-only`
  - 기대: 그 문서 하나만 바뀌었다.
- [ ] **Step 3: 커밋한다.**

```bash
git add "docs/reference-source/TMS-접속URL-북마크.md"
git commit -m "docs(studio): add Academy Studio admin bookmark"
```

---

## 배포 순서 (설계 10절)

1. 엔진 PR을 머지한다.
2. 사용자가 서버에서 다음을 한다.
   - 이미지 갱신, ollama·tts 서비스 추가
   - `gemma4:e4b` 받기
   - `.env`에 `STUDIO_TOKEN_SECRET` 넣기
3. `/health`에서 `service_version` 1.9.0과 `lecture_configured: true`를 확인한다.
4. 사용자가 Vercel에 `STUDIO_TOKEN_SECRET`(엔진과 같은 값)을 넣는다.
5. 이 TMS PR을 머지한다.
6. Vercel 배포를 확인한다.

머지는 사용자가 요청한 뒤에만 한다.
