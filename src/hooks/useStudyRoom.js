import { useEffect, useMemo, useState } from 'react';
import { createStudyApi } from '../utils/studyApi.js';
import { createRoomController, EMPTY_ROOM } from '../utils/studyRoomSession.js';

export const studyStore = createStudyApi((...args) => fetch(...args));

export function useStudyRoom() {
  const [state, setState] = useState({ loading: true, error: '', needsLogin: false, ...EMPTY_ROOM });
  const { reload, signOut, logout } = useMemo(() => createRoomController(studyStore, setState), []);

  useEffect(() => {
    // 진도 저장처럼 화면 안쪽의 요청에서 로그인이 끊겨도 로그인 화면으로 간다.
    const off = studyStore.onSignedOut(signOut);
    // 보는 중에 과정에서 빠지면 어느 요청이든 거부된다. 다시 읽어 볼 수 없는 강의를 화면에서 내린다.
    const offDenied = studyStore.onLectureDenied(reload);
    reload();
    return () => {
      off();
      offDenied();
    };
  }, [reload, signOut]);

  return { ...state, reload, logout };
}
