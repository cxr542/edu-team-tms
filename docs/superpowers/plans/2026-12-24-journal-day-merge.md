# Journal Day Merge Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** 오래된 브라우저나 새 기기의 저장이 고치지 않은 일지 항목을 덮지 않게 한다.

**Architecture:** 브라우저가 항목별 기준 해시를 보관해 보내고, 서버가 기준·보낸 것·서버 것을 3자 병합한다. 병합 규칙은 순수 모듈 하나에 두고 서버와 클라이언트가 함께 쓴다.

**Tech Stack:** React 18, Vercel serverless(`api/`), Supabase, Vitest.

**Spec:** `docs/superpowers/specs/2026-12-24-journal-day-merge-design.md`

## Global Constraints

- DB 스키마 변경 없음. `updated_at` 낙관적 잠금 유지.
- 구역 이름: `days`, `weekSummaries`, `nextWeekPlans`, `kpiWeekMemos`, `prefs`(키는 `prefs`).
- 요청 `mergeVersion: 1`, `base: { 구역: { 키: 해시 } }`. 응답 `conflicts: [{ section, key, server }]`.
- `mergeVersion` 없는 요청은 서버 행이 있으면 409, 문구 "일지 화면이 업데이트되었습니다. 새로고침한 뒤 다시 저장해 주세요."
- 의존성 추가 없음(`npm install` 금지). 운영 데이터·Blob 쓰기 금지. `git add <file>`만 사용.
- 학습실 파일, `public/docs/*`, `audit-report-2026-12-24.md`는 건드리거나 커밋하지 않음.
- 기준 실패 1건(`studyRoomPdfAssets`, `pdfjs-dist` 미설치)은 이 작업과 무관.

## Review Focus

- 요청 중 다시 고친 항목: 응답이 덮지 않고, 다음 저장이 자기 충돌을 내지 않는다(Task 3).
- 기존 브라우저(기준 없음) 첫 저장: 서버에만 있는 날짜가 유지된다(Task 1, 2).
- 새로고침 뒤에도 기준이 남는다(Task 3).
- 공휴일 보정·MM 재계산만 다른 날짜는 충돌이 아니다(Task 1).
- 미정 충돌이 있는 채 다시 저장해도 서버 값이 바뀌지 않는다(Task 1, 3).

---

### Task 1: 병합 모듈

**Files:**
- Create: `src/utils/journalDayMerge.js`
- Test: `tests/journalDayMerge.test.mjs`

**Interfaces:**
- Consumes: `isDayEmpty`(`journalCloudSnapshot.js`), `recalcDayMmFromHours`(`journalMm.js`).
- Produces:
  - `entryHash(section, value) -> string | null` (빈 항목은 `null`. 객체 키 순서 무관, `days`는 복사본에 MM 재계산 후 해시)
  - `buildBaseHashes(slice) -> { days, weekSummaries, nextWeekPlans, kpiWeekMemos, prefs }`
  - `mergeJournalSlices({ base = null, mine, server }) -> { slice, conflicts, nextBase }`
  - `ENTRY_SECTIONS: string[]`
  - `slice`는 병합 결과(서버에 쓸 값), `nextBase`는 받아들인 항목은 새 값의 해시, 충돌 항목은 이전 base 그대로.

- [ ] **Step 1: 실패하는 테스트를 쓴다.** `day(title)`은 업무 1건짜리 날짜.

