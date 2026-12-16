import { describe, expect, it } from 'vitest';
import {
  buildWeekView,
  kstTodayKey,
  mergeVisitHistory,
  topVisitedSpots,
  visitsFromLegacyHistory,
} from '../src/utils/lunchVisits.js';

const v = (day, spotId, spotName = spotId) => ({ day, spotId, spotName });

describe('buildWeekView', () => {
  it('목요일이면 그 주 월~금, 오늘·미래 표시', () => {
    const week = buildWeekView('2026-11-26', [v('2026-11-23', 'a', '순대국'), v('2026-11-26', 'b')]);
    expect(week.map((d) => d.key)).toEqual(['2026-11-23', '2026-11-24', '2026-11-25', '2026-11-26', '2026-11-27']);
    expect(week[0].visit.spotName).toBe('순대국');
    expect(week[3].isToday).toBe(true);
    expect(week[4].isFuture).toBe(true);
    expect(week[1].visit).toBeNull();
  });

  it('일요일이면 지나간 주를 보여준다', () => {
    const week = buildWeekView('2026-11-29', []);
    expect(week[0].key).toBe('2026-11-23');
    expect(week.every((d) => !d.isFuture)).toBe(true);
  });
});

describe('topVisitedSpots', () => {
  it('횟수 순, 같으면 최근 순, 최신 이름', () => {
    const top = topVisitedSpots([
      v('2026-11-20', 'a', '옛 이름'),
      v('2026-11-25', 'a', '새 이름'),
      v('2026-11-24', 'b'),
      v('2026-11-21', 'c'),
      v('2026-11-26', 'd'),
    ]);
    expect(top.map((t) => [t.spotId, t.count])).toEqual([['a', 2], ['d', 1], ['b', 1]]);
    expect(top[0].spotName).toBe('새 이름');
  });
});

describe('mergeVisitHistory', () => {
  it('더 최근 값을 남긴다', () => {
    const merged = mergeVisitHistory([v('2026-11-25', 'a'), v('2026-11-01', 'b')], {
      a: '2026-11-02T00:00:00.000Z',
      b: '2026-11-20T00:00:00.000Z',
    });
    expect(merged.a).toBe('2026-11-25T03:00:00.000Z');
    expect(merged.b).toBe('2026-11-20T00:00:00.000Z');
  });
});

describe('visitsFromLegacyHistory', () => {
  it('하루 한 곳(그날 마지막), KST 날짜, 최근 순', () => {
    const out = visitsFromLegacyHistory(
      {
        a: '2026-11-25T03:00:00.000Z',
        b: '2026-11-25T05:00:00.000Z',
        c: '2026-11-25T16:00:00.000Z', // KST 11-26 01시
        bad: 'nope',
      },
      (id) => ({ name: id.toUpperCase(), category: '한식' })
    );
    expect(out).toEqual([
      { day: '2026-11-26', spotId: 'c', spotName: 'C', category: '한식' },
      { day: '2026-11-25', spotId: 'b', spotName: 'B', category: '한식' },
    ]);
  });
});

describe('kstTodayKey', () => {
  it('KST 자정 경계', () => {
    expect(kstTodayKey(new Date('2026-11-25T15:00:00.000Z'))).toBe('2026-11-26');
  });
});

