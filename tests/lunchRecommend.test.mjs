import { describe, expect, it } from 'vitest';
import { LUNCH_PRICE_OVER, LUNCH_PRICE_UNKNOWN, LUNCH_PRICE_WITHIN } from '../src/constants/lunchPick.js';
import {
  buildHistoryExcludeIds,
  filterSpots,
  balanceKakaoWeights,
  kakaoPlaceToSpot,
  mergeKakaoIntoCatalog,
  pickWeightedRandom,
  pickWithPricePriority,
  recommendLunch,
  recommendLunchV2,
  scoreLunchSpot,
  spotMatchesFilters,
} from '../src/utils/lunchRecommend.js';

const spots = [
  { id: 'a', name: 'A', category: '한식', priceLevel: 1, walkMinutes: 5, tags: ['fast'], weight: 1 },
  { id: 'b', name: 'B', category: '일식', priceLevel: 2, walkMinutes: 10, tags: ['group'], weight: 2 },
  { id: 'c', name: 'C', category: '분식', priceLevel: 1, walkMinutes: 3, tags: ['fast', 'solo'], weight: 1 },
];

describe('spotMatchesFilters', () => {
  it('filters by lunch allowance tier and walk', () => {
    const f = { priceLevel: 1, maxWalkMinutes: 5, tags: [], excludeIds: new Set() };
    expect(spotMatchesFilters(spots[0], f)).toBe(true);
    expect(spotMatchesFilters(spots[1], f)).toBe(false);
  });

  it('price tier 2 excludes tier 1 only', () => {
    const f = { priceLevel: 2, maxWalkMinutes: 0, tags: [], excludeIds: new Set() };
    expect(spotMatchesFilters(spots[1], f)).toBe(true);
    expect(spotMatchesFilters(spots[0], f)).toBe(false);
  });

  it('식대 이내 filter includes unknown price tier', () => {
    const unknown = {
      id: 'u',
      name: 'U',
      category: '한식',
      priceLevel: LUNCH_PRICE_UNKNOWN,
      walkMinutes: 5,
      tags: [],
    };
    const f = { priceLevel: 1, maxWalkMinutes: 0, tags: [], excludeIds: new Set() };
    expect(spotMatchesFilters(unknown, f)).toBe(true);
    expect(spotMatchesFilters(spots[1], f)).toBe(false);
  });

  it('requires all tags', () => {
    const f = { priceLevel: 0, maxWalkMinutes: 0, tags: ['fast', 'solo'], excludeIds: new Set() };
    expect(spotMatchesFilters(spots[2], f)).toBe(true);
    expect(spotMatchesFilters(spots[0], f)).toBe(false);
  });
});

describe('pickWeightedRandom', () => {
  it('returns unique picks', () => {
    const picks = pickWeightedRandom(spots, 3, () => 0.1);
    expect(picks).toHaveLength(3);
    expect(new Set(picks.map((p) => p.id)).size).toBe(3);
  });
});

describe('pickWithPricePriority', () => {
  it('prefers 식대 이내 when filter is 전체 and enough candidates', () => {
    const pool = [
      ...spots.filter((s) => s.priceLevel === LUNCH_PRICE_WITHIN),
      { id: 'd', name: 'D', category: '한식', priceLevel: 1, walkMinutes: 4, tags: [], weight: 1 },
      { id: 'b', name: 'B', category: '일식', priceLevel: 2, walkMinutes: 10, tags: ['group'], weight: 100 },
    ];
    const picks = pickWithPricePriority(pool, 0, 3, () => 0.99);
    expect(picks).toHaveLength(3);
    expect(picks.every((p) => p.priceLevel === LUNCH_PRICE_WITHIN)).toBe(true);
  });

  it('fills with 초과 only when 이내 picks are fewer than count', () => {
    const picks = pickWithPricePriority(spots, 0, 3, () => 0.5);
    expect(picks.filter((p) => p.priceLevel === LUNCH_PRICE_WITHIN).length).toBe(2);
    expect(picks.some((p) => p.priceLevel === LUNCH_PRICE_OVER)).toBe(true);
  });

  it('falls back to 초과 when no 이내 in pool', () => {
    const onlyOver = spots.filter((s) => s.priceLevel === LUNCH_PRICE_OVER);
    const picks = pickWithPricePriority(onlyOver, 0, 1, () => 0.5);
    expect(picks[0].priceLevel).toBe(LUNCH_PRICE_OVER);
  });
});

