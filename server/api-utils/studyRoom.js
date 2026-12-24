/**
 * 학습실 API. POST { action, args } 하나로 받는다. 저장 규칙은 화면과 같은 studyStore 를 쓰고,
 * 역할은 요청에서 서버가 정한다(본문의 role 은 쓰지 않는다).
 *
 * 관리자는 관리자 로그인, 수강생(/study, /yhkim)은 학습실 계정(studyAccounts.js)으로 확인한다.
 * 주소(Referer)만으로는 누구나 흉내 낼 수 있어 둘 다 서명된 쿠키가 있어야 한다.
 */
import { randomUUID } from 'node:crypto';
import { createStudyStore } from '../../src/utils/studyStore.js';
import { accessMap, courseProgress, koreaDay } from '../../src/utils/studyCourses.js';
import { lectureFileIds, STUDY_LANGS } from '../../src/utils/studyLangs.js';
import { STUDY_ADMIN_CODE } from '../../src/utils/studyRoomAccess.js';
import { checkLoginAllowed, clientIp, recordLoginResult } from './adminLoginThrottle.js';
import { canUseAdminWrite } from './adminWriteGuard.js';
import { readJsonBody } from './announcementEngagement.js';
import { isAllowedPublishOrigin } from './publishOrigin.js';
import { isAdminRouteReferer } from './requestScope.js';
import { createSupabaseStudyBackend, STUDY_BUCKET } from './studyBackend.js';
import {
  checkPassword, createAccount, getAccount, listAccounts, normalizeLoginId,
  setAccountActive, setAccountPassword, userCodeOf,
} from './studyAccounts.js';
import {
  approveRequest, assignCourse, cancelRequest, deleteCourse, listCourses, listEnrollments,
  rejectRequest, removeEnrollment, removeLectureFromCourses, requestCourse, saveCourse,
} from './studyCourses.js';
import { deleteSurveys, listSurveys, saveSurvey, surveyResults } from './studySurveys.js';
import { createNotice, deleteCourseNotices, deleteNotice, listNotices, listReads, markNoticeRead } from './studyNotices.js';
import { deleteCertificates, issueCertificate, listCertificates, sheetOf } from './studyCertificates.js';
import { clearLearnerCookie, createLearnerCookie, isLearnerLoginConfigured, isValidLearnerSession, readLearnerCookie } from './studySession.js';

const MAX_BYTES = 50 * 1024 * 1024;
const MAX_HTML = 1024 * 1024;
const MAX_PAGES = 2000;
const URL_SECONDS = 3600;
const KINDS = { slides: 'pdf', video: 'mp4', pptx: 'pptx' };
const PATH_RE = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}\/(slides\.pdf|video\.mp4|pptx\.pptx)$/;
const DENIED = '권한이 없습니다.';
const LEARNER_PAGES = ['study', 'yhkim'];
const LOGIN_FAILED = '아이디 또는 비밀번호가 올바르지 않습니다.';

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
  if (!LEARNER_PAGES.includes(slug)) throw new Refused(403, DENIED);
  return { isAdmin: false };
}

/** 관리자가 「이 수강생으로 보기」를 할 때의 역할. 실제 수강생의 기록은 대신 쓸 수 없어 가상 수강생만 받는다. */
async function virtualRole(client, loginId) {
  const account = await getAccount(client, normalizeLoginId(loginId));
  if (!account?.active || account.passwordHash) throw new Refused(403, DENIED);
  return { isAdmin: false, userCode: userCodeOf(account.id), name: account.name };
}

async function resolveRole(req, client, as) {
  if (resolvePage(req).isAdmin) {
    if (!canUseAdminWrite(req)) throw new Refused(401, '관리자 화면(/admin)에서 로그인한 뒤 다시 열어 주세요.');
    if (as) return virtualRole(client, as);
    return { isAdmin: true, userCode: STUDY_ADMIN_CODE, name: '관리자' };
  }
  const session = readLearnerCookie(req);
  const account = session && (await getAccount(client, session.id));
  if (!isValidLearnerSession(session, account)) throw new Refused(401, '아이디와 비밀번호로 로그인해 주세요.', 'learner-login');
  return { isAdmin: false, userCode: userCodeOf(account.id), name: account.name };
}

