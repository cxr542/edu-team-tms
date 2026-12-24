import { describe, expect, it } from 'vitest';
import { createDwellTimer, createSaver, createWatchTracker, showsVideo } from '../src/utils/studyTracking.js';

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

describe('saver', () => {
  it('keeps a failed save and sends it again until it works', async () => {
    const saver = createSaver();
    let online = false;
    const work = async () => {
      if (!online) throw new Error('down');
      return { read: [3] };
    };
    await expect(saver.save('read:s', work)).rejects.toThrow('down');
    expect(await saver.retry()).toEqual([]);
    expect(saver.pending()).toBe(1);
    online = true;
    expect(await saver.retry()).toEqual([{ read: [3] }]);
    expect(saver.pending()).toBe(0);
  });
});

describe('which material is on screen', () => {
  it('shows slides when the chosen language has no video', () => {
    expect(showsVideo('video', 'v')).toBe(true);
    expect(showsVideo('video', null)).toBe(false);
    expect(showsVideo('slides', 'v')).toBe(false);
  });
});
