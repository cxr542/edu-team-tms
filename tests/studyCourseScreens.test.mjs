import React from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import { describe, expect, it } from 'vitest';
import CourseForm from '../src/components/studyRoom/CourseForm.jsx';
import CoursePanel from '../src/components/studyRoom/CoursePanel.jsx';
import CourseRoster from '../src/components/studyRoom/CourseRoster.jsx';

const render = (type, props) => renderToStaticMarkup(React.createElement(type, props));
const noop = () => {};
const lectures = [{ id: 'x', title: '개요', pages: 2 }, { id: 'y', title: '심화', pages: 2 }];
const learners = [{ code: 'A', name: '김윤형' }, { code: 'b', name: '시험1' }, { code: 'c', name: '시험2' }];
const course = { id: 'k', name: '입문', description: '', lectureIds: ['y', 'x'], kind: 'open', capacity: 2, dueDate: '2027-01-15', accepting: true };
const enrollments = [
  { id: 'k:A', courseId: 'k', userCode: 'A', status: 'approved' },
  { id: 'k:b', courseId: 'k', userCode: 'b', status: 'requested' },
  { id: 'k:gone', courseId: 'k', userCode: 'gone', status: 'approved' },
];
const names = { A: '김윤형', b: '시험1', c: '시험2', gone: '중지된 사람' };
const base = { courses: [course], enrollments, lectures, learners, names, progress: {}, onChanged: noop };

describe('course list for the admin', () => {
  it('shows kind, seats, pending requests and the due date, counting active accounts', () => {
    const html = render(CoursePanel, base);
    expect(html).toContain('>과정 만들기</button>');
    expect(html).toContain('<td>신청</td><td>1 / 2</td><td>1건</td><td>1월 15일</td>');
  });

  it('says how to start when there is no course', () => {
    expect(render(CoursePanel, { ...base, courses: [], enrollments: [] })).toContain('아직 과정이 없습니다. 과정을 만들어 주세요.');
  });
});

describe('course form', () => {
  it('labels every field and offers reordering for the chosen lectures in order', () => {
    const html = render(CourseForm, { course, lectures, onSave: noop, onCancel: noop });
    for (const label of ['과정 이름', '설명', '배정', '신청', '정원', '학습 기한', '신청 받기']) expect(html).toContain(label);
    const order = html.slice(html.indexOf('<ol'), html.indexOf('</ol>'));
    expect(order.indexOf('심화')).toBeLessThan(order.indexOf('개요'));
    expect(order).toContain('aria-label="심화 위로"');
    expect(order).toContain('aria-label="개요 아래로"');
  });

  it('drops a lecture that no longer exists', () => {
    const html = render(CourseForm, { course: { ...course, lectureIds: ['gone', 'x'] }, lectures, onSave: noop, onCancel: noop });
    expect(html.slice(html.indexOf('<ol'), html.indexOf('</ol>')).match(/<li/g)).toHaveLength(1);
  });
});

describe('course roster', () => {
  it('lists pending requests and members with their actions, without stopped accounts', () => {
    const html = render(CourseRoster, { course, enrollments, learners, names, progress: {}, lectures, busy: false, onAct: noop });
    expect(html).toContain('>승인</button>');
    expect(html).toContain('>반려</button>');
    expect(html).toContain('>제외</button>');
    expect(html).not.toContain('중지된 사람');
    expect(html).toContain('<option value="c">시험2</option>');
    expect(html).not.toContain('<option value="A">');
  });
});
