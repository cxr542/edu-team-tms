---
name: tms-admin-routines
description: EDU-TMS 관리자 「루틴 자동화」의 서버 루틴 3개를 말로 실행한다. 릴리즈노트 누락 PR 점검, 오래 처리 안 된 CSR 점검, 오래된 공지 보관 대상 미리보기. “릴리즈노트 빠진 거 있어?”, “릴리즈노트 누락 점검해줘”, “오래된 CSR 있어?”, “멈춘 CSR 점검해줘”, “오래된 공지 정리 대상 보여줘”, “공지 보관 미리보기”, “TMS 관리자 루틴 점검”에 사용한다. 모두 읽기 전용이며 운영 데이터를 바꾸지 않는다.
---

# TMS 관리자 루틴 (읽기 전용)

관리자 화면 `https://edu-team-tms-ten.vercel.app/admin?module=automation` 의 서버 루틴 3개와 같은 규칙으로 조회만 한다. 규칙의 원본은 저장소 코드(`src/utils/releaseNoteCheck.js`, `csrStale.js`, `announcementArchive.js`)이고, 이 스킬은 그 결과를 읽어 알려 준다.

## 절대 하지 않는 것

- 운영 데이터를 바꾸지 않는다. 공지 보관(`POST /api/announcement-archive`)은 **어떤 경우에도 호출하지 않는다.** 실제 보관·되돌리기는 사용자가 관리자 화면에서 미리보기를 확인하고 직접 누른다. 사용자가 “보관해줘”라고 해도 화면 사용을 안내한다(저장소 `AGENTS.md`: 운영 데이터 변경은 명시 승인 필요).
- 관리자 로그인·비밀번호 입력, 세션 쿠키 복사, 토큰 출력을 하지 않는다. 로그인이 필요하면 사용자가 직접 한다.
- 이 스킬로 Blob·원장·일지 데이터를 건드리지 않는다.

## 1. 릴리즈노트 누락 PR 점검 — 로그인 불필요

저장소 어디에서든 실행한다(`gh` 로그인 필요).

```bash
node .claude/skills/tms-admin-routines/scripts/release-note-check.mjs
```

- 머지된 최근 30일 PR 중 릴리즈노트에 `PR #번호` 가 없는 것을 찾는다. `docs(release):` 제목이나 봇이 만든 PR 은 누락으로 보지 않는다(릴리즈노트 자동 워크플로가 건너뛰는 항목).
- 릴리즈노트는 배포본(`public/docs`)이 아니라 `origin/main` 의 `docs/reference-source/TMS-릴리즈노트.md` 를 본다. 스크립트가 `git fetch origin main` 만 하고 다른 git 상태는 바꾸지 않는다.
- 누락이 있으면 PR 번호·제목·링크를 그대로 알린다. 릴리즈노트를 직접 고치지 않는다(릴리즈노트는 자동 항목이 원칙).

## 2. 오래 처리 안 된 CSR 점검 — 관리자 로그인 필요

접수·진행 중인 채로 30일 넘게 갱신되지 않은 CSR 요청을 찾는다. 관리자 세션 쿠키가 필요하므로 **이미 로그인된 `/admin` 탭을 Handlus 로** 쓴다.

1. `chrome_list_browsers`/`chrome_switch_tab` 등으로 `edu-team-tms-ten.vercel.app/admin` 이 열린 탭이 있으면 그 탭을 그대로 쓴다. 없으면 `https://edu-team-tms-ten.vercel.app/admin?module=automation` 을 연다. 로그인 화면이면 멈추고 사용자에게 로그인해 달라고 한다.
2. 그 탭에서 `chrome_javascript` 로 GET 만 호출한다(Referer 가 /admin 이어야 서버가 받아 준다).

   ```js
   const r = await fetch('/api/csr-stale-check', { credentials: 'include' });
   const b = await r.json();
   ({ status: r.status, ok: b.ok, message: b.message, days: b.data?.days, truncated: b.data?.truncated, items: b.data?.items })
   ```
3. `403` 이면 관리자 세션이 없거나 만료된 것이다. 로그인을 대신하지 말고 사용자에게 `/admin` 에서 로그인해 달라고 한다.
4. `items` 를 `[상태] 제목 (마지막 갱신일) — 요청자` 로 정리해 건수와 함께 알린다. `truncated` 가 true 면 한 번에 100건까지만 보여 준 것이라고 덧붙인다.
5. 내가 새로 연 탭만 일이 끝나면 닫고, 사용자의 탭은 그대로 둔다. 브라우저 작업의 마지막에 `chrome_done` 을 부른다.

## 3. 오래된 공지 보관 대상 미리보기 — 관리자 로그인 필요, 미리보기만

게시한 지 90일이 지난 공지(릴리즈노트 분류·고정 공지 제외)를 보여 준다. 2번과 같은 방식으로 로그인된 `/admin` 탭에서 **GET 만** 호출한다.

```js
const r = await fetch('/api/announcement-archive', { credentials: 'include' });
const b = await r.json();
({ status: r.status, ok: b.ok, message: b.message, days: b.data?.days, truncated: b.data?.truncated, items: b.data?.items })
```

- 대상이 있으면 제목과 게시일을 건수와 함께 알리고, **“보관은 관리자 화면 → 루틴 자동화 → 오래된 공지 보관 처리에서 미리보기를 확인하고 실행하세요. 실행 직후 되돌리기도 그 화면에 있습니다.”** 라고 안내한다.
- 대상이 0건이면 그대로 알린다.
- `POST`(archive·restore)는 호출하지 않는다. 위 “절대 하지 않는 것” 참조.

## 보고 형식

루틴 이름, 결과 건수, 대상 목록(최대 8건, 나머지는 “외 N건”), 실패했다면 원인(로그인 필요·GitHub 호출 한도·응답 오류)을 짧게 알린다. 세 루틴을 한꺼번에 요청받으면 1 → 2 → 3 순서로 하고 한 번에 요약한다.
