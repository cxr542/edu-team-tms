# 학습실 강의 퀴즈 Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** 퀴즈가 있는 강의는 「80% 이상 보기」 뒤에 퀴즈를 통과해야 완료된다.

**Architecture:** 문제는 새 테이블 `study_quizzes`(강의 ID가 키)에 두고, 저장·채점·완료 판정은 진도 쓰기와 같은 줄(`studyStore` 의 serial)에서 처리합니다. 강의 목록 응답에는 `hasQuiz` 만 싣고, 정답은 관리자의 퀴즈 조회에만 나갑니다.

**Tech Stack:** React 18, Vite, Vitest(node, `renderToStaticMarkup`), Supabase.

**Spec:** `docs/superpowers/specs/2026-12-24-study-room-quiz-design.md`

## Global Constraints

- 문제 1~5개. `type`은 `choice`(보기 4개, 각 200자 이내) 또는 `ox`(보기 `['O','X']` 고정). 문제 글 500자 이내. 정답 1개.
- 통과: 맞힌 수 ≥ `ceil(0.8 * 문제 수)`. 다시 풀기 무제한. 한 번 통과하면 유지.
- 보기 조건을 채우기 전에는 서버가 문제 조회와 제출을 거부한다.
- 수강생 응답 어디에도 정답(`answer`)이 없다.
- 테이블이 없을 때(`42P01`, `PGRST205`)만 「퀴즈 없음」. 다른 읽기 오류는 실패.
- 완료 기록은 자료를 바꾸기 전에는 풀리지 않는다.
- 새 패키지를 설치하지 않는다. `git add .` 금지. `.impeccable/`은 커밋하지 않는다.
- 작업 브랜치: `origin/main`에서 새로 만든 `feat/study-quiz`.

## Review Focus

1. 퀴즈 저장·삭제와 수강생의 진도 저장이 겹침 → 완료 판정이 옛 퀴즈 유무를 쓰지 않는다(Task 2).
2. 일시적인 `study_quizzes` 읽기 오류 → 퀴즈 없이 완료되지 않는다(Task 2).
3. 답 개수가 모자라거나 범위를 벗어난 제출, 관리자의 제출 → 거부하고 횟수를 늘리지 않는다(Task 2).
4. 퀴즈 탭을 오래 열어 둠 → 읽은 쪽이 늘지 않는다(Task 4).
5. 완료하지 않은 강의가 섞인 평균이 반올림으로 100%가 됨 → 99%로 보인다(Task 1).

---

### Task 1: 규칙 (채점, 진도, 상태)

**Files:**
- Create: `src/utils/studyQuiz.js`, `tests/studyQuiz.test.mjs`
- Modify: `src/utils/studyCompletion.js`, `src/utils/studyStore.js`(`statusOf`), `src/utils/studyCourses.js`, `src/utils/studyDashboard.js`
- Test: `tests/studyQuiz.test.mjs`, `tests/studyCompletion.test.mjs`

**Interfaces — Produces:**
- `QUIZ_MAX = 5`, `neededCorrect(total: number): number`
- `cleanQuestions(input): Question[]` — `Question = { type, text, options: string[], answer: number }`. 어긋나면 한국어 문구의 `Error`.
- `grade(questions, answers): { score, total, needed, passed, wrong: number[] }` — `wrong`은 0부터 세는 문제 위치.
- `publicQuiz(row): { version, questions: {type,text,options}[] }`
- `coverage(progress, pages, hasQuiz = false)`, `statusOf(progress, pages, hasQuiz = false)`, `percentOf(ratios): number`(`studyCompletion.js`로 옮김)
- `meetsRule(progress, pages)`는 지금처럼 보기 조건만 판단한다.

- [ ] **Step 1: 실패하는 테스트를 쓴다**

```js
expect([1, 3, 4, 5].map(neededCorrect)).toEqual([1, 3, 4, 4]);
expect(cleanQuestions([{ type: 'ox', text: ' 맞나 ', answer: 1, options: ['x'] }]))
  .toEqual([{ type: 'ox', text: '맞나', options: ['O', 'X'], answer: 1 }]);
// 거부: 0개, 6개, 빈 문제 글, 501자, choice 보기 3개, 빈 보기, 201자, answer 범위 밖·정수 아님, 모르는 type
expect(grade(q5, [0, 0, 0, 0, 1])).toEqual({ score: 4, total: 5, needed: 4, passed: true, wrong: [4] });
expect(JSON.stringify(publicQuiz(row))).not.toContain('answer');
// 진도
const full = { read: [1, 2, 3] };
expect(coverage(full, 3, true)).toBe(0.99);
expect(coverage({ ...full, quiz: { passed: true } }, 3, true)).toBe(1);
expect(coverage({ done: true }, 3, true)).toBe(1);
expect(statusOf(full, 3, true)).toBe('퀴즈 남음');
expect(statusOf({ read: [1] }, 3, true)).toBe('진행 중 33%');
expect(percentOf([1, 1, 1, 1, 0.99])).toBe(99);
expect(percentOf([1, 1])).toBe(100);
expect(percentOf([])).toBe(0);
```

