import { randomUUID } from 'node:crypto';
import { beforeEach, describe, expect, it } from 'vitest';
import { createAdminSessionCookie } from '../server/api-utils/adminSession.js';
import { resetLoginThrottleMemory } from '../server/api-utils/adminLoginThrottle.js';
import { handleStudyRoom } from '../server/api-utils/studyRoom.js';
import { createAccount, getAccount } from '../server/api-utils/studyAccounts.js';
import { createLearnerCookie } from '../server/api-utils/studySession.js';
import { makeFakeStudySupabase } from './helpers/fakeStudySupabase.mjs';

const ORIGIN = 'https://edu-team-tms-ten.vercel.app';
let db;
let password;
let account;
beforeEach(async () => {
  process.env.TMS_ADMIN_GATE_PASSWORD = randomUUID();
  process.env.TMS_ADMIN_SESSION_SECRET = randomUUID();
  resetLoginThrottleMemory();
  db = makeFakeStudySupabase();
  password = randomUUID();
  await createAccount(db, { loginId: 'yhkim', name: '김윤형', password }, 1);
  account = await getAccount(db, 'yhkim');
  db.log.length = 0;
});

const cookie = () => createAdminSessionCookie().split(';')[0];
async function call(path, action, args = {}, { session = true, client = db, origin = ORIGIN, as = account } = {}) {
  const res = { headers: {}, setHeader(k, v) { this.headers[k] = v; }, end(b) { this.body = JSON.parse(b); } };
  const own = path.startsWith('/admin') ? cookie() : createLearnerCookie(as).split(';')[0];
  const headers = { referer: `${origin}${path}`, ...(session ? { cookie: own } : {}) };
  await handleStudyRoom({ method: 'POST', headers, body: { action, args } }, res, client);
  return { status: res.statusCode, setCookie: res.headers['Set-Cookie'], ...res.body };
}
const admin = (action, args, o) => call('/admin?module=study-room', action, args, o);
const yhkim = (action, args, o) => call('/yhkim?module=study-room', action, args, o);

async function upload(kind, name, size = 10) {
  const signed = await admin('sign', { kind, name, size });
  db.objects.set(signed.data.path, size);
  const done = await admin('register', { kind, name, size, path: signed.data.path });
  return { storedId: done.data.fileId, name };
}
async function lecture() {
  const slides = await upload('slides', '강의.pdf');
  const id = (await admin('saveLecture', { title: '개요', pages: 3, slides })).data;
  await enroll([id]);
  return id;
}

/** 강의를 담은 과정을 만들고 사용 중인 계정(또는 지정한 계정)을 배정한다. */
async function enroll(lectureIds, userCodes, extra = {}) {
  const courseId = (await admin('saveCourse', { name: '과정', lectureIds, kind: 'assigned', ...extra })).data;
  const codes = userCodes || (await admin('room')).data.learners.map((l) => l.code);
  for (const userCode of codes) await admin('assignCourse', { courseId, userCode });
  return courseId;
}

describe('study room api access', () => {
  it('says when the store is not configured', async () => {
    const res = await admin('room', {}, { client: null });
    expect([res.status, res.message]).toEqual([501, '학습실 저장소가 설정되지 않았습니다.']);
  });

  it('refuses outsiders, other members and requests without a session, without touching the store', async () => {
    expect((await call('/wschoi', 'room')).status).toBe(403);
    expect((await call('/?member=A', 'room')).status).toBe(403);
    expect((await admin('room', {}, { origin: 'https://evil.example' })).status).toBe(403);
    expect((await admin('room', {}, { session: false })).status).toBe(401);
    expect((await yhkim('room', {}, { session: false })).status).toBe(401);
    expect(db.log).toHaveLength(0);
  });

  it('lets yhkim learn but not manage, and ignores a role sent in the body', async () => {
    const id = await lecture();
    expect((await yhkim('markSeen', { lectureId: id, page: 2 })).ok).toBe(true);
    expect((await yhkim('addPost', { lectureId: id, body: '질문' })).ok).toBe(true);
    const room = await yhkim('room');
    expect(room.data.progress[`${id}:A`].seen).toEqual([2]);
    expect((await yhkim('posts', { lectureId: id })).data[0].userCode).toBe('A');
    expect((await yhkim('deleteLecture', { id, role: { isAdmin: true } })).status).toBe(403);
    expect((await yhkim('sign', { kind: 'slides', name: 'a.pdf', size: 1 })).status).toBe(403);
  });
});

