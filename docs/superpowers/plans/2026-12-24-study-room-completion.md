# 학습실 강의 완료 자동 판정 Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** 슬라이드 또는 영상의 80% 이상을 본 것이 확인되면 강의가 자동으로 완료됩니다.

**Architecture:** 판정 규칙은 순수 함수 한 파일에 두고 서버(저장)와 화면(진도 표시)이 같이 씁니다. 브라우저는 읽은 쪽과 재생 구간을 보내고, `studyStore`가 합쳐서 완료를 판정해 진도 기록을 돌려줍니다. DB 구조는 바꾸지 않습니다.

**Tech Stack:** React 18, Vite, Vitest(node 환경, `renderToStaticMarkup`), Vercel 함수 + Supabase(JSON 행)

**Spec:** `docs/superpowers/specs/2026-12-24-study-room-completion-design.md`

## Global Constraints

- 기준: 80%, 쪽당 10초. `src/utils/studyCompletion.js`의 상수로만 둡니다.
- 슬라이드 필요 쪽수는 `ceil(pages * 0.8)`. 영상은 언어별 비율 중 가장 큰 값. 둘 중 하나만 채우면 완료.
- 완료는 유지합니다. `setDone` 동작과 「완료로 표시」·「완료 해제」 버튼은 없앱니다.
- 진도 저장마다 `onChanged`(화면 전체 다시 불러오기)를 부르지 않습니다. 완료로 바뀔 때와 강의 화면을 나갈 때만 부릅니다.
- 관리자는 진도를 남기지 않습니다. 수강생은 내 과정의 강의만 기록합니다(`requireLecture`).
- DB 구조·SQL 변경 없음, 새 패키지 없음.
- 작업 폴더는 `.claude/worktrees/study-room`. 시작할 때 `git fetch` 후 `origin/main`에서 `feat/study-completion-rules` 브랜치를 만듭니다. `.impeccable/`은 커밋하지 않습니다. `git add`는 파일을 지정합니다.

## Review Focus

- 강의를 열어 둔 사이 관리자가 PDF·영상을 바꾼 경우: 옛 화면이 보낸 기록은 새 자료의 학습으로 인정하지 않습니다(Task 2).
- 저장 요청이 실패한 경우(마지막 쪽 포함): 다음 전송과 화면을 나갈 때 그동안의 기록을 다시 보냅니다(Task 3).
- 영상 길이를 아직 모르는 경우(`NaN`, `Infinity`, 0): 구간을 보내지 않고 서버도 거부합니다(Task 2·3).
- 같은 강의를 두 탭에서 본 경우: 기록은 합쳐지고 완료는 되돌아가지 않습니다(Task 2).
- 영상을 건너뛰어 끝으로 간 경우: 건너뛴 구간은 세지 않습니다(Task 3).

---

### Task 1: 판정 규칙과 진도 계산

**Files:**
- Create: `src/utils/studyCompletion.js`
- Modify: `src/utils/studyStore.js`(`statusOf`), `src/utils/studyCourses.js`(`courseProgress`), `src/utils/studyDashboard.js`(`ratio`)
- Test: `tests/studyCompletion.test.mjs`(새 파일), `tests/studyRoomStore.test.mjs`, `tests/studyDashboardCourses.test.mjs`, `tests/studyDashboard.test.mjs`, `tests/studyCourses.test.mjs`

**Interfaces:**
- Produces:
  - `COMPLETE_RATIO = 0.8`, `READ_SECONDS = 10`
  - `neededPages(pages: number): number`
  - `mergeRanges(ranges: [number, number][]): [number, number][]` — 정렬해 합치고, 간격 0.5초 이하는 이어 붙임
  - `watchedRatio(progress): number` — 0~1, 언어별 `watched[lang] = { duration, ranges }` 중 최댓값
  - `coverage(progress, pages): number` — `done`이면 1, 아니면 `max(read.length / pages, watchedRatio)`, 상한 1
  - `meetsRule(progress, pages): boolean`
  - `progress`가 없거나 `read`·`watched`가 없는 옛 기록도 받습니다.

- [ ] **Step 1: Write the failing test** — `tests/studyCompletion.test.mjs`