async function learnerLogin(req, res, client, args) {
  if (resolvePage(req).isAdmin) throw new Refused(403, DENIED);
  if (!isLearnerLoginConfigured()) throw new Refused(501, '수강생 로그인이 설정되지 않았습니다.');
  // 관리자 로그인과 실패 횟수를 따로 센다. 수강생 로그인 성공이 관리자 쪽 횟수를 지우지 않게 한다.
  const attempt = { headers: { 'x-forwarded-for': `study:${clientIp(req)}` } };
  const gate = await checkLoginAllowed(attempt);
  if (gate.blocked) {
    res.setHeader('Retry-After', String(gate.retryAfterSec));
    throw new Refused(429, `로그인 시도가 너무 많습니다. ${Math.ceil(gate.retryAfterSec / 60)}분 뒤 다시 시도해 주세요.`);
  }
  const account = await getAccount(client, normalizeLoginId(args.loginId));
  const ok = checkPassword(args.password, account?.passwordHash) && account.active;
  // 성공은 기록하지 않는다. 기록하면 실패 횟수가 지워져, 자기 계정 로그인을 섞어 남의 비밀번호를 계속 시도할 수 있다.
  if (!ok) {
    await recordLoginResult(attempt, false);
    throw new Refused(401, LOGIN_FAILED, 'learner-login');
  }
  res.setHeader('Set-Cookie', createLearnerCookie(account));
  return json(res, 200, { ok: true, data: null });
}

