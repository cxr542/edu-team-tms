/** 업무일지 항목별 3자 병합. 서버(api/)와 브라우저가 함께 쓰는 순수 모듈. */
import { isDayEmpty } from './journalCloudSnapshot.js';
import { apply2026PublicHolidaysToDays, is2026PublicHoliday } from './journalHoliday2026.js';
import { recalcDayMmFromHours } from './journalMm.js';

export const ENTRY_SECTIONS = ['days', 'weekSummaries', 'nextWeekPlans', 'kpiWeekMemos', 'prefs'];

/** prefs는 한 항목으로 다룬다: { prefs: 값 } */
export function sectionEntries(slice, section) {
  if (section === 'prefs') return slice?.prefs ? { prefs: slice.prefs } : {};
  return slice?.[section] || {};
}

function stableStringify(value) {
  if (Array.isArray(value)) return `[${value.map((item) => stableStringify(item) ?? 'null').join(',')}]`;
  if (value && typeof value === 'object') {
    const body = Object.keys(value)
      .filter((key) => value[key] !== undefined)
      .sort()
      .map((key) => `${JSON.stringify(key)}:${stableStringify(value[key])}`);
    return `{${body.join(',')}}`;
  }
  return JSON.stringify(value);
}

/** cyrb53 (비암호 해시) */
function hashText(text) {
  let h1 = 0xdeadbeef;
  let h2 = 0x41c6ce57;
  for (let i = 0; i < text.length; i += 1) {
    const ch = text.charCodeAt(i);
    h1 = Math.imul(h1 ^ ch, 2654435761);
    h2 = Math.imul(h2 ^ ch, 1597334677);
  }
  h1 = Math.imul(h1 ^ (h1 >>> 16), 2246822507) ^ Math.imul(h2 ^ (h2 >>> 13), 3266489909);
  h2 = Math.imul(h2 ^ (h2 >>> 16), 2246822507) ^ Math.imul(h1 ^ (h1 >>> 13), 3266489909);
  return (4294967296 * (2097151 & h2) + (h1 >>> 0)).toString(36);
}

export function entryHash(section, value, key) {
  if (value === null || value === undefined) return null;
  if (section === 'days') {
    let day = JSON.parse(JSON.stringify(value));
    // 브라우저는 불러올 때 공휴일 보정과 MM 재계산을 하므로, 비교 전에 같은 계산을 적용한다.
    if (day.mm && Array.isArray(day.tasks)) {
      if (is2026PublicHoliday(key)) day = apply2026PublicHolidaysToDays({ [key]: day })[key];
      else recalcDayMmFromHours(day);
    }
    if (isDayEmpty(day)) return null;
    return hashText(stableStringify(day));
  }
  if (typeof value === 'string' && !value.trim()) return null;
  return hashText(stableStringify(value));
}

export function buildBaseHashes(slice) {
  const base = {};
  ENTRY_SECTIONS.forEach((section) => {
    base[section] = {};
    Object.entries(sectionEntries(slice, section)).forEach(([key, value]) => {
      const hash = entryHash(section, value, key);
      if (hash) base[section][key] = hash;
    });
  });
  return base;
}

/**
 * 기준(base)에 없는 키는 "모름"이다: 한쪽에만 있으면 남기고, 서로 다르면 충돌.
 * 충돌 항목의 결과는 서버 값이다.
 */
export function mergeJournalSlices({ base = null, mine, server }) {
  const slice = {};
  const nextBase = {};
  const conflicts = [];

  ENTRY_SECTIONS.forEach((section) => {
    const mineEntries = sectionEntries(mine, section);
    const serverEntries = sectionEntries(server, section);
    const baseEntries = base?.[section] || {};
    const merged = {};
    nextBase[section] = {};

    const keys = new Set([...Object.keys(serverEntries), ...Object.keys(mineEntries), ...Object.keys(baseEntries)]);
    keys.forEach((key) => {
      const mineValue = mineEntries[key];
      const serverValue = serverEntries[key];
      const m = entryHash(section, mineValue, key);
      const s = entryHash(section, serverValue, key);
      const b = baseEntries[key];
      // null prefs는 "바꾸지 않음"
      const unchangedByMe = (section === 'prefs' && m === null) || (b === undefined ? m === null : m === b);

      let value = serverValue;
      let hash = s;
      if (m !== s && !unchangedByMe) {
        if (b === undefined ? s === null : s === b) {
          value = mineValue;
          hash = m;
        } else {
          conflicts.push({ section, key, server: s === null ? null : serverValue });
          hash = b ?? null;
        }
      }
      // 양쪽 모두 "빈 값"으로 보이는 서버 항목(MM만 있는 날 등)은 지우지 않는다.
      const keepRaw = m === null && s === null && value !== undefined;
      if (value !== undefined && (keepRaw || entryHash(section, value, key) !== null)) merged[key] = value;
      if (hash) nextBase[section][key] = hash;
    });

    slice[section] = section === 'prefs' ? merged.prefs ?? null : merged;
  });

  return { slice, conflicts, nextBase };
}
