import { execFileSync } from 'node:child_process';
import { copyFileSync, existsSync, mkdirSync, mkdtempSync, readFileSync, rmSync } from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { describe, expect, it } from 'vitest';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');

describe('정적 일지 스냅샷 제거', () => {
  it('public 폴더에 일지 스냅샷 파일을 두지 않는다', () => {
    expect(existsSync(path.join(ROOT, 'public/journal-snapshot.json'))).toBe(false);
  });

  it('SPA rewrite가 해당 경로를 따로 제외하지 않는다', () => {
    expect(readFileSync(path.join(ROOT, 'vercel.json'), 'utf8')).not.toContain('journal-snapshot\\\\.json');
  });

  it('원본이 없어도 publish:journal이 빌드를 막지 않는다', () => {
    const dir = mkdtempSync(path.join(os.tmpdir(), 'publish-journal-'));
    try {
      mkdirSync(path.join(dir, 'scripts'));
      const script = path.join(dir, 'scripts/publish-journal-snapshot.mjs');
      copyFileSync(path.join(ROOT, 'scripts/publish-journal-snapshot.mjs'), script);
      expect(() => execFileSync(process.execPath, [script], { stdio: 'pipe' })).not.toThrow();
      expect(() => execFileSync(process.execPath, [script, 'missing.json'], { cwd: dir, stdio: 'pipe' })).toThrow();
    } finally {
      rmSync(dir, { recursive: true, force: true });
    }
  });
});
