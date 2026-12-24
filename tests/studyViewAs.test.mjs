import React from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import { describe, expect, it } from 'vitest';
import ViewAsBar from '../src/components/studyRoom/ViewAsBar.jsx';
import { createStudyApi } from '../src/utils/studyApi.js';

function fakeApi() {
  const sent = [];
  const api = createStudyApi(async (_url, init) => {
    sent.push(JSON.parse(init.body));
    return { json: async () => ({ ok: true, data: null }) };
  });
  return { api, sent };
}

describe('view as a virtual learner', () => {
  it('sends who the admin is viewing as with reads, and nothing otherwise', async () => {
    const { api, sent } = fakeApi();
    await api.loadRoom();
    api.actAs('test1');
    await api.loadRoom();
    await api.requestCourse('c1');
    api.actAs(null);
    await api.loadDashboard();
    expect(sent.map((b) => [b.action, b.as])).toEqual([['room', undefined], ['room', 'test1'], ['requestCourse', 'test1'], ['dashboard', undefined]]);
  });

  it('takes the viewer of a learning record from its role, even after leaving the view', async () => {
    const { api, sent } = fakeApi();
    api.actAs('test1');
    const role = { isAdmin: false, userCode: 'test1', as: 'test1' };
    const late = api.markRead(role, 'l1', 's1', [1]);
    api.actAs(null);
    await late;
    await api.markSeen(role, 'l1', 2);
    await api.deleteLab({ isAdmin: true }, 'x');
    expect(sent.map((b) => b.as)).toEqual(['test1', 'test1', undefined]);
  });

  it('names the learner and offers the way back', () => {
    const html = renderToStaticMarkup(React.createElement(ViewAsBar, { name: '이시험', onExit: () => {} }));
    expect(html).toContain('이시험 수강생의 화면입니다.');
    expect(html).toContain('>관리자로 돌아가기</button>');
  });
});
