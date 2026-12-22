import { useCallback, useEffect, useState } from 'react';
import { TEAM_KPI_MEMBERS } from '../constants/kpiMembers.js';
import { createStudyStore } from '../utils/studyStore.js';
import { createIdbBackend } from '../utils/studyIdb.js';

export const studyStore = createStudyStore(createIdbBackend());

async function loadRoom() {
  const [lectures, lab] = await Promise.all([studyStore.listLectures(), studyStore.listLab()]);
  const progress = {};
  await Promise.all(
    lectures.flatMap((l) =>
      TEAM_KPI_MEMBERS.map(async (m) => {
        progress[`${l.id}:${m.code}`] = await studyStore.getProgress(l.id, m.code);
      })
    )
  );
  return { lectures, lab, progress };
}

export function useStudyRoom() {
  const [state, setState] = useState({ loading: true, error: '', lectures: [], lab: [], progress: {} });

  const reload = useCallback(async () => {
    try {
      const room = await loadRoom();
      setState({ loading: false, error: '', ...room });
    } catch {
      setState((s) => ({ ...s, loading: false, error: '저장된 자료를 읽지 못했습니다. 브라우저의 저장 설정을 확인해 주세요.' }));
    }
  }, []);

  useEffect(() => {
    reload();
  }, [reload]);

  return { ...state, reload };
}
