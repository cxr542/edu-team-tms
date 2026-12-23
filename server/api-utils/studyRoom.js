/**
 * 학습실 API. POST { action, args } 하나로 받는다. 저장 규칙은 화면과 같은 studyStore 를 쓰고,
 * 역할은 요청에서 서버가 정한다(본문의 role 은 쓰지 않는다).
 *
 * 시험 기간에는 /yhkim 수강생도 관리자 로그인 쿠키가 있어야 한다. 주소(Referer)만으로는
 * 누구나 흉내 낼 수 있어서다. 팀원에게 열기 전에는 구성원 로그인이 필요하다.
 */
import { randomUUID } from 'node:crypto';
import { TEAM_KPI_MEMBERS, TEAM_LEADER_MEMBER_CODE } from '../../src/constants/kpiMembers.js';
import { createStudyStore } from '../../src/utils/studyStore.js';
import { STUDY_ADMIN_CODE } from '../../src/utils/studyRoomAccess.js';
import { hasValidAdminSession } from './adminSession.js';
import { canUseAdminWrite } from './adminWriteGuard.js';
import { readJsonBody } from './announcementEngagement.js';
import { isAllowedPublishOrigin } from './publishOrigin.js';
import { isAdminRouteReferer } from './requestScope.js';
import { createSupabaseStudyBackend, STUDY_BUCKET } from './studyBackend.js';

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

const fail = (res, status, message) => json(res, status, { ok: false, message });

class Refused extends Error {
  constructor(status, message) {
    super(message);
    this.status = status;
  }
}

function resolveRole(req) {
  const referer = String(req.headers?.referer || '');
  if (!isAllowedPublishOrigin(referer)) throw new Refused(403, DENIED);
  const isAdminPage = isAdminRouteReferer(req);
  const isLearnerPage = !isAdminPage && new URL(referer).pathname.split('/')[1] === 'yhkim';
  if (!isAdminPage && !isLearnerPage) throw new Refused(403, DENIED);
  const signedIn = isAdminPage ? canUseAdminWrite(req) : hasValidAdminSession(req);
  if (!signedIn) throw new Refused(401, '관리자 화면(/admin)에서 로그인한 뒤 다시 열어 주세요.');
  return isAdminPage
    ? { isAdmin: true, userCode: STUDY_ADMIN_CODE }
    : { isAdmin: false, userCode: TEAM_LEADER_MEMBER_CODE };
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
  const used = (await backend.getAll('lectures')).some((l) => [l.slidesId, l.videoId, l.pptxId].includes(row?.id));
  if (!row || row.kind !== kind || used) throw new Error('파일을 다시 올려 주세요.');
  return { storedId: row.id, name: row.name };
}

async function lectureInput(backend, args) {
  const slides = await fileRef(backend, args.slides, 'slides');
  if (slides && !(Number.isInteger(args.pages) && args.pages > 0 && args.pages <= MAX_PAGES)) {
    throw new Error('슬라이드 쪽수를 확인할 수 없습니다.');
  }
  return {
    id: args.id || undefined,
    title: args.title,
    description: args.description,
    syntheticVoice: args.syntheticVoice,
    pages: args.pages,
    slides: slides || undefined,
    video: await fileRef(backend, args.video, 'video'),
    pptx: await fileRef(backend, args.pptx, 'pptx'),
  };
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
    const role = resolveRole(req);
    const body = await readJsonBody(req);
    const action = body?.action;
    if (!Object.hasOwn(ACTIONS, action)) return fail(res, 400, '요청이 올바르지 않습니다.');
    const data = await ACTIONS[action]({ ...storeFor(client), client }, role, body.args || {});
    return json(res, 200, { ok: true, data: data ?? null });
  } catch (err) {
    if (err instanceof Refused) return fail(res, err.status, err.message);
    // studyStore 와 위의 검사는 사용자에게 보일 문구를 Error 로 던진다. 그 밖의 오류 내용은 감춘다.
    if (err?.constructor === Error && !err.cause) return fail(res, err.message === DENIED ? 403 : 400, err.message);
    console.error('[study-room] failed:', err?.cause?.message || err?.message || err);
    return fail(res, 500, '학습실 자료를 처리하지 못했습니다.');
  }
}