describe('study room api files', () => {
  it('checks kind and size before signing and the stored object before registering', async () => {
    expect((await admin('sign', { kind: 'video', name: 'a.mp4', size: 52428801 })).status).toBe(400);
    expect((await admin('sign', { kind: 'slides', name: 'a.exe', size: 1 })).status).toBe(400);
    const signed = await admin('sign', { kind: 'slides', name: '한글 자료.pdf', size: 10 });
    expect(signed.data.path).toMatch(/^[0-9a-f-]{36}\/slides\.pdf$/);
    const args = { kind: 'slides', name: '한글 자료.pdf', size: 10, path: signed.data.path };
    expect((await admin('register', args)).status).toBe(409);
    db.objects.set(signed.data.path, 9);
    expect((await admin('register', args)).status).toBe(409);
    db.objects.set(signed.data.path, 10);
    expect((await admin('register', args)).data.fileId).toBeTruthy();
  });

  it('refuses a file that is unknown, of the wrong kind or already used', async () => {
    const slides = await upload('slides', 'a.pdf');
    await admin('saveLecture', { title: '개요', pages: 3, slides });
    expect((await admin('saveLecture', { title: '둘', pages: 3, slides })).status).toBe(400);
    expect((await admin('saveLecture', { title: '셋', pages: 3, slides: { storedId: 'nope' } })).status).toBe(400);
    const video = await upload('video', 'a.mp4');
    expect((await admin('saveLecture', { title: '넷', pages: 3, slides: video })).status).toBe(400);
    const fresh = await upload('slides', 'b.pdf');
    expect((await admin('saveLecture', { title: '다섯', pages: 0, slides: fresh })).status).toBe(400);
  });

  it('removes stored objects when a video is replaced and when the lecture is deleted', async () => {
    const id = await lecture();
    const first = await upload('video', 'v1.mp4');
    await admin('saveLecture', { id, title: '개요', video: first });
    expect(db.objects.size).toBe(2);
    await admin('saveLecture', { id, title: '개요', video: await upload('video', 'v2.mp4') });
    expect(db.objects.size).toBe(2);
    await admin('deleteLecture', { id });
    expect(db.objects.size).toBe(0);
    expect(db.tables.study_files).toHaveLength(0);
  });

  it('gives a temporary address for a stored file', async () => {
    await lecture();
    const res = await yhkim('fileUrl', { id: db.tables.study_files[0].id });
    expect(res.data.url).toMatch(/^https:\/\/store\/get\/.+\/slides\.pdf$/);
  });

  it('keeps the row and hides the reason when storage removal fails', async () => {
    const id = await lecture();
    db.storage.failRemove = true;
    const res = await admin('deleteLecture', { id });
    expect([res.status, res.message]).toEqual([500, '학습실 자료를 처리하지 못했습니다.']);
    expect(db.tables.study_files).toHaveLength(1);
    expect(db.tables.study_lectures).toHaveLength(1); // 다시 삭제할 수 있다
  });

  it('rejects oversized lab html and unknown actions', async () => {
    expect((await admin('addLab', { title: '큰', html: 'a'.repeat(1024 * 1024 + 1) })).status).toBe(400);
    expect((await admin('nothing')).status).toBe(400);
  });
});

describe('study room api review fixes', () => {
  it('keeps the old slides when saving the lecture fails during a replace', async () => {
    const id = await lecture();
    const oldPath = db.tables.study_files[0].data.path;
    const next = await upload('slides', 'b.pdf');
    const from = db.from;
    db.from = (name) => {
      const q = from(name);
      if (name === 'study_lectures') q.upsert = () => ({ then: (r) => r({ data: null, error: { message: 'down' } }) });
      return q;
    };
    const res = await admin('saveLecture', { id, title: '개요', pages: 3, slides: next }, { client: { from: db.from, storage: db.storage } });
    expect(res.status).toBe(500);
    expect(db.objects.has(oldPath)).toBe(true);
  });

  it('leaves lab html out of the room and serves it one lab at a time', async () => {
    const labId = (await admin('addLab', { title: '실험', html: '<p>hi</p>' })).data;
    const [item] = (await yhkim('room')).data.lab;
    expect([item.html, item.hasHtml]).toEqual([undefined, true]);
    expect((await yhkim('labHtml', { id: labId })).data).toBe('<p>hi</p>');
    expect((await call('/wschoi', 'labHtml', { id: labId })).status).toBe(403);
  });
});

describe('study room learner login', () => {
  async function raw(path, action, args = {}, cookieValue) {
    const res = { headers: {}, setHeader(k, v) { this.headers[k] = v; }, end(b) { this.body = JSON.parse(b); } };
    const headers = { referer: `${ORIGIN}${path}`, ...(cookieValue ? { cookie: cookieValue } : {}) };
    await handleStudyRoom({ method: 'POST', headers, body: { action, args } }, res, db);
    return { status: res.statusCode, setCookie: res.headers['Set-Cookie'], ...res.body };
  }
  const login = (pw, path = '/yhkim') => raw(path, 'login', { loginId: 'yhkim', password: pw });
  const pair = (setCookie) => setCookie.split(';')[0];

  it('does not accept the admin session on the learner page, or the reverse', async () => {
    const asAdmin = await raw('/yhkim', 'room', {}, cookie());
    expect([asAdmin.status, asAdmin.code]).toEqual([401, 'learner-login']);
    const learner = pair((await login(password)).setCookie);
    expect((await raw('/yhkim', 'room', {}, learner)).ok).toBe(true);
    expect((await raw('/admin', 'room', {}, learner)).status).toBe(401);
    expect((await login(password, '/wschoi')).status).toBe(403);
    expect((await login(process.env.TMS_ADMIN_GATE_PASSWORD)).status).toBe(401);
  });

  it('locks after five wrong passwords and says when sessions are not configured', async () => {
    for (let i = 0; i < 5; i += 1) await login('wrong-password');
    expect((await login(password)).status).toBe(429);
    delete process.env.TMS_ADMIN_SESSION_SECRET;
    expect((await login(password)).status).toBe(501);
  });
});

describe('study room completion', () => {
  it('records read pages for the learner only and no longer lets anyone set done', async () => {
    const id = await lecture();
    const slidesId = (await admin('room')).data.lectures[0].slidesId;
    expect((await admin('markRead', { lectureId: id, slidesId, pages: [1, 2, 3] })).data).toBeNull();
    expect(db.tables.study_progress || []).toEqual([]);
    expect((await yhkim('setDone', { lectureId: id, done: true })).status).toBe(400);
    const { data } = await yhkim('markRead', { lectureId: id, slidesId, pages: [1, 2, 3] });
    expect(data).toMatchObject({ read: [1, 2, 3], done: true, userCode: 'A' });
  });
});