describe('findRegularSpots / isRegularSpot', () => {
  const v = (day, spotId, spotName) => ({ day, spotId, spotName });
  const today = '2026-11-27';

  it('최근 30일(오늘 포함) 3회 이상만 단골, 이름이 같으면 함께 센다', async () => {
    const { findRegularSpots } = await import('../src/utils/lunchVisits.js');
    const visits = [
      v('2026-11-27', 'manual:순대실록', '순대실록'),
      v('2026-11-20', 'kakao-1', '순대 실록'),
      v('2026-10-29', 'kakao-1', '순대실록'), // 30일째(포함)
      v('2026-10-28', 'kakao-1', '순대실록'), // 31일 전 — 빠짐
      v('2026-11-25', 'y-1', '백반마을'),
      v('2026-11-24', 'y-1', '백반마을'),
    ];
    const regulars = findRegularSpots(visits, today);
    expect(regulars).toHaveLength(1);
    expect(regulars[0]).toMatchObject({ spotName: '순대실록', count: 3, lastDay: '2026-11-27' });
    expect(regulars[0].spotIds.sort()).toEqual(['kakao-1', 'manual:순대실록']);
  });

  it('미래 날짜는 세지 않고 기준은 바꿀 수 있다', async () => {
    const { findRegularSpots } = await import('../src/utils/lunchVisits.js');
    const visits = [v('2026-11-28', 'a', 'A'), v('2026-11-27', 'a', 'A'), v('2026-11-26', 'a', 'A')];
    expect(findRegularSpots(visits, today)).toHaveLength(0);
    expect(findRegularSpots(visits, today, { min: 2 })).toHaveLength(1);
  });

  it('isRegularSpot 은 id 또는 이름(공백 무시)으로 맞춘다', async () => {
    const { findRegularSpots, isRegularSpot } = await import('../src/utils/lunchVisits.js');
    const regulars = findRegularSpots(
      [v('2026-11-27', 'x', '여의도 순대국'), v('2026-11-26', 'x', '여의도 순대국'), v('2026-11-25', 'x', '여의도 순대국')],
      today
    );
    expect(isRegularSpot({ id: 'x', name: '다른 이름' }, regulars)).toBe(true);
    expect(isRegularSpot({ id: 'kakao-9', name: '여의도순대국' }, regulars)).toBe(true);
    expect(isRegularSpot({ id: 'y', name: '백반마을' }, regulars)).toBe(false);
    expect(isRegularSpot(null, regulars)).toBe(false);
  });
});

describe('regularsByMember / regularOwners', () => {
  it('구성원별로 따로 세고, 식당마다 단골인 구성원을 찾는다', async () => {
    const { regularsByMember, regularOwners } = await import('../src/utils/lunchVisits.js');
    const t = (memberCode, day, spotName) => ({ memberCode, day, spotId: `id-${spotName}`, spotName });
    const visits = [
      t('B', '2026-11-27', '순대실록'), t('B', '2026-11-20', '순대실록'), t('B', '2026-11-13', '순대실록'),
      t('A', '2026-11-27', '순대실록'), t('A', '2026-11-26', '순대실록'), // A 는 2회 — 단골 아님
      t('C', '2026-11-25', '백반마을'), t('C', '2026-11-24', '백반마을'), t('C', '2026-11-23', '백반마을'),
    ];
    const byMember = regularsByMember(visits, '2026-11-27');
    expect(byMember.map((m) => `${m.memberCode}:${m.regulars.map((r) => r.spotName).join(',')}`)).toEqual([
      'A:',
      'B:순대실록',
      'C:백반마을',
    ]);
    expect(regularOwners({ id: 'x', name: '순대 실록' }, byMember)).toEqual(['B']);
    expect(regularOwners({ id: 'id-백반마을', name: '?' }, byMember)).toEqual(['C']);
    expect(regularOwners({ id: 'z', name: '없음' }, byMember)).toEqual([]);
  });
});

describe('buildWeekView weekOffset / weekTitle', () => {
  it('이전 주로 옮기고, 고칠 수 있는 날(지난주 월요일~오늘)을 표시한다', async () => {
    const { buildWeekView, weekTitle } = await import('../src/utils/lunchVisits.js');
    // 2026-11-30(월) 기준
    const prev = buildWeekView('2026-11-30', [{ day: '2026-11-27', spotId: 'a', spotName: '순대실록' }], -1);
    expect(prev.map((d) => d.key)).toEqual(['2026-11-23', '2026-11-24', '2026-11-25', '2026-11-26', '2026-11-27']);
    expect(prev.map((d) => d.canBackfill)).toEqual([true, true, true, true, true]);
    expect(prev[4].visit.spotName).toBe('순대실록');
    expect(weekTitle(prev, -1)).toEqual({ name: '지난주', range: '11/23–11/27' });

    const two = buildWeekView('2026-11-30', [], -2);
    expect(two[0].key).toBe('2026-11-16');
    expect(two.every((d) => !d.canBackfill && !d.isFuture)).toBe(true);
    expect(weekTitle(two, -2).name).toBe('2주 전');

    const now = buildWeekView('2026-11-30', [], 0);
    expect(now.map((d) => d.canBackfill)).toEqual([true, false, false, false, false]);
    expect(weekTitle(now, 0)).toEqual({ name: '이번 주', range: '11/30–12/4' });
  });
});

describe('visitsFromLegacyHistory manual ids', () => {
  it('이름만 적어 기록한 곳(manual:이름)은 이름만 보여준다', async () => {
    const { visitsFromLegacyHistory } = await import('../src/utils/lunchVisits.js');
    const out = visitsFromLegacyHistory({ 'manual:버거킹': '2026-11-30T02:32:58.997Z' });
    expect(out[0]).toMatchObject({ day: '2026-11-30', spotName: '버거킹' });
  });
});

