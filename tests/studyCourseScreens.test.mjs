import React from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import { describe, expect, it } from 'vitest';
import CourseForm from '../src/components/studyRoom/CourseForm.jsx';
import CoursePanel from '../src/components/studyRoom/CoursePanel.jsx';
import CourseRoster from '../src/components/studyRoom/CourseRoster.jsx';
import MyCourses from '../src/components/studyRoom/MyCourses.jsx';
import { MyDashboard } from '../src/components/studyRoom/Dashboard.jsx';
import { summarize } from '../src/utils/studyDashboard.js';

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

describe('my courses for a learner', () => {
  const mine = { ...course, dueDate: '2027-01-15' };
  const open = (id, name, extra) => ({ id, name, description: '', dueDate: '', capacity: 10, remaining: 4, full: false, status: null, accepting: true, ...extra });
  const props = {
    courses: [mine], lectures, userCode: 'A', today: '2027-01-16', progress: { 'y:A': { done: true, seen: [] } },
    openCourses: [
      open('o1', '새 과정'), open('o2', '대기 과정', { status: 'requested' }),
      open('o3', '반려 과정', { status: 'rejected' }), open('o4', '마감 과정', { remaining: 0, full: true }),
    ],
    onOpen: noop, onRequest: noop, onCancel: noop,
  };

  it('shows the due date, progress, overdue mark and lectures in course order', () => {
    const html = render(MyCourses, props);
    expect(html).toContain('1월 15일까지');
    expect(html).toContain('진도 50%');
    expect(html).toContain('기한 지남');
    expect(html.indexOf('>심화</button>')).toBeLessThan(html.indexOf('>개요</button>'));
  });

  it('offers the action that fits each course that can be requested', () => {
    const items = render(MyCourses, props).split('<li class="study-open"').slice(1);
    expect(items[0]).toContain('남은 자리 4');
    expect(items[0]).toContain('>수강 신청</button>');
    expect(items[1]).toContain('승인 대기 중');
    expect(items[1]).toContain('>신청 취소</button>');
    expect(items[2]).toContain('반려되었습니다.');
    expect(items[2]).toContain('>다시 신청</button>');
    expect(items[3]).toContain('정원이 찼습니다.');
    expect(items[3]).not.toContain('<button');
  });

  it('says when there is nothing yet', () => {
    expect(render(MyCourses, { ...props, courses: [], openCourses: [] })).toContain('아직 수강 중인 과정이 없습니다.');
  });
});

describe('learner screens after review', () => {
  it('shows a dash, not null%, for a learner with no course', () => {
    const data = summarize({ learners: ['A'], lectures: [], progress: {}, posts: [], access: {} });
    const html = render(MyDashboard, { data, raw: { lectures: [], progress: {} }, code: 'A', onOpen: noop });
    expect(html).not.toContain('null');
    expect(html).toContain('<span class="study-stat__value">-</span>');
  });

  it('offers no reapply button once the course stops taking requests', () => {
    const openCourses = [{ id: 'o', name: '마감', description: '', dueDate: '', capacity: null, remaining: null, full: false, status: 'rejected', accepting: false }];
    const html = render(MyCourses, { courses: [], openCourses, lectures: [], progress: {}, userCode: 'A', today: '2027-01-01', onOpen: noop, onRequest: noop, onCancel: noop });
    expect(html).toContain('반려되었습니다.');
    expect(html).not.toContain('<button');
  });
});