describe('study room dashboard', () => {
  it('gives the admin learners, progress with the study time and every post', async () => {
    const id = await lecture();
    await yhkim('markSeen', { lectureId: id, page: 1 });
    await yhkim('addPost', { lectureId: id, body: '질문' });
    const { data } = await admin('dashboard');
    expect(data.learners).toEqual(['A']);
    expect(data.progress[`${id}:A`].updatedAt).toBeGreaterThan(0);
    expect(data.posts.map((p) => p.body)).toEqual(['질문']);
  });
});

describe('study room dashboard for the learner', () => {
  it('holds only their own progress, posts and the replies to them', async () => {
    const id = await lecture();
    await yhkim('markSeen', { lectureId: id, page: 1 });
    const mine = (await yhkim('addPost', { lectureId: id, body: '질문' })).data;
    await admin('addPost', { lectureId: id, body: '답', parentId: mine });
    await admin('addPost', { lectureId: id, body: '공지' });
    db.tables.study_progress.push({ id: `${id}:B`, data: { id: `${id}:B`, lectureId: id, userCode: 'B', seen: [1] } });
    const { data } = await yhkim('dashboard');
    expect(data.learners).toEqual(['A']);
    expect(Object.keys(data.progress)).toEqual([`${id}:A`]);
    expect(data.posts.map((p) => p.body).sort()).toEqual(['답', '질문']);
  });
});

describe('study room api language versions', () => {
  it('accepts uploaded files for a language and rejects a reused file', async () => {
    const id = await lecture();
    const en = await upload('slides', 'en.pdf');
    expect((await admin('saveLecture', { id, title: '개요', langs: { en: { slides: en, pages: 3 } } })).ok).toBe(true);
    const [row] = (await yhkim('room')).data.lectures;
    expect(row.langs.en.slidesId).toBe(en.storedId);
    expect((await admin('saveLecture', { id, title: '개요', langs: { ja: { slides: en, pages: 3 } } })).status).toBe(400);
    const zh = await upload('slides', 'zh.pdf');
    expect((await admin('saveLecture', { id, title: '개요', langs: { ja: { slides: zh, pages: 3 }, zh: { slides: zh, pages: 3 } } })).status).toBe(400);
  });
});

describe('study room accounts', () => {
  const study = (action, args, o) => call('/study', action, args, o);
  const login = (loginId, pw) => study('login', { loginId, password: pw }, { session: false });
  async function second() {
    await createAccount(db, { loginId: 'test01', name: '시험1', password }, 2);
    return getAccount(db, 'test01');
  }

  it('logs in with the account and continues the old record', async () => {
    const res = await login(' YHKIM ', password);
    expect(res.status).toBe(200);
    expect(res.setCookie).toContain('HttpOnly');
    expect((await study('room')).data.me).toEqual({ userCode: 'A', name: '김윤형' });
  });

  it('answers the same way for an unknown id, a wrong password and a stopped account', async () => {
    const unknown = await login('nobody', password);
    const wrong = await login('yhkim', `${password}x`);
    await admin('setUserActive', { id: 'yhkim', active: false });
    const stopped = await login('yhkim', password);
    for (const res of [unknown, wrong, stopped]) {
      expect([res.status, res.message]).toEqual([401, '아이디 또는 비밀번호가 올바르지 않습니다.']);
      expect(res.setCookie).toBeUndefined();
    }
  });

  it('ends the session when the account is stopped or the password changes', async () => {
    await admin('setUserPassword', { id: 'yhkim', password: randomUUID() });
    const changed = await study('room');
    expect([changed.status, changed.code]).toEqual([401, 'learner-login']);
    const fresh = await getAccount(db, 'yhkim');
    expect((await study('room', {}, { as: fresh })).status).toBe(200);
    await admin('setUserActive', { id: 'yhkim', active: false });
    expect((await study('room', {}, { as: fresh })).status).toBe(401);
  });

  it('does not bring back an old session when a stopped account is resumed', async () => {
    await admin('setUserActive', { id: 'yhkim', active: false });
    await admin('setUserActive', { id: 'yhkim', active: true });
    expect((await study('room')).status).toBe(401);
    expect((await study('room', {}, { as: await getAccount(db, 'yhkim') })).status).toBe(200);
  });

  it('keeps counting wrong guesses when the guesser signs in to their own account in between', async () => {
    await second();
    const own = () => study('login', { loginId: 'test01', password }, { session: false });
    for (let i = 0; i < 5; i += 1) {
      await login('yhkim', 'wrong-password');
      await own();
    }
    expect((await login('yhkim', password)).status).toBe(429);
  });

  it('allows /study and /yhkim only', async () => {
    expect((await study('room')).status).toBe(200);
    expect((await yhkim('room')).status).toBe(200);
    expect((await call('/wschoi', 'room')).status).toBe(403);
  });

  it('keeps account management to the admin', async () => {
    for (const action of ['users', 'addUser', 'setUserPassword', 'setUserActive']) {
      expect((await study(action, { id: 'yhkim', loginId: 'x99', name: 'x', password })).status).toBe(403);
    }
    expect((await admin('addUser', { loginId: 'test01', name: '시험1', password })).ok).toBe(true);
    const listed = await admin('users');
    expect(listed.data.map((u) => u.id)).toEqual(['yhkim', 'test01']);
    expect(JSON.stringify(listed)).not.toContain('passwordHash');
  });

  it('shows a learner only their own progress', async () => {
    const other = await second();
    const id = await lecture();
    await study('markSeen', { lectureId: id, page: 1 });
    await study('markSeen', { lectureId: id, page: 2 }, { as: other });
    for (const action of ['room', 'dashboard']) {
      const res = await study(action, {}, { as: other });
      expect(Object.keys(res.data.progress)).toEqual([`${id}:test01`]);
    }
    expect((await admin('room')).data.learners).toEqual([{ code: 'A', name: '김윤형' }, { code: 'test01', name: '시험1' }]);
    expect(Object.keys((await admin('room')).data.progress).sort()).toEqual([`${id}:A`, `${id}:test01`]);
  });

  it('shows posts to every learner with names', async () => {
    const other = await second();
    const id = await lecture();
    await study('addPost', { lectureId: id, body: '질문' });
    expect((await study('posts', { lectureId: id }, { as: other })).data[0].userCode).toBe('A');
    expect((await study('room', {}, { as: other })).data.names.A).toBe('김윤형');
  });

  it('leaves stopped accounts out of the learner list', async () => {
    await second();
    await admin('setUserActive', { id: 'test01', active: false });
    const res = await admin('dashboard');
    expect(res.data.learners).toEqual(['A']);
    expect(res.data.names.test01).toBe('시험1');
  });

  it('keeps the admin room open before the users table exists', async () => {
    const from = db.from;
    const down = { then: (r) => r({ data: null, error: { message: 'no table' } }) };
    const client = { storage: db.storage, from: (name) => (name === 'study_users' ? { select: () => down } : from(name)) };
    const room = await admin('room', {}, { client });
    expect([room.status, room.data.learners]).toEqual([200, []]);
    expect((await admin('dashboard', {}, { client })).status).toBe(200);
    expect((await admin('users', {}, { client })).status).toBe(500);
  });

  it('clears the cookie on logout', async () => {
    const res = await study('logout', {}, { session: false });
    expect(res.status).toBe(200);
    expect(res.setCookie).toContain('Max-Age=0');
  });
});

