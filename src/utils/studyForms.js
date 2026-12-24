/** 학습실 입력 화면에서 쓰는 도구. */

/** 앞선 저장이 끝나기 전에 다시 누르면 무시한다. 실행했으면 true. */
export function createSingleFlight() {
  let busy = false;
  return async (work) => {
    if (busy) return false;
    busy = true;
    try {
      await work();
      return true;
    } finally {
      busy = false;
    }
  };
}

/** 「이어서 학습」이 열 쪽. 마지막에 본 쪽이 없으면(예전 기록) 가장 뒤에 본 쪽. */
export function resumePage(progress, pages) {
  return Math.min(progress?.lastPage || progress?.seen?.at(-1) || 1, pages);
}
