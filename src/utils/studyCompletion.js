/** 강의 완료 판정. 화면과 서버가 함께 쓴다. */
export const COMPLETE_RATIO = 0.8;
export const READ_SECONDS = 10;
const GAP = 0.5; // 재생 위치 기록 사이의 틈은 이어 붙인다

export const neededPages = (pages) => Math.ceil(pages * COMPLETE_RATIO);

export function mergeRanges(ranges) {
  const out = [];
  for (const [start, end] of [...ranges].sort((a, b) => a[0] - b[0])) {
    const last = out.at(-1);
    if (last && start - last[1] <= GAP) last[1] = Math.max(last[1], end);
    else out.push([start, end]);
  }
  return out;
}

/** 영상은 언어마다 길이가 달라 따로 재고, 가장 많이 본 언어를 쓴다. */
export const watchedRatio = (progress) =>
  Math.max(0, ...Object.values(progress?.watched || {}).map(({ duration, ranges }) =>
    Math.min(1, mergeRanges(ranges).reduce((sum, [start, end]) => sum + end - start, 0) / duration)));

/** 퀴즈가 있는 강의는 통과 전에는 다 봐도 100%가 아니다. */
export function coverage(progress, pages, hasQuiz = false) {
  if (progress?.done) return 1;
  const max = hasQuiz && !progress?.quiz?.passed ? 0.99 : 1;
  return Math.min(max, Math.max((progress?.read?.length || 0) / pages, watchedRatio(progress)));
}

/** 평균 진도(%). 끝나지 않은 것이 하나라도 있으면 반올림해도 100이 되지 않는다. */
export function percentOf(ratios) {
  if (ratios.length === 0) return 0;
  const percent = Math.round((ratios.reduce((a, b) => a + b, 0) / ratios.length) * 100);
  return ratios.every((r) => r >= 1) ? percent : Math.min(99, percent);
}

export const meetsRule = (progress, pages) =>
  (progress?.read?.length || 0) >= neededPages(pages) || watchedRatio(progress) >= COMPLETE_RATIO - 1e-9;