describe('study room api course access', () => {
  const study = (action, args, o) => call('/study', action, args, o);
  const snapshot = () => JSON.stringify(db.tables);
  async function second() {
    await createAccount(db, { loginId: 'test01', name: '시험1', password }, 2);
    return getAccount(db, 'test01');
  }
  async function hidden() {
    const slides = await upload('slides', '비공개.pdf');
    const id = (await admin('saveLecture', { title: '비공개', pages: 3, slides })).data;
    const post = (await admin('addPost', { lectureId: id, body: '비공개 글' })).data;
    return { id, post, fileId: slides.storedId };
  }

  it('hides lectures, files, posts and progress outside my courses', async () => {
    const mine = await lecture();
    const other = await hidden();
    db.tables.study_progress.push({ id: `${other.id}:A`, data: { id: `${other.id}:A`, lectureId: other.id, userCode: 'A', seen: [1] } });
    const before = snapshot();
    for (const [action, args] of [
      ['posts', { lectureId: other.id }],
      ['fileUrl', { id: other.fileId }],
      ['markSeen', { lectureId: other.id, page: 1 }],
      ['markRead', { lectureId: other.id, slidesId: 'x', pages: [1] }],
      ['markWatched', { lectureId: other.id, lang: 'ko', videoId: 'x', duration: 10, ranges: [[0, 10]] }],
      ['addPost', { lectureId: other.id, body: '몰래' }],
      ['editPost', { id: other.post, body: '몰래' }],
      ['deletePost', { id: other.post }],
    ]) {
      expect([action, (await study(action, args)).status]).toEqual([action, 403]);
    }
    expect((await study('addPost', { lectureId: mine, body: '답', parentId: other.post })).ok).toBe(false);
    expect(snapshot()).toBe(before);
    for (const action of ['room', 'dashboard']) {
      const { data } = await study(action);
      expect(data.lectures.map((l) => l.id)).toEqual([mine]);
      expect(Object.keys(data.progress)).toEqual([]);
      expect(JSON.stringify(data)).not.toContain('비공개');
    }
  });

  it('closes access when removed and keeps progress', async () => {
    const id = await lecture();
    await study('markSeen', { lectureId: id, page: 1 });
    const [course] = (await admin('room')).data.courses;
    expect((await admin('removeEnrollment', { courseId: course.id, userCode: 'A' })).ok).toBe(true);
    expect((await study('markSeen', { lectureId: id, page: 2 })).status).toBe(403);
    expect((await study('room')).data.lectures).toEqual([]);
    expect(db.tables.study_progress[0].data.seen).toEqual([1]);
    await admin('assignCourse', { courseId: course.id, userCode: 'A' });
    expect(Object.keys((await study('room')).data.progress)).toEqual([`${id}:A`]);
  });

  it('lets a learner request and cancel only for themselves', async () => {
    const other = await second();
    const id = await lecture();
    const courseId = (await admin('saveCourse', { name: '신청 과정', lectureIds: [id], kind: 'open', capacity: 3 })).data;
    expect((await study('requestCourse', { courseId, userCode: 'test01' })).ok).toBe(true);
    let { data } = await study('room');
    expect(data.openCourses.map((c) => [c.id, c.status, c.remaining, c.full, c.lectureIds])).toEqual([[courseId, 'requested', 3, false, undefined]]);
    expect((await study('room', {}, { as: other })).data.openCourses[0].status).toBe(null);
    expect((await study('cancelRequest', { courseId, userCode: 'test01' })).ok).toBe(true);
    await study('requestCourse', { courseId });
    expect((await admin('rejectRequest', { courseId, userCode: 'A' })).ok).toBe(true);
    expect((await study('room')).data.openCourses[0].status).toBe('rejected');
    await study('requestCourse', { courseId });
    expect((await admin('approveRequest', { courseId, userCode: 'A' })).ok).toBe(true);
    ({ data } = await study('room'));
    expect(data.openCourses).toEqual([]);
    expect(data.courses.map((c) => c.name)).toEqual(['과정', '신청 과정']);
  });

  it('keeps course management to the admin', async () => {
    const id = await lecture();
    const before = snapshot();
    for (const action of ['saveCourse', 'deleteCourse', 'assignCourse', 'approveRequest', 'rejectRequest', 'removeEnrollment']) {
      const res = await study(action, { id: 'x', courseId: 'x', userCode: 'A', name: '내 과정', lectureIds: [id], kind: 'open' });
      expect([action, res.status]).toEqual([action, 403]);
    }
    expect(snapshot()).toBe(before);
    expect((await admin('requestCourse', { courseId: 'x' })).status).toBe(403);
  });

  it("never sends other learners' enrollments to a learner", async () => {
    await second();
    await lecture();
    for (const action of ['room', 'dashboard']) {
      const res = await study(action);
      expect(JSON.stringify(res)).not.toContain('test01:');
      expect((res.data.enrollments || []).every((e) => e.userCode === 'A')).toBe(true);
    }
    expect((await admin('dashboard')).data.access).toEqual({ A: expect.any(Array), test01: expect.any(Array) });
    expect(Object.keys((await study('dashboard')).data.access)).toEqual(['A']);
  });

  it('keeps the admin room open before the course tables exist', async () => {
    const id = await lecture();
    const from = db.from;
    const down = { then: (r) => r({ data: null, error: { message: 'no table' } }) };
    const client = { storage: db.storage, from: (name) => (/study_(courses|enrollments)/.test(name) ? { select: () => down } : from(name)) };
    const room = await admin('room', {}, { client });
    expect([room.status, room.data.courses, room.data.lectures.length]).toEqual([200, [], 1]);
    expect((await admin('dashboard', {}, { client })).status).toBe(200);
    expect((await admin('deleteLecture', { id }, { client })).status).toBe(200);
  });

  it('ignores a stopped account for capacity', async () => {
    await second();
    const id = await lecture();
    const courseId = await enroll([id], ['A'], { capacity: 1 });
    expect((await admin('assignCourse', { courseId, userCode: 'test01' })).message).toBe('정원이 찼습니다.');
    await admin('setUserActive', { id: 'yhkim', active: false });
    expect((await admin('assignCourse', { courseId, userCode: 'test01' })).ok).toBe(true);
    expect((await admin('assignCourse', { courseId, userCode: 'A' })).message).toBe('사용 중인 계정이 아닙니다.');
  });

  it('takes a deleted lecture out of its courses', async () => {
    const first = await lecture();
    const second_ = await lecture();
    await enroll([first, second_]);
    await admin('deleteLecture', { id: first });
    expect((await admin('room')).data.courses.map((c) => c.lectureIds)).toEqual([[], [second_], [second_]]);
  });
});

