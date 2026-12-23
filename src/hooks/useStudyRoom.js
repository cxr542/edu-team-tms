import { useCallback, useEffect, useState } from 'react';
import { createStudyApi } from '../utils/studyApi.js';

export const studyStore = createStudyApi((...args) => fetch(...args));

export function useStudyRoom() {
  const [state, setState] = useState({ loading: true, error: '', lectures: [], lab: [], progress: {} });

  const reload = useCallback(async () => {
    try {
      const room = await studyStore.loadRoom();
      setState({ loading: false, error: '', ...room });
    } catch (err) {
      setState((s) => ({ ...s, loading: false, error: err.message }));
    }
  }, []);

  useEffect(() => {
    reload();
  }, [reload]);

  return { ...state, reload };
}
