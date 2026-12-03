// 접근성 재발 방지: 2026-12 Impeccable 감사에서 고친 P1(포커스 표시·글자 대비·모달 키보드)이 다시 깨지지 않게 소스를 검사한다.
// 브라우저 없이 CSS·JSX 원문만 읽으므로 실제 렌더링 대비는 감사(/impeccable audit)로 따로 확인한다.
import { readFileSync, readdirSync, statSync } from 'node:fs';
import { join, relative } from 'node:path';
import { describe, expect, it } from 'vitest';

const SRC = new URL('../src/', import.meta.url).pathname;

function walk(dir, exts) {
  return readdirSync(dir).flatMap((name) => {
    const p = join(dir, name);
    if (statSync(p).isDirectory()) return walk(p, exts);
    return exts.some((e) => name.endsWith(e)) ? [p] : [];
  });
}

const cssFiles = walk(SRC, ['.css']);
const jsxFiles = walk(SRC, ['.jsx']);
const rel = (p) => relative(SRC, p);

/** 주석을 뺀 CSS를 { selectors, body, file, line } 규칙 목록으로 나눈다(@media 안쪽 규칙도 포함). */
function cssRules(file) {
  const raw = readFileSync(file, 'utf8');
  const rules = [];
  const re = /([^{}]+)\{([^{}]*)\}/g;
  let m;
  while ((m = re.exec(raw))) {
    const head = m[1].replace(/\/\*[\s\S]*?\*\//g, '').trim();
    if (!head || head.startsWith('@')) continue;
    const line = raw.slice(0, m.index + m[0].indexOf(m[1].trimStart())).split('\n').length;
    rules.push({ selectors: head.split(',').map((s) => s.trim()).filter(Boolean), body: m[2], file, line });
  }
  return rules;
}

const allRules = cssFiles.flatMap(cssRules);

// ---------- 1. 포커스 표시 ----------

const REMOVES_OUTLINE = /(^|[;\s])outline\s*:\s*(none|0)\s*(;|$)/m;
const DRAWS_FOCUS = /(outline\s*:\s*(?!none|0)[^;]+|box-shadow\s*:\s*(?!none)[^;]+|border(-color)?\s*:\s*[^;]+)/;
const FOCUS_PSEUDO = /:(focus-visible|focus-within|focus)\b/;

/** `.a .b:hover::after` → `.a .b` (포커스 계열을 붙여 볼 기준 선택자) */
const baseOf = (sel) => sel.replace(/::?[a-z-]+(\([^)]*\))?/g, '').trim();

function hasFocusReplacement(selector) {
  const base = baseOf(selector);
  if (FOCUS_PSEUDO.test(selector)) {
    // `.wrap .input:focus { outline: none }` 같은 규칙은 감싸는 요소의 :focus-within으로 대신 보여야 한다.
    return allRules.some((r) =>
      r.selectors.some((s) => /:focus-within/.test(s) && base.startsWith(baseOf(s))) && DRAWS_FOCUS.test(r.body),
    );
  }
  return allRules.some((r) =>
    r.selectors.some((s) => FOCUS_PSEUDO.test(s) && baseOf(s) === base) && DRAWS_FOCUS.test(r.body),
  );
}

describe('a11y: 포커스 표시', () => {
  it('모든 .btn 변형에 키보드 포커스 링이 있다', () => {
    const ring = allRules.find((r) => r.selectors.includes('.btn:focus-visible'));
    expect(ring, 'index.css에 .btn:focus-visible 규칙이 있어야 합니다').toBeTruthy();
    expect(ring.body).toMatch(/outline\s*:\s*2px solid/);
  });

  it('outline을 지운 규칙에는 같은 요소의 포커스 표시가 따로 있다', () => {
    const missing = allRules
      .filter((r) => REMOVES_OUTLINE.test(r.body))
      .flatMap((r) => r.selectors.filter((s) => !hasFocusReplacement(s)).map((s) => `${rel(r.file)}:${r.line} ${s}`));
    expect(missing, `outline: none 대신 보일 :focus / :focus-visible / :focus-within 규칙을 추가하세요`).toEqual([]);
  });
});

// ---------- 2. 글자 대비 ----------

function luminance(hex) {
  const h = hex.replace('#', '');
  const full = h.length === 3 ? h.split('').map((c) => c + c).join('') : h.slice(0, 6);
  const [r, g, b] = [0, 2, 4].map((i) => {
    const c = parseInt(full.slice(i, i + 2), 16) / 255;
    return c <= 0.03928 ? c / 12.92 : ((c + 0.055) / 1.055) ** 2.4;
  });
  return 0.2126 * r + 0.7152 * g + 0.0722 * b;
}
const contrast = (a, b) => {
  const [hi, lo] = [luminance(a), luminance(b)].sort((x, y) => y - x);
  return (hi + 0.05) / (lo + 0.05);
};