describe('study room api refusals', () => {
  it('marks a lecture refusal so the screen can reload, and nothing else', async () => {
    const id = await lecture();
    const [course] = (await admin('room')).data.courses;
    const post = (await yhkim('addPost', { lectureId: id, body: '질문' })).data;
    await admin('removeEnrollment', { courseId: course.id, userCode: 'A' });
    for (const [action, args] of [['addPost', { lectureId: id, body: 'x' }], ['editPost', { id: post, body: 'x' }], ['fileUrl', { id: db.tables.study_files[0].id }]]) {
      expect([action, (await yhkim(action, args)).code]).toEqual([action, 'lecture-denied']);
    }
    expect((await yhkim('sign', { kind: 'slides', name: 'a.pdf', size: 1 })).code).toBeUndefined();
  });

  it('tells a learner whether a rejected course still takes requests', async () => {
    const id = await lecture();
    const courseId = (await admin('saveCourse', { name: '신청 과정', lectureIds: [id], kind: 'open' })).data;
    await yhkim('requestCourse', { courseId });
    await admin('rejectRequest', { courseId, userCode: 'A' });
    await admin('saveCourse', { id: courseId, name: '신청 과정', lectureIds: [id], kind: 'open', accepting: false });
    expect((await yhkim('room')).data.openCourses.map((c) => [c.status, c.accepting])).toEqual([['rejected', false]]);
  });
});

describe('quiz table', () => {
  const broken = (code) => {
    const reply = Promise.resolve({ data: null, error: { code, message: 'boom' } });
    const q = { select: () => q, eq: () => q, then: (a, b) => reply.then(a, b) };
    return { ...db, storage: db.storage, from: (t) => (t === 'study_quizzes' ? q : db.from(t)) };
  };
  const readAll = async (id, client) => {
    const slidesId = db.tables.study_lectures.find((r) => r.id === id).data.slidesId;
    return yhkim('markRead', { lectureId: id, slidesId, pages: [1, 2, 3] }, { client });
  };

  it('is treated as no quiz only when the table does not exist yet', async () => {
    const id = await lecture();
    expect((await readAll(id, broken('PGRST205'))).data.done).toBe(true);
  });

  it('refuses to judge completion when the quiz cannot be read', async () => {
    const id = await lecture();
    const res = await readAll(id, broken('XX000'));
    expect(res.status).toBe(500);
    expect(db.tables.study_progress).toHaveLength(0);
  });
});