- [ ] **Step 2: `npx vitest run tests/studyQuiz.test.mjs tests/studyCompletion.test.mjs` → FAIL**
- [ ] **Step 3: 구현한다.** `courseProgress`, `summarize`는 `lecture.hasQuiz`를 `coverage`에 넘기고 `percentOf`를 씁니다.
- [ ] **Step 4: `npm test` → PASS**
- [ ] **Step 5: 커밋** `feat(study-room): 퀴즈 채점과 진도 규칙`

### Task 2: 저장, 채점, 완료 판정

**Files:**
- Create: `supabase/study-quizzes.sql`(`study-courses.sql`과 같은 형식)
- Modify: `supabase/study-room-rollback.sql`, `server/api-utils/studyBackend.js`(`quizzes: 'study_quizzes'`), `src/utils/studyStore.js`, `tests/helpers/fakeStudySupabase.mjs`(`study_quizzes: []`)
- Test: `tests/studyRoomStore.test.mjs`(이 파일의 메모리 backend에도 `quizzes` 추가), backend 테스트는 `tests/studyRoomApi.test.mjs`

**Interfaces — Consumes:** Task 1. **Produces** (모두 `createStudyStore` 의 메서드):
- `saveQuiz(role, lectureId, questions)` 관리자. 행 `{ id: lectureId, version: newId(), questions, review: false, updatedAt }`
- `deleteQuiz(role, lectureId)` 관리자. 삭제 뒤 보기 조건을 채운 미완료 진도를 완료로 바꾼다.
- `getQuiz(role, lectureId)` 관리자는 행 전체 또는 `null`, 수강생은 `publicQuiz` 또는 `null`. 미완료이고 보기 조건 전이면 `Error('슬라이드나 영상을 80% 이상 보면 퀴즈를 풀 수 있습니다.')`
- `submitQuiz(role, lectureId, version, answers)` → `{ stale: true }` 또는 `{ result: grade(...), progress }`. 진도의 `quiz = { passed, score, total, attempts }`

규칙: `markRead`·`markWatched`의 완료 판정은 `meetsRule && (퀴즈 없음 || quiz.passed)`. 쓰기 메서드는 모두 `serial`. 한국어 슬라이드를 바꾸면 진도의 `quiz`를 지우고 퀴즈 행에 `review: true`. `deleteLecture`는 퀴즈 행이 있으면 지운다. 테이블 없음 처리는 backend 의 `quizzes` 읽기에만 둔다.

- [ ] **Step 1: 실패하는 테스트를 쓴다.** 이름과 핵심 단언:
  - `퀴즈가 있으면 다 읽어도 완료가 아니다` — `markRead` 후 `done === false`, `submitQuiz` 통과 후 `done === true`
  - `보기 전에는 문제를 주지 않고 제출도 받지 않는다` — `getQuiz`, `submitQuiz` 모두 reject, 진도에 `quiz` 없음
  - `수강생 응답에는 정답이 없다`
  - `불합격 뒤 다시 풀면 attempts 가 늘고, 통과는 낮은 점수에도 유지된다`
  - `잘못된 답과 관리자의 제출은 횟수를 늘리지 않는다`
  - `퀴즈가 바뀌었으면 채점하지 않는다` — 옛 `version` → `{ stale: true }`
  - `완료한 사람은 퀴즈를 넣어도 완료이고 바로 풀 수 있다`
  - `퀴즈를 지우면 다 본 사람은 완료된다`
  - `한국어 슬라이드를 바꾸면 통과를 지우고 review 를 켠다`, `강의를 지우면 퀴즈도 지운다`
  - `테이블이 없으면 퀴즈 없음, 다른 읽기 오류는 저장 실패` — 오류 `{ code: 'PGRST205' }`이면 `markRead`로 완료, `{ code: 'XX000' }`이면 reject 하고 진도 그대로
- [ ] **Step 2: `npx vitest run tests/studyRoomStore.test.mjs tests/studyRoomApi.test.mjs` → FAIL**
- [ ] **Step 3: 구현한다.** `updateProgress`가 퀴즈 행을 읽어 `change(current, lecture, quiz)`로 넘깁니다.
- [ ] **Step 4: `npm test` → PASS**
- [ ] **Step 5: 커밋** `feat(study-room): 퀴즈 저장, 채점, 완료 판정`

### Task 3: API 와 화면용 요청

**Files:**
- Modify: `server/api-utils/studyRoom.js`, `src/utils/studyApi.js`
- Test: `tests/studyRoomApi.test.mjs`, `tests/studyApi.test.mjs`

**Interfaces — Produces:**
- 서버 action: `quiz`, `saveQuiz`, `deleteQuiz`, `submitQuiz`. `quiz`와 `submitQuiz`는 먼저 `requireLecture`.
- `room`·`dashboard` 의 `lectures[i].hasQuiz: boolean`
- `studyStore.getQuiz(lectureId)`, `saveQuiz(role, lectureId, questions)`, `deleteQuiz(role, lectureId)`, `submitQuiz(role, lectureId, version, answers)`