describe('visitLabel / visitTitle', () => {
  it('메뉴가 있으면 메뉴를 먼저, 없으면 식당 이름을 보여준다', async () => {
    const { visitLabel, visitTitle } = await import('../src/utils/lunchVisits.js');
    expect(visitLabel({ spotName: '버거킹', menu: '와퍼' })).toBe('와퍼');
    expect(visitLabel({ spotName: '버거킹', menu: '' })).toBe('버거킹');
    expect(visitTitle({ spotName: '버거킹', menu: '와퍼' })).toBe('와퍼 · 버거킹');
    expect(visitTitle({ spotName: '김치찌개', menu: '김치찌개' })).toBe('김치찌개');
  });
});

describe('menuSuggestionsFor', () => {
  it('팀이 그 식당에서 적은 메뉴를 많이·최근 순으로, 등록 메뉴를 뒤에 붙인다', async () => {
    const { menuSuggestionsFor } = await import('../src/utils/lunchVisits.js');
    const visits = [
      { day: '2026-12-01', spotId: 'a', spotName: '순대실록', menu: '순대국밥' },
      { day: '2026-12-02', spotId: 'a', spotName: '순대 실록', menu: '모듬순대' },
      { day: '2026-12-03', spotId: 'a', spotName: '순대실록', menu: '순대 국밥' },
      { day: '2026-12-03', spotId: 'b', spotName: '버거킹', menu: '와퍼' },
      { day: '2026-12-04', spotId: 'a', spotName: '순대실록', menu: '' },
    ];
    const spot = { name: '순대실록', menus: [{ name: '내장국밥' }, { name: '순대국밥' }], menuHints: ['수육'] };
    expect(menuSuggestionsFor(spot, visits)).toEqual(['순대 국밥', '모듬순대', '내장국밥', '수육']);
  });

  it('후보가 없으면 빈 목록이고, 개수 제한을 지킨다', async () => {
    const { menuSuggestionsFor } = await import('../src/utils/lunchVisits.js');
    expect(menuSuggestionsFor({ name: '새식당' }, [])).toEqual([]);
    expect(menuSuggestionsFor({ name: 'x', menuHints: ['a', 'b', 'c'] }, [], 2)).toEqual(['a', 'b']);
  });
});

describe('menuPriceLevels', () => {
  it('같은 식당이어도 메뉴별로 따로, 최근 기록 값으로 정한다', async () => {
    const { menuPriceLevels, priceBandLabel } = await import('../src/utils/lunchVisits.js');
    const visits = [
      { day: '2026-12-01', spotName: '은화수', menu: '육회비빔밥', priceLevel: 2 },
      { day: '2026-12-03', spotName: '은화수', menu: '육회 비빔밥', priceLevel: 1 },
      { day: '2026-12-02', spotName: '은화수', menu: '국밥', priceLevel: 1 },
      { day: '2026-12-02', spotName: '은화수', menu: '수육', priceLevel: 0 },
      { day: '2026-12-02', spotName: '버거킹', menu: '와퍼', priceLevel: 2 },
    ];
    const levels = menuPriceLevels({ name: '은화수' }, visits);
    expect(levels.get('육회비빔밥')).toBe(1);
    expect(levels.get('국밥')).toBe(1);
    expect(levels.has('수육')).toBe(false);
    expect(levels.has('와퍼')).toBe(false);
    expect(priceBandLabel(2)).toBe('식대 초과');
    expect(priceBandLabel(0)).toBe('');
  });
});

describe('earliestEditableDay', () => {
  it('지난주 월요일이고, 주말에도 지나간 주 기준이다', async () => {
    const { earliestEditableDay } = await import('../src/utils/lunchVisits.js');
    expect(earliestEditableDay('2026-12-14')).toBe('2026-12-07'); // 월
    expect(earliestEditableDay('2026-12-16')).toBe('2026-12-07'); // 수
    expect(earliestEditableDay('2026-12-18')).toBe('2026-12-07'); // 금
    expect(earliestEditableDay('2026-12-19')).toBe('2026-12-07'); // 토
    expect(earliestEditableDay('2026-12-20')).toBe('2026-12-07'); // 일
    expect(earliestEditableDay('2026-12-21')).toBe('2026-12-14'); // 다음 월
  });
});
