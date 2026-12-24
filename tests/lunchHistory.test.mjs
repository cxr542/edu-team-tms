import { describe, expect, it } from 'vitest';
import { normalizeCustomSpot } from '../src/hooks/useLunchCustomSpots.js';
import {
  buildVisitStats,
  lastVisitMap,
  normalizeHistory,
  recordVisit,
  undoVisit,
  visitSummary,
} from '../src/utils/lunchHistory.js';

const NOW = new Date('2026-07-20T03:00:00.000Z');
const OLD = '2026-07-01T03:00:00.000Z';

describe('normalizeHistory', () => {
  it('v1 문자열 값을 1회 방문으로 읽고 v2 값은 그대로 둔다', () => {
    expect(normalizeHistory({ a: OLD, b: { lastVisitedAt: OLD, visitCount: 3 } })).toEqual({
      a: { lastVisitedAt: OLD, visitCount: 1 },
      b: { lastVisitedAt: OLD, visitCount: 3 },
    });
  });

  it('깨진 값은 버린다', () => {
    expect(normalizeHistory({ a: 'x', b: null, c: {} })).toEqual({});
    expect(normalizeHistory(null)).toEqual({});
    expect(normalizeHistory([OLD])).toEqual({});
  });
});

describe('recordVisit / undoVisit', () => {
  it('다른 날 방문하면 횟수가 늘고, 같은 날 다시 눌러도 한 번만 센다', () => {
    const once = recordVisit({ a: { lastVisitedAt: OLD, visitCount: 1 } }, 'a', NOW);
    expect(once.a.visitCount).toBe(2);
    expect(recordVisit(once, 'a', NOW).a.visitCount).toBe(2);
  });

  it('오늘 기록을 취소하면 이전 방문으로 돌아간다', () => {
    const next = recordVisit({ a: { lastVisitedAt: OLD, visitCount: 1 } }, 'a', NOW);
    expect(undoVisit(next, 'a', NOW)).toEqual({ a: { lastVisitedAt: OLD, visitCount: 1 } });
    expect(undoVisit(recordVisit({}, 'a', NOW), 'a', NOW)).toEqual({});
  });

  it('오늘 것이 아니면 취소해도 지우지 않는다', () => {
    const history = { a: { lastVisitedAt: OLD, visitCount: 2 } };
    expect(undoVisit(history, 'a', NOW)).toBe(history);
  });
});

describe('lastVisitMap / buildVisitStats', () => {
  it('추천 제외에서 쓰는 id → ISO 형식', () => {
    expect(lastVisitMap({ a: { lastVisitedAt: OLD, visitCount: 2 } })).toEqual({ a: OLD });
  });

  it('서버 기록과 브라우저 기록을 합친다(횟수는 큰 쪽, 시각은 최근 것)', () => {
    const stats = buildVisitStats(
      [
        { day: '2026-07-10', spotId: 'a' },
        { day: '2026-07-15', spotId: 'a' },
        { day: '2026-03-01', spotId: 'a' },
      ],
      { a: { lastVisitedAt: OLD, visitCount: 1 }, b: { lastVisitedAt: OLD, visitCount: 4 } },
      NOW
    );
    expect(stats.a).toEqual({ lastVisitedAt: '2026-07-15T03:00:00.000Z', visitCount: 3, recentCount: 2 });
    expect(stats.b).toEqual({ lastVisitedAt: OLD, visitCount: 4, recentCount: 0 });
  });

  it('카드 문구', () => {
    expect(visitSummary({ lastVisitedAt: '2026-07-15T03:00:00.000Z', visitCount: 3 })).toBe('최근 방문 7/15 · 3회 방문');
    expect(visitSummary(undefined)).toBe('');
  });
});

describe('normalizeCustomSpot', () => {
  it('가격 미확인(0)을 식대 이내로 바꾸지 않는다', () => {
    expect(normalizeCustomSpot({ name: 'a', priceLevel: 0 }).priceLevel).toBe(0);
    expect(normalizeCustomSpot({ name: 'a', priceLevel: 2 }).priceLevel).toBe(2);
    expect(normalizeCustomSpot({ name: 'a' }).priceLevel).toBe(1);
  });
});
