import { useCallback, useEffect, useState } from 'react';
import { LUNCH_HISTORY_KEY } from '../constants/lunchPick';
import { normalizeHistory, recordVisit, undoVisit } from '../utils/lunchHistory';

/** @returns {import('../utils/lunchHistory').LunchHistory} v1 문자열 값은 읽을 때 v2 로 바꾼다 */
function readHistory() {
  try {
    const raw = localStorage.getItem(LUNCH_HISTORY_KEY);
    if (!raw) return {};
    return normalizeHistory(JSON.parse(raw));
  } catch {
    return {};
  }
}

export function useLunchHistory() {
  const [history, setHistory] = useState(readHistory);

  useEffect(() => {
    const onStorage = (e) => {
      if (e.key === LUNCH_HISTORY_KEY) setHistory(readHistory());
    };
    window.addEventListener('storage', onStorage);
    return () => window.removeEventListener('storage', onStorage);
  }, []);

  const markVisited = useCallback((spotId) => {
    if (!spotId) return;
    setHistory((prev) => {
      const next = recordVisit(prev, spotId);
      localStorage.setItem(LUNCH_HISTORY_KEY, JSON.stringify(next));
      return next;
    });
  }, []);

  /** "여기 갈래요" 취소 — 오늘 표시한 방문만 되돌린다 */
  const unmarkVisited = useCallback((spotId) => {
    if (!spotId) return;
    setHistory((prev) => {
      const next = undoVisit(prev, spotId);
      if (next !== prev) localStorage.setItem(LUNCH_HISTORY_KEY, JSON.stringify(next));
      return next;
    });
  }, []);

  const clearHistory = useCallback(() => {
    localStorage.removeItem(LUNCH_HISTORY_KEY);
    setHistory({});
  }, []);

  return { history, markVisited, unmarkVisited, clearHistory };
}
