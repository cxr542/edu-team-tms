import { describe, expect, it } from 'vitest';
import {
  canRender,
  lectureVideoFilename,
  prepareProgressLabel,
  renderProgressLabel,
  isRetryableRenderFailure,
  renderRecoveryAction,
  confirmAll,
  confirmAndNext,
  confirmedCount,
  unconfirmedCount,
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
  it('confirmAndNext on an empty state leaves it empty and not renderable', () => {
    const s = confirmAndNext(initReview([]));
    expect(s.confirmed).toEqual([]);
    expect(s.current).toBe(0);
    expect(canRender(s)).toBe(false);
    expect(canRender(confirmAndNext(initReview([])))).toBe(false);
  });

  it('editScript ignores out-of-range indexes', () => {
    const s = initReview(slides);
    expect(editScript(s, 3, 'x')).toEqual(s);
    expect(editScript(s, -1, 'x')).toEqual(s);
    expect(editScript(s, 3, 'x').edited).toBe(false);
  });

  it('editScript stores non-string text as a string', () => {
    const s = initReview(slides);
    expect(editScript(s, 0, undefined).scripts[0]).toBe('');
    expect(editScript(s, 0, null).scripts[0]).toBe('');
    expect(editScript(s, 0, 42).scripts[0]).toBe('42');
  });

  it('editScript clears downloaded so the unload warning returns', () => {
    const d = markDownloaded(initReview(slides));
    expect(d.downloaded).toBe(true);
    const e = editScript(d, 0, '수정');
    expect(e.downloaded).toBe(false);
    expect(shouldWarnBeforeUnload(e)).toBe(true);
  });

  it('re-confirming with all slides confirmed from a non-last index moves to the last index', () => {
    let s = initReview(slides);
    s = confirmAndNext(confirmAndNext(confirmAndNext(s)));
    s = goTo(s, 0);
    s = confirmAndNext(s);
    expect(s.confirmed).toEqual([true, true, true]);
    expect(s.current).toBe(2);
  });
});

describe('studio page helpers', () => {
  it('builds the download filename', () => {
    expect(lectureVideoFilename('CMP 소개.pptx')).toBe('CMP 소개-강의영상.mp4');
    expect(lectureVideoFilename('a.PPTX')).toBe('a-강의영상.mp4');
    expect(lectureVideoFilename('')).toBe('강의-강의영상.mp4');
  });
  it('labels prepare progress', () => {
    expect(prepareProgressLabel({ progress: 0.5, slides: [1, 2, 3, 4] })).toBe('슬라이드 그림과 대본을 만드는 중… (50%)');
    expect(prepareProgressLabel({ progress: 0.256 })).toBe('슬라이드 그림과 대본을 만드는 중… (26%)');
    expect(prepareProgressLabel(null)).toBe('슬라이드 그림과 대본을 만드는 중… (0%)');
  });
  it('labels render progress', () => {
    expect(renderProgressLabel({ progress: 0.5 })).toBe('음성과 영상을 만드는 중… (50%)');
    expect(renderProgressLabel(null)).toBe('음성과 영상을 만드는 중… (0%)');
  });
  it('detects retryable render failures', () => {
    expect(isRetryableRenderFailure({ code: 'job_failed', detail: 'tts_failed' })).toBe(true);
    expect(isRetryableRenderFailure({ code: 'job_failed', detail: 'render_failed' })).toBe(true);
    expect(isRetryableRenderFailure({ code: 'job_failed', detail: 'x' })).toBe(false);
    expect(isRetryableRenderFailure({ code: 'connection' })).toBe(false);
  });
});

describe('renderRecoveryAction', () => {
  it('sends scripts_ready back to review so the admin can press render again', () => {
    expect(renderRecoveryAction('scripts_ready')).toBe('back_to_review');
  });
  it('offers a reset for any other unexpected status', () => {
    expect(renderRecoveryAction('queued')).toBe('reset');
    expect(renderRecoveryAction('preparing')).toBe('reset');
    expect(renderRecoveryAction(undefined)).toBe('reset');
  });
});


describe('confirmAll', () => {
  it('confirms every remaining slide, keeps the current slide and the edits', () => {
    let s = initReview(slides);
    s = editScript(s, 1, '고친 대본');
    s = confirmAndNext(s); // slide 1 confirmed, now on slide 2
    const all = confirmAll(s);
    expect(all.confirmed).toEqual([true, true, true]);
    expect(canRender(all)).toBe(true);
    expect(all.current).toBe(s.current);
    expect(all.scripts).toEqual(s.scripts);
    expect(all.edited).toBe(true);
  });

  it('counts the slides still waiting for confirmation', () => {
    let s = initReview(slides);
    expect(unconfirmedCount(s)).toBe(3);
    s = confirmAndNext(s);
    expect(unconfirmedCount(s)).toBe(2);
    expect(unconfirmedCount(confirmAll(s))).toBe(0);
  });

  it('is a no-op for an empty deck, so the render gate stays closed', () => {
    const empty = initReview([]);
    const out = confirmAll(empty);
    expect(canRender(out)).toBe(false);
    expect(out.confirmed).toEqual([]);
    expect(unconfirmedCount(out)).toBe(0);
  });

  it('does not mutate its input', () => {
    const s = initReview(slides);
    const before = JSON.stringify(s);
    confirmAll(s);
    expect(JSON.stringify(s)).toBe(before);
  });
});
