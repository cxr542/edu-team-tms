/**
 * 학습실 API. POST { action, args } 하나로 받는다. 저장 규칙은 화면과 같은 studyStore 를 쓰고,
 * 역할은 요청에서 서버가 정한다(본문의 role 은 쓰지 않는다).
 *
 * 관리자는 관리자 로그인, 수강생(/yhkim)은 수강생 전용 비밀번호(studySession.js)로 확인한다.
 * 주소(Referer)만으로는 누구나 흉내 낼 수 있어 둘 다 서명된 쿠키가 있어야 한다.
 */
import { randomUUID } from 'node:crypto';
import { TEAM_KPI_MEMBERS } from '../../src/constants/kpiMembers.js';
import { createStudyStore } from '../../src/utils/studyStore.js';
import { lectureFileIds, STUDY_LANGS } from '../../src/utils/studyLangs.js';
import { STUDY_ADMIN_CODE } from '../../src/utils/studyRoomAccess.js';
import { checkLoginAllowed, clientIp, recordLoginResult } from './adminLoginThrottle.js';
import { canUseAdminWrite } from './adminWriteGuard.js';
import { readJsonBody } from './announcementEngagement.js';
import { isAllowedPublishOrigin } from './publishOrigin.js';
import { isAdminRouteReferer } from './requestScope.js';
import { createSupabaseStudyBackend, STUDY_BUCKET } from './studyBackend.js';
import { createLearnerCookie, hasLearnerSession, isLearnerLoginConfigured, LEARNERS, verifyLearnerPassword } from './studySession.js';

const MAX_BYTES = 50 * 1024 * 1024;
const MAX_HTML = 1024 * 1024;
const MAX_PAGES = 2000;
const URL_SECONDS = 3600;
const KINDS = { slides: 'pdf', video: 'mp4', pptx: 'pptx' };
const PATH_RE = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}\/(slides\.pdf|video\.mp4|pptx\.pptx)$/;
const DENIED = '권한이 없습니다.';

const stores = new WeakMap();
function storeFor(client) {
  if (!stores.has(client)) {
    const backend = createSupabaseStudyBackend(client);
    stores.set(client, { backend, store: createStudyStore(backend, { newId: randomUUID }) });
  }
  return stores.get(client);
}

function json(res, status, body) {
  res.statusCode = status;
  res.setHeader('Content-Type', 'application/json; charset=utf-8');
  res.setHeader('Cache-Control', 'no-store');
  res.end(JSON.stringify(body));
}

const fail = (res, status, message, code) => json(res, status, { ok: false, message, code });

class Refused extends Error {
  constructor(status, message, code) {
    super(message);
    this.status = status;
    this.code = code;
  }
}

/** 요청을 보낸 화면. 관리자 화면이거나 수강생 주소여야 한다. */
function resolvePage(req) {
  const referer = String(req.headers?.referer || '');
  if (!isAllowedPublishOrigin(referer)) throw new Refused(403, DENIED);
  if (isAdminRouteReferer(req)) return { isAdmin: true };
  const slug = new URL(referer).pathname.split('/')[1];
  if (!Object.hasOwn(LEARNERS, slug)) throw new Refused(403, DENIED);
  return { isAdmin: false, slug };
}

function resolveRole(req) {
  const page = resolvePage(req);
  if (page.isAdmin) {
    if (!canUseAdminWrite(req)) throw new Refused(401, '관리자 화면(/admin)에서 로그인한 뒤 다시 열어 주세요.');
    return { isAdmin: true, userCode: STUDY_ADMIN_CODE };
  }
  if (!hasLearnerSession(req, page.slug)) throw new Refused(401, '수강생 비밀번호로 로그인해 주세요.', 'learner-login');
  return { isAdmin: false, userCode: LEARNERS[page.slug] };
}

async function learnerLogin(req, res, args) {
  const page = resolvePage(req);
  if (page.isAdmin) throw new Refused(403, DENIED);
  if (!isLearnerLoginConfigured(page.slug)) throw new Refused(501, '수강생 비밀번호가 설정되지 않았습니다.');
  // 관리자 로그인과 실패 횟수를 따로 센다. 수강생 로그인 성공이 관리자 쪽 횟수를 지우지 않게 한다.
  const attempt = { headers: { 'x-forwarded-for': `study:${clientIp(req)}` } };
  const gate = await checkLoginAllowed(attempt);
  if (gate.blocked) {
    res.setHeader('Retry-After', String(gate.retryAfterSec));
    throw new Refused(429, `로그인 시도가 너무 많습니다. ${Math.ceil(gate.retryAfterSec / 60)}분 뒤 다시 시도해 주세요.`);
  }
  const ok = verifyLearnerPassword(page.slug, args.password);
  await recordLoginResult(attempt, ok);
  if (!ok) throw new Refused(401, '비밀번호가 올바르지 않습니다.', 'learner-login');
  res.setHeader('Set-Cookie', createLearnerCookie(page.slug));
  return json(res, 200, { ok: true, data: null });
}

