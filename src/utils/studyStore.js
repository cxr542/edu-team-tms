/**
 * 학습실의 저장 규칙. 저장 방식은 backend 로 주입받는다(서버의 Supabase).
 * backend: get(store, key), getAll(store), batch([{ type, store, key, value }]) — batch 는 순서대로 실행하며, 트랜잭션이 아닐 수 있다.
 */
import { coverage, meetsRule, mergeRanges } from './studyCompletion.js';
import { lectureFileIds, STUDY_LANGS } from './studyLangs.js';
import { cleanQuestions, grade, publicQuiz } from './studyQuiz.js';

const DENIED = '권한이 없습니다.';
const MAX_SECONDS = 86400;
const MAX_RANGES = 500;
const STALE = Symbol('stale'); // 화면이 보던 자료가 더는 현재 자료가 아니다
const NOT_VIEWED = '슬라이드나 영상을 80% 이상 보면 퀴즈를 풀 수 있습니다.';

/** 퀴즈를 풀 수 있는지. 이미 완료한 사람은 다시 보지 않아도 된다. */
const canTakeQuiz = (progress, pages) => Boolean(progress?.done) || meetsRule(progress, pages);

/** 브라우저가 보낸 재생 구간 중 영상 길이 안의 올바른 것만 남긴다. */
const cleanRanges = (ranges, duration) =>
  (Array.isArray(ranges) ? ranges.slice(0, MAX_RANGES) : [])
    .filter((r) => Array.isArray(r) && Number.isFinite(r[0]) && Number.isFinite(r[1]))
    .map(([start, end]) => [Math.max(0, start), Math.min(duration, end)])
    .filter(([start, end]) => start < end);

export function statusOf(progress, pages, hasQuiz = false) {
  if (progress?.done) return '완료';
  if (hasQuiz && !progress?.quiz?.passed && meetsRule(progress, pages)) return '퀴즈 남음';
  const ratio = coverage(progress, pages, hasQuiz);
  return ratio || progress?.seen?.length ? `진행 중 ${Math.floor(ratio * 100)}%` : '시작 전';
}

function requireAdmin(role) {
  if (!role?.isAdmin) throw new Error(DENIED);
}

function requireUser(role) {
  if (!role?.userCode) throw new Error(DENIED);
}

function requireText(value, label) {
  const text = String(value || '').trim();
  if (!text) throw new Error(`${label} 입력해 주세요.`);
  return text;
}

const put = (store, value) => ({ type: 'put', store, key: value.id, value });
const del = (store, key) => ({ type: 'delete', store, key });