```js
expect(neededPages(3)).toBe(3);
expect(neededPages(10)).toBe(8);
expect(mergeRanges([[10, 20], [0, 5], [5.3, 8], [15, 25]])).toEqual([[0, 8], [10, 25]]);
const watched = { ko: { duration: 100, ranges: [[0, 30]] }, en: { duration: 50, ranges: [[0, 20], [10, 25]] } };
expect(watchedRatio({ watched })).toBe(0.5);
expect(coverage({ seen: [1, 2, 3] }, 3)).toBe(0);
expect(coverage({ read: [1], watched }, 4)).toBe(0.5);
expect(coverage({ done: true }, 4)).toBe(1);
expect(meetsRule({ read: [1, 2] }, 3)).toBe(false);
expect(meetsRule({ read: [1, 2, 3] }, 3)).toBe(true);
expect(meetsRule({ watched: { ko: { duration: 100, ranges: [[0, 80]] } } }, 3)).toBe(true);
expect(meetsRule({ watched: { ko: { duration: 100, ranges: [[0, 79.9]] } } }, 3)).toBe(false);
```

`statusOf`의 기존 테스트는 다음으로 바꿉니다.

```js
expect(statusOf(undefined, 12)).toBe('시작 전');
expect(statusOf({ seen: [1], done: false }, 12)).toBe('진행 중 0%');
expect(statusOf({ seen: [1], read: [1, 2, 3] }, 12)).toBe('진행 중 25%');
expect(statusOf({ seen: [1], done: true }, 12)).toBe('완료');
```

- [ ] **Step 2:** Run `npx vitest run tests/studyCompletion.test.mjs tests/studyRoomStore.test.mjs` — Expected: FAIL(모듈 없음, `statusOf` 값 다름)
- [ ] **Step 3:** 함수를 구현하고, `statusOf`는 `진행 중 ${Math.floor(coverage * 100)}%`, `courseProgress`와 대시보드의 `ratio`는 `coverage`를 쓰게 합니다. `studyCourses.js`의 「완료로 표시」 주석을 고칩니다.
- [ ] **Step 4:** Run `npx vitest run tests/study` — 진도를 `seen`으로 세던 기존 테스트의 자료에는 같은 쪽을 `read`로 넣어 고칩니다. Expected: PASS
- [ ] **Step 5:** Commit `feat(study-room): 완료 판정 규칙과 읽음·시청 기준 진도`

### Task 2: 기록 저장, 완료 판정, 자료 교체

**Files:**
- Modify: `src/utils/studyStore.js`, `server/api-utils/studyRoom.js`, `src/utils/studyApi.js`
- Test: `tests/studyRoomStore.test.mjs`, `tests/studyRoomApi.test.mjs`, `tests/studyApi.test.mjs`

**Interfaces:**
- Consumes: Task 1의 `mergeRanges`, `meetsRule`
- Produces:
  - `markSeen(role, lectureId, page)` → 진도 기록 (동작 그대로, 반환값 추가)
  - `markRead(role, lectureId, slidesId, pages: number[])` → 진도 기록
  - `markWatched(role, lectureId, lang, videoId, duration, ranges)` → 진도 기록
  - 서버 동작과 `studyApi` 메서드 이름·인자는 위와 같습니다(`role` 제외). `setDone`은 세 곳에서 삭제합니다. 관리자에게는 `null`.
  - `lang`은 `'ko'` 또는 `STUDY_LANGS`의 코드

규칙:
- `slidesId`가 강의의 `slidesId`(한국어)와 다르면 아무것도 바꾸지 않습니다. 번역본을 보고 있어도 이 값을 보냅니다.
- `videoId`가 그 언어의 현재 영상 ID와 다르면 아무것도 바꾸지 않습니다.
- `pages`는 1~`lecture.pages`의 정수만 합칩니다. `duration`은 0보다 크고 86400 이하인 유한수여야 합니다. `ranges`는 500개까지, `[0, duration]`으로 자르고 시작이 끝 이상이면 버립니다.
- 합친 뒤 `done = 기존 done || meetsRule(next, pages)`.
- 슬라이드(한국어) 교체: `done: false`, `read: []`, `watched: {}`, `seen`은 새 쪽수 이하만.
- 영상만 교체·삭제: 그 언어의 `watched`만 삭제. 언어 자료를 삭제하면 그 언어의 `watched`도 삭제. 번역본 슬라이드만 교체: 진도 그대로.

- [ ] **Step 1: Write the failing tests** — `tests/studyRoomStore.test.mjs` (3쪽 강의, 영상 있음; `setDone`을 쓰던 테스트는 `markRead`로 완료를 만듭니다)

