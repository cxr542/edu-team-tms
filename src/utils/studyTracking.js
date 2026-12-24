/** 강의 화면이 학습 시간을 재는 도구. 판정은 서버가 한다(studyCompletion.js). */
import { meetsRule, mergeRanges, READ_SECONDS } from './studyCompletion.js';

/** 화면이 보이는 1초마다 tick. 그 쪽이 처음으로 기준을 채운 순간만 true. */
export function createDwellTimer(seconds = READ_SECONDS) {
  const spent = new Map();
  return {
    tick(page) {
      const next = (spent.get(page) || 0) + 1;
      spent.set(page, next);
      return next === seconds;
    },
    pages: () => [...spent].filter(([, n]) => n >= seconds).map(([page]) => page).sort((a, b) => a - b),
  };
}

/** 영상의 재생 위치를 받아 실제로 재생한 구간만 모은다. 건너뛴 곳은 세지 않는다. */
export function createWatchTracker() {
  let ranges = [];
  let last = null;
  return {
    time(t, rate = 1) {
      // 재생 중 위치 알림은 1초 안쪽으로 온다. 배속의 두 배보다 멀면 건너뛴 것이다.
      if (last !== null && t > last && t - last <= 2 * rate) ranges = mergeRanges([...ranges, [last, t]]);
      last = t;
    },
    jump() {
      last = null;
    },
    ranges: () => ranges.map((r) => [...r]),
  };
}

/** 실패한 저장을 기억해 두었다가 다시 보낸다. work 는 부를 때마다 그때까지의 전부를 보내야 한다. */
export function createSaver() {
  const failed = new Map();
  const save = async (key, work) => {
    try {
      const row = await work();
      failed.delete(key);
      return row;
    } catch (err) {
      failed.set(key, work);
      throw err;
    }
  };
  return {
    save,
    async retry() {
      const results = await Promise.allSettled([...failed].map(([key, work]) => save(key, work)));
      return results.filter((r) => r.status === 'fulfilled').map((r) => r.value);
    },
    pending: () => failed.size,
  };
}

/** 영상 탭을 골랐어도 그 언어에 영상이 없으면 슬라이드가 보인다. */
export const showsVideo = (tab, videoId) => tab === 'video' && Boolean(videoId);

/** 다 봤는데 서버가 완료로 하지 않았으면, 화면이 모르는 퀴즈가 그사이 생긴 것이다. */
export const missesQuiz = (row, lecture) => !row.done && !lecture.hasQuiz && meetsRule(row, lecture.pages);
