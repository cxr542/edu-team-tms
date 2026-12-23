import React from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import { describe, expect, it } from 'vitest';
import LectureList from '../src/components/studyRoom/LectureList.jsx';
import { courseRows } from '../src/utils/studyDashboard.js';
import { UserTable } from '../src/components/studyRoom/UserPanel.jsx';

const render = (type, props) => renderToStaticMarkup(React.createElement(type, props));
const noop = () => {};
const headers = (html) => [...html.matchAll(/<th scope="col">([^<]*)<\/th>/g)].map((m) => m[1]);

describe('account table', () => {
  it('shows stop for an active account and resume for a stopped one', () => {
    const html = render(UserTable, {
      users: [{ id: 'test01', name: '시험1', active: true }, { id: 'test02', name: '시험2', active: false }],
      onReset: noop,
      onToggle: noop,
    });
    const [, first, second] = html.split('<tr');
    expect(html.match(/<tr/g)).toHaveLength(3);
    expect(second).toBeDefined();
    const rows = html.split('</tr>');
    expect(rows[1]).toContain('>사용<');
    expect(rows[1]).toContain('>중지</button>');
    expect(rows[2]).toContain('>중지<');
    expect(rows[2]).toContain('>재개</button>');
    expect(first).toBeDefined();
  });

  it('says how to start when there is no account', () => {
    expect(render(UserTable, { users: [], onReset: noop, onToggle: noop })).toContain('아직 계정이 없습니다. 계정을 추가해 주세요.');
  });
});

describe('lecture list columns', () => {
  const lectures = [{ id: 'x', title: '개요', pages: 2 }];
  const progress = { 'x:A': { seen: [1], done: false }, 'x:test01': { seen: [], done: true } };
  const learners = [{ code: 'A', name: '김윤형' }, { code: 'test01', name: '시험1' }];
  const base = { lectures, progress, onOpen: noop, onNew: noop };

  it('gives the admin one column per learner', () => {
    const html = render(LectureList, { ...base, role: { isAdmin: true, userCode: 'admin' }, learners });
    expect(headers(html)).toEqual(['강의', '분량', '김윤형', '시험1']);
    expect(headers(render(LectureList, { ...base, role: { isAdmin: true, userCode: 'admin' }, learners: [] }))).toEqual(['강의', '분량']);
  });

  it('gives a learner only their own state', () => {
    const html = render(LectureList, { ...base, role: { isAdmin: false, userCode: 'test01' }, learners: [learners[1]] });
    expect(headers(html)).toEqual(['강의', '분량', '내 상태']);
    expect(html).toContain('완료');
    expect(html).not.toContain('1 / 2');
  });
});

describe('lecture list and courses', () => {
  it('shows a dash where the learner has no access', () => {
    const html = render(LectureList, {
      role: { isAdmin: true, userCode: 'admin' },
      lectures: [{ id: 'x', title: '개요', pages: 2 }],
      progress: { 'x:test01': { seen: [], done: true } },
      learners: [{ code: 'A', name: '김윤형' }, { code: 'test01', name: '시험1' }],
      access: { test01: ['x'] },
      onOpen: noop,
      onNew: noop,
    });
    expect(html).toContain('<td>-</td><td>완료</td>');
  });
});

describe('course summary on the admin dashboard', () => {
  it('counts active pending requests, members and completions', () => {
    const rows = courseRows({
      courses: [{ id: 'c', name: '입문', lectureIds: ['x'], dueDate: '' }],
      enrollments: [
        { courseId: 'c', userCode: 'A', status: 'approved' },
        { courseId: 'c', userCode: 'B', status: 'approved' },
        { courseId: 'c', userCode: 'gone', status: 'approved' },
        { courseId: 'c', userCode: 'C', status: 'requested' },
        { courseId: 'c', userCode: 'gone2', status: 'requested' },
      ],
      lectures: [{ id: 'x', pages: 2 }],
      progress: { 'x:A': { done: true, seen: [] } },
      learners: ['A', 'B', 'C'],
    });
    expect(rows).toEqual({ pending: 1, courses: [{ id: 'c', name: '입문', members: 2, completed: 1 }] });
  });
});