```js
it('completes when enough pages are read and stays completed', async () => {
  expect((await store.markRead(member, id, slidesId, [1, 2])).done).toBe(false);
  expect((await store.markRead(member, id, slidesId, [3, 0, 4])).read).toEqual([1, 2, 3]);
  expect((await store.getProgress(id, member.userCode)).done).toBe(true);
  expect((await store.markRead(member, id, slidesId, [1])).done).toBe(true);
});
it('completes by watched ranges merged over several calls', async () => {
  await store.markWatched(member, id, 'ko', videoId, 100, [[0, 50]]);
  const row = await store.markWatched(member, id, 'ko', videoId, 100, [[40, 80]]);
  expect(row.watched.ko.ranges).toEqual([[0, 80]]);
  expect(row.done).toBe(true);
});
it('ignores records made against replaced files or an unknown length', async () => {
  await store.markRead(member, id, 'old-slides', [1, 2, 3]);
  await store.markWatched(member, id, 'ko', 'old-video', 100, [[0, 100]]);
  for (const bad of [0, NaN, Infinity]) await store.markWatched(member, id, 'ko', videoId, bad, [[0, 100]]);
  expect((await store.getProgress(id, member.userCode))?.done ?? false).toBe(false);
});
it('clears study records when the slides are replaced, only watched when the video is', async () => {
  // 완료한 기록(read [1,2,3], watched.ko)을 만든 뒤
  // 영상만 교체 → done true, watched {} , read [1,2,3]
  // 슬라이드 교체 → done false, read [], watched {}
});
```

마지막 테스트의 주석 세 줄은 `saveLecture`로 교체하고 `getProgress` 결과의 `done`, `read`, `watched`를 주석의 값과 `toEqual`로 비교합니다.

`tests/studyRoomApi.test.mjs`: `setDone`이 `ok: false`(400)이고, 배정되지 않은 강의의 `markRead`·`markWatched`가 403이며, 관리자의 `markRead`는 진도를 남기지 않는지 확인합니다. 403 목록의 `setDone` 항목은 위 두 동작으로 바꿉니다.

- [ ] **Step 2:** Run `npx vitest run tests/studyRoomStore.test.mjs tests/studyRoomApi.test.mjs` — Expected: FAIL `markRead is not a function`
- [ ] **Step 3:** 구현합니다. `updateProgress`가 저장한 행(바뀌지 않으면 현재 행)을 돌려주게 합니다. `studyApi`의 세 메서드는 지금의 `write()`(순차 전송)를 씁니다.
- [ ] **Step 4:** Run `npx vitest run tests/study` — Expected: PASS
- [ ] **Step 5:** Commit `feat(study-room): 읽음·시청 기록을 저장하고 서버가 완료를 판정`

### Task 3: 화면에서 재고 보여 주기

**Files:**
- Create: `src/utils/studyTracking.js`
- Modify: `src/components/studyRoom/LectureDetail.jsx`, `src/components/studyRoom/LectureForm.jsx`, `.study-hint`가 정의된 CSS 파일(완료 표시가 필요할 때만)
- Test: `tests/studyTracking.test.mjs`, `tests/studyCompletionScreens.test.mjs`(새 파일)

**Interfaces:**
- Consumes: Task 1의 상수·함수, Task 2의 `studyStore` 메서드
- Produces:
  - `createDwellTimer(seconds = READ_SECONDS)` → `{ tick(page): void, pages(): number[] }` — `tick`은 보이는 1초마다 한 번. 처음 채운 순간만 `true`를 돌려줍니다(`tick(page): boolean`).
  - `createWatchTracker()` → `{ time(t, rate), jump(), ranges() }` — 직전 위치에서 `0 < t - last <= 2 * rate`일 때만 구간을 더합니다. `jump()`는 직전 위치를 버립니다.

화면 동작:
- 1초 간격 타이머는 수강생이고 슬라이드 탭이며 파일을 읽었을 때만 돌고, `document.visibilityState === 'visible'`일 때만 `tick`합니다. 페이지를 넘겨도 쪽별 누적은 남습니다.
- 새로 읽은 쪽이 생기면 지금까지 읽은 쪽 전체를 보냅니다.
- `<video>`: `onTimeUpdate`(`seeking`이면 `jump`), `onSeeking`→`jump`, `onPause`·`onEnded`→전송. 재생 중에는 15초마다 전송합니다. 추적기는 언어별로 따로 둡니다. `duration`이 유한한 양수가 아니면 보내지 않습니다.
- 화면을 나갈 때 읽은 쪽과 구간을 한 번 더 보낸 뒤 `onChanged`를 부릅니다. 누적 전체를 보내므로 앞서 실패한 전송이 여기서 회복됩니다.
- 진도는 서버가 돌려준 행을 화면 상태로 씁니다. `done`이 `false`→`true`가 되면 `onChanged`를 부르고 알림을 띄웁니다.

