import { describe, expect, it } from 'vitest';
import { summarize } from '../src/utils/studyDashboard.js';

const lectures = [{ id: 'x', title: '개요', pages: 4 }, { id: 'y', title: '심화', pages: 2 }];
const progress = {
  'x:A': { done: false, seen: [1], read: [1], updatedAt: 100 },
  'y:A': { done: true, seen: [], updatedAt: 300 },
};
const post = (id, userCode, parentId = null, lectureId = 'x') => ({ id, userCode, parentId, lectureId, body: id, createdAt: 200 });

describe('summarize', () => {
  const posts = [post('q1', 'A'), post('r1', 'admin', 'q1'), post('q2', 'A'), post('r2', 'A', 'q2'), post('mine', 'admin')];
  const result = summarize({ learners: ['A'], lectures, progress, posts });

  it('counts a finished lecture as 100% and lists learner posts the admin has not answered', () => {
    expect(result.totals).toEqual({ learners: 1, lectures: 2, percent: 63, unanswered: 1 });
    expect(result.unanswered.map((p) => [p.id, p.title])).toEqual([['q2', '개요']]);
  });

  it('gives one row per learner and per lecture', () => {
    expect(result.learners).toEqual([{ code: 'A', done: 1, percent: 63, lastAt: 300, posts: 3 }]);
    expect(result.lectures.map((l) => [l.id, l.done, l.percent, l.posts])).toEqual([['x', 0, 25, 3], ['y', 1, 100, 0]]);
  });

  it('lists admin replies newest first and points to the lecture to continue', () => {
    expect(result.replies.map((r) => [r.id, r.title, r.question])).toEqual([['r1', '개요', 'q1']]);
    expect(result.next).toEqual({ id: 'x', title: '개요' });
    expect(summarize({ learners: ['A'], lectures: [lectures[1]], progress, posts: [] }).next).toBeNull();
  });

  it('shows zeros before there is anything to count', () => {
    expect(summarize({ learners: ['A'], lectures: [], progress: {}, posts: [] }).totals.percent).toBe(0);
  });
});

describe('summarize within courses', () => {
  const access = { A: ['y'], B: ['x', 'y'] };
  const result = summarize({ learners: ['A', 'B', 'C'], lectures, progress, posts: [], access });

  it('counts each learner over their own lectures', () => {
    expect(result.learners.map((r) => [r.code, r.lectures, r.done, r.percent])).toEqual([['A', 1, 1, 100], ['B', 2, 0, 0], ['C', 0, 0, null]]);
    expect(result.totals.percent).toBe(50); // C 는 평균에서 뺀다
    expect(result.lectures.map((l) => [l.id, l.learners, l.done, l.percent])).toEqual([['x', 1, 0, 0], ['y', 2, 1, 50]]);
  });

  it('shows null when there is nothing to count', () => {
    const empty = summarize({ learners: ['A'], lectures, progress, posts: [], access: {} });
    expect(empty.totals.percent).toBeNull();
    expect(empty.lectures.map((l) => l.percent)).toEqual([null, null]);
    expect(empty.next).toEqual({ id: 'x', title: '개요' });
  });
});
