# TMS 학습실 Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** TMS에 "학습실" 메뉴를 추가해 강의(PDF·영상), 진도, 질문·메모, 실험실을 내 컴퓨터에서 쓸 수 있게 합니다.

**Architecture:** 기존 모듈 방식(`?module=study-room`)에 페이지 하나를 더합니다. 데이터는 저장 백엔드를 주입받는 `studyStore`를 거치며, 첫 버전의 백엔드는 IndexedDB입니다. 서버·Supabase·Blob은 건드리지 않습니다.

**Tech Stack:** React 18, Vite, Vitest(node 환경), IndexedDB, `pdfjs-dist`(신규)

**Spec:** `docs/superpowers/specs/2026-12-23-study-room-design.md`

## Global Constraints

- `AGENTS.md`를 따릅니다. `git add .` 금지, push·배포 금지. main에 병합되면 운영에 자동 배포되므로 병합하지 않습니다.
- `npm ci`, `npm install`은 사용자 승인 뒤에만 실행합니다.
- 작업 위치: `.claude/worktrees/study-room`, 브랜치 `feat/study-room`, 기준 `origin/main`. 현재 폴더의 브랜치와 수정 중인 파일은 건드리지 않습니다.
- Supabase, Blob, `api/`, `server/`, 장부·일지 데이터를 읽거나 쓰는 코드를 추가하지 않습니다.
- 모듈 id `study-room`, 메뉴 이름 `학습실`, IndexedDB 이름 `tms-study-room-v1`.
- 화면은 `DESIGN.md`와 기존 `theme-tms` 스타일을 따릅니다. 이모지 없음, 격식체. 시안의 글꼴·로고는 가져오지 않습니다.
- 키보드 포커스가 보여야 하고 글자 대비는 4.5:1 이상입니다. 대화상자는 `<dialog>`와 `showModal()`을 씁니다.
- 각 작업 끝에 `npm test`가 통과해야 합니다.

## Review Focus

1. `/`(공개 주소)나 `mode=view`에서 `?module=study-room` 직접 입력: 강의 내용이 보이지 않아야 합니다. (Task 1)
2. 브라우저가 저장을 거부(용량 초과, 사생활 보호 모드): 올리기가 오류 문장을 보이고 반쪽 강의가 남지 않아야 합니다. (Task 2)
3. 확장자만 `.pdf`이거나 암호가 걸린 PDF: 올리기를 거절합니다. (Task 3)
4. PDF를 더 짧은 것으로 교체: 진도가 `12/8`처럼 보이지 않아야 합니다. (Task 2)
5. 빠르게 쪽을 넘김: 이전 쪽 그림이 나중에 덮어쓰지 않아야 합니다. (Task 4)

## File Structure

```
src/utils/studyRoomAccess.js    역할 판단
src/utils/studyStore.js         강의·진도·글·실험 규칙 (백엔드 주입)
src/utils/studyIdb.js           IndexedDB 백엔드
src/hooks/useStudyRoom.js       화면용 상태
src/pages/StudyRoomPage.jsx|css 탭과 화면 전환
src/components/studyRoom/       LectureList, LectureForm, LectureDetail, SlideViewer, PostList, LabPanel
tests/studyRoom{Access,Store}.test.mjs
```

---

### Task 1: 메뉴와 권한

**Files:** Create `src/utils/studyRoomAccess.js`, `src/pages/StudyRoomPage.jsx`, `src/pages/StudyRoomPage.css`, `tests/studyRoomAccess.test.mjs`; Modify `src/constants/teamAccess.js`(`TEAM_COMMON_MODULES`), `src/utils/appRoute.js`(`APP_MODULES`), `src/constants/navLabels.js`, `src/utils/navOrder.js`(`common`, `academizer` 뒤), `src/components/AppShell.jsx`(`NAV_ITEM_ICONS`에 `BookOpenCheck`, 팀 공통 그룹에 `navBtn`), `src/App.jsx`(lazy import, `displayModule === 'study-room' && !isViewer`)

**Interfaces — Produces:**
- `resolveStudyRoomRole(route: {scope: string, memberCode: string|null}): {isAdmin: boolean, userCode: string} | null` — `admin` → `{true,'A'}`, `user` → `{false, memberCode}`, 그 밖 `null`
- `StudyRoomPage({ role })`

- [ ] **Step 0:** 승인을 받고 `git worktree add .claude/worktrees/study-room -b feat/study-room origin/main`, 그 안에서 `npm ci`, `npm test`로 기준 상태 확인. 설계·계획·시안 3개 파일을 worktree로 복사.
- [ ] **Step 1:** 테스트: 세 scope의 반환값, `resolveAppModuleId('study-room') === 'study-room'`, 구성원 접근 `canAccessTeamModule({isAdmin:false,isMemberScope:true,scopedMember:'B'},'study-room') === true`, `NAV_GROUP_DEFAULT_ORDER.common`에 포함, 라벨 `학습실`
- [ ] **Step 2:** `npx vitest run tests/studyRoomAccess.test.mjs` → FAIL
- [ ] **Step 3:** 구현. `role`이 `null`이면 "관리자 또는 구성원 주소로 접속해 주세요."만 보입니다.
- [ ] **Step 4:** `npm test` → PASS, `npm run dev`로 `/admin`, `/wschoi`, `/?mode=view&module=study-room` 확인
- [ ] **Step 5:** `git commit -m "feat(study-room): add menu and role gate"` (바꾼 파일만 add)

