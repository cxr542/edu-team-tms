import { useCallback, useEffect, useState } from 'react';
import { createStudyApi } from '../utils/studyApi.js';

export const studyStore = createStudyApi((...args) => fetch(...args));

const EMPTY = { lectures: [], lab: [], progress: {}, me: null, names: {}, learners: [] };

export function useStudyRoom() {
  const [state, setState] = useState({ loading: true, error: '', needsLogin: false, ...EMPTY });

  const reload = useCallback(async () => {
    try {
      const room = await studyStore.loadRoom();
      setState({ loading: false, error: '', needsLogin: false, ...room });
    } catch (err) {
      const needsLogin = err.code === 'learner-login';
      // 로그아웃하면 앞사람의 진도와 글이 남지 않게 비운다.
      setState((s) => ({ ...s, ...(needsLogin ? EMPTY : null), loading: false, needsLogin, error: needsLogin ? '' : err.message }));
    }
  }, []);

  useEffect(() => {
    reload();
  }, [reload]);

  return { ...state, reload };
}