문구(그대로 씁니다):
- 버튼 자리: `완료` / `학습 중` (관리자는 지금처럼 「수정」·「삭제」)
- 슬라이드 아래: `읽음 {n} / {pages}쪽 (완료하려면 {need}쪽)`, 현재 쪽은 `이 쪽은 읽었습니다.` / `10초 머물면 읽음으로 기록합니다.`
- 영상 아래: `시청 {floor %}% (완료하려면 80%)`
- 알림(`role="status"`): `강의를 완료했습니다.`
- PDF 칸 설명: `「슬라이드」 탭에서 한 장씩 넘겨 봅니다. 10초 이상 머문 쪽이 80% 이상이면 강의가 완료됩니다. PowerPoint에서 PDF로 내보내 올려 주세요. 바꾸면 완료가 해제되고 처음부터 다시 학습합니다.`
- 영상 칸 설명: `「영상」 탭이 생기고 그 화면에서 재생합니다. 영상의 80% 이상을 재생해도 강의가 완료됩니다.`

- [ ] **Step 1: Write the failing tests**

```js
const dwell = createDwellTimer(10);
for (let i = 0; i < 9; i += 1) expect(dwell.tick(1)).toBe(false);
dwell.tick(2);
expect(dwell.tick(1)).toBe(true);
expect(dwell.tick(1)).toBe(false);
expect(dwell.pages()).toEqual([1]);

const watch = createWatchTracker();
[0, 1, 2, 3].forEach((t) => watch.time(t, 1));
watch.jump();
[90, 91].forEach((t) => watch.time(t, 1));
watch.time(98, 1); // jump 없이 멀리 가도 세지 않는다
expect(watch.ranges()).toEqual([[0, 3], [90, 91]]);
```

화면 테스트: 수강생의 `LectureDetail`(3쪽, `progress={ read: [1], seen: [1] }`)을 그리면 `읽음 1 / 3쪽 (완료하려면 3쪽)`, `이 쪽은 읽었습니다.`, `학습 중`이 있고 `완료로 표시`가 없습니다. `progress.done`이면 `완료`가 보입니다. 관리자에게는 `읽음`이 없습니다.

- [ ] **Step 2:** Run `npx vitest run tests/studyTracking.test.mjs tests/studyCompletionScreens.test.mjs` — Expected: FAIL
- [ ] **Step 3:** 구현합니다. 글자색·포커스는 기존 `study-` 클래스를 씁니다.
- [ ] **Step 4:** Run `npm test && npm run lint && npm run build` — Expected: 테스트 전부 PASS, lint 오류 0, build 성공
- [ ] **Step 5:** Commit `feat(study-room): 머문 시간·시청 구간 측정과 완료 현황 표시`

### Task 4: 브라우저 확인과 사용 설명서

**Files:**
- Modify: `docs/manual/study-room/README.md`, `docs/manual/study-room/img/`(01~16 중 바뀐 화면)

- [ ] **Step 1:** 로컬 시험 서버(이전 캡처에 쓴 스크래치패드의 `loop/serve-full.mjs`; 없으면 같은 방식으로 새로 만듭니다)를 띄우고 3쪽 강의를 배정합니다. 영상이 있는 강의 하나도 올립니다.
- [ ] **Step 2:** 수강생으로 확인합니다. Expected:
  - 4초 만에 3쪽을 넘기면 `읽음 0 / 3쪽`, 「학습 중」
  - 쪽마다 10초 이상 머물면 「강의를 완료했습니다.」와 「완료」, 과정도 「완료」
  - 영상을 끝으로 건너뛰면 완료되지 않고, 80% 이상 재생하면 완료
  - 재생 중 15초 전송에 영상이 끊기지 않음
  - 다른 탭을 10초 넘게 본 동안은 읽음이 늘지 않음
- [ ] **Step 3:** 설명서의 1-2(강의 올리기), 4(학습), 6(완료), 「아직 없는 기능」을 새 동작에 맞게 고치고 화면을 다시 찍습니다. 시험 서버는 띄운 작업 ID로 끕니다.
- [ ] **Step 4:** Commit `docs(study-room): 사용 설명서에 완료 자동 판정 반영`
