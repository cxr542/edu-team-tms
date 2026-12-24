import React from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import { describe, expect, it } from 'vitest';
import { NoticeList } from '../src/components/studyRoom/Notices.jsx';
import { NoticeRows } from '../src/components/studyRoom/NoticePanel.jsx';
import { createStudyApi } from '../src/utils/studyApi.js';

const render = (type, props) => renderToStaticMarkup(React.createElement(type, props));
const text = (html) => html.replace(/<[^>]+>/g, ' ').replace(/\s+/g, ' ');
const noop = () => {};
const at = new Date('2026-12-04T03:00:00Z').getTime();
const notice = (n, extra = {}) => ({ id: `n${n}`, title: `안내 ${n}`, body: `본문 ${n}`, courseId: '', courseName: '', createdAt: at, read: true, ...extra });

describe('learner notice list', () => {
  it('is hidden when there is nothing', () => {
    expect(render(NoticeList, { notices: [], onRead: noop })).toBe('');
  });

  it('marks unread ones in words, with the target and date, body closed', () => {
    const html = render(NoticeList, { notices: [notice(1, { read: false, courseName: '입문', courseId: 'k' }), notice(2)], onRead: noop });
    expect(text(html)).toContain('공지 새 글 1');
    expect(text(html)).toContain('새 글 [입문] 안내 1 · 12월 4일');
    expect(text(html)).toContain('[전체] 안내 2');
    expect(html).toContain('aria-expanded="false"');
    expect(html).not.toContain('본문 1');
  });

  it('shows five and offers the rest', () => {
    const html = render(NoticeList, { notices: [1, 2, 3, 4, 5, 6].map((n) => notice(n)), onRead: noop });
    expect(html).not.toContain('안내 6');
    expect(html).toContain('이전 공지 보기');
  });
});

describe('admin notice rows', () => {
  it('shows the read count and a delete button', () => {
    const html = render(NoticeRows, { notices: [notice(1, { readCount: 1, targetCount: 3 })], courses: [], busy: false, onDelete: noop });
    expect(text(html)).toContain('[전체] 안내 1');
    expect(text(html)).toContain('읽음 1/3');
    expect(html).toContain('>삭제</button>');
  });
});

describe('notice requests', () => {
  it('sends the four actions', async () => {
    const sent = [];
    const api = createStudyApi(async (_url, init) => {
      sent.push(JSON.parse(init.body));
      return { json: async () => ({ ok: true, data: [] }) };
    });
    await api.loadNotices();
    await api.postNotice({ title: 't', body: 'b', courseId: '' });
    await api.readNotice('n1');
    await api.deleteNotice('n1');
    expect(sent.map((s) => [s.action, s.args || {}])).toEqual([
      ['notices', {}], ['postNotice', { title: 't', body: 'b', courseId: '' }], ['readNotice', { id: 'n1' }], ['deleteNotice', { id: 'n1' }],
    ]);
  });
});
