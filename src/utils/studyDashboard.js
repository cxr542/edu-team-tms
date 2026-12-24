/** 관리자 현황 탭의 계산. 진도는 완료면 100%, 아니면 읽은 쪽과 영상 시청 비율 중 큰 값이다. */
import { coverage as ratio } from './studyCompletion.js';
import { courseProgress, koreaDay } from './studyCourses.js';
import { STUDY_ADMIN_CODE } from './studyRoomAccess.js';

const percentOf = (ratios) => (ratios.length ? Math.round((ratios.reduce((a, b) => a + b, 0) / ratios.length) * 100) : 0);

/** 과정별 수강·완료 인원과 승인 대기 건수. 중지한 계정은 세지 않는다. */
export function courseRows({ courses, enrollments, lectures, progress, learners }) {
  const active = enrollments.filter((e) => learners.includes(e.userCode));
  const today = koreaDay(Date.now());
  return {
    pending: active.filter((e) => e.status === 'requested').length,
    courses: courses.map((c) => {
      const members = active.filter((e) => e.courseId === c.id && e.status === 'approved');
      return {
        id: c.id,
        name: c.name,
        members: members.length,
        completed: members.filter((e) => courseProgress(c, progress, e.userCode, lectures, today).complete).length,
      };
    }),
  };
}

/** 수강생 한 명의 승인된 과정과 진도·완료. */
export function learnerCourses({ courses = [], enrollments = [], lectures, progress }, userCode, today) {
  return courses
    .filter((c) => enrollments.some((e) => e.courseId === c.id && e.userCode === userCode && e.status === 'approved'))
    .map((c) => ({ id: c.id, name: c.name, dueDate: c.dueDate || null, ...courseProgress(c, progress, userCode, lectures, today) }));
}

/** access(수강생별 볼 수 있는 강의)를 주면 그 범위로만 센다. 셀 것이 없으면 percent 는 null 이다. */
export function summarize({ learners, lectures, progress, posts, access }) {
  const visibleTo = (code) => (access ? lectures.filter((l) => (access[code] || []).includes(l.id)) : lectures);
  const average = (ratios) => (access && ratios.length === 0 ? null : percentOf(ratios));
  const of = (lectureId, code) => progress[`${lectureId}:${code}`];
  const answered = new Set(posts.filter((p) => p.parentId && p.userCode === STUDY_ADMIN_CODE).map((p) => p.parentId));
  const unanswered = posts
    .filter((p) => !p.parentId && learners.includes(p.userCode) && !answered.has(p.id))
    .map((p) => ({ ...p, title: lectures.find((l) => l.id === p.lectureId)?.title || '' }))
    .sort((a, b) => a.createdAt - b.createdAt);

  const questions = new Map(posts.filter((p) => !p.parentId && learners.includes(p.userCode)).map((p) => [p.id, p]));
  const replies = posts
    .filter((p) => p.userCode === STUDY_ADMIN_CODE && questions.has(p.parentId))
    .map((p) => ({ ...p, question: questions.get(p.parentId).body, title: lectures.find((l) => l.id === p.lectureId)?.title || '' }))
    .sort((a, b) => b.createdAt - a.createdAt)
    .slice(0, 5);

  // 수강생 본인 화면에서 이어 볼 강의: 보던 것이 먼저, 없으면 아직 안 끝낸 첫 강의.
  const open = lectures.filter((l) => !of(l.id, learners[0])?.done);
  const resume = open.find((l) => of(l.id, learners[0])?.seen?.length) || open[0];
  const next = resume ? { id: resume.id, title: resume.title } : null;

  const last = lectures
    .map((l) => ({ id: l.id, at: of(l.id, learners[0])?.updatedAt || 0 }))
    .reduce((best, row) => (row.at > best.at ? row : best), { id: null, at: 0 }).id;

  const byLearner = learners.map((code) => {
    const mine = visibleTo(code);
    const rows = mine.map((l) => of(l.id, code));
    return {
      code,
      ...(access ? { lectures: mine.length } : {}),
      done: rows.filter((p) => p?.done).length,
      percent: average(mine.map((l) => ratio(of(l.id, code), l.pages))),
      lastAt: Math.max(0, ...rows.map((p) => p?.updatedAt || 0)) || null,
      posts: posts.filter((p) => p.userCode === code).length,
    };
  });

  const byLecture = lectures.map((l) => {
    const members = learners.filter((code) => visibleTo(code).includes(l));
    return {
      id: l.id,
      title: l.title,
      ...(access ? { learners: members.length } : {}),
      done: members.filter((code) => of(l.id, code)?.done).length,
      percent: average(members.map((code) => ratio(of(l.id, code), l.pages))),
      posts: posts.filter((p) => p.lectureId === l.id && learners.includes(p.userCode)).length,
    };
  });

  return {
    totals: {
      learners: learners.length,
      lectures: lectures.length,
      percent: average(byLearner.filter((r) => r.percent !== null).map((r) => r.percent / 100)),
      unanswered: unanswered.length,
    },
    learners: byLearner,
    lectures: byLecture,
    unanswered,
    replies,
    next,
    last,
  };
}
