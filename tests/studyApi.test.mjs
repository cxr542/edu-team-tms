import { describe, expect, it } from 'vitest';
import { createStudyApi } from '../src/utils/studyApi.js';

const reply = (data) => ({ json: async () => ({ ok: true, data }) });

function fakeFetch(handlers = {}) {
  const calls = [];
  const fetchFn = async (url, options = {}) => {
    if (url !== '/api/study-room') {
      calls.push(options.method || 'GET');
      return handlers.file?.(url, options) || { ok: true, blob: async () => new Blob(['x']) };
    }
    const { action, args } = JSON.parse(options.body);
    calls.push(action);
    return handlers[action] ? handlers[action](args) : reply(null);
  };
  return { fetchFn, calls };
}

const pdf = () => new File(['%PDF-'], 'a.pdf', { type: 'application/pdf' });
const signed = () => reply({ path: 'p/slides.pdf', signedUrl: 'https://store/up' });

describe('study api client', () => {
  it('sends writes one at a time', async () => {
    let release;
    const { fetchFn, calls } = fakeFetch({ markSeen: () => new Promise((r) => (release = () => r(reply(null)))) });
    const api = createStudyApi(fetchFn);
    const a = api.markSeen({}, 'l', 1);
    const b = api.markSeen({}, 'l', 2);
    await new Promise((r) => setTimeout(r, 0));
    expect(calls).toHaveLength(1);
    release();
    await a;
    await new Promise((r) => setTimeout(r, 0));
    expect(calls).toHaveLength(2);
    release();
    await b;
  });

  it('uploads files before saving the lecture', async () => {
    let saved;
    const { fetchFn, calls } = fakeFetch({ sign: signed, register: () => reply({ fileId: 'f1' }), saveLecture: (args) => ((saved = args), reply('l1')) });
    expect(await createStudyApi(fetchFn).saveLecture({}, { title: 't', pages: 2, slides: pdf(), video: null })).toBe('l1');
    expect(calls).toEqual(['sign', 'PUT', 'register', 'saveLecture']);
    expect(saved).toEqual({ title: 't', pages: 2, slides: { storedId: 'f1', name: 'a.pdf' }, video: null });
  });

  it('does not save the lecture when the upload fails', async () => {
    const { fetchFn, calls } = fakeFetch({ sign: signed, file: () => ({ ok: false }) });
    await expect(createStudyApi(fetchFn).saveLecture({}, { title: 't', slides: pdf() })).rejects.toThrow('파일을 올리지 못했습니다.');
    expect(calls).toEqual(['sign', 'PUT']);
  });

  it('returns a stored file as a blob and shows the server message on refusal', async () => {
    const ok = fakeFetch({ fileUrl: () => reply({ url: 'https://store/get' }) });
    expect((await createStudyApi(ok.fetchFn).getFile('f1')).blob).toBeInstanceOf(Blob);
    const no = fakeFetch({ room: () => ({ json: async () => ({ ok: false, message: '권한이 없습니다.' }) }) });
    await expect(createStudyApi(no.fetchFn).loadRoom()).rejects.toThrow('권한이 없습니다.');
    const locked = fakeFetch({ room: () => ({ json: async () => ({ ok: false, code: 'learner-login', message: '로그인해 주세요.' }) }) });
    await expect(createStudyApi(locked.fetchFn).loadRoom()).rejects.toMatchObject({ code: 'learner-login' });
  });
});

describe('study api accounts', () => {
  it('logs in with an id and sends the account actions', async () => {
    const seen = [];
    const api = createStudyApi(async (url, options) => {
      seen.push(JSON.parse(options.body));
      return reply(null);
    });
    await api.login('test01', 'pw');
    await api.logout();
    await api.listUsers();
    await api.addUser({ loginId: 'a', name: 'b', password: 'c' });
    await api.setUserPassword('a', 'n');
    await api.setUserActive('a', false);
    expect(seen.map((c) => [c.action, c.args])).toEqual([
      ['login', { loginId: 'test01', password: 'pw' }],
      ['logout', {}],
      ['users', {}],
      ['addUser', { loginId: 'a', name: 'b', password: 'c' }],
      ['setUserPassword', { id: 'a', password: 'n' }],
      ['setUserActive', { id: 'a', active: false }],
    ]);
  });
});

describe('study api courses', () => {
  it('sends course and enrollment actions with their arguments', async () => {
    const sent = [];
    const echo = (action) => (args) => (sent.push([action, args]), reply(null));
    const actions = ['saveCourse', 'deleteCourse', 'assignCourse', 'approveRequest', 'rejectRequest', 'removeEnrollment', 'requestCourse', 'cancelRequest'];
    const api = createStudyApi(fakeFetch(Object.fromEntries(actions.map((a) => [a, echo(a)]))).fetchFn);
    await api.saveCourse({ name: 'n' });
    await api.deleteCourse('k');
    await api.assignCourse('k', 'A');
    await api.approveRequest('k', 'A');
    await api.rejectRequest('k', 'A');
    await api.removeEnrollment('k', 'A');
    await api.requestCourse('k');
    await api.cancelRequest('k');
    const pair = { courseId: 'k', userCode: 'A' };
    expect(sent).toEqual([
      ['saveCourse', { name: 'n' }], ['deleteCourse', { id: 'k' }], ['assignCourse', pair], ['approveRequest', pair],
      ['rejectRequest', pair], ['removeEnrollment', pair], ['requestCourse', { courseId: 'k' }], ['cancelRequest', { courseId: 'k' }],
    ]);
  });
});

describe('study api lecture refusal', () => {
  it('notifies the screen once per refusal and stops after unsubscribing', async () => {
    const denied = { json: async () => ({ ok: false, code: 'lecture-denied', message: '권한이 없습니다.' }) };
    const api = createStudyApi(fakeFetch({ addPost: () => denied, room: () => reply(null) }).fetchFn);
    let count = 0;
    const off = api.onLectureDenied(() => (count += 1));
    await expect(api.addPost({}, 'l', 'x')).rejects.toThrow('권한이 없습니다.');
    await api.loadRoom();
    expect(count).toBe(1);
    off();
    await expect(api.addPost({}, 'l', 'x')).rejects.toThrow();
    expect(count).toBe(1);
  });
});

describe('study api client quizzes', () => {
  it('sends the four quiz requests with their arguments', async () => {
    const sent = [];
    const keep = (args) => (sent.push(args), reply(null));
    const { fetchFn, calls } = fakeFetch({ quiz: keep, saveQuiz: keep, deleteQuiz: keep, submitQuiz: keep });
    const api = createStudyApi(fetchFn);
    await api.getQuiz('l');
    await api.saveQuiz({}, 'l', [1]);
    await api.submitQuiz({}, 'l', 'v', [0]);
    await api.deleteQuiz({}, 'l');
    expect(calls).toEqual(['quiz', 'saveQuiz', 'submitQuiz', 'deleteQuiz']);
    expect(sent).toEqual([{ lectureId: 'l' }, { lectureId: 'l', questions: [1] }, { lectureId: 'l', version: 'v', answers: [0] }, { lectureId: 'l' }]);
  });
});
