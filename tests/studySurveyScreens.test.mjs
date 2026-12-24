import React from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import { describe, expect, it } from 'vitest';
import CourseSurvey from '../src/components/studyRoom/CourseSurvey.jsx';
import MyCourses from '../src/components/studyRoom/MyCourses.jsx';
import SurveyResult from '../src/components/studyRoom/SurveyResult.jsx';
import { createStudyApi } from '../src/utils/studyApi.js';

const render = (type, props) => renderToStaticMarkup(React.createElement(type, props));
const noop = () => {};
const course = { id: 'k', name: '입문', description: '', lectureIds: ['x'], dueDate: '' };
const mine = (done, surveys = {}) => render(MyCourses, {
  courses: [course], openCourses: [], lectures: [{ id: 'x', title: '개요', pages: 2 }], userCode: 'A', today: '2027-01-01',
  progress: done ? { 'x:A': { done: true, seen: [] } } : {}, surveys, onOpen: noop, onSurvey: noop,
});

describe('survey for a learner', () => {
  it('appears only after the course is complete', () => {
    expect(mine(false)).not.toContain('만족도 조사');
    expect(mine(true)).toContain('만족도 조사');
  });

  it('asks three questions on a five point scale with an optional comment', () => {
    const html = render(CourseSurvey, { course, onSubmit: noop });
    for (const text of ['과정 내용에 만족합니다.', '난이도가 알맞았습니다.', '업무에 도움이 됩니다.', '1 전혀 아니다', '5 매우 그렇다', '의견(선택)']) expect(html).toContain(text);
    expect(html.match(/type="radio"/g)).toHaveLength(15);
    expect(html).toContain('maxLength="500"');
    expect(html).toMatch(/<button type="submit"[^>]*disabled=""/);
  });

  it('shows my scores instead of the form once answered, even if the course is no longer complete', () => {
    const html = mine(false, { k: { scores: [5, 3, 4], comment: '' } });
    expect(html).toContain('응답했습니다.');
    expect(html).toContain('5점');
    expect(html).not.toContain('type="radio"');
  });
});

describe('survey result for the admin', () => {
  it('shows counts, one decimal averages and comments', () => {
    const html = render(SurveyResult, { result: { count: 2, averages: [4.5, 3.5, 4], comments: ['좋았습니다.'] }, completed: 3 });
    expect(html).toContain('응답 2명 / 수료 3명');
    for (const text of ['4.5점', '3.5점', '4.0점', '좋았습니다.']) expect(html).toContain(text);
    expect(html).not.toContain('익명');
  });

  it('says only that there is no answer yet', () => {
    const html = render(SurveyResult, { result: undefined, completed: 1 });
    expect(html).toContain('아직 응답이 없습니다.');
    expect(html).not.toContain('응답 0명');
  });
});

describe('survey request', () => {
  it('sends the course, scores and comment', async () => {
    const sent = [];
    const api = createStudyApi(async (_url, init) => {
      sent.push(JSON.parse(init.body));
      return { json: async () => ({ ok: true, data: null }) };
    });
    await api.submitSurvey('k', [5, 3, 4], '의견');
    expect(sent).toEqual([{ action: 'submitSurvey', args: { courseId: 'k', scores: [5, 3, 4], comment: '의견' } }]);
  });
});