export function createStudyStore(backend, { now = () => Date.now(), newId = () => crypto.randomUUID() } = {}) {
  // 읽고 고쳐 쓰는 작업이 겹치면 기록이 사라지므로 쓰기는 한 번에 하나씩 처리한다.
  let tail = Promise.resolve();
  const serial = (fn) => (...args) => {
    const run = tail.then(() => fn(...args));
    tail = run.catch(() => {});
    return run;
  };

  const commit = async (ops) => {
    try {
      await backend.batch(ops);
    } catch (cause) {
      throw new Error('저장하지 못했습니다. 잠시 후 다시 시도해 주세요.', { cause });
    }
  };

  const of = async (store, lectureId) => (await backend.getAll(store)).filter((r) => r.lectureId === lectureId);
  const oldestFirst = (rows) => rows.sort((a, b) => a.createdAt - b.createdAt);
  const progressId = (lectureId, userCode) => `${lectureId}:${userCode}`;

  async function saveLecture(role, input) {
    requireAdmin(role);
    const title = requireText(input.title, '제목을');
    const before = input.id ? await backend.get('lectures', input.id) : null;
    if (input.id && !before) throw new Error('강의를 찾을 수 없습니다.');
    if (!before && !input.slides) throw new Error('슬라이드 PDF를 올려 주세요.');

    const ops = [];
    const obsolete = []; // 새 상태를 저장한 뒤에 지운다. 중간에 실패해도 기존 파일이 남는다.
    // undefined: 그대로 둔다. null: 지운다. 파일: 바꾼다.
    const replaceFile = (file, oldId) => {
      if (file === undefined) return oldId || null;
      if (oldId) obsolete.push(del('files', oldId));
      if (!file) return null;
      const id = file.storedId || newId(); // 서버에 먼저 올린 파일은 그 ID를 쓴다
      ops.push(put('files', { id, blob: file, name: file.name || '' }));
      return id;
    };

    const pages = input.slides ? input.pages : before.pages;
    // 언어별 자료. 진도를 함께 쓰므로 번역본 PDF의 쪽수는 한국어본과 같아야 한다.
    const langs = {};
    for (const { code, name } of STUDY_LANGS) {
      const old = before?.langs?.[code];
      const next = input.langs?.[code];
      if (next === null) {
        if (old) obsolete.push(...lectureFileIds(old).map((f) => del('files', f)));
        continue;
      }
      if (!old && !next) continue;
      if (!old && !next.slides) throw new Error(`${name} 자료에는 슬라이드 PDF가 필요합니다.`);
      const count = next?.slides ? next.pages : before.pages;
      if (count !== pages) throw new Error(`${name} PDF의 쪽수(${count}쪽)가 한국어본(${pages}쪽)과 다릅니다. 같은 쪽수의 PDF를 올리거나 ${name} 자료를 삭제해 주세요.`);
      const pptx = next?.pptx;
      langs[code] = {
        slidesId: replaceFile(next?.slides || undefined, old?.slidesId),
        videoId: replaceFile(next?.video, old?.videoId),
        pptxId: replaceFile(pptx, old?.pptxId),
        pptxName: pptx === undefined ? old?.pptxName || '' : pptx?.name || '',
      };
    }

    const row = {
      id: before?.id || newId(),
      langs,
      title,
      description: String(input.description || '').trim(),
      pages,
      slidesId: replaceFile(input.slides || undefined, before?.slidesId),
      videoId: replaceFile(input.video, before?.videoId),
      pptxId: replaceFile(input.pptx, before?.pptxId),
      pptxName: input.pptx === undefined ? before?.pptxName || '' : input.pptx?.name || '',
      syntheticVoice: Boolean(input.syntheticVoice),
      createdAt: before?.createdAt ?? now(),
    };
    ops.push(put('lectures', row));

    if (before) ops.push(...(await resetProgress(row, input)));
    await commit([...ops, ...obsolete]);
    return row.id;
  }

  /** 자료를 바꾸면 그 자료로 쌓은 학습 기록을 지운다. 슬라이드를 바꾸면 처음부터 다시 학습한다. */
  async function resetProgress(row, input) {
    const videos = [
      ...(input.video !== undefined ? ['ko'] : []),
      ...STUDY_LANGS.map(({ code }) => code).filter((code) => {
        const next = input.langs?.[code];
        return next === null || next?.video !== undefined;
      }),
    ];
    if (!input.slides && videos.length === 0) return [];
    const quiz = input.slides ? await backend.get('quizzes', row.id) : null;
    const ops = (await of('progress', row.id)).map((p) => {
      if (input.slides) {
        return put('progress', { ...p, seen: p.seen.filter((n) => n <= row.pages), read: [], watched: {}, quiz: undefined, done: false });
      }
      const watched = Object.fromEntries(Object.entries(p.watched || {}).filter(([code]) => !videos.includes(code)));
      return put('progress', { ...p, watched });
    });
    // 슬라이드가 바뀌면 문제가 맞는지 관리자가 확인해야 한다.
    return quiz ? [...ops, put('quizzes', { ...quiz, review: true })] : ops;
  }

  async function deleteLecture(role, id) {
    requireAdmin(role);
    const row = await backend.get('lectures', id);
    if (!row) return;
    // 파일을 먼저 지운다. 저장소 삭제가 실패하면 강의가 남아 다시 삭제할 수 있다.
    const ops = lectureFileIds(row).map((f) => del('files', f));
    ops.push(del('lectures', id));
    if (await backend.get('quizzes', id)) ops.push(del('quizzes', id));
    for (const store of ['progress', 'posts']) {
      (await of(store, id)).forEach((r) => ops.push(del(store, r.id)));
    }
    await commit(ops);
  }

  async function updateProgress(role, lectureId, change) {
    requireUser(role);
    if (role.isAdmin) return undefined; // 관리자는 학습 진도를 남기지 않는다
    const lecture = await backend.get('lectures', lectureId);
    if (!lecture) return;
    const id = progressId(lectureId, role.userCode);
    const current = (await backend.get('progress', id)) || { id, lectureId, userCode: role.userCode, seen: [], done: false };
    // 완료 판정에 필요해 쓰기와 같은 줄에서 읽는다. 읽지 못하면 판정하지 않고 실패한다.
    const quiz = await backend.get('quizzes', lectureId);
    const next = change(current, lecture, quiz);
    // 저장하지 않고, 화면이 자료를 다시 읽도록 알려 준다.
    if (next === STALE) return { ...current, stale: true };
    if (!next) return current;
    // 현황 탭의 「최근 학습」에 쓴다.
    const saved = { ...next, updatedAt: now() };
    await commit([put('progress', saved)]);
    return saved;
  }

  const markSeen = (role, lectureId, page) =>
    updateProgress(role, lectureId, (p, lecture) => {
      if (!Number.isInteger(page) || page < 1 || page > lecture.pages) return null;
      // 다시 본 쪽도 학습 시각은 남긴다.
      return { ...p, seen: [...new Set([...p.seen, page])].sort((a, b) => a - b) };
    });

  // 한 번 완료되면 되돌리지 않는다. 자료를 바꿀 때만 resetProgress 가 해제한다.
  const judge = (next, pages, quiz) => ({ ...next, done: Boolean(next.done) || (meetsRule(next, pages) && (!quiz || Boolean(next.quiz?.passed))) });

  // slidesId·videoId 는 화면이 보고 있던 자료다. 그사이 바뀌었으면 새 자료의 학습으로 치지 않는다.
  const markRead = (role, lectureId, slidesId, pages) =>
    updateProgress(role, lectureId, (p, lecture, quiz) => {
      if (slidesId !== lecture.slidesId) return STALE;
      if (!Array.isArray(pages)) return null;
      const valid = pages.filter((n) => Number.isInteger(n) && n >= 1 && n <= lecture.pages);
      if (valid.length === 0) return null;
      const read = [...new Set([...(p.read || []), ...valid])].sort((a, b) => a - b);
      return judge({ ...p, read }, lecture.pages, quiz);
    });

  // 슬라이드를 바꿔도 영상 ID는 그대로라, 영상 기록도 슬라이드 ID를 확인해야 옛 화면이 다시 완료시키지 못한다.
  const markWatched = (role, lectureId, lang, videoId, duration, ranges, slidesId) =>
    updateProgress(role, lectureId, (p, lecture, quiz) => {
      const current = lang === 'ko' ? lecture.videoId : lecture.langs?.[lang]?.videoId;
      if (slidesId !== lecture.slidesId || !current || videoId !== current) return STALE;
      if (!(Number.isFinite(duration) && duration > 0 && duration <= MAX_SECONDS)) return null;
      const added = cleanRanges(ranges, duration);
      if (added.length === 0) return null;
      const merged = mergeRanges([...(p.watched?.[lang]?.ranges || []), ...added]);
      return judge({ ...p, watched: { ...p.watched, [lang]: { duration, ranges: merged } } }, lecture.pages, quiz);
    });

  async function saveQuiz(role, lectureId, questions) {
    requireAdmin(role);
    if (!(await backend.get('lectures', lectureId))) throw new Error('강의를 찾을 수 없습니다.');
    const row = { id: lectureId, version: newId(), questions: cleanQuestions(questions), review: false, updatedAt: now() };
    await commit([put('quizzes', row)]);
  }

  async function deleteQuiz(role, lectureId) {
    requireAdmin(role);
    const lecture = await backend.get('lectures', lectureId);
    if (!lecture || !(await backend.get('quizzes', lectureId))) return;
    // 퀴즈만 남았던 사람은 완료된다.
    const finished = (await of('progress', lectureId)).filter((p) => !p.done && meetsRule(p, lecture.pages));
    // 완료를 먼저 쓴다. 중간에 실패하면 퀴즈가 남아 다시 지울 수 있다.
    await commit([...finished.map((p) => put('progress', { ...p, done: true })), del('quizzes', lectureId)]);
  }

  /** 관리자는 정답까지, 수강생은 다 본 뒤에 정답 없이 받는다. 퀴즈가 없으면 null. */
  async function getQuiz(role, lectureId) {
    requireUser(role);
    const quiz = await backend.get('quizzes', lectureId);
    if (!quiz) return null;
    if (role.isAdmin) return quiz;
    const lecture = await backend.get('lectures', lectureId);
    if (!lecture) return null;
    const progress = await backend.get('progress', progressId(lectureId, role.userCode));
    if (!canTakeQuiz(progress, lecture.pages)) throw new Error(NOT_VIEWED);
    return publicQuiz(quiz);
  }

  async function submitQuiz(role, lectureId, version, answers) {
    requireUser(role);
    if (role.isAdmin) throw new Error(DENIED);
    let result;
    const progress = await updateProgress(role, lectureId, (p, lecture, quiz) => {
      if (!quiz || quiz.version !== version) return STALE;
      if (!canTakeQuiz(p, lecture.pages)) throw new Error(NOT_VIEWED);
      const { questions } = quiz;
      const answered = Array.isArray(answers) && answers.length === questions.length
        && questions.every((q, i) => Number.isInteger(answers[i]) && answers[i] >= 0 && answers[i] < q.options.length);
      if (!answered) throw new Error('모든 문제에 답해 주세요.');
      result = grade(questions, answers);
      const state = {
        passed: Boolean(p.quiz?.passed) || result.passed,
        score: result.score,
        total: result.total,
        attempts: (p.quiz?.attempts || 0) + 1,
      };
      return judge({ ...p, quiz: state }, lecture.pages, quiz);
    });
    if (!progress) throw new Error('강의를 찾을 수 없습니다.');
    return progress.stale ? { stale: true } : { result, progress };
  }

  async function addPost(role, lectureId, body, parentId = null) {
    requireUser(role);
    const text = requireText(body, '내용을');
    if (!(await backend.get('lectures', lectureId))) throw new Error('강의를 찾을 수 없습니다.');
    if (parentId) {
      const parent = await backend.get('posts', parentId);
      if (!parent || parent.lectureId !== lectureId || parent.parentId) throw new Error('답글을 달 수 없는 글입니다.');
    }
    const post = { id: newId(), lectureId, parentId, userCode: role.userCode, body: text, createdAt: now() };
    await commit([put('posts', post)]);
    return post.id;
  }

  async function editPost(role, id, body) {
    requireUser(role);
    const post = await backend.get('posts', id);
    if (!post || post.userCode !== role.userCode) throw new Error(DENIED);
    await commit([put('posts', { ...post, body: requireText(body, '내용을') })]);
  }

  async function deletePost(role, id) {
    requireUser(role);
    const post = await backend.get('posts', id);
    if (!post) return;
    if (!role.isAdmin && post.userCode !== role.userCode) throw new Error(DENIED);
    const replies = (await of('posts', post.lectureId)).filter((r) => r.parentId === id);
    await commit([del('posts', id), ...replies.map((r) => del('posts', r.id))]);
  }

  function labItem(input) {
    const title = requireText(input.title, '제목을');
    const html = input.html || null;
    const url = String(input.url || '').trim() || null;
    if (Boolean(html) === Boolean(url)) throw new Error('HTML 파일과 링크 중 하나만 넣어 주세요.');
    if (url && !/^https?:\/\//i.test(url)) throw new Error('http 또는 https 주소만 넣을 수 있습니다.');
    return { title, description: String(input.description || '').trim(), html, url };
  }

  async function addLab(role, input) {
    requireAdmin(role);
    const item = { id: newId(), ...labItem(input), createdAt: now() };
    await commit([put('lab', item)]);
    return item.id;
  }

  async function editLab(role, id, input) {
    requireAdmin(role);
    const before = await backend.get('lab', id);
    if (!before) throw new Error('실험을 찾을 수 없습니다.');
    // 파일도 링크도 새로 주지 않으면 지금 내용을 그대로 둔다.
    const changed = input.html || String(input.url || '').trim();
    const item = labItem(changed ? input : { ...input, html: before.html, url: before.url });
    await commit([put('lab', { ...item, id, createdAt: before.createdAt })]);
  }

  async function deleteLab(role, id) {
    requireAdmin(role);
    await commit([del('lab', id)]);
  }

  return {
    saveLecture: serial(saveLecture),
    deleteLecture: serial(deleteLecture),
    markSeen: serial(markSeen),
    markRead: serial(markRead),
    markWatched: serial(markWatched),
    saveQuiz: serial(saveQuiz),
    deleteQuiz: serial(deleteQuiz),
    submitQuiz: serial(submitQuiz),
    getQuiz,
    addPost: serial(addPost),
    editPost: serial(editPost),
    deletePost: serial(deletePost),
    addLab: serial(addLab),
    editLab: serial(editLab),
    deleteLab: serial(deleteLab),
    listLectures: async () => oldestFirst(await backend.getAll('lectures')),
    listPosts: async (lectureId) => oldestFirst(await of('posts', lectureId)),
    listLab: async () => oldestFirst(await backend.getAll('lab')),
    getFile: (id) => backend.get('files', id),
    getProgress: (lectureId, userCode) => backend.get('progress', progressId(lectureId, userCode)),
  };
}