function requireAdmin(role) {
  if (!role.isAdmin) throw new Refused(403, DENIED);
}

function checkFileInfo({ kind, name, size }) {
  const ext = Object.hasOwn(KINDS, kind) ? KINDS[kind] : null;
  if (!ext || typeof name !== 'string' || name.length > 255 || !name.toLowerCase().endsWith(`.${ext}`)) {
    throw new Error('슬라이드는 PDF, 영상은 MP4, 원본은 PPTX 파일만 올릴 수 있습니다.');
  }
  if (!Number.isInteger(size) || size <= 0 || size > MAX_BYTES) throw new Error('파일 1개당 50MB까지 올릴 수 있습니다.');
  return { kind, name, size, ext };
}

/** 저장할 때 받는 파일 값은 방금 올린 파일의 ID여야 한다. 다른 강의의 파일은 받지 않는다. */
async function fileRef(backend, value, kind) {
  if (value === undefined || value === null) return value;
  const row = typeof value.storedId === 'string' ? await backend.get('files', value.storedId) : null;
  const used = (await backend.getAll('lectures')).some((l) => lectureFileIds(l).includes(row?.id));
  if (!row || row.kind !== kind || used) throw new Error('파일을 다시 올려 주세요.');
  return { storedId: row.id, name: row.name };
}

const checkPages = (slides, pages) => {
  if (slides && !(Number.isInteger(pages) && pages > 0 && pages <= MAX_PAGES)) {
    throw new Error('슬라이드 쪽수를 확인할 수 없습니다.');
  }
};

async function fileSet(backend, args) {
  const slides = await fileRef(backend, args.slides, 'slides');
  checkPages(slides, args.pages);
  return {
    pages: args.pages,
    slides: slides || undefined,
    video: await fileRef(backend, args.video, 'video'),
    pptx: await fileRef(backend, args.pptx, 'pptx'),
  };
}

async function lectureInput(backend, args) {
  const langs = {};
  for (const { code } of STUDY_LANGS) {
    const next = args.langs?.[code];
    if (next !== undefined) langs[code] = next === null ? null : await fileSet(backend, next);
  }
  const input = {
    id: args.id || undefined,
    title: args.title,
    description: args.description,
    syntheticVoice: args.syntheticVoice,
    ...(await fileSet(backend, args)),
    langs,
  };
  // 한 파일을 여러 칸에 넣으면 한쪽을 지울 때 다른 쪽도 사라진다.
  const ids = [input, ...Object.values(langs)].flatMap((set) => [set?.slides, set?.video, set?.pptx]).filter(Boolean).map((f) => f.storedId);
  if (new Set(ids).size !== ids.length) throw new Error('파일을 다시 올려 주세요.');
  return input;
}

function labInput(args) {
  if (args.html && (typeof args.html !== 'string' || args.html.length > MAX_HTML)) {
    throw new Error('HTML 파일은 1MB까지 올릴 수 있습니다.');
  }
  return args;
}

