import React from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import { describe, expect, it } from 'vitest';
import LectureDetail from '../src/components/studyRoom/LectureDetail.jsx';
import LectureList from '../src/components/studyRoom/LectureList.jsx';
import { QuizView } from '../src/components/studyRoom/QuizPanel.jsx';
import { missesQuiz } from '../src/utils/studyTracking.js';

const quiz = {
  version: 'v',
  questions: [
    { type: 'choice', text: '넷 중 하나', options: ['가', '나', '다', '라'] },
    { type: 'ox', text: '맞으면 O', options: ['O', 'X'] },
  ],
};
const noop = () => {};
const view = (props) => renderToStaticMarkup(React.createElement(QuizView, {
  unlocked: true, passed: false, quiz, answers: [null, null], result: null, onPick: noop, onSubmit: noop, onRetry: noop, ...props,
}));

describe('quiz view', () => {
  it('shows only the reason while locked', () => {
    const html = view({ unlocked: false });
    expect(html).toContain('슬라이드나 영상을 80% 이상 보면 퀴즈를 풀 수 있습니다');
    expect(html).not.toContain('넷 중 하나');
  });

  it('shows every question and submits only when all are answered', () => {
    const html = view({});
    expect(html.match(/type="radio"/g)).toHaveLength(6);
    expect(html.match(/<fieldset/g)).toHaveLength(2);
    expect(html).toMatch(/<button[^>]*disabled=""[^>]*>제출/);
    expect(view({ answers: [0, 1] })).not.toMatch(/disabled=""[^>]*>제출/);
  });

  it('reports the score, marks wrong questions and offers another try', () => {
    const html = view({ answers: [0, 1], result: { score: 1, total: 2, needed: 2, passed: false, wrong: [1] } });
    expect(html).toContain('2문제 중 1개 정답. 통과하려면 2개');
    expect(html.match(/틀렸습니다/g)).toHaveLength(1);
    expect(html).toContain('다시 풀기');
    expect(html).not.toContain('>제출<');
    expect(html).not.toContain('통과했습니다');
  });

  it('keeps a status region ready and reports the score next to the button', () => {
    expect(view({})).toContain('role="status"');
    const html = view({ answers: [0, 1], result: { score: 1, total: 2, needed: 2, passed: false, wrong: [1] } });
    expect(html.indexOf('2문제 중 1개 정답')).toBeGreaterThan(html.lastIndexOf('</fieldset>'));
  });

  it('says when the quiz has been passed', () => {
    expect(view({ passed: true })).toContain('통과했습니다');
  });
});

const lecture = { id: 'l', title: '개요', description: '', pages: 3, slidesId: 's', langs: {} };
const detail = (extra, progress, isAdmin = false) => renderToStaticMarkup(React.createElement(LectureDetail, {
  role: { isAdmin, userCode: isAdmin ? 'admin' : 'A' }, lecture: { ...lecture, ...extra }, progress, names: {}, onBack: noop, onEdit: noop, onChanged: noop,
}));

describe('lecture screen with a quiz', () => {
  it('has a quiz tab for learners only when there is a quiz, and always for the admin', () => {
    expect(detail({ hasQuiz: true }, { seen: [] })).toContain('>퀴즈</button>');
    expect(detail({}, { seen: [] })).not.toContain('>퀴즈</button>');
    expect(detail({}, undefined, true)).toContain('>퀴즈</button>');
  });

  it('tells a learner who has seen enough that the quiz is left', () => {
    expect(detail({ hasQuiz: true }, { read: [1, 2, 3], seen: [1] })).toContain('퀴즈를 통과하면 완료됩니다.');
    expect(detail({ hasQuiz: true }, { read: [1], seen: [1] })).not.toContain('퀴즈를 통과하면 완료됩니다.');
  });

  it('mentions the quiz below the material before 80% too', () => {
    const early = detail({ hasQuiz: true }, { read: [1], seen: [1] });
    expect(early.indexOf('퀴즈도 통과해야 완료됩니다.')).toBeGreaterThan(early.indexOf('완료하려면 3쪽'));
    expect(detail({}, { read: [1], seen: [1] })).not.toContain('퀴즈');
  });

  it('notices a quiz added while the lecture was open', () => {
    const seen = { read: [1, 2, 3], done: false };
    expect(missesQuiz(seen, lecture)).toBe(true);
    expect(missesQuiz(seen, { ...lecture, hasQuiz: true })).toBe(false);
    expect(missesQuiz({ ...seen, done: true }, lecture)).toBe(false);
    expect(missesQuiz({ read: [1], done: false }, lecture)).toBe(false);
  });

  it('shows 퀴즈 남음 in the lecture list', () => {
    const html = renderToStaticMarkup(React.createElement(LectureList, {
      lectures: [{ ...lecture, hasQuiz: true }], progress: { 'l:A': { read: [1, 2, 3], seen: [1] } },
      learners: [{ code: 'A', name: '가' }], onOpen: noop, onNew: noop,
    }));
    expect(html).toContain('퀴즈 남음');
  });
});
