import { describe, expect, it } from 'vitest';
import { createElement } from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import JournalConflictPanel from '../src/components/JournalConflictPanel.jsx';
import { describeEntry } from '../src/utils/journalConflictText.js';

describe('describeEntry', () => {
  it('lists day tasks with hours', () => {
    expect(describeEntry('days', { tasks: [{ title: '교안 작성', actual: 2 }] })).toBe('교안 작성 (2h)');
  });
  it('shows text entries as is', () => {
    expect(describeEntry('weekSummaries', '주간 요약')).toBe('주간 요약');
  });
  it('labels a deletion', () => {
    expect(describeEntry('days', null)).toBe('삭제됨');
  });
});

describe('JournalConflictPanel', () => {
  const conflicts = [{ section: 'days', key: '2026-12-24', server: { tasks: [{ title: '서버 업무', hours: 1 }] } }];
  const localSlice = { days: { '2026-12-24': { tasks: [{ title: '내 업무', hours: 3 }] } } };

  it('shows both versions and both choices', () => {
    const html = renderToStaticMarkup(createElement(JournalConflictPanel, { conflicts, localSlice }));
    ['2026-12-24', '내 업무', '서버 업무', '내 내용 사용', '서버 내용 사용'].forEach((text) =>
      expect(html).toContain(text)
    );
  });

  it('renders nothing without conflicts', () => {
    expect(renderToStaticMarkup(createElement(JournalConflictPanel, { conflicts: [] }))).toBe('');
  });
});