```js
const base = buildBaseHashes(slice({ d1: day('a'), d2: day('b') }));
// 'keeps server change on untouched day'
r = mergeJournalSlices({ base, mine: slice({ d1: day('a2'), d2: day('b') }), server: slice({ d1: day('a'), d2: day('B') }) });
expect(r.slice.days).toEqual({ d1: day('a2'), d2: day('B') });
expect(r.conflicts).toEqual([]);
// 'applies my deletion when server untouched'  mine에 d1 없음 → slice.days에 d1 없음
// 'keeps server deletion when mine untouched'  server에 d1 없음 → d1 없음
// 'reports conflict and keeps server value'
r = mergeJournalSlices({ base, mine: slice({ d1: day('x'), d2: day('b') }), server: slice({ d1: day('y'), d2: day('b') }) });
expect(r.conflicts).toEqual([{ section: 'days', key: 'd1', server: day('y') }]);
expect(r.slice.days.d1).toEqual(day('y'));
expect(r.nextBase.days.d1).toBe(base.days.d1);
// 'without base: union, never deletes, differing values conflict'
// 'null prefs never replaces server prefs'
// 'recalculated MM alone is not a change'  같은 tasks, mm만 0 → entryHash 동일
```

- [ ] **Step 2:** `npx vitest run tests/journalDayMerge.test.mjs` → 모듈 없음으로 FAIL.
- [ ] **Step 3:** 설계의 병합 표대로 구현한다. 해시는 키를 정렬한 JSON 문자열의 53비트 비암호 해시(cyrb53).
- [ ] **Step 4:** 같은 명령 → PASS.
- [ ] **Step 5:** 두 파일만 커밋. `feat: 일지 항목별 3자 병합 모듈`

### Task 2: 서버 저장

**Files:**
- Modify: `api/journal-snapshots.js` (`writeSnapshotAtomically`, POST 처리)
- Test: `tests/journalSnapshotsApi.test.mjs`

**Interfaces:**
- Consumes: `mergeJournalSlices`.
- Produces: 200 `{ ok, status: 'ok', data: 병합 행, conflicts }`; 옛 요청 409 `status: 'client-outdated'`; 잠금 2회 실패 409 `status: 'conflict'`.

- [ ] **Step 1:** 실패하는 테스트: `'merges a stale client edit without overwriting other days'`(오래된 `updatedAt`, base 있음 → 200, update에 넘긴 payload에 서버의 d2 유지), `'rejects a client without mergeVersion when a row exists'`(409, update 호출 없음), `'retries the merge once when the optimistic lock misses'`, `'returns conflicts and keeps the server value'`. 기존 `'rejects a stale snapshot write...'`는 옛 요청 409 테스트로 바꾸고, 다른 update 테스트에는 `mergeVersion: 1`을 더한다.
- [ ] **Step 2:** `npx vitest run tests/journalSnapshotsApi.test.mjs` → 새 테스트 FAIL.
- [ ] **Step 3:** 구현. `mergeVersion === 1`이면 시각 비교를 건너뛰고 병합. `kpiApproval`은 기존 `mergeSnapshotPayloadForWrite` 유지. 빈 payload 거절 유지. 삽입 경합도 병합 재시도로 처리.
- [ ] **Step 4:** PASS 확인 후 커밋. `fix: 일지 저장을 서버에서 항목별로 병합`

### Task 3: 클라이언트 저장과 기준 보관

**Files:**
- Create: `src/utils/journalMergeState.js`
- Modify: `src/utils/supabaseJournalSnapshot.js`, `src/hooks/useWeeklyJournal.js`, `src/context/JournalProvider.jsx`, `src/pages/WeeklyJournalPage.jsx`(수동 저장)
- Test: `tests/journalMergeState.test.mjs`, `tests/supabaseJournalSnapshot.test.mjs`(없으면 생성)

**Interfaces:**
- Consumes: Task 1, Task 2 응답.
- Produces:
  - `store.meta.syncBase[memberCode]`, `store.meta.syncConflicts[memberCode]`
  - `applySaveResult(store, memberCode, sentSlice, result) -> store`
  - `applyServerPull(store, memberCode, serverSlice) -> store`
  - `dropBaseForChanged(store, memberCode, previousSlice) -> store`
  - `resolveConflict(store, memberCode, conflict, choice: 'mine'|'server') -> store`
  - `saveJournalSnapshotToSupabase({ memberCode, payload, updatedAt, base })` (본문에 `mergeVersion: 1`, `base`)