function learnerLogout(req, res) {
  if (resolvePage(req).isAdmin) throw new Refused(403, DENIED);
  res.setHeader('Set-Cookie', clearLearnerCookie());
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

/**
 * 이름·수강생 목록용 계정. 관리자 화면은 study_users 테이블을 만들기 전에도 열려야 하므로
 * 읽지 못하면 빈 목록으로 계속한다.
 */
async function accountsFor(client, role) {
  try {
    return await listAccounts(client);
  } catch (err) {
    if (!role.isAdmin) throw err;
    console.error('[study-room] accounts unavailable:', err.message);
    return [];
  }
}

const namesOf = (accounts) => Object.fromEntries(accounts.map((a) => [a.userCode, a.name]));
const activeCodes = async (client) => (await listAccounts(client)).filter((a) => a.active).map((a) => a.userCode);

/** 과정과 수강 기록. 계정과 같이, 관리자 화면은 테이블을 만들기 전에도 열려야 한다. */
async function coursesFor(client, role) {
  try {
    const [courses, enrollments] = await Promise.all([listCourses(client), listEnrollments(client)]);
    return { courses, enrollments, access: accessMap(courses, enrollments) };
  } catch (err) {
    if (!role.isAdmin) throw err;
    console.error('[study-room] courses unavailable:', err.message);
    return { courses: [], enrollments: [], access: {} };
  }
}

/** 조사 테이블을 만들기 전에도 화면은 열려야 해서, 읽지 못하면 응답이 없는 것으로 본다. */
async function surveysFor(client, role) {
  const rows = await listSurveys(client).catch((err) => {
    console.error('[study-room] surveys unavailable:', err.message);
    return [];
  });
  if (role.isAdmin) return { surveyResults: surveyResults(rows) };
  const mine = rows.filter((r) => r.userCode === role.userCode);
  return { mySurveys: Object.fromEntries(mine.map((r) => [r.courseId, { scores: r.scores, comment: r.comment }])) };
}

/** 수료증 테이블을 만들기 전에도 화면은 열려야 해서, 읽지 못하면 발급한 것이 없는 것으로 본다. */
async function certificatesFor(client, role) {
  const rows = await listCertificates(client).catch((err) => {
    console.error('[study-room] certificates unavailable:', err.message);
    return [];
  });
  if (role.isAdmin) return { certificateNos: Object.fromEntries(rows.map((r) => [r.id, r.no])) };
  return { myCertificates: Object.fromEntries(rows.filter((r) => r.userCode === role.userCode).map((r) => [r.courseId, sheetOf(r)])) };
}

/** 내가 수강 중인 과정. 아니면 거부한다. */
async function requireMyCourse(client, role, courseId) {
  const { courses, enrollments } = await coursesFor(client, role);
  const course = courses.find((c) => c.id === courseId);
  if (!course || !enrollments.some((e) => e.courseId === course.id && e.userCode === role.userCode && e.status === 'approved')) {
    throw new Refused(403, DENIED);
  }
  return course;
}

/** 서버의 진도로 과정 완료를 확인한다. */
async function isCourseComplete({ store, backend }, role, course) {
  const [lectures, rows] = await Promise.all([store.listLectures(), backend.getAll('progress')]);
  const progress = Object.fromEntries(rows.map((p) => [p.id, p]));
  return courseProgress(course, progress, role.userCode, lectures, koreaDay(Date.now())).complete;
}

/** 이 수강생에게 보이는 공지: 전체 공지와, 수강이 승인된 과정의 공지. */
async function noticesFor(client, role) {
  const [notices, { courses, enrollments }] = await Promise.all([listNotices(client), coursesFor(client, role)]);
  const mine = new Set(enrollments.filter((e) => e.userCode === role.userCode && e.status === 'approved').map((e) => e.courseId));
  return notices
    .filter((n) => !n.courseId || mine.has(n.courseId))
    .map((n) => ({ ...n, courseName: courses.find((c) => c.id === n.courseId)?.name || '' }));
}

/** 관리자에게는 읽은 사람 이름 없이 지금 대상 가운데 몇 명이 읽었는지만 보낸다. */
async function noticeCounts(client, role) {
  const [notices, reads, accounts, { courses, enrollments }] = await Promise.all([listNotices(client), listReads(client), accountsFor(client, role), coursesFor(client, role)]);
  const active = accounts.filter((a) => a.active).map((a) => a.userCode);
  return notices.map((n) => {
    const targets = new Set(n.courseId
      ? active.filter((code) => enrollments.some((e) => e.courseId === n.courseId && e.userCode === code && e.status === 'approved'))
      : active);
    return {
      ...n,
      courseName: courses.find((c) => c.id === n.courseId)?.name || '',
      readCount: reads.filter((r) => r.noticeId === n.id && targets.has(r.userCode)).length,
      targetCount: targets.size,
    };
  });
}

/** 목록에는 퀴즈가 있는지만 싣는다. 문제와 정답은 담지 않는다. */
async function withQuizFlag(backend, lectures) {
  const ids = new Set((await backend.getAll('quizzes')).map((q) => q.id));
  return lectures.map((l) => ({ ...l, hasQuiz: ids.has(l.id) }));
}

/** 수강생이 볼 수 있는 강의 ID. */
const myLectureIds = async (client, role) => new Set((await coursesFor(client, role)).access[role.userCode] || []);

/** 내 과정의 강의가 아니면 거부한다. 관리자는 모두 볼 수 있다. */
async function requireLecture(client, role, lectureId) {
  if (role.isAdmin) return;
  if (!(await myLectureIds(client, role)).has(lectureId)) throw new Refused(403, DENIED, 'lecture-denied');
}

async function requirePost(client, backend, role, postId) {
  if (role.isAdmin) return;
  const post = await backend.get('posts', String(postId));
  if (post) await requireLecture(client, role, post.lectureId);
}

/** 수강생 화면의 과정 정보. 다른 수강생의 수강 상태는 담지 않고 남은 자리 수만 준다. */
async function learnerCourses(client, role, { courses, enrollments }) {
  const active = new Set(await activeCodes(client));
  const mine = new Map(enrollments.filter((e) => e.userCode === role.userCode).map((e) => [e.courseId, e.status]));
  const open = courses.filter((c) => {
    const status = mine.get(c.id);
    if (status === 'approved') return false;
    return status === 'requested' || (c.kind === 'open' && (c.accepting || status === 'rejected'));
  });
  return {
    courses: courses.filter((c) => mine.get(c.id) === 'approved'),
    openCourses: open.map((c) => {
      const taken = enrollments.filter((e) => e.courseId === c.id && e.status === 'approved' && active.has(e.userCode)).length;
      const remaining = c.capacity === null ? null : Math.max(0, c.capacity - taken);
      return {
        id: c.id, name: c.name, description: c.description, dueDate: c.dueDate, capacity: c.capacity,
        remaining, full: remaining === 0, status: mine.get(c.id) || null, accepting: c.accepting,
      };
    }),
  };
}

const ACTIONS = {
  async room({ store, backend, client }, role) {
    const [lectures, lab, rows, accounts] = await Promise.all([store.listLectures(), store.listLab(), backend.getAll('progress'), accountsFor(client, role)]);
    const study = await coursesFor(client, role);
    const allowed = new Set(study.access[role.userCode] || []);
    const canSee = (lectureId) => role.isAdmin || allowed.has(lectureId);
    const codes = new Set(role.isAdmin ? accounts.map((a) => a.userCode) : [role.userCode]);
    const progress = Object.fromEntries(rows.filter((p) => codes.has(p.userCode) && canSee(p.lectureId)).map((p) => [p.id, p]));
    const learners = role.isAdmin
      ? accounts.filter((a) => a.active).map((a) => ({ code: a.userCode, name: a.name }))
      : [{ code: role.userCode, name: role.name }];
    // 실험 HTML은 크기 때문에 목록에 싣지 않고 열 때 하나씩 내려준다(함수 응답 한도 약 4.5MB).
    return {
      ...(role.isAdmin ? study : await learnerCourses(client, role, study)),
      lectures: await withQuizFlag(backend, lectures.filter((l) => canSee(l.id))),
      lab: lab.map(({ html, ...item }) => ({ ...item, hasHtml: Boolean(html) })),
      progress,
      me: { userCode: role.userCode, name: role.name },
      ...(await surveysFor(client, role)),
      ...(await certificatesFor(client, role)),
      names: namesOf(accounts),
      learners,
    };
  },
  // 수강생에게는 본인 진도와 본인 글, 그 글에 달린 답글만 보낸다.
  async dashboard({ store, backend, client }, role) {
    const [lectures, rows, all, accounts] = await Promise.all([store.listLectures(), backend.getAll('progress'), backend.getAll('posts'), accountsFor(client, role)]);
    const mine = new Set(all.filter((p) => p.userCode === role.userCode).map((p) => p.id));
    const study = await coursesFor(client, role);
    const allowed = new Set(study.access[role.userCode] || []);
    const canSee = (lectureId) => role.isAdmin || allowed.has(lectureId);
    const visible = (p) => role.isAdmin || p.userCode === role.userCode;
    const enrollments = study.enrollments.filter(visible);
    return {
      courses: role.isAdmin ? study.courses : study.courses.filter((c) => enrollments.some((e) => e.courseId === c.id && e.status === 'approved')),
      enrollments,
      access: role.isAdmin ? study.access : { [role.userCode]: [...allowed] },
      learners: role.isAdmin ? accounts.filter((a) => a.active).map((a) => a.userCode) : [role.userCode],
      names: namesOf(accounts),
      lectures: await withQuizFlag(backend, lectures.filter((l) => canSee(l.id))),
      progress: Object.fromEntries(rows.filter((p) => visible(p) && canSee(p.lectureId)).map((p) => [p.id, p])),
      posts: all.filter((p) => (visible(p) || mine.has(p.parentId)) && canSee(p.lectureId)),
    };
  },
  users({ client }, role) {
    requireAdmin(role);
    return listAccounts(client);
  },
  async addUser({ client }, role, a) {
    requireAdmin(role);
    await createAccount(client, a);
  },
  async setUserPassword({ client }, role, a) {
    requireAdmin(role);
    await setAccountPassword(client, a.id, a.password);
  },
  async setUserActive({ client }, role, a) {
    requireAdmin(role);
    await setAccountActive(client, a.id, a.active);
  },
  async saveCourse({ store, client }, role, a) {
    requireAdmin(role);
    return saveCourse(client, a, (await store.listLectures()).map((l) => l.id));
  },
  async deleteCourse({ client }, role, a) {
    requireAdmin(role);
    await deleteCourse(client, a.id);
    // 조사 테이블을 만들기 전에도 과정 삭제는 끝나야 한다.
    await deleteSurveys(client, a.id).catch((err) => console.error('[study-room] survey cleanup failed:', err.message));
    await deleteCertificates(client, a.id).catch((err) => console.error('[study-room] certificate cleanup failed:', err.message));
    await deleteCourseNotices(client, a.id).catch((err) => console.error('[study-room] notice cleanup failed:', err.message));
  },
  async assignCourse({ client }, role, a) {
    requireAdmin(role);
    await assignCourse(client, a.courseId, String(a.userCode), await activeCodes(client));
  },
  async approveRequest({ client }, role, a) {
    requireAdmin(role);
    await approveRequest(client, a.courseId, String(a.userCode), await activeCodes(client));
  },
  async rejectRequest({ client }, role, a) {
    requireAdmin(role);
    await rejectRequest(client, a.courseId, String(a.userCode));
  },
  async removeEnrollment({ client }, role, a) {
    requireAdmin(role);
    await removeEnrollment(client, a.courseId, String(a.userCode));
  },
  // 수강생 본인의 신청·취소. 누구의 신청인지는 본문이 아니라 로그인으로 정한다.
  async requestCourse({ client }, role, a) {
    if (role.isAdmin) throw new Refused(403, DENIED);
    await requestCourse(client, a.courseId, role.userCode, await activeCodes(client));
  },
  async cancelRequest({ client }, role, a) {
    if (role.isAdmin) throw new Refused(403, DENIED);
    await cancelRequest(client, a.courseId, role.userCode);
  },
  // 누구의 응답인지는 본문이 아니라 로그인으로 정한다. 완료 여부는 서버의 진도로 확인한다.
  async submitSurvey({ store, backend, client }, role, a) {
    if (role.isAdmin) throw new Refused(403, DENIED);
    const course = await requireMyCourse(client, role, a.courseId);
    if (!(await isCourseComplete({ store, backend }, role, course))) throw new Error('과정을 완료한 뒤에 낼 수 있습니다.');
    await saveSurvey(client, { courseId: course.id, userCode: role.userCode, scores: a.scores, comment: a.comment });
  },
  // 처음 부를 때 발급한다. 이미 발급한 것은 지금의 진도·수강 상태와 상관없이 그대로 준다.
  async certificate({ store, backend, client }, role, a) {
    if (role.isAdmin) throw new Refused(403, DENIED);
    const issued = (await listCertificates(client)).find((r) => r.id === `${a.courseId}:${role.userCode}`);
    if (issued) return sheetOf(issued);
    const course = await requireMyCourse(client, role, a.courseId);
    if (!(await isCourseComplete({ store, backend }, role, course))) throw new Error('과정을 완료한 뒤에 발급할 수 있습니다.');
    return sheetOf(await issueCertificate(client, { courseId: course.id, userCode: role.userCode, name: role.name, course: course.name }));
  },
  // 공지 테이블을 만들기 전에도 현황은 열려야 해서, 읽지 못하면 공지가 없는 것으로 본다.
  async notices({ client }, role) {
    try {
      if (role.isAdmin) return await noticeCounts(client, role);
      const [notices, reads] = await Promise.all([noticesFor(client, role), listReads(client)]);
      const read = new Set(reads.filter((r) => r.userCode === role.userCode).map((r) => r.noticeId));
      return notices.map((n) => ({ ...n, read: read.has(n.id) }));
    } catch (err) {
      console.error('[study-room] notices unavailable:', err.message);
      return [];
    }
  },
  async postNotice({ client }, role, a) {
    requireAdmin(role);
    return createNotice(client, a, (await coursesFor(client, role)).courses.map((c) => c.id));
  },
  async deleteNotice({ client }, role, a) {
    requireAdmin(role);
    await deleteNotice(client, a.id);
  },
  async readNotice({ client }, role, a) {
    if (role.isAdmin || !(await noticesFor(client, role)).some((n) => n.id === a.id)) throw new Refused(403, DENIED);
    await markNoticeRead(client, a.id, role.userCode);
  },
  async posts({ store, client }, role, a) {
    await requireLecture(client, role, a.lectureId);
    return store.listPosts(a.lectureId);
  },
  labHtml: async ({ backend }, role, a) => (await backend.get('lab', String(a.id)))?.html || null,
  async fileUrl({ backend, client }, role, a) {
    if (!role.isAdmin) {
      const allowed = await myLectureIds(client, role);
      const mine = (await backend.getAll('lectures')).filter((l) => allowed.has(l.id)).flatMap(lectureFileIds);
      if (!mine.includes(a.id)) throw new Refused(403, DENIED, 'lecture-denied');
    }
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
  async deleteLecture({ store, client }, role, a) {
    await store.deleteLecture(role, a.id);
    // 과정 테이블을 만들기 전에도 강의 삭제는 끝나야 한다. 남은 ID는 진도 계산에서 무시된다.
    await removeLectureFromCourses(client, a.id).catch((err) => console.error('[study-room] course cleanup failed:', err.message));
  },
  async markSeen({ store, client }, role, a) {
    await requireLecture(client, role, a.lectureId);
    return store.markSeen(role, a.lectureId, a.page);
  },
  async markRead({ store, client }, role, a) {
    await requireLecture(client, role, a.lectureId);
    return store.markRead(role, a.lectureId, a.slidesId, a.pages);
  },
  async markWatched({ store, client }, role, a) {
    await requireLecture(client, role, a.lectureId);
    return store.markWatched(role, a.lectureId, a.lang, a.videoId, a.duration, a.ranges, a.slidesId);
  },
  async quiz({ store, client }, role, a) {
    await requireLecture(client, role, a.lectureId);
    return store.getQuiz(role, a.lectureId);
  },
  async submitQuiz({ store, client }, role, a) {
    await requireLecture(client, role, a.lectureId);
    return store.submitQuiz(role, a.lectureId, a.version, a.answers);
  },
  saveQuiz: ({ store }, role, a) => store.saveQuiz(role, a.lectureId, a.questions),
  deleteQuiz: ({ store }, role, a) => store.deleteQuiz(role, a.lectureId),
  async addPost({ store, client }, role, a) {
    await requireLecture(client, role, a.lectureId);
    return store.addPost(role, a.lectureId, a.body, a.parentId || null);
  },
  async editPost({ store, backend, client }, role, a) {
    await requirePost(client, backend, role, a.id);
    return store.editPost(role, a.id, a.body);
  },
  async deletePost({ store, backend, client }, role, a) {
    await requirePost(client, backend, role, a.id);
    return store.deletePost(role, a.id);
  },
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
    if (action === 'login') return await learnerLogin(req, res, client, body.args || {});
    if (action === 'logout') return learnerLogout(req, res);
    const role = await resolveRole(req, client, body?.as);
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
