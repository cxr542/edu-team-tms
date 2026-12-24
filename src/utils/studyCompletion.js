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

export function coverage(progress, pages) {
  if (progress?.done) return 1;
  return Math.min(1, Math.max((progress?.read?.length || 0) / pages, watchedRatio(progress)));
}

export const meetsRule = (progress, pages) =>
  (progress?.read?.length || 0) >= neededPages(pages) || watchedRatio(progress) >= COMPLETE_RATIO - 1e-9;
