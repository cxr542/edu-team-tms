import React from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import { describe, expect, it } from 'vitest';
import { AdminDashboard, MyDashboard } from '../src/components/studyRoom/Dashboard.jsx';
import { learnerCourses, summarize } from '../src/utils/studyDashboard.js';

const lectures = [{ id: 'x', title: '개요', pages: 4 }, { id: 'y', title: '심화', pages: 2 }];
const progress = { 'x:A': { done: false, seen: [1], read: [1], updatedAt: 100 }, 'y:A': { done: true, seen: [], updatedAt: 300 } };
const courses = [
  { id: 'c1', name: '마친 과정', lectureIds: ['y'], dueDate: null },
  { id: 'c2', name: '밀린 과정', lectureIds: ['x'], dueDate: '2026-01-31' },
  { id: 'c3', name: '대기 과정', lectureIds: ['x'], dueDate: null },
];
const enroll = (courseId, status = 'approved', userCode = 'A') => ({ courseId, userCode, status });
const raw = { courses, enrollments: [enroll('c1'), enroll('c2'), enroll('c3', 'requested')], lectures, progress, posts: [], learners: ['A', 'B'], names: { A: '가', B: '나' } };

describe('learnerCourses', () => {
  it('lists only approved courses with their progress and completion', () => {
    expect(learnerCourses(raw, 'A', '2026-12-24')).toEqual([
      { id: 'c1', name: '마친 과정', dueDate: null, percent: 100, complete: true, overdue: false },
      { id: 'c2', name: '밀린 과정', dueDate: '2026-01-31', percent: 25, complete: false, overdue: true },
    ]);
    expect(learnerCourses(raw, 'B', '2026-12-24')).toEqual([]);
  });
});

describe('dashboards show course completion', () => {
  const view = (Component, extra) => renderToStaticMarkup(React.createElement(Component, { data: { ...summarize(raw), raw }, onOpen: () => {}, ...extra }));

  it('gives the learner a course table and a finished course count, keeping finished lectures', () => {
    const html = view(MyDashboard, { raw, code: 'A' });
    expect(html).toContain('완료한 강의');
    expect(html).toContain('<span class="study-hint">완료한 과정</span><span class="study-stat__value">1 / 2</span></button>');
    expect(html).toContain('>마친 과정</button></td><td>100%</td><td>완료</td><td>없음</td>');
    expect(html).toContain('>밀린 과정</button></td><td>25%</td><td>기한 지남</td><td>1월 31일</td>');
    expect(html).not.toContain('대기 과정');
  });

  const posts = [{ id: 'q', lectureId: 'x', userCode: 'A', parentId: null, body: '질문입니다', createdAt: 5 }];
  const one = { ...raw, learners: ['A'], posts };
  const mine = (defaultPick) => renderToStaticMarkup(React.createElement(MyDashboard, { data: summarize(one), raw: one, code: 'A', onOpen() {}, onOpenCourse() {}, defaultPick }));
  const headings = (html) => [...html.matchAll(/<h2>([^<]*)<\/h2>/g)].map((m) => m[1]);
  const pressed = (html) => [...html.matchAll(/aria-pressed="true"[^>]*><span class="study-hint">([^<]*)</g)].map((m) => m[1]);

  it('shows everything until a card is picked', () => {
    const html = mine();
    expect(html.match(/<button type="button" class="study-card study-stat"/g)).toHaveLength(5);
    expect(headings(html)).toEqual(['내 과정', '내 강의', '답변 기다리는 글', '받은 답변']);
    expect(pressed(html)).toEqual([]);
    expect(html).not.toContain('전체 보기');
  });

  it('shows only the picked card’s detail, with a way back to everything', () => {
    for (const [card, heading] of [['완료한 과정', '내 과정'], ['내 진도', '내 과정'], ['완료한 강의', '내 강의'], ['답변 기다리는 글', '답변 기다리는 글']]) {
      const html = mine(card);
      expect(headings(html)).toEqual([heading]);
      expect(pressed(html)).toEqual([card]);
      expect(html).toContain('>전체 보기</button>');
    }
    expect(mine('답변 기다리는 글')).toContain('질문입니다');
  });

  it('knows which lecture was studied last', () => {
    expect(summarize({ ...raw, learners: ['A'] }).last).toBe('y');
    expect(summarize({ ...raw, learners: ['B'] }).last).toBe(null);
  });

  it('shows the admin which learner finished how many courses', () => {
    const html = view(AdminDashboard);
    expect(html).toContain('>완료한 과정</th>');
    expect(html).toContain('<td>가</td><td>1 / 2</td>');
    expect(html).toContain('<td>나</td><td>-</td>');
  });
});
