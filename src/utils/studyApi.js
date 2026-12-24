/**
 * 학습실 화면이 쓰는 저장 객체. studyStore 와 같은 이름·인자를 받아 서버 API를 부른다.
 * role 인자는 보내지 않는다. 역할은 서버가 요청에서 정한다.
 * 예외로, 관리자가 가상 수강생으로 볼 때는 그 아이디를 as 로 보낸다(서버가 관리자 로그인을 확인한다).
 */
const ENDPOINT = '/api/study-room';
const FILE_KEYS = ['slides', 'video', 'pptx'];

export function createStudyApi(fetchFn) {
  const signedOut = new Set();
  const denied = new Set();
  const listen = (set) => (fn) => {
    set.add(fn);
    return () => set.delete(fn);
  };

  let acting = null;

  async function call(action, args = {}, as = acting) {
    let body;
    try {
      const res = await fetchFn(ENDPOINT, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        credentials: 'same-origin',
        body: JSON.stringify({ action, args, ...(as ? { as } : {}) }),
      });
      body = await res.json();
    } catch (cause) {
      throw new Error('서버에 연결하지 못했습니다. 잠시 후 다시 시도해 주세요.', { cause });
    }
    if (!body.ok) {
      // 로그인 실패는 로그인 화면이 직접 보여 준다.
      if (body.code === 'learner-login' && action !== 'login') signedOut.forEach((fn) => fn());
      if (body.code === 'lecture-denied') denied.forEach((fn) => fn());
      throw Object.assign(new Error(body.message || '요청을 처리하지 못했습니다.'), { code: body.code });
    }
    return body.data;
  }

  // 쓰기는 순서대로 보낸다. 겹치면 진도처럼 읽고 고쳐 쓰는 기록이 빠진다.
  let tail = Promise.resolve();
  const serial = (fn) => (...args) => {
    const run = tail.then(() => fn(...args));
    tail = run.catch(() => {});
    return run;
  };
  // 기록은 화면을 벗어난 뒤에도 보내지므로, 누구의 기록인지는 지금 상태가 아니라 role 로 정한다.
  const write = (action, toArgs) => serial((role, ...rest) => call(action, toArgs(...rest), role?.as ?? null));

  async function upload(kind, file) {
    const info = { kind, name: file.name, size: file.size };
    const { path, signedUrl } = await call('sign', info);
    const form = new FormData();
    form.append('cacheControl', '3600');
    form.append('', file);
    const res = await fetchFn(signedUrl, { method: 'PUT', headers: { 'x-upsert': 'false' }, body: form });
    if (!res.ok) throw new Error('파일을 올리지 못했습니다. 크기(50MB 이하)와 연결 상태를 확인해 주세요.');
    const { fileId } = await call('register', { ...info, path });
    return { storedId: fileId, name: file.name };
  }

  async function uploadSet(set) {
    const args = { ...set };
    for (const kind of FILE_KEYS) {
      if (args[kind]) args[kind] = await upload(kind, args[kind]);
    }
    return args;
  }

  async function saveLecture(role, input) {
    const args = await uploadSet(input);
    if (input.langs) {
      args.langs = {};
      for (const [code, set] of Object.entries(input.langs)) args.langs[code] = set && (await uploadSet(set));
    }
    return call('saveLecture', args);
  }

  async function getFile(id) {
    const found = await call('fileUrl', { id });
    if (!found) return undefined;
    const res = await fetchFn(found.url);
    if (!res.ok) throw new Error('파일을 불러오지 못했습니다.');
    return { blob: await res.blob() };
  }

  return {
    actAs: (loginId) => { acting = loginId || null; },
    login: (loginId, password) => call('login', { loginId, password }),
    logout: () => call('logout'),
    onSignedOut: listen(signedOut),
    onLectureDenied: listen(denied),
    listUsers: () => call('users'),
    addUser: (input) => call('addUser', input),
    setUserPassword: (id, password) => call('setUserPassword', { id, password }),
    setUserActive: (id, active) => call('setUserActive', { id, active }),
    saveCourse: serial((input) => call('saveCourse', input)),
    deleteCourse: serial((id) => call('deleteCourse', { id })),
    assignCourse: serial((courseId, userCode) => call('assignCourse', { courseId, userCode })),
    approveRequest: serial((courseId, userCode) => call('approveRequest', { courseId, userCode })),
    rejectRequest: serial((courseId, userCode) => call('rejectRequest', { courseId, userCode })),
    removeEnrollment: serial((courseId, userCode) => call('removeEnrollment', { courseId, userCode })),
    requestCourse: serial((courseId) => call('requestCourse', { courseId })),
    cancelRequest: serial((courseId) => call('cancelRequest', { courseId })),
    submitSurvey: serial((courseId, scores, comment) => call('submitSurvey', { courseId, scores, comment })),
    issueCertificate: serial((courseId) => call('certificate', { courseId })),
    loadRoom: () => call('room'),
    loadDashboard: () => call('dashboard'),
    loadNotices: () => call('notices'),
    postNotice: serial((notice) => call('postNotice', notice)),
    readNotice: serial((id) => call('readNotice', { id })),
    deleteNotice: serial((id) => call('deleteNotice', { id })),
    listPosts: (lectureId) => call('posts', { lectureId }),
    getLabHtml: (id) => call('labHtml', { id }),
    getQuiz: (lectureId) => call('quiz', { lectureId }),
    saveQuiz: write('saveQuiz', (lectureId, questions) => ({ lectureId, questions })),
    deleteQuiz: write('deleteQuiz', (lectureId) => ({ lectureId })),
    submitQuiz: write('submitQuiz', (lectureId, version, answers) => ({ lectureId, version, answers })),
    getFile,
    saveLecture: serial(saveLecture),
    deleteLecture: write('deleteLecture', (id) => ({ id })),
    markSeen: write('markSeen', (lectureId, page) => ({ lectureId, page })),
    markRead: write('markRead', (lectureId, slidesId, pages) => ({ lectureId, slidesId, pages })),
    markWatched: write('markWatched', (lectureId, lang, videoId, duration, ranges, slidesId) => ({ lectureId, lang, videoId, duration, ranges, slidesId })),
    addPost: write('addPost', (lectureId, body, parentId = null) => ({ lectureId, body, parentId })),
    editPost: write('editPost', (id, body) => ({ id, body })),
    deletePost: write('deletePost', (id) => ({ id })),
    addLab: write('addLab', (input) => input),
    editLab: write('editLab', (id, input) => ({ ...input, id })),
    deleteLab: write('deleteLab', (id) => ({ id })),
  };
}