describe('recommendLunch', () => {
  it('returns primary and alternatives', () => {
    const r = recommendLunch(spots, { priceLevel: 0, maxWalkMinutes: 0, tags: [], excludeIds: new Set() }, new Set(), () => 0.5);
    expect(r.primary).toBeTruthy();
    expect(r.alternatives.length).toBeLessThanOrEqual(2);
    expect(r.poolSize).toBe(3);
    expect(r.primary.priceLevel).toBe(LUNCH_PRICE_WITHIN);
  });

  it('default filter tier is 식대 이내 only', () => {
    const r = recommendLunch(
      spots,
      { priceLevel: LUNCH_PRICE_WITHIN, maxWalkMinutes: 0, tags: [], excludeIds: new Set() },
      new Set(),
      () => 0.5
    );
    expect(r.primary?.priceLevel).toBe(LUNCH_PRICE_WITHIN);
    expect(r.poolSize).toBe(2);
  });

  it('empty when all excluded', () => {
    const r = recommendLunch(
      spots,
      { priceLevel: 0, maxWalkMinutes: 0, tags: [], excludeIds: new Set(['a', 'b', 'c']) },
      new Set()
    );
    expect(r.primary).toBeNull();
    expect(r.poolSize).toBe(0);
  });
});

describe('buildHistoryExcludeIds', () => {
  it('excludes recent visits', () => {
    const now = new Date().toISOString();
    const old = new Date(Date.now() - 20 * 86400000).toISOString();
    const ex = buildHistoryExcludeIds(['a', 'b'], { a: now, b: old }, 7);
    expect(ex.has('a')).toBe(true);
    expect(ex.has('b')).toBe(false);
  });
});

describe('kakaoPlaceToSpot', () => {
  it('marks price as unknown not over', () => {
    const spot = kakaoPlaceToSpot({
      id: '1',
      name: '지리산식당',
      category: '한식',
      walkMinutes: 5,
      mapUrl: 'https://example.com',
    });
    expect(spot.priceLevel).toBe(LUNCH_PRICE_UNKNOWN);
  });
});

describe('filterSpots', () => {
  it('applies combined filters', () => {
    const list = filterSpots(spots, {
      priceLevel: 1,
      maxWalkMinutes: 6,
      tags: ['fast'],
      excludeIds: new Set(),
    });
    expect(list.map((s) => s.id).sort()).toEqual(['a', 'c']);
  });
});

describe('mergeKakaoIntoCatalog', () => {
  const team = [
    { id: 't1', name: '여의도 순대국', weight: 1, mapUrl: 'http://place.map.kakao.com/111' },
    { id: 't2', name: '백반마을', weight: 1 },
  ];
  const kakao = (id, name, url) => ({ id: `kakao-${id}`, name, weight: 0.5, source: 'kakao', mapUrl: url });

  it('같은 이름(공백 무시)이나 같은 카카오 장소는 팀 목록 것만 남긴다', () => {
    const out = mergeKakaoIntoCatalog(team, [
      kakao('1', '여의도순대국', 'http://place.map.kakao.com/999'),
      kakao('2', '다른이름', 'http://place.map.kakao.com/111'),
      kakao('3', '새식당', 'http://place.map.kakao.com/333'),
    ]);
    expect(out.map((s) => s.id)).toEqual(['t1', 't2', 'kakao-3']);
  });

  it('뽑을 후보 안에서 카카오 식당 가중치 합은 팀 식당 합의 30% 이하', () => {
    const many = Array.from({ length: 45 }, (_, i) => kakao(`n${i}`, `식당${i}`, ''));
    const pool = balanceKakaoWeights(mergeKakaoIntoCatalog(team, many));
    const kakaoWeight = pool.filter((s) => s.source === 'kakao').reduce((a, s) => a + s.weight, 0);
    expect(pool).toHaveLength(47);
    expect(kakaoWeight).toBeCloseTo(0.6, 9);
    // 이미 충분히 낮으면 그대로, 팀 식당이 없으면 그대로
    const few = [...team, kakao('x', '한곳', '')].map((s) => ({ ...s, weight: s.source ? 0.1 : 1 }));
    expect(balanceKakaoWeights(few)).toBe(few);
    const onlyKakao = [kakao('y', 'a', ''), kakao('z', 'b', '')];
    expect(balanceKakaoWeights(onlyKakao)).toBe(onlyKakao);
  });

  it('카카오 결과가 없으면 팀 목록 그대로', () => {
    expect(mergeKakaoIntoCatalog(team, [])).toBe(team);
  });
});

const NOW = new Date('2026-07-20T03:00:00.000Z');
const daysAgo = (n) => new Date(NOW.getTime() - n * 86400000).toISOString();
const ALL = { priceLevel: 0, maxWalkMinutes: 0, tags: [], excludeIds: new Set() };
const menuSpot = (id, priceWon, extra = {}) => ({
  id,
  name: id,
  category: '한식',
  walkMinutes: 5,
  tags: [],
  menus: [{ name: `${id} 메뉴`, priceWon }],
  ...extra,
});

