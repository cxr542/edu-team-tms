import React from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import { describe, expect, it } from 'vitest';
import { CertificateSheet } from '../src/components/studyRoom/Certificate.jsx';
import CourseRoster from '../src/components/studyRoom/CourseRoster.jsx';
import MyCourses from '../src/components/studyRoom/MyCourses.jsx';
import { createStudyApi } from '../src/utils/studyApi.js';

const render = (type, props) => renderToStaticMarkup(React.createElement(type, props));
const noop = () => {};
const course = { id: 'k', name: '입문', description: '', lectureIds: ['x'], dueDate: '' };
const certificate = { no: '2026-0001', name: '이시험', course: '입문', issuedOn: '2026-12-04' };
const mine = (done, certificates = {}) => render(MyCourses, {
  courses: [course], openCourses: [], lectures: [{ id: 'x', title: '개요', pages: 2 }], userCode: 'A', today: '2027-01-01',
  progress: done ? { 'x:A': { done: true, seen: [] } } : {}, certificates, onOpen: noop, onSurvey: noop, onCertificate: noop,
});

describe('certificate button', () => {
  it('appears for a completed course, and stays once issued', () => {
    expect(mine(false)).not.toContain('수료증 보기');
    expect(mine(true)).toContain('>수료증 보기</button>');
    expect(mine(false, { k: certificate })).toContain('>수료증 보기</button>');
  });
});

describe('certificate sheet', () => {
  it('states number, name, course and issue date, marked as a trial', () => {
    const text = render(CertificateSheet, { certificate }).replace(/<[^>]+>/g, ' ').replace(/\s+/g, ' ');
    for (const part of ['수 료 증', '제 2026-0001호', '이시험', '입문', '위 사람은 위 과정의 모든 강의를 마쳤습니다.', '발급일 2026년 12월 4일', '교육팀 학습실 · 시험용']) expect(text).toContain(part);
    expect(text).not.toContain('수료일');
  });
});

describe('course roster', () => {
  it('shows the issued certificate number beside the member', () => {
    const html = render(CourseRoster, {
      course, enrollments: [{ courseId: 'k', userCode: 'A', status: 'approved' }], learners: [{ code: 'A', name: '김윤형' }], names: { A: '김윤형' },
      progress: {}, lectures: [], certificates: { 'k:A': '2026-0001' }, busy: false, onAct: noop,
    });
    expect(html).toContain('수료증 2026-0001');
  });
});

describe('certificate request', () => {
  it('sends the course only and returns the certificate', async () => {
    const sent = [];
    const api = createStudyApi(async (_url, init) => {
      sent.push(JSON.parse(init.body));
      return { json: async () => ({ ok: true, data: certificate }) };
    });
    expect(await api.issueCertificate('k')).toEqual(certificate);
    expect(sent).toEqual([{ action: 'certificate', args: { courseId: 'k' } }]);
  });
});