### Task 2: 저장소 규칙

**Files:** Create `src/utils/studyStore.js`, `src/utils/studyIdb.js`, `src/hooks/useStudyRoom.js`, `tests/studyRoomStore.test.mjs`

**Interfaces — Produces:**
- Backend: `get(store,key)`, `getAll(store)`, `batch(ops: {type:'put'|'delete', store, key, value?}[])` — `batch`는 모두 성공하거나 모두 실패. store는 `lectures|files|progress|posts|lab`
- `createStudyStore(backend, {now, newId})` → `saveLecture(role, {id?, title, description, pages, slides?: Blob, video?: Blob|null, pptx?: File|null, syntheticVoice: boolean})`, `deleteLecture(role,id)`, `listLectures()`, `getFile(fileId)`, `markSeen(role,lectureId,page)`, `setDone(role,lectureId,done)`, `getProgress(lectureId,userCode)`, `addPost(role,lectureId,body,parentId?)`, `editPost(role,id,body)`, `deletePost(role,id)`, `listPosts(lectureId)`, `addLab(role,{title,description,html?,url?})`, `deleteLab(role,id)`, `listLab()`
- `statusOf(progress|undefined, pages): string` — `완료` | `3 / 12` | `시작 전`
- `createIdbBackend(): Backend`

- [ ] **Step 1:** 메모리 백엔드로 테스트:
  `member cannot save or delete lecture or lab` (throws `권한이 없습니다.`),
  `member edits only own post; admin can delete any`,
  `reply to reply is refused`, `blank body is refused`,
  `progress is separate per userCode`, `markSeen ignores page outside 1..pages`,
  `replacing slides resets done and drops pages beyond new count`,
  `delete lecture removes files, progress, posts`,
  `failed batch leaves no lecture`,
  `lab needs exactly one of html or url; javascript: url refused`
- [ ] **Step 2:** FAIL 확인
- [ ] **Step 3:** 구현. 한 번의 저장·삭제는 `batch` 하나로 처리합니다(IndexedDB는 트랜잭션 하나).
- [ ] **Step 4:** PASS
- [ ] **Step 5:** `git commit -m "feat(study-room): add local store"`

### Task 3: 강의 목록과 올리기

**Files:** Create `src/components/studyRoom/{LectureList,LectureForm}.jsx`; Modify `src/pages/StudyRoomPage.jsx|css`, `package.json`, `package-lock.json`

**Interfaces — Consumes:** Task 2 전체. **Produces:** `readPdfPageCount(file: Blob): Promise<number>` (`src/utils/studyPdf.js`), 실패 시 `PDF를 열 수 없습니다.`

- [ ] **Step 1:** 승인을 받고 `npm install pdfjs-dist`. worker는 Vite `?url` import로 앱에 포함합니다.
- [ ] **Step 2:** 구현. 목록은 현황표(강의, 분량, `TEAM_KPI_MEMBERS` 3명의 `statusOf`)이고 위에 이어보기를 둡니다. 관리자에게만 올리기·수정·삭제를 보입니다. 삭제는 `<dialog>`로 확인합니다. 저장 실패 문장을 화면에 보입니다.
- [ ] **Step 3:** 브라우저 확인: PDF 올리기 → 쪽수 표시, 텍스트 파일을 `.pdf`로 바꿔 올리기 → 거절, `/wschoi`에서 올리기 버튼 없음
- [ ] **Step 4:** `npm test`, `npm run build` → 성공
- [ ] **Step 5:** `git commit -m "feat(study-room): add lecture list and upload"`

### Task 4: 강의 화면

**Files:** Create `src/components/studyRoom/{LectureDetail,SlideViewer,PostList}.jsx`; Modify `src/pages/StudyRoomPage.jsx|css`

**Interfaces — Produces:** `SlideViewer({ file: Blob, page: number, onPage(n) })`

- [ ] **Step 1:** 구현. `[슬라이드]`/`[영상]` 탭, 이전·다음과 좌우 화살표 키(입력칸에서는 무시), 쪽이 바뀌면 이전 렌더를 취소하고 `markSeen`. 영상과 원본은 object URL을 쓰고 해제합니다. 완료 표시·해제. 질문·메모는 일반 텍스트로 표시합니다.
- [ ] **Step 2:** 브라우저 확인: 화살표 연타 후 쪽 번호와 그림 일치, 영상 중간 이동, 새로고침 뒤 진도·글 유지, Tab으로 포커스 표시 확인
- [ ] **Step 3:** `npm test`, `npm run build` → 성공
- [ ] **Step 4:** `git commit -m "feat(study-room): add lecture view and posts"`

### Task 5: 실험실과 마무리

**Files:** Create `src/components/studyRoom/LabPanel.jsx`; Modify `src/pages/StudyRoomPage.jsx|css`, `docs/sot-map.md`(설계 문서 한 줄)

- [ ] **Step 1:** 구현. HTML은 `<iframe sandbox="allow-scripts" srcDoc={html}>`로만 엽니다(`allow-same-origin` 금지). 링크는 새 탭, `rel="noopener noreferrer"`.
- [ ] **Step 2:** 브라우저 확인: 스크립트가 있는 HTML이 동작하고 `parent.localStorage` 접근은 실패
- [ ] **Step 3:** `npm test`, `npm run build`, `npm run lint`, `git diff --check` → 기준 상태보다 나빠지지 않음
- [ ] **Step 4:** `git commit -m "feat(study-room): add lab"`. push하지 않고 결과를 보고합니다.