describe('scoreLunchSpot', () => {
  it('식대 이내 대표 메뉴가 13,000원에 가까울수록 높다', () => {
    const near = scoreLunchSpot({ ...menuSpot('a', 12500), priceLevel: 1, representativeMenu: { priceWon: 12500 } }, { now: NOW });
    const far = scoreLunchSpot({ ...menuSpot('b', 6000), priceLevel: 1, representativeMenu: { priceWon: 6000 } }, { now: NOW });
    expect(near.score).toBeGreaterThan(far.score);
  });

  it('오래 안 간 곳·가까운 곳·선택 태그를 가산하고 이유를 문장으로 준다', () => {
    const spot = { id: 'a', category: '한식', priceLevel: 1, walkMinutes: 5, tags: ['noodle'] };
    const r = scoreLunchSpot(spot, {
      now: NOW,
      tags: ['noodle'],
      visitStats: { a: { lastVisitedAt: daysAgo(9), visitCount: 1, recentCount: 1 } },
    });
    const recent = scoreLunchSpot(spot, { now: NOW, visitStats: { a: { lastVisitedAt: daysAgo(1), visitCount: 1 } } });
    expect(r.score).toBeGreaterThan(recent.score);
    expect(r.reasons.length).toBeGreaterThanOrEqual(2);
    expect(r.reasons.length).toBeLessThanOrEqual(3);
    expect(r.reasons).toContain('9일 미방문');
    expect(r.reasons).toContain('면/국물 태그');
  });

  it('최근 30일 5회 이상·같은 카테고리 반복은 감점', () => {
    const spot = { id: 'a', category: '한식', priceLevel: 1, walkMinutes: 5 };
    const base = scoreLunchSpot(spot, { now: NOW }).score;
    const often = scoreLunchSpot(spot, {
      now: NOW,
      visitStats: { a: { lastVisitedAt: daysAgo(30), visitCount: 5, recentCount: 5 } },
    }).score;
    expect(often).toBeLessThan(base);
    expect(scoreLunchSpot(spot, { now: NOW, recentCategories: new Set(['한식']) }).score).toBeLessThan(base);
  });

  it('점수 요인이 없어도 이유가 한 줄은 있다', () => {
    const r = scoreLunchSpot({ id: 'a', category: '한식', priceLevel: 0, walkMinutes: 30 }, {
      now: NOW,
      visitStats: { a: { lastVisitedAt: daysAgo(0), visitCount: 1 } },
    });
    expect(r.reasons.length).toBe(1);
  });
});

describe('recommendLunchV2', () => {
  it('식대 이내 1~2곳과 초과 1곳을 함께 주고 카드마다 이유가 있다', () => {
    const list = [menuSpot('in1', 9000), menuSpot('in2', 11000), menuSpot('in3', 8000), menuSpot('over1', 15000), menuSpot('over2', 16000)];
    const r = recommendLunchV2(list, ALL, { now: NOW, random: () => 0.3 });
    expect(r.within).toHaveLength(2);
    expect(r.over).toHaveLength(1);
    expect(r.unknown).toHaveLength(0);
    expect(r.poolSize).toBe(5);
    for (const s of [...r.within, ...r.over]) expect(s.reasons.length).toBeGreaterThan(0);
  });

  it('menus 없는 카카오 식당은 초과가 아니라 가격 미확인', () => {
    const kakao = kakaoPlaceToSpot({ id: '9', name: '카카오집', category: '한식', walkMinutes: 3 });
    const r = recommendLunchV2([kakao, menuSpot('over', 15000)], ALL, { now: NOW });
    expect(r.unknown.map((s) => s.id)).toEqual(['kakao-9']);
    expect(r.over.map((s) => s.id)).toEqual(['over']);
    expect(r.within).toHaveLength(0);
  });

  it('방문 기록 후 7일 안에는 다시 추천하지 않는다', () => {
    const list = [menuSpot('a', 9000), menuSpot('b', 9000)];
    const history = { a: new Date().toISOString() };
    const excludeIds = buildHistoryExcludeIds(Object.keys(history), history, 7);
    const r = recommendLunchV2(list, { ...ALL, excludeIds }, {});
    expect(r.within.map((s) => s.id)).toEqual(['b']);
  });

  it('active: false 식당은 빠지고, active: false 메뉴는 대표 메뉴가 되지 않는다', () => {
    const closed = menuSpot('closed', 9000, { active: false });
    const soldOut = menuSpot('x', 9000, {
      menus: [
        { name: '단종', priceWon: 9000, active: false },
        { name: '정식', priceWon: 15000 },
      ],
    });
    const r = recommendLunchV2([closed, soldOut], ALL, { now: NOW });
    expect(r.poolSize).toBe(1);
    expect(r.within).toHaveLength(0);
    expect(r.over[0].representativeMenu.name).toBe('정식');
  });

  it('식당이 많이 섞인 카카오 후보는 팀 식당을 밀어내지 않는다', () => {
    const team = [{ id: 't', name: 't', category: '한식', priceLevel: 0, walkMinutes: 12, weight: 1 }];
    const kakao = Array.from({ length: 20 }, (_, i) =>
      kakaoPlaceToSpot({ id: `${i}`, name: `k${i}`, category: '분식', walkMinutes: 1 })
    );
    const r = recommendLunchV2([...team, ...kakao], ALL, { now: NOW, random: () => 0 });
    expect(r.unknown.map((s) => s.id)).toContain('t');
  });
});
