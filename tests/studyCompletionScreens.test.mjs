import React from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import { describe, expect, it } from 'vitest';
import LectureDetail from '../src/components/studyRoom/LectureDetail.jsx';

const lecture = { id: 'l', title: '개요', description: '', pages: 3, slidesId: 's', langs: {} };
const view = (progress, isAdmin = false) => renderToStaticMarkup(React.createElement(LectureDetail, {
  role: { isAdmin, userCode: isAdmin ? 'admin' : 'A' }, lecture, progress, names: {}, onBack() {}, onEdit() {}, onChanged() {},
}));

describe('lecture screen completion status', () => {
  it('shows the learner what is left and offers no button to mark it done', () => {
    const html = view({ read: [1], seen: [1] });
    expect(html).toContain('읽음 1 / 3쪽 (완료하려면 3쪽)');
    expect(html).toContain('이 쪽은 읽었습니다.');
    expect(html).toContain('학습 중');
    expect(html).not.toContain('완료로 표시');
    expect(view({ seen: [1] })).toContain('10초 머물면 읽음으로 기록합니다.');
  });

  it('shows 완료 once done, and no learning status to the admin', () => {
    expect(view({ done: true, seen: [1] })).toContain('>완료</span>');
    expect(view(undefined, true)).not.toContain('읽음');
    expect(view(undefined, true)).not.toContain('학습 중');
  });

  it('puts a distinct status badge right next to the title', () => {
    expect(view({ done: true, seen: [] })).toMatch(/<h2>개요<\/h2><span class="study-status study-status--done">/);
    expect(view({ seen: [] })).toMatch(/<h2>개요<\/h2><span class="study-status">/);
    expect(view(undefined, true)).not.toContain('study-status');
  });
});
