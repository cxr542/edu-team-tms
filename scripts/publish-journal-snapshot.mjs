#!/usr/bin/env node
/**
 * journal-snapshot.json → public/journal-snapshot.json (Vercel 동기화용)
 * 사용: npm run publish:journal
 *       npm run publish:journal -- ~/Downloads/journal-snapshot-....json
 */
import fs from 'fs';
import path from 'path';
import { fileURLToPath } from 'url';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const root = path.resolve(__dirname, '..');
const outPath = path.join(root, 'public/journal-snapshot.json');

const argPath = process.argv[2];
const candidates = [
  argPath && path.resolve(process.cwd(), argPath),
  path.join(root, 'journal-snapshot.json'),
  path.join(root, 'snapshots/journal-snapshot.json'),
].filter(Boolean);

const srcPath = candidates.find((p) => fs.existsSync(p));

if (argPath && !fs.existsSync(path.resolve(process.cwd(), argPath))) {
  console.error(`❌ 지정한 파일이 없습니다: ${argPath}`);
  process.exit(1);
}

if (!srcPath) {
  if (fs.existsSync(outPath)) {
    console.log('ℹ️  journal-snapshot 소스 없음 → 기존 public/journal-snapshot.json 유지');
    process.exit(0);
  }
  console.log('ℹ️  journal-snapshot 소스 없음 → 건너뜀');
  process.exit(0);
}

const raw = JSON.parse(fs.readFileSync(srcPath, 'utf8'));
if (!raw.days || typeof raw.days !== 'object') {
  console.error('❌ days 객체가 필요합니다.');
  process.exit(1);
}

const payload = {
  publishedAt: raw.publishedAt || new Date().toISOString(),
  member: raw.member || 'A',
  days: raw.days,
  weekSummaries: raw.weekSummaries || {},
  nextWeekPlans: raw.nextWeekPlans || {},
  kpiWeekMemos: raw.kpiWeekMemos || {},
};

fs.mkdirSync(path.dirname(outPath), { recursive: true });
fs.writeFileSync(outPath, JSON.stringify(payload, null, 2));
console.log(`✅ 일지 스냅샷 게시 (${payload.publishedAt})`);
console.log(`   → ${outPath}`);
console.log('   다음: npm run deploy:vercel');