- [ ] **Step 1:** 실패하는 테스트:
  - `applySaveResult`: 다시 고치지 않은 항목은 서버 값 반영; 다시 고친 항목은 로컬 유지 + 기준은 보낸 값의 해시; 이어서 `mergeJournalSlices`하면 충돌 0; 충돌 항목은 로컬 유지 + `syncConflicts` 기록.
  - `applyServerPull`: 보내지 않은 수정 유지, 서버만 바뀐 항목 반영.
  - `dropBaseForChanged`: 바뀐 키의 기준만 삭제.
  - `resolveConflict`: `'mine'`은 기준=서버 해시, 로컬 유지; `'server'`는 로컬=서버 값.
  - `normalizeJournalCloudSnapshot` 왕복 뒤 `meta.syncBase` 유지.
  - 요청 본문에 `mergeVersion: 1`과 `base`.
- [ ] **Step 2:** 두 테스트 파일 실행 → FAIL.
- [ ] **Step 3:** 구현하고 연결한다. 자동 미러·수동 저장·팀 공유 저장 두 곳이 `base`를 보내고 `applySaveResult`를 거친다. Supabase 가져오기는 `applyServerPull`, 「팀 공유본 가져오기」와 JSON 가져오기는 `dropBaseForChanged`. 기준이 없는 브라우저의 `seedStore` 예시 날짜(해시가 시드와 같은 날짜)는 payload에서 뺀다. `status: 'client-outdated'`는 문구를 그대로 토스트.
- [ ] **Step 4:** PASS, `npm test`, `npm run lint` 확인 후 파일 지정 커밋. `fix: 일지 저장 기준을 보관하고 병합 결과를 반영`

### Task 4: 충돌 화면

**Files:**
- Create: `src/components/JournalConflictPanel.jsx`
- Modify: `src/pages/WeeklyJournalPage.jsx`(상태 문구와 패널 배치)
- Test: `tests/journalConflictPanel.test.mjs`

**Interfaces:**
- Consumes: `store.meta.syncConflicts`, `resolveConflict`.
- Produces: `<JournalConflictPanel conflicts localSlice onResolve={(conflict, choice) => void} />`, `describeEntry(section, value) -> string`(날짜는 업무명·시간 줄, 문자열은 그대로, `null`은 "삭제됨").

- [ ] **Step 1:** 실패하는 테스트: `describeEntry`의 세 경우, `renderToStaticMarkup`으로 "내 내용", "서버 내용" 버튼과 양쪽 내용 표시, 충돌 0건이면 빈 출력.
- [ ] **Step 2:** FAIL 확인.
- [ ] **Step 3:** 패널 구현. 상태 문구는 "충돌 n건". 버튼 선택 후 저장 대기열에 다시 넣는다.
- [ ] **Step 4:** PASS, `npm test`, `npm run lint`, `git diff --check` 후 커밋. `feat: 일지 충돌 선택 화면`

### Task 5: 확인

**Files:**
- Create: 스크래치패드의 로컬 확인용 서버(저장소에 커밋하지 않음)
- Modify: `docs/j8-journal-supabase-auto-upload-plan.md`(병합 저장 한 단락)

- [ ] **Step 1:** 메모리 가짜 DB로 `api/journal-snapshots.js` 핸들러를 띄우고, Vite dev에서 두 탭(저장소 분리)으로 확인한다. 기대: 다른 날짜 편집은 둘 다 남고, 같은 날짜는 패널이 뜬다. 외부 Supabase 연결 없음(`.env` 값 사용 금지).
- [ ] **Step 2:** 문서 갱신 후 커밋.
- [ ] **Step 3 (사용자 확인 필요):** 푸시·PR 뒤, A 일지 행을 백업해 미리보기에서 확인한다. 백업 파일 위치, 바꿀 날짜, 복원 방법을 먼저 알리고 승인받은 다음 실행한다. 백업은 저장소 밖에 둔다.
