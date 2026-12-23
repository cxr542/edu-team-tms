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
  return (await admin('saveLecture', { title: '개요', pages: 3, slides })).data;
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
    const slides = await upload('slides', 'a.pdf');
    const res = await yhkim('fileUrl', { id: slides.storedId });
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