- [ ] **Step 1: 실패하는 테스트를 쓴다**
  - 내 과정이 아닌 강의의 `quiz`, `submitQuiz` → 403 `lecture-denied`
  - 수강생의 `saveQuiz`, `deleteQuiz` → 403
  - 수강생의 `room`, `dashboard`, `quiz`, `submitQuiz` 응답 문자열에 `"answer"` 없음, `hasQuiz === true`
  - 화면용 객체가 위 네 action 과 인자를 그대로 보낸다
- [ ] **Step 2: `npx vitest run tests/studyRoomApi.test.mjs tests/studyApi.test.mjs` → FAIL**
- [ ] **Step 3: 구현한다.** `saveQuiz`·`deleteQuiz`·`submitQuiz`는 `write`(serial)로, `getQuiz`는 `listPosts`처럼 보냅니다.
- [ ] **Step 4: `npm test` → PASS**
- [ ] **Step 5: 커밋** `feat(study-room): 퀴즈 API`

### Task 4: 화면

**Files:**
- Create: `src/components/studyRoom/QuizPanel.jsx`(수강생), `src/components/studyRoom/QuizEditor.jsx`(관리자), `tests/studyQuizScreens.test.mjs`
- Modify: `LectureDetail.jsx`, `LectureList.jsx`, `MyCourses.jsx`, `Dashboard.jsx`, `src/pages/StudyRoomPage.css`
- Test: `tests/studyQuizScreens.test.mjs`, `tests/studyCompletionScreens.test.mjs`, `tests/a11yGuards.test.mjs`

**Interfaces — Consumes:** Task 1, 3. **Produces:**
- `QuizView({ unlocked, passed, quiz, answers, result, onPick, onSubmit, onRetry })` — 표시만 하는 컴포넌트(named export). default export `QuizPanel({ role, lecture, unlocked, passed, onProgress })`가 불러오기·제출·`stale` 처리를 맡는다.
- `QuizEditor({ role, lecture, onChanged })`

화면 규칙: 탭 「퀴즈」는 수강생에게 `lecture.hasQuiz`일 때, 관리자에게 항상. `reading`은 퀴즈 탭이 아닐 때만. 퀴즈 탭으로 옮길 때 영상 기록을 먼저 보낸다. 제출 결과의 `progress`는 `useStudyTracking`의 `apply`에 넘긴다. 문제마다 `fieldset`/`legend`와 라디오. 상태 표시는 모두 `statusOf(..., l.hasQuiz)`.

문구:
- 잠김: `슬라이드나 영상을 80% 이상 보면 퀴즈를 풀 수 있습니다`
- 결과: `5문제 중 3개 정답. 통과하려면 4개`, 틀린 문제에 `틀렸습니다`, 버튼 `다시 풀기`
- 통과: `통과했습니다`
- 문제가 바뀜: `퀴즈가 바뀌어 새로 불러왔습니다.`
- 보기 조건을 채웠고 미완료일 때 슬라이드·영상 아래: `퀴즈를 통과하면 완료됩니다.`
- 관리자 `review`: `슬라이드가 바뀌었습니다. 문제를 확인해 다시 저장해 주세요.`

- [ ] **Step 1: 실패하는 테스트를 쓴다.** `QuizView`의 잠김(문제 글이 HTML에 없음)·문제(라디오 4개와 O/X 2개)·결과·통과 상태, `LectureDetail`의 「퀴즈」 탭 유무, `LectureList`의 「퀴즈 남음」
- [ ] **Step 2: `npx vitest run tests/studyQuizScreens.test.mjs` → FAIL**
- [ ] **Step 3: 구현한다**(`ui-a11y-floor` 스킬 적용)
- [ ] **Step 4: `npm test && npm run lint && npm run build` → 테스트 전부 통과, lint 오류 0, 빌드 성공**
- [ ] **Step 5: 커밋** `feat(study-room): 퀴즈 화면`

### Task 5: 설명서와 화면 확인

**Files:** Modify: `docs/manual/study-room/README.md`

- [ ] **Step 1: 완료 조건과 관리자 퀴즈 안내를 더하고, 「아직 없는 기능」에서 퀴즈를 지웁니다.**
- [ ] **Step 2: 로컬 시험 서버에서 확인한다.** 문제 저장(4지선다+OX) → 수강생 잠김 → 보기 → 불합격 → 통과 → 완료. 퀴즈 탭을 15초 열어도 읽은 쪽이 그대로인지 확인합니다. 큰 화면에서도 봅니다.
- [ ] **Step 3: `git diff --check` 후 설명서, 설계, 계획을 커밋** `docs(study-room): 퀴즈 설계·계획·설명서`

push, PR, 머지와 운영 SQL 실행은 사용자에게 확인받은 뒤에 합니다.
