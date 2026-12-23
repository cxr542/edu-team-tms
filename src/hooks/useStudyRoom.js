import { useCallback, useEffect, useState } from 'react';
import { createStudyApi } from '../utils/studyApi.js';

export const studyStore = createStudyApi((...args) => fetch(...args));

export function useStudyRoom() {
  const [state, setState] = useState({ loading: true, error: '', needsLogin: false, lectures: [], lab: [], progress: {} });

  const reload = useCallback(async () => {
    try {
      const room = await studyStore.loadRoom();
      setState({ loading: false, error: '', needsLogin: false, ...room });
    } catch (err) {
      const needsLogin = err.code === 'learner-login';
      setState((s) => ({ ...s, loading: false, needsLogin, error: needsLogin ? '' : err.message }));
    }
  }, []);

  useEffect(() => {
    reload();
  }, [reload]);

  return { ...state, reload };
}