const ACTIONS = {
  async room({ store, backend }) {
    const [lectures, lab, rows] = await Promise.all([store.listLectures(), store.listLab(), backend.getAll('progress')]);
    const codes = new Set(TEAM_KPI_MEMBERS.map((m) => m.code));
    const progress = Object.fromEntries(rows.filter((p) => codes.has(p.userCode)).map((p) => [p.id, p]));
    // 실험 HTML은 크기 때문에 목록에 싣지 않고 열 때 하나씩 내려준다(함수 응답 한도 약 4.5MB).
    return { lectures, lab: lab.map(({ html, ...item }) => ({ ...item, hasHtml: Boolean(html) })), progress };
  },
  // 수강생에게는 본인 진도와 본인 글, 그 글에 달린 답글만 보낸다.
  async dashboard({ store, backend }, role) {
    const [lectures, rows, all] = await Promise.all([store.listLectures(), backend.getAll('progress'), backend.getAll('posts')]);
    const mine = new Set(all.filter((p) => p.userCode === role.userCode).map((p) => p.id));
    const visible = (p) => role.isAdmin || p.userCode === role.userCode;
    return {
      learners: role.isAdmin ? Object.values(LEARNERS) : [role.userCode],
      lectures,
      progress: Object.fromEntries(rows.filter(visible).map((p) => [p.id, p])),
      posts: all.filter((p) => visible(p) || mine.has(p.parentId)),
    };
  },
  posts: ({ store }, role, a) => store.listPosts(a.lectureId),
  labHtml: async ({ backend }, role, a) => (await backend.get('lab', String(a.id)))?.html || null,
  async fileUrl({ backend, client }, role, a) {
    const row = a.id ? await backend.get('files', String(a.id)) : null;
    if (!row?.path) return null;
    const { data, error } = await client.storage.from(STUDY_BUCKET).createSignedUrl(row.path, URL_SECONDS);
    if (error) throw new TypeError(error.message);
    return { url: data.signedUrl };
  },
  async sign({ client }, role, a) {
    requireAdmin(role);
    const { kind, ext } = checkFileInfo(a);
    const path = `${randomUUID()}/${kind}.${ext}`;
    const { data, error } = await client.storage.from(STUDY_BUCKET).createSignedUploadUrl(path);
    if (error || !data?.signedUrl) throw new TypeError(error?.message || 'no upload url');
    return { path, signedUrl: data.signedUrl };
  },
  async register({ backend, client }, role, a) {
    requireAdmin(role);
    const { kind, name, size, ext } = checkFileInfo(a);
    const path = String(a.path || '');
    if (!PATH_RE.test(path) || !path.endsWith(`/${kind}.${ext}`)) throw new Error('파일 경로가 올바르지 않습니다.');
    const [folder, file] = path.split('/');
    const { data, error } = await client.storage.from(STUDY_BUCKET).list(folder);
    if (error) throw new TypeError(error.message);
    const stored = (data || []).find((f) => f.name === file);
    if (!stored) throw new Refused(409, '올라간 파일을 찾을 수 없습니다.');
    if (Number(stored.metadata?.size) !== size) throw new Refused(409, '파일 크기가 일치하지 않습니다.');
    if ((await backend.getAll('files')).some((f) => f.path === path)) throw new Refused(409, '이미 등록된 파일입니다.');
    const id = randomUUID();
    const { error: saveError } = await client.from('study_files').upsert([{ id, data: { id, name, path, size, kind } }]);
    if (saveError) throw new TypeError(saveError.message);
    return { fileId: id };
  },
  saveLecture: async ({ store, backend }, role, a) => store.saveLecture(role, await lectureInput(backend, a)),
  deleteLecture: ({ store }, role, a) => store.deleteLecture(role, a.id),
  markSeen: ({ store }, role, a) => store.markSeen(role, a.lectureId, a.page),
  setDone: ({ store }, role, a) => store.setDone(role, a.lectureId, a.done),
  addPost: ({ store }, role, a) => store.addPost(role, a.lectureId, a.body, a.parentId || null),
  editPost: ({ store }, role, a) => store.editPost(role, a.id, a.body),
  deletePost: ({ store }, role, a) => store.deletePost(role, a.id),
  addLab: ({ store }, role, a) => store.addLab(role, labInput(a)),
  editLab: ({ store }, role, a) => store.editLab(role, a.id, labInput(a)),
  deleteLab: ({ store }, role, a) => store.deleteLab(role, a.id),
};

export async function handleStudyRoom(req, res, client) {
  if (req.method !== 'POST') {
    res.setHeader('Allow', 'POST');
    return fail(res, 405, 'method not allowed');
  }
  if (!client) return fail(res, 501, '학습실 저장소가 설정되지 않았습니다.');
  try {
    const body = await readJsonBody(req);
    const action = body?.action;
    if (action === 'login') return await learnerLogin(req, res, body.args || {});
    const role = resolveRole(req);
    if (!Object.hasOwn(ACTIONS, action)) return fail(res, 400, '요청이 올바르지 않습니다.');
    const data = await ACTIONS[action]({ ...storeFor(client), client }, role, body.args || {});
    return json(res, 200, { ok: true, data: data ?? null });
  } catch (err) {
    if (err instanceof Refused) return fail(res, err.status, err.message, err.code);
    // studyStore 와 위의 검사는 사용자에게 보일 문구를 Error 로 던진다. 그 밖의 오류 내용은 감춘다.
    if (err?.constructor === Error && !err.cause) return fail(res, err.message === DENIED ? 403 : 400, err.message);
    console.error('[study-room] failed:', err?.cause?.message || err?.message || err);
    return fail(res, 500, '학습실 자료를 처리하지 못했습니다.');
  }
}
