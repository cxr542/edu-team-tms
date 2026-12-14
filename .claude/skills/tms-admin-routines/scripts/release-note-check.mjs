#!/usr/bin/env node
// 릴리즈노트 누락분 점검 (읽기 전용).
// 관리자 화면의 「릴리즈노트 누락분 점검」과 같은 규칙(src/utils/releaseNoteCheck.js)을 그대로 쓴다.
//  - 머지된 PR: `gh api` 로 GitHub 에서 읽는다.
//  - 릴리즈노트: origin/main 의 docs/reference-source/TMS-릴리즈노트.md (배포본이 아니라 원본)
// 저장소 어디에서 실행해도 된다. 파일을 쓰거나 git 상태를 바꾸지 않는다(`git fetch` 로 origin/main 만 갱신).
import { execFileSync } from 'node:child_process';
import console from 'node:console';
import process from 'node:process';
import { findMissingReleaseNotes } from '../../../../src/utils/releaseNoteCheck.js';

const REPO = 'cxr542/edu-team-tms';
const NOTE_PATH = 'docs/reference-source/TMS-릴리즈노트.md';

function run(cmd, args) {
  return execFileSync(cmd, args, { encoding: 'utf8', maxBuffer: 32 * 1024 * 1024 });
}

try {
  run('git', ['fetch', '-q', 'origin', 'main']);
  const noteText = run('git', ['show', `origin/main:${NOTE_PATH}`]);
  const prs = JSON.parse(
    run('gh', ['api', `repos/${REPO}/pulls?state=closed&sort=updated&direction=desc&per_page=100`]),
  );
  const { days, checkedCount, missing } = findMissingReleaseNotes({ prs, noteText });

  if (missing.length === 0) {
    console.log(`누락 0건 — 최근 ${days}일 머지 PR ${checkedCount}건 모두 릴리즈노트에 있습니다.`);
  } else {
    console.log(`누락 ${missing.length}건 — 최근 ${days}일 머지 PR ${checkedCount}건 중`);
    for (const m of missing) console.log(`#${m.number} ${m.title} (${String(m.mergedAt).slice(0, 10)}) ${m.url}`);
  }
} catch (error) {
  console.error(`점검 실패: ${error instanceof Error ? error.message : error}`);
  process.exit(1);
}