describe('quiz api', () => {
  const questions = [{ type: 'ox', text: '맞나', answer: 0 }];
  async function withQuiz() {
    const id = await lecture();
    expect((await admin('saveQuiz', { lectureId: id, questions })).ok).toBe(true);
    const slidesId = db.tables.study_lectures.find((r) => r.id === id).data.slidesId;
    const read = () => yhkim('markRead', { lectureId: id, slidesId, pages: [1, 2, 3] });
    return { id, read };
  }

  it('refuses the quiz of a lecture outside my courses', async () => {
    const { id } = await withQuiz();
    db.tables.study_enrollments.length = 0;
    for (const action of ['quiz', 'submitQuiz']) {
      const res = await yhkim(action, { lectureId: id, version: 'v', answers: [0] });
      expect([res.status, res.code], action).toEqual([403, 'lecture-denied']);
    }
  });

  it('lets only the admin write quizzes', async () => {
    const { id } = await withQuiz();
    expect((await yhkim('saveQuiz', { lectureId: id, questions })).status).toBe(403);
    expect((await yhkim('deleteQuiz', { lectureId: id })).status).toBe(403);
  });

  it('flags lectures with a quiz and never sends answers to a learner', async () => {
    const { id, read } = await withQuiz();
    const early = await yhkim('quiz', { lectureId: id });
    expect([early.ok, early.status]).toEqual([false, 400]);
    await read();
    const quiz = await yhkim('quiz', { lectureId: id });
    const sent = await yhkim('submitQuiz', { lectureId: id, version: quiz.data.version, answers: [0] });
    expect(sent.data.progress.done).toBe(true);
    const room = await yhkim('room');
    const dashboard = await yhkim('dashboard');
    expect(room.data.lectures[0].hasQuiz).toBe(true);
    expect(dashboard.data.lectures[0].hasQuiz).toBe(true);
    for (const res of [room, dashboard, quiz, sent]) expect(JSON.stringify(res)).not.toContain('"answer"');
    expect((await admin('quiz', { lectureId: id })).data.questions[0].answer).toBe(0);
    await admin('deleteQuiz', { lectureId: id });
    expect((await yhkim('room')).data.lectures[0].hasQuiz).toBe(false);
  });
});

describe('virtual learners', () => {
  const addVirtual = () => admin('addUser', { loginId: 'test1', name: '이시험', virtual: true });
  const asTest1 = (path, action, args = {}, o) => {
    const res = { headers: {}, setHeader(k, v) { this.headers[k] = v; }, end(b) { this.body = JSON.parse(b); } };
    const own = o?.cookie ?? cookie();
    const req = { method: 'POST', headers: { referer: `${ORIGIN}${path}`, cookie: own }, body: { action, args, as: o?.as ?? 'test1' } };
    return handleStudyRoom(req, res, db).then(() => ({ status: res.statusCode, ...res.body }));
  };

  it('adds an account without a password that cannot log in', async () => {
    expect((await addVirtual()).ok).toBe(true);
    expect((await admin('users')).data.find((u) => u.id === 'test1')).toMatchObject({ virtual: true, active: true });
    expect((await admin('users')).data.find((u) => u.id === 'yhkim').virtual).toBe(false);
    expect((await getAccount(db, 'test1')).passwordHash).toBeUndefined();
    for (const pw of ['', undefined, 'password123']) {
      expect((await call('/study', 'login', { loginId: 'test1', password: pw }, { session: false })).status).toBe(401);
    }
  });

  it('still requires a password unless virtual is exactly true', async () => {
    for (const virtual of [undefined, false, 'true']) {
      expect((await admin('addUser', { loginId: 'test2', name: '박연습', virtual })).status).toBe(400);
    }
  });

  it('lets the signed-in admin learn as a virtual learner', async () => {
    await addVirtual();
    const id = await lecture();
    const room = await asTest1('/admin', 'room');
    expect(room.data.me).toEqual({ userCode: 'test1', name: '이시험' });
    expect(room.data.lectures.map((l) => l.id)).toEqual([id]);
    expect((await asTest1('/admin', 'markSeen', { lectureId: id, page: 2 })).ok).toBe(true);
    expect((await admin('room')).data.progress[`${id}:test1`].seen).toEqual([2]);
    expect((await asTest1('/admin', 'users')).status).toBe(403);
  });

  it('refuses a real, unknown or stopped account and a missing admin session', async () => {
    await addVirtual();
    expect((await asTest1('/admin', 'room', {}, { as: 'yhkim' })).status).toBe(403);
    expect((await asTest1('/admin', 'room', {}, { as: 'nobody' })).status).toBe(403);
    expect((await asTest1('/admin', 'room', {}, { cookie: '' })).status).toBe(401);
    await admin('setUserActive', { id: 'test1', active: false });
    expect((await asTest1('/admin', 'room')).status).toBe(403);
  });

  it('ignores as on a learner page', async () => {
    await addVirtual();
    const res = await asTest1('/yhkim', 'room', {}, { cookie: createLearnerCookie(account).split(';')[0] });
    expect(res.data.me.userCode).toBe('A');
  });
});

