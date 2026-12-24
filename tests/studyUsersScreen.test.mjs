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
    const html = render(LectureList, { ...base, learners });
    expect(headers(html)).toEqual(['강의', '분량', '김윤형', '시험1']);
    expect(headers(render(LectureList, { ...base, learners: [] }))).toEqual(['강의', '분량']);
  });
});

describe('lecture list and courses', () => {
  it('shows a dash where the learner has no access', () => {
    const html = render(LectureList, {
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

describe('virtual learner row', () => {
  const users = [{ id: 'yhkim', name: '김윤형', active: true, virtual: false }, { id: 'test1', name: '이시험', active: true, virtual: true }];
  const rows = () => render(UserTable, { users, onReset: noop, onToggle: noop, onViewAs: noop }).split('</tr>');

  it('offers to view as a virtual learner instead of resetting a password', () => {
    const [, real, virtual] = rows();
    expect(real).toContain('비밀번호 재설정');
    expect(real).not.toContain('이 수강생으로 보기');
    expect(virtual).toContain('>이 수강생으로 보기</button>');
    expect(virtual).not.toContain('비밀번호 재설정');
    expect(virtual).toContain('로그인 없음');
  });

  it('does not offer it for a stopped virtual learner', () => {
    expect(render(UserTable, { users: [{ ...users[1], active: false }], onReset: noop, onToggle: noop, onViewAs: noop })).not.toContain('이 수강생으로 보기');
  });
});
