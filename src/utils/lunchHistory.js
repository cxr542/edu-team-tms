/**
 * 브라우저 방문 기록(tms-lunch-history-v1). 값은 v1 `ISO 문자열` 과 v2 `{ lastVisitedAt, visitCount }` 를 모두 읽고, v2 로 쓴다.
 * @typedef {{ lastVisitedAt: string, visitCount: number, prevVisitedAt?: string }} LunchHistoryEntry
 * @typedef {Record<string, LunchHistoryEntry>} LunchHistory
 */
import { kstTodayKey } from './lunchVisits.js';

const DAY_MS = 24 * 60 * 60 * 1000;
const RECENT_DAYS = 30;

const isDate = (v) => typeof v === 'string' && !Number.isNaN(Date.parse(v));
const sameKstDay = (iso, now) => kstTodayKey(new Date(iso)) === kstTodayKey(now);

/** @returns {LunchHistory} */
export function normalizeHistory(raw) {
  const out = {};
  if (!raw || typeof raw !== 'object' || Array.isArray(raw)) return out;
  for (const [id, value] of Object.entries(raw)) {
    if (isDate(value)) {
      out[id] = { lastVisitedAt: value, visitCount: 1 };
    } else if (isDate(value?.lastVisitedAt)) {
      out[id] = { ...value, visitCount: Math.max(1, Math.floor(Number(value.visitCount)) || 1) };
    }
  }
  return out;
}

/** 방문 표시. 같은 날 다시 누르면 횟수는 늘지 않는다. */
export function recordVisit(history, spotId, now = new Date()) {
  const prev = history[spotId];
  const lastVisitedAt = now.toISOString();
  let entry;
  if (!prev) entry = { lastVisitedAt, visitCount: 1 };
  else if (sameKstDay(prev.lastVisitedAt, now)) entry = { ...prev, lastVisitedAt };
  else entry = { lastVisitedAt, visitCount: prev.visitCount + 1, prevVisitedAt: prev.lastVisitedAt };
  return { ...history, [spotId]: entry };
}

/** 오늘 표시한 방문만 되돌린다. */
export function undoVisit(history, spotId, now = new Date()) {
  const cur = history[spotId];
  if (!cur || !sameKstDay(cur.lastVisitedAt, now)) return history;
  const next = { ...history };
  if (cur.visitCount > 1 && cur.prevVisitedAt) {
    next[spotId] = { lastVisitedAt: cur.prevVisitedAt, visitCount: cur.visitCount - 1 };
  } else {
    delete next[spotId];
  }
  return next;
}

/** 추천 제외·서버 기록 병합에서 쓰는 { id: ISO } 형식 */
export function lastVisitMap(history) {
  return Object.fromEntries(Object.entries(history).map(([id, v]) => [id, v.lastVisitedAt]));
}

/**
 * 식당별 방문 통계. 서버 기록(하루 한 건)과 브라우저 기록을 합친다.
 * 횟수는 둘 중 큰 쪽, recentCount 는 서버 기록의 최근 30일 횟수.
 * @param {{ day: string, spotId: string }[]} visits
 * @param {LunchHistory} history
 */
export function buildVisitStats(visits = [], history = {}, now = new Date()) {
  const since = kstTodayKey(new Date(now.getTime() - (RECENT_DAYS - 1) * DAY_MS));
  const server = {};
  for (const v of visits) {
    const s = (server[v.spotId] ||= { count: 0, recentCount: 0, lastDay: '' });
    s.count += 1;
    if (v.day >= since) s.recentCount += 1;
    if (v.day > s.lastDay) s.lastDay = v.day;
  }
  const out = {};
  for (const id of new Set([...Object.keys(server), ...Object.keys(history)])) {
    const s = server[id];
    const local = history[id];
    const serverAt = s ? `${s.lastDay}T03:00:00.000Z` : ''; // 12시 KST
    const localAt = local?.lastVisitedAt || '';
    out[id] = {
      lastVisitedAt: serverAt > localAt ? serverAt : localAt,
      visitCount: Math.max(s?.count || 0, local?.visitCount || 0),
      recentCount: s?.recentCount || 0,
    };
  }
  return out;
}

/** 카드 문구: 「최근 방문 7/15 · 3회 방문」 */
export function visitSummary(stat) {
  if (!stat) return '';
  const [, m, d] = kstTodayKey(new Date(stat.lastVisitedAt)).split('-');
  return `최근 방문 ${Number(m)}/${Number(d)} · ${stat.visitCount}회 방문`;
}