describe('course survey', () => {
  const finish = (lectureId, userCode = 'A') => db.from('study_progress').upsert([{ id: `${lectureId}:${userCode}`, data: { id: `${lectureId}:${userCode}`, lectureId, userCode, seen: [], done: true } }]);
  async function course() {
    const id = await lecture();
    const courseId = (await admin('room')).data.courses[0].id;
    return { id, courseId };
  }
  const answer = { scores: [5, 3, 4], comment: '  도움이 됐습니다.  ' };

  it('saves one answer from a learner who finished the course', async () => {
    const { id, courseId } = await course();
    expect((await yhkim('submitSurvey', { courseId, ...answer })).message).toBe('과정을 완료한 뒤에 낼 수 있습니다.');
    await finish(id);
    expect((await yhkim('submitSurvey', { courseId, ...answer })).ok).toBe(true);
    expect((await yhkim('room')).data.mySurveys).toEqual({ [courseId]: { scores: [5, 3, 4], comment: '도움이 됐습니다.' } });
    expect((await yhkim('submitSurvey', { courseId, ...answer })).message).toBe('이미 응답한 과정입니다.');
  });

  it('refuses a course the learner is not in, bad scores, a long comment and the admin', async () => {
    const { id, courseId } = await course();
    await finish(id);
    const other = (await admin('saveCourse', { name: '다른 과정', lectureIds: [id], kind: 'open' })).data;
    expect((await yhkim('submitSurvey', { courseId: other, ...answer })).status).toBe(403);
    for (const scores of [[5, 3], [5, 3, 6], [0, 3, 4], [1.5, 3, 4], ['5', 3, 4], undefined]) {
      expect((await yhkim('submitSurvey', { courseId, scores })).status).toBe(400);
    }
    expect((await yhkim('submitSurvey', { courseId, scores: [1, 1, 1], comment: 'a'.repeat(501) })).status).toBe(400);
    expect((await admin('submitSurvey', { courseId, ...answer })).status).toBe(403);
    expect((await admin('room')).data.surveyResults).toEqual({});
  });

  it('gives the admin averages and comments without who wrote them', async () => {
    const { id, courseId } = await course();
    await createAccount(db, { loginId: 'test1', name: '이시험', virtual: true }, 2);
    await admin('assignCourse', { courseId, userCode: 'test1' });
    await finish(id);
    await finish(id, 'test1');
    await yhkim('submitSurvey', { courseId, ...answer });
    const res = { headers: {}, setHeader() {}, end(b) { this.body = JSON.parse(b); } };
    await handleStudyRoom({ method: 'POST', headers: { referer: `${ORIGIN}/admin`, cookie: cookie() }, body: { action: 'submitSurvey', as: 'test1', args: { courseId, scores: [4, 4, 4] } } }, res, db);
    expect(res.body.ok).toBe(true);
    expect((await admin('room')).data.surveyResults[courseId]).toEqual({ count: 2, averages: [4.5, 3.5, 4], comments: ['도움이 됐습니다.'] });
    expect((await yhkim('room')).data.surveyResults).toBeUndefined();
  });

  it('keeps the answer when the learner is removed and drops it with the course', async () => {
    const { id, courseId } = await course();
    await finish(id);
    await yhkim('submitSurvey', { courseId, ...answer });
    await admin('removeEnrollment', { courseId, userCode: 'A' });
    expect((await admin('room')).data.surveyResults[courseId].count).toBe(1);
    await admin('deleteCourse', { id: courseId });
    expect((await db.from('study_surveys').select('data')).data).toEqual([]);
  });

  it('still opens the rooms before the survey table exists', async () => {
    await course();
    const from = db.from;
    const client = { ...db, from: (t) => (t === 'study_surveys' ? { select: async () => ({ data: null, error: { message: 'no table' } }) } : from(t)) };
    expect((await yhkim('room', {}, { client })).data.mySurveys).toEqual({});
    expect((await admin('room', {}, { client })).data.surveyResults).toEqual({});
  });
});

describe('course certificate', () => {
  const finish = (lectureId, userCode = 'A') => db.from('study_progress').upsert([{ id: `${lectureId}:${userCode}`, data: { id: `${lectureId}:${userCode}`, lectureId, userCode, seen: [], done: true } }]);
  async function course() {
    const id = await lecture();
    const courseId = (await admin('room')).data.courses[0].id;
    return { id, courseId };
  }
  const year = () => new Date(Date.now() + 9 * 3600 * 1000).toISOString().slice(0, 4);
  const addTest1 = async (courseId) => {
    await createAccount(db, { loginId: 'test1', name: '이시험', virtual: true }, 2);
    await admin('assignCourse', { courseId, userCode: 'test1' });
  };
  const asTest1 = async (action, args, client = db) => {
    const res = { headers: {}, setHeader() {}, end(b) { this.body = JSON.parse(b); } };
    await handleStudyRoom({ method: 'POST', headers: { referer: `${ORIGIN}/admin`, cookie: cookie() }, body: { action, args, as: 'test1' } }, res, client);
    return res.body;
  };

  it('issues only to a learner who finished the course, with a snapshot of the names', async () => {
    const { id, courseId } = await course();
    expect((await yhkim('certificate', { courseId })).message).toBe('과정을 완료한 뒤에 발급할 수 있습니다.');
    await finish(id);
    const first = (await yhkim('certificate', { courseId })).data;
    expect(first).toEqual({ no: `${year()}-0001`, name: '김윤형', course: '과정', issuedOn: expect.stringMatching(/^\d{4}-\d{2}-\d{2}$/) });
    await admin('saveCourse', { id: courseId, name: '바뀐 이름', lectureIds: [id], kind: 'assigned' });
    await db.from('study_progress').delete().eq('id', `${id}:A`);
    expect((await yhkim('certificate', { courseId })).data).toEqual(first);
    expect((await yhkim('room')).data.myCertificates).toEqual({ [courseId]: first });
  });

  it('numbers in order and shows the numbers only to the admin', async () => {
    const { id, courseId } = await course();
    await addTest1(courseId);
    await finish(id);
    await finish(id, 'test1');
    await yhkim('certificate', { courseId });
    expect((await asTest1('certificate', { courseId })).data).toMatchObject({ no: `${year()}-0002`, name: '이시험' });
    expect((await admin('room')).data.certificateNos).toEqual({ [`${courseId}:A`]: `${year()}-0001`, [`${courseId}:test1`]: `${year()}-0002` });
    const mine = (await yhkim('room')).data;
    expect(mine.certificateNos).toBeUndefined();
    expect(mine.myCertificates[courseId].no).toBe(`${year()}-0001`);
  });

  it('takes the next number when another server used it first', async () => {
    const { id, courseId } = await course();
    await finish(id);
    const from = db.from;
    let refused = 0;
    const client = { ...db, from: (t) => {
      const q = from(t);
      if (t !== 'study_certificates') return q;
      const insert = q.insert;
      q.insert = (rows) => (refused++ ? insert(rows) : { then: (ok) => ok({ data: null, error: { code: '23505', message: 'duplicate key' } }) });
      return q;
    } };
    expect((await yhkim('certificate', { courseId }, { client })).ok).toBe(true);
    expect(refused).toBe(2);
  });

  it('refuses a course the learner is not in and the admin, and drops records with the course', async () => {
    const { id, courseId } = await course();
    await finish(id);
    const other = (await admin('saveCourse', { name: '다른 과정', lectureIds: [id], kind: 'open' })).data;
    expect((await yhkim('certificate', { courseId: other })).status).toBe(403);
    expect((await admin('certificate', { courseId })).status).toBe(403);
    await yhkim('certificate', { courseId });
    await admin('deleteCourse', { id: courseId });
    expect((await db.from('study_certificates').select('data')).data).toEqual([]);
  });

  it('still opens the rooms before the certificate table exists', async () => {
    await course();
    const from = db.from;
    const client = { ...db, from: (t) => (t === 'study_certificates' ? { select: async () => ({ data: null, error: { message: 'no table' } }) } : from(t)) };
    expect((await yhkim('room', {}, { client })).data.myCertificates).toEqual({});
    expect((await admin('room', {}, { client })).data.certificateNos).toEqual({});
  });
});

