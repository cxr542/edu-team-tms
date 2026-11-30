import { describe, expect, it } from 'vitest';
import {
  canRender,
  confirmAndNext,
  confirmedCount,
  editScript,
  goPrev,
  goTo,
  initReview,
  markDownloaded,
  shouldWarnBeforeUnload,
} from '../src/utils/studioReview.js';

const slides = [1, 2, 3].map((i) => ({ index: i, has_notes: i === 2, script: `대본${i}` }));

describe('studioReview', () => {
  it('cannot render until every slide is confirmed, including empty ones', () => {
    let s = initReview(slides);
    s = editScript(s, 2, '');
    s = confirmAndNext(s); s = confirmAndNext(s);
    expect(canRender(s)).toBe(false); expect(confirmedCount(s)).toBe(2);
    s = confirmAndNext(s);
    expect(canRender(s)).toBe(true);
  });

  it('editing a confirmed slide keeps it confirmed and keeps the edit', () => {
    let s = confirmAndNext(initReview(slides));
    s = editScript(goTo(s, 0), 0, '고친 대본');
    expect(s.confirmed[0]).toBe(true); expect(s.scripts[0]).toBe('고친 대본');
  });

  it('confirmAndNext jumps to the next unconfirmed slide', () => {
    let s = confirmAndNext(goTo(initReview(slides), 1));
    expect(s.current).toBe(2);
    s = confirmAndNext(s);
    expect(s.current).toBe(0);
  });

  it('warns before unload only while there is unsaved work', () => {
    let s = initReview(slides);
    expect(shouldWarnBeforeUnload(s)).toBe(true);
    expect(shouldWarnBeforeUnload(markDownloaded(s))).toBe(false);
  });

  it('initReview fills scripts with empty strings for missing script and starts clean', () => {
    const s = initReview([{ index: 1, has_notes: false }, { index: 2, has_notes: true, script: '둘' }]);
    expect(s.scripts).toEqual(['', '둘']);
    expect(s.confirmed).toEqual([false, false]);
    expect(s.current).toBe(0);
    expect(s.edited).toBe(false);
    expect(s.downloaded).toBe(false);
  });

  it('confirmAndNext stays on the last slide when every slide is confirmed', () => {
    let s = initReview(slides);
    s = confirmAndNext(s); s = confirmAndNext(s); s = confirmAndNext(s);
    expect(s.confirmed).toEqual([true, true, true]);
    expect(s.current).toBe(2);
  });

  it('goTo clamps to the valid range and goPrev stops at 0', () => {
    let s = initReview(slides);
    expect(goTo(s, 99).current).toBe(2);
    expect(goTo(s, -5).current).toBe(0);
    expect(goPrev(s).current).toBe(0);
    expect(goPrev(goTo(s, 2)).current).toBe(1);
  });

  it('editScript sets edited and does not mutate the input state', () => {
    const s = initReview(slides);
    const next = editScript(s, 1, '새 대본');
    expect(next.edited).toBe(true);
    expect(next.scripts[1]).toBe('새 대본');
    expect(s.edited).toBe(false);
    expect(s.scripts[1]).toBe('대본2');
    expect(s.scripts).not.toBe(next.scripts);
  });

  it('confirmAndNext and markDownloaded do not mutate the input state', () => {
    const s = initReview(slides);
    const c = confirmAndNext(s);
    expect(s.confirmed).toEqual([false, false, false]);
    expect(s.current).toBe(0);
    const d = markDownloaded(s);
    expect(s.downloaded).toBe(false);
    expect(d.downloaded).toBe(true);
    expect(c.confirmed).not.toBe(s.confirmed);
  });

  it('empty slide list cannot render and has no confirmed slides', () => {
    const s = initReview([]);
    expect(canRender(s)).toBe(false);
    expect(confirmedCount(s)).toBe(0);
    expect(shouldWarnBeforeUnload(s)).toBe(false);
  });
});
