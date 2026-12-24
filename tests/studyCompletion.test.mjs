import { describe, expect, it } from 'vitest';
import { coverage, meetsRule, mergeRanges, neededPages, watchedRatio } from '../src/utils/studyCompletion.js';

const watched = { ko: { duration: 100, ranges: [[0, 30]] }, en: { duration: 50, ranges: [[0, 20], [10, 25]] } };
const video = (end) => ({ watched: { ko: { duration: 100, ranges: [[0, end]] } } });

describe('completion rules', () => {
  it('needs 80% of the pages, rounded up', () => {
    expect(neededPages(3)).toBe(3);
    expect(neededPages(10)).toBe(8);
    expect(meetsRule({ read: [1, 2] }, 3)).toBe(false);
    expect(meetsRule({ read: [1, 2, 3] }, 3)).toBe(true);
  });

  it('merges played ranges and takes the best language', () => {
    expect(mergeRanges([[10, 20], [0, 5], [5.3, 8], [15, 25]])).toEqual([[0, 8], [10, 25]]);
    expect(watchedRatio({ watched })).toBe(0.5);
  });

  it('counts read pages or video, never pages that were only shown', () => {
    expect(coverage(undefined, 3)).toBe(0);
    expect(coverage({ seen: [1, 2, 3] }, 3)).toBe(0);
    expect(coverage({ read: [1], watched }, 4)).toBe(0.5);
    expect(coverage({ done: true }, 4)).toBe(1);
    expect(meetsRule(video(80), 3)).toBe(true);
    expect(meetsRule(video(79.9), 3)).toBe(false);
  });
});