const rootBody = allRules.find((r) => r.file.endsWith('/src/index.css') && r.selectors.includes(':root')).body;
const tokens = Object.fromEntries([...rootBody.matchAll(/(--[\w-]+)\s*:\s*([^;]+);/g)].map((m) => [m[1], m[2].trim()]));
function resolve(name, depth = 0) {
  const v = tokens[name];
  if (!v || depth > 5) return undefined;
  const ref = v.match(/^var\((--[\w-]+)\)$/);
  return ref ? resolve(ref[1], depth + 1) : v;
}

// 밝은 배경 위 본문 글자로 쓰이는 토큰. (어두운 배경용 *-on-dark 토큰은 제외)
const TEXT_TOKENS = ['--text-primary', '--text-secondary', '--text-muted', '--primary', '--accent', '--color-success', '--color-warning', '--color-danger'];
const BG_TOKENS = ['--bg-primary', '--bg-secondary', '--bg-tertiary'];

describe('a11y: 글자 대비', () => {
  it('글자 토큰은 모든 기본 배경 토큰에서 4.5:1 이상이다', () => {
    const failures = [];
    for (const t of TEXT_TOKENS) {
      for (const b of BG_TOKENS) {
        const fg = resolve(t);
        const bg = resolve(b);
        expect(fg, `${t} 값을 읽지 못했습니다`).toMatch(/^#[0-9a-f]{6}$/i);
        expect(bg, `${b} 값을 읽지 못했습니다`).toMatch(/^#[0-9a-f]{6}$/i);
        const ratio = contrast(fg, bg);
        if (ratio < 4.5) failures.push(`${t} ${fg} on ${b} ${bg} = ${ratio.toFixed(2)}:1`);
      }
    }
    expect(failures).toEqual([]);
  });

  // 흰색·옅은 배경에서 3:1도 안 나오는 연회색·연노랑·연빨강. 글자 색으로 다시 쓰지 않는다.
  const BANNED_TEXT = ['#9ca3af', '#94a3b8', '#cbd5e1', '#d1d5db', '#fbbf24', '#fca5a5', '#9aa0ab', '#a0a0a0', '#999999', '#999', '#aaaaaa', '#aaa', '#bbb'];
  const bannedRe = new RegExp(`(^|[^-\\w])color\\s*:\\s*['"]?(${BANNED_TEXT.join('|')})\\b`, 'gi');

  it('CSS·JSX 글자 색에 대비가 부족한 연한 색을 쓰지 않는다', () => {
    const hits = [...cssFiles, ...jsxFiles].flatMap((f) =>
      readFileSync(f, 'utf8')
        .split('\n')
        .flatMap((line, i) => (line.match(bannedRe) ? [`${rel(f)}:${i + 1} ${line.trim()}`] : [])),
    );
    expect(hits, '--text-muted 같은 토큰이나 더 진한 색을 쓰세요').toEqual([]);
  });

  it('글자를 흐리게 하려고 인라인 opacity를 쓰지 않는다', () => {
    // 투명도로 흐린 글자는 배경과 섞여 대비가 무너진다. 비활성 표시는 disabled 스타일로 한다.
    const hits = jsxFiles.flatMap((f) =>
      readFileSync(f, 'utf8')
        .split('\n')
        .flatMap((line, i) => {
          const m = line.match(/<(td|th|small|span|p|div|strong|em|label)\b[^>]*style=\{\{[^}]*opacity:\s*0?\.([0-6])\d*/);
          return m ? [`${rel(f)}:${i + 1} ${line.trim()}`] : [];
        }),
    );
    expect(hits).toEqual([]);
  });
});

// ---------- 3. 모달 키보드 ----------

describe('a11y: 대화상자 키보드', () => {
  it('role="dialog"마다 Esc 닫기·포커스 처리(useDialogA11y, 네이티브 <dialog>, 또는 Escape 처리)가 있다', () => {
    const problems = [];
    for (const f of jsxFiles) {
      const src = readFileSync(f, 'utf8');
      const dialogs = (src.match(/role="dialog"/g) || []).length;
      if (!dialogs) continue;
      const handled =
        (src.match(/useDialogA11y\(/g) || []).length +
        (src.match(/onKeyDown=\{[^}]*Escape/g) || []).length;
      if (handled < dialogs) problems.push(`${rel(f)}: role="dialog" ${dialogs}개, 처리 ${handled}개`);
    }
    expect(problems, 'src/hooks/useDialogA11y.js를 쓰거나 네이티브 <dialog>로 바꾸세요').toEqual([]);
  });

  it('aria-modal 대화상자는 이름(aria-labelledby 또는 aria-label)을 가진다', () => {
    const problems = [];
    for (const f of jsxFiles) {
      const src = readFileSync(f, 'utf8');
      for (const m of src.matchAll(/role="dialog"/g)) {
        // 여는 태그 앞뒤(속성이 여러 줄에 걸친 경우 포함)를 본다.
        const tag = src.slice(src.lastIndexOf('<', m.index), m.index + 400);
        if (!/aria-(labelledby|label)=/.test(tag)) {
          problems.push(`${rel(f)}:${src.slice(0, m.index).split('\n').length}`);
        }
      }
    }
    expect(problems).toEqual([]);
  });
});