describe('study room notices', () => {
  const post = (extra = {}) => admin('postNotice', { title: '안내', body: '내용', courseId: '', ...extra });
  const addTest1 = () => createAccount(db, { loginId: 'test1', name: '이시험', virtual: true }, 2);
  const asTest1 = async (action, args) => {
    const res = { headers: {}, setHeader() {}, end(b) { this.body = JSON.parse(b); } };
    await handleStudyRoom({ method: 'POST', headers: { referer: `${ORIGIN}/admin`, cookie: cookie() }, body: { action, args, as: 'test1' } }, res, db);
    return res.body;
  };

  it('shows a notice for everyone to each learner, and a course notice only to its members', async () => {
    await addTest1();
    const id = await lecture();
    const courseId = (await admin('saveCourse', { name: '입문', lectureIds: [id], kind: 'open' })).data;
    await admin('assignCourse', { courseId, userCode: 'test1' });
    await post({ title: '전체 안내' });
    await new Promise((r) => setTimeout(r, 5)); // 최신 순을 확인하려면 올린 시각이 달라야 한다.
    await post({ title: '과정 안내', courseId });
    expect((await yhkim('notices')).data.map((n) => n.title)).toEqual(['전체 안내']);
    expect((await asTest1('notices')).data.map((n) => [n.title, n.courseName, n.read])).toEqual([['과정 안내', '입문', false], ['전체 안내', '', false]]);
  });

  it('records a read once and gives the admin counts, not names', async () => {
    await addTest1();
    const noticeId = (await post()).data;
    expect((await yhkim('readNotice', { id: noticeId })).ok).toBe(true);
    expect((await yhkim('readNotice', { id: noticeId })).ok).toBe(true);
    expect((await yhkim('notices')).data[0].read).toBe(true);
    expect((await asTest1('notices')).data[0].read).toBe(false);
    const [row] = (await admin('notices')).data;
    expect(row).toMatchObject({ title: '안내', body: '내용', courseId: '', readCount: 1, targetCount: 2 });
    expect(JSON.stringify(row)).not.toContain('김윤형');
  });

  it('lets only the admin write, and only members read a course notice', async () => {
    await addTest1();
    const id = await lecture();
    const courseId = (await admin('saveCourse', { name: '입문', lectureIds: [id], kind: 'open' })).data;
    const noticeId = (await post({ courseId })).data;
    expect((await yhkim('postNotice', { title: 'a', body: 'b', courseId: '' })).status).toBe(403);
    expect((await yhkim('deleteNotice', { id: noticeId })).status).toBe(403);
    expect((await yhkim('readNotice', { id: noticeId })).status).toBe(403);
    expect((await admin('readNotice', { id: noticeId })).status).toBe(403);
  });

  it('checks the input', async () => {
    expect((await post({ title: ' ' })).message).toBe('제목을 80자 안으로 적어 주세요.');
    expect((await post({ title: 'a'.repeat(81) })).status).toBe(400);
    expect((await post({ body: '' })).message).toBe('내용을 2,000자 안으로 적어 주세요.');
    expect((await post({ body: 'a'.repeat(2001) })).status).toBe(400);
    expect((await post({ courseId: 'none' })).message).toBe('과정을 찾을 수 없습니다.');
  });

  it('removes reads with the notice, and course notices with the course', async () => {
    const id = await lecture();
    const courseId = (await admin('saveCourse', { name: '입문', lectureIds: [id], kind: 'open' })).data;
    await admin('assignCourse', { courseId, userCode: 'A' });
    const first = (await post()).data;
    const second = (await post({ courseId })).data;
    await yhkim('readNotice', { id: first });
    await yhkim('readNotice', { id: second });
    expect((await db.from('study_notice_reads').select('data')).data).toHaveLength(2);
    await admin('deleteNotice', { id: first });
    await admin('deleteCourse', { id: courseId });
    expect((await db.from('study_notices').select('data')).data).toEqual([]);
    expect((await db.from('study_notice_reads').select('data')).data).toEqual([]);
  });

  it('shows no notices before the tables exist', async () => {
    const from = db.from;
    const client = { ...db, from: (t) => (t.startsWith('study_notice') ? { select: async () => ({ data: null, error: { message: 'no table' } }) } : from(t)) };
    expect((await yhkim('notices', {}, { client })).data).toEqual([]);
    expect((await admin('notices', {}, { client })).data).toEqual([]);
  });
});
