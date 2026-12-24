/**
 * 학습실 화면의 로그인 상태. 로그아웃하거나 로그인이 끊기면 앞사람의 자료를 바로 비우고,
 * 그보다 먼저 보낸 요청의 늦은 응답은 버린다.
 */
export const EMPTY_ROOM = { lectures: [], lab: [], progress: {}, me: null, names: {}, learners: [], courses: [], openCourses: [], enrollments: [], access: {}, mySurveys: {}, surveyResults: {}, myCertificates: {}, certificateNos: {} };

export function createRoomController(api, setState) {
  let latest = 0;

  const signOut = () => {
    latest += 1;
    setState({ ...EMPTY_ROOM, loading: false, needsLogin: true, error: '' });
  };

  async function reload() {
    latest += 1;
    const mine = latest;
    try {
      const room = await api.loadRoom();
      if (mine === latest) setState({ ...EMPTY_ROOM, ...room, loading: false, needsLogin: false, error: '' });
    } catch (err) {
      if (mine !== latest) return;
      if (err.code === 'learner-login') signOut();
      else setState((s) => ({ ...s, loading: false, error: err.message }));
    }
  }

  const logout = async () => {
    await api.logout();
    signOut();
  };

  return { reload, signOut, logout };
}
