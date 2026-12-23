/** 관리자 현황 탭의 계산. 진도는 완료면 100%, 아니면 본 쪽수의 비율이다. */
import { STUDY_ADMIN_CODE } from './studyRoomAccess.js';

const ratio = (p, pages) => (p?.done ? 1 : Math.min(1, (p?.seen?.length || 0) / pages));
const percentOf = (ratios) => (ratios.length ? Math.round((ratios.reduce((a, b) => a + b, 0) / ratios.length) * 100) : 0);

export function summarize({ learners, lectures, progress, posts }) {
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

  const byLearner = learners.map((code) => {
    const rows = lectures.map((l) => of(l.id, code));
    return {
      code,
      done: rows.filter((p) => p?.done).length,
      percent: percentOf(lectures.map((l) => ratio(of(l.id, code), l.pages))),
      lastAt: Math.max(0, ...rows.map((p) => p?.updatedAt || 0)) || null,
      posts: posts.filter((p) => p.userCode === code).length,
    };
  });

  const byLecture = lectures.map((l) => ({
    id: l.id,
    title: l.title,
    done: learners.filter((code) => of(l.id, code)?.done).length,
    percent: percentOf(learners.map((code) => ratio(of(l.id, code), l.pages))),
    posts: posts.filter((p) => p.lectureId === l.id && learners.includes(p.userCode)).length,
  }));

  return {
    totals: {
      learners: learners.length,
      lectures: lectures.length,
      percent: percentOf(byLearner.map((r) => r.percent / 100)),
      unanswered: unanswered.length,
    },
    learners: byLearner,
    lectures: byLecture,
    unanswered,
    replies,
    next,
  };
}
