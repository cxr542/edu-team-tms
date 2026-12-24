import { describe, expect, it } from 'vitest';
import { createDwellTimer, createWatchTracker } from '../src/utils/studyTracking.js';

describe('dwell timer', () => {
  it('marks a page read once, after ten visible seconds added over visits', () => {
    const dwell = createDwellTimer(10);
    for (let i = 0; i < 9; i += 1) expect(dwell.tick(1)).toBe(false);
    dwell.tick(2);
    expect(dwell.tick(1)).toBe(true);
    expect(dwell.tick(1)).toBe(false);
    expect(dwell.pages()).toEqual([1]);
  });
});

describe('watch tracker', () => {
  it('counts only what was really played', () => {
    const watch = createWatchTracker();
    [0, 1, 2, 3].forEach((t) => watch.time(t, 1));
    watch.jump();
    [90, 91].forEach((t) => watch.time(t, 1));
    watch.time(98, 1); // jump 없이 멀리 가도 세지 않는다
    expect(watch.ranges()).toEqual([[0, 3], [90, 91]]);
  });
});
