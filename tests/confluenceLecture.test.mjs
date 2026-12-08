import { describe, expect, it, vi } from 'vitest';
import handler from '../api/confluence-lecture.js';
import {
  buildBasicAuthHeader,
  buildWebUiUrl,
  normalizeChildItem,
  resolveConfluenceConfig,
  sanitizeContentId,
} from '../server/api-utils/confluenceLecture.js';

function mockRes() {
  return {
    statusCode: 0,
    headers: {},
    body: '',
    setHeader(k, v) {
      this.headers[k] = v;
    },
    end(chunk) {
      this.body = chunk;
    },
  };
}

function parseBody(res) {
  return JSON.parse(res.body || '{}');
}

describe('confluenceLecture utils', () => {
  it('resolves config and defaults folder id', () => {
    const cfg = resolveConfluenceConfig({
      CONFLUENCE_EMAIL: 'a@example.com',
      CONFLUENCE_API_TOKEN: 'tok',
    });
    expect(cfg.configured).toBe(true);
    expect(cfg.folderId).toBe('1867843025');
    expect(cfg.parentType).toBe('folder');
    expect(cfg.spaceKey).toBe('rDzwjbV6p8qL');
  });

  it('marks unconfigured when token missing', () => {
    expect(resolveConfluenceConfig({ CONFLUENCE_EMAIL: 'a@example.com' }).configured).toBe(false);
  });

  it('builds basic auth and web ui urls', () => {
    expect(buildBasicAuthHeader('u@x.com', 'secret')).toMatch(/^Basic /);
    expect(
      buildWebUiUrl({
        baseUrl: 'https://okestro.atlassian.net',
        spaceKey: 'rDzwjbV6p8qL',
        type: 'page',
        id: '2694807588',
      })
    ).toBe('https://okestro.atlassian.net/wiki/spaces/rDzwjbV6p8qL/pages/2694807588');
    expect(
      buildWebUiUrl({
        baseUrl: 'https://okestro.atlassian.net',
        spaceKey: 'rDzwjbV6p8qL',
        type: 'folder',
        id: '1867843025',
      })
    ).toBe('https://okestro.atlassian.net/wiki/spaces/rDzwjbV6p8qL/folder/1867843025');
  });

  it('sanitizes content ids', () => {
    expect(sanitizeContentId('1867843025')).toBe('1867843025');
    expect(sanitizeContentId('../etc')).toBe('');
    expect(sanitizeContentId('abc')).toBe('');
  });

  it('normalizes child items', () => {
    const row = normalizeChildItem(
      { id: '1', type: 'folder', title: '26년 강의일지', status: 'current' },
      { baseUrl: 'https://okestro.atlassian.net', spaceKey: 'rDzwjbV6p8qL' }
    );
    expect(row.webUi).toContain('/folder/1');
    expect(row.title).toBe('26년 강의일지');
  });
});

describe('api/confluence-lecture handler', () => {
  it('rejects methods other than GET/POST', async () => {
    const res = mockRes();
    await handler({ method: 'PUT', headers: { referer: 'http://localhost:3000/' }, url: '/api/confluence-lecture' }, res);
    expect(res.statusCode).toBe(405);
  });

  it('rejects bad referer', async () => {
    const res = mockRes();
    await handler(
      { method: 'GET', headers: { referer: 'https://evil.example/' }, url: '/api/confluence-lecture' },
      res,
      { env: { CONFLUENCE_EMAIL: 'a@x.com', CONFLUENCE_API_TOKEN: 't' } }
    );
    expect(res.statusCode).toBe(403);
  });

  it('returns available:false when env missing', async () => {
    const res = mockRes();
    await handler(
      { method: 'GET', headers: { referer: 'http://localhost:3000/yhkim' }, url: '/api/confluence-lecture' },
      res,
      { env: {} }
    );
    expect(res.statusCode).toBe(503);
    expect(parseBody(res).available).toBe(false);
  });

  it('lists children via mocked fetch', async () => {
    const fetchImpl = vi.fn(async () => ({
      ok: true,
      status: 200,
      text: async () =>
        JSON.stringify({
          results: [
            { id: '2748514320', type: 'folder', title: '26년 강의일지', status: 'current' },
          ],
        }),
    }));
    const res = mockRes();
    await handler(
      {
        method: 'GET',
        headers: { referer: 'https://edu-team-tms-ten.vercel.app/yhkim' },
        url: '/api/confluence-lecture?action=list',
      },
      res,
      {
        env: {
          CONFLUENCE_EMAIL: 'a@x.com',
          CONFLUENCE_API_TOKEN: 't',
          CONFLUENCE_LECTURE_FOLDER_ID: '1867843025',
        },
        fetchImpl,
      }
    );
    expect(res.statusCode).toBe(200);
    const body = parseBody(res);
    expect(body.available).toBe(true);
    expect(body.items).toHaveLength(1);
    expect(body.items[0].title).toBe('26년 강의일지');
    expect(fetchImpl).toHaveBeenCalled();
    const calledUrl = String(fetchImpl.mock.calls[0][0]);
    expect(calledUrl).toContain('/wiki/api/v2/folders/1867843025/direct-children');
  });

  it('lists the meeting-minutes root folder when root=meeting', async () => {
    const fetchImpl = vi.fn(async () => ({
      ok: true,
      status: 200,
      text: async () => JSON.stringify({ results: [] }),
    }));
    const res = mockRes();
    await handler(
      {
        method: 'GET',
        headers: { referer: 'https://edu-team-tms-ten.vercel.app/yhkim' },
        url: '/api/confluence-lecture?action=list&root=meeting',
      },
      res,
      { env: { CONFLUENCE_EMAIL: 'a@x.com', CONFLUENCE_API_TOKEN: 't' }, fetchImpl }
    );
    expect(res.statusCode).toBe(200);
    expect(parseBody(res).rootFolderId).toBe('3580297995');
    expect(String(fetchImpl.mock.calls[0][0])).toContain(
      '/wiki/api/v2/folders/3580297995/direct-children'
    );
  });

  it('allows listing a nested folder when the lecture root is an ancestor', async () => {
    const fetchImpl = vi
      .fn()
      .mockResolvedValueOnce({
        ok: true,
        status: 200,
        text: async () =>
          JSON.stringify({
            results: [{ id: '1867843025', type: 'folder', title: '02. 강의일지 폴더' }],
          }),
      })
      .mockResolvedValueOnce({
        ok: true,
        status: 200,
        text: async () =>
          JSON.stringify({
            results: [{ id: '300', type: 'page', title: '7월 강의일지', status: 'current' }],
          }),
      });
    const res = mockRes();
    await handler(
      {
        method: 'GET',
        headers: { referer: 'https://edu-team-tms-ten.vercel.app/yhkim' },
        url: '/api/confluence-lecture?action=list&parentId=2748514320&parentType=folder',
      },
      res,
      {
        env: {
          CONFLUENCE_EMAIL: 'a@x.com',
          CONFLUENCE_API_TOKEN: 't',
          CONFLUENCE_LECTURE_FOLDER_ID: '1867843025',
        },
        fetchImpl,
      }
    );

    expect(res.statusCode).toBe(200);
    expect(parseBody(res).items[0].title).toBe('7월 강의일지');
    expect(String(fetchImpl.mock.calls[0][0])).toContain('/wiki/api/v2/folders/2748514320/ancestors');
    expect(String(fetchImpl.mock.calls[1][0])).toContain('/wiki/api/v2/folders/2748514320/direct-children');
  });

  it('rejects parentId outside the configured lecture root', async () => {
    const fetchImpl = vi.fn(async () => ({
      ok: true,
      status: 200,
      text: async () =>
        JSON.stringify({
          results: [{ id: '999', type: 'folder', title: '다른 폴더' }],
        }),
    }));
    const res = mockRes();
    await handler(
      {
        method: 'GET',
        headers: { referer: 'https://edu-team-tms-ten.vercel.app/yhkim' },
        url: '/api/confluence-lecture?action=list&parentId=2748514320&parentType=folder',
      },
      res,
      {
        env: {
          CONFLUENCE_EMAIL: 'a@x.com',
          CONFLUENCE_API_TOKEN: 't',
          CONFLUENCE_LECTURE_FOLDER_ID: '1867843025',
        },
        fetchImpl,
      }
    );

    expect(res.statusCode).toBe(403);
    expect(parseBody(res).available).toBe(false);
    expect(fetchImpl).toHaveBeenCalledTimes(1);
  });

  it('rejects invalid parentId', async () => {
    const res = mockRes();
    await handler(
      {
        method: 'GET',
        headers: { referer: 'http://localhost:3000/' },
        url: '/api/confluence-lecture?parentId=not-a-number',
      },
      res,
      { env: { CONFLUENCE_EMAIL: 'a@x.com', CONFLUENCE_API_TOKEN: 't' } }
    );
    expect(res.statusCode).toBe(400);
  });
});

import {
  buildLectureJournalTitle,
  copyLectureJournal,
  parseLectureDate,
} from '../server/api-utils/confluenceLecture.js';

const CFG = {
  baseUrl: 'https://x.atlassian.net',
  email: 'a@x.com',
  apiToken: 't',
  folderId: '100',
  parentType: 'folder',
  spaceKey: 'SP',
  configured: true,
};

/** 경로별로 응답을 돌려주는 가짜 fetch. calls 에 (method, path) 를 쌓는다. */
function fakeConfluence({ yearFolder = true, monthFolder = true, existingTitle = '', createStatus = 200 } = {}) {
  const calls = [];
  const fetchImpl = vi.fn(async (url, init = {}) => {
    const u = new URL(url);
    const method = init.method || 'GET';
    calls.push({ method, path: u.pathname, body: init.body ? JSON.parse(init.body) : null });
    const ok = (data, status = 200) => ({ ok: status < 400, status, text: async () => JSON.stringify(data) });
    if (u.pathname === '/wiki/api/v2/pages/555/ancestors') return ok({ results: [{ id: '100' }] });
    if (u.pathname === '/wiki/api/v2/pages/555') {
      return ok({ id: '555', spaceId: '9', body: { storage: { value: '<h2>1. 강의 기본 정보</h2>' } } });
    }
    if (u.pathname === '/wiki/api/v2/folders/100/direct-children') {
      return ok({ results: yearFolder ? [{ id: '200', type: 'folder', title: '26년 강의일지' }] : [] });
    }
    if (u.pathname === '/wiki/api/v2/folders/200/direct-children') {
      return ok({ results: monthFolder ? [{ id: '300', type: 'folder', title: '26_12월' }] : [] });
    }
    if (u.pathname === '/wiki/api/v2/folders/300/direct-children') {
      return ok({ results: existingTitle ? [{ id: '1', type: 'page', title: existingTitle }] : [] });
    }
    if (u.pathname === '/wiki/api/v2/folders' && method === 'POST') {
      return ok({ id: init.body.includes('강의일지') ? '200' : '300' });
    }
    if (u.pathname === '/wiki/api/v2/pages' && method === 'POST') {
      return createStatus === 200
        ? ok({ id: '777' })
        : ok({ message: 'A page with this title already exists: title' }, createStatus);
    }
    return ok({ message: 'unexpected ' + u.pathname }, 404);
  });
  return { fetchImpl, calls };
}

const INPUT = { sourceId: '555', date: '2026-12-09', author: '김윤형', target: '고객사', subject: 'VIOLA 교육' };

describe('lecture journal title', () => {
  it('parses only real calendar dates', () => {
    expect(parseLectureDate('2026-12-09')).toEqual({ yy: '26', mm: '12', yymmdd: '261209' });
    expect(parseLectureDate('2026-02-30')).toBeNull();
    expect(parseLectureDate('26-12-09')).toBeNull();
  });

  it('builds YYMMDD_author_target_subject', () => {
    const r = buildLectureJournalTitle({ date: '2026-12-09', author: '김윤형', target: '고객사', subject: 'VIOLA 교육' });
    expect(r).toMatchObject({ ok: true, title: '261209_김윤형_고객사_VIOLA 교육', yy: '26', mm: '12' });
  });

  it('rejects empty parts and strips separators/control characters', () => {
    expect(buildLectureJournalTitle({ date: '2026-12-09', author: '', target: 'a', subject: 'b' }).ok).toBe(false);
    const r = buildLectureJournalTitle({ date: '2026-12-09', author: '김', target: 'a_b', subject: 'x\ny' });
    expect(r.title).toBe('261209_김_a b_x y');
  });
});

describe('copyLectureJournal', () => {
  it('copies the source body into the month folder', async () => {
    const { fetchImpl, calls } = fakeConfluence();
    const out = await copyLectureJournal({ config: CFG, ...INPUT, fetchImpl });
    expect(out).toMatchObject({ id: '777', title: '261209_김윤형_고객사_VIOLA 교육', monthFolderId: '300' });
    expect(out.webUi).toBe('https://x.atlassian.net/wiki/spaces/SP/pages/777');
    const create = calls.find((c) => c.method === 'POST' && c.path === '/wiki/api/v2/pages');
    expect(create.body).toMatchObject({ spaceId: '9', parentId: '300', status: 'current' });
    expect(create.body.body.value).toContain('강의 기본 정보');
    // 폴더는 이미 있으니 새로 만들지 않는다
    expect(calls.some((c) => c.path === '/wiki/api/v2/folders' && c.method === 'POST')).toBe(false);
  });

  it('creates missing year and month folders', async () => {
    const { fetchImpl, calls } = fakeConfluence({ yearFolder: false, monthFolder: false });
    await copyLectureJournal({ config: CFG, ...INPUT, fetchImpl });
    const folders = calls.filter((c) => c.path === '/wiki/api/v2/folders' && c.method === 'POST').map((c) => c.body.title);
    expect(folders).toEqual(['26년 강의일지', '26_12월']);
  });

  it('refuses a duplicate title in the month folder without creating', async () => {
    const { fetchImpl, calls } = fakeConfluence({ existingTitle: '261209_김윤형_고객사_VIOLA 교육' });
    await expect(copyLectureJournal({ config: CFG, ...INPUT, fetchImpl })).rejects.toMatchObject({ status: 409 });
    expect(calls.some((c) => c.method === 'POST' && c.path === '/wiki/api/v2/pages')).toBe(false);
  });

  it('maps Confluence duplicate-title rejection to 409', async () => {
    const { fetchImpl } = fakeConfluence({ createStatus: 400 });
    await expect(copyLectureJournal({ config: CFG, ...INPUT, fetchImpl })).rejects.toMatchObject({ status: 409 });
  });

  it('rejects a bad source id or invalid input before any request', async () => {
    const { fetchImpl } = fakeConfluence();
    await expect(copyLectureJournal({ config: CFG, ...INPUT, sourceId: 'abc', fetchImpl })).rejects.toMatchObject({ status: 400 });
    await expect(copyLectureJournal({ config: CFG, ...INPUT, date: 'x', fetchImpl })).rejects.toMatchObject({ status: 400 });
    expect(fetchImpl).not.toHaveBeenCalled();
  });
});

describe('POST /api/confluence-lecture', () => {
  const env = { CONFLUENCE_EMAIL: 'a@x.com', CONFLUENCE_API_TOKEN: 't', CONFLUENCE_LECTURE_FOLDER_ID: '100' };
  function postReq(body, referer = 'https://edu-team-tms-ten.vercel.app/yhkim?module=lecture-journal') {
    return { method: 'POST', url: '/api/confluence-lecture', headers: { referer, host: 'localhost', 'x-forwarded-for': `9.9.9.${Math.floor(Math.random() * 250)}` }, body };
  }

  it('forbids writes without a member/admin context', async () => {
    const res = mockRes();
    await handler(postReq({ action: 'copy', ...INPUT }, 'https://edu-team-tms-ten.vercel.app/?mode=view'), res, { env, canWrite: undefined });
    expect(res.statusCode).toBe(403);
  });

  it('creates through an allowed writer and returns the new page', async () => {
    const { fetchImpl } = fakeConfluence();
    const res = mockRes();
    await handler(postReq({ action: 'copy', ...INPUT }), res, { env, fetchImpl });
    expect(res.statusCode).toBe(200);
    expect(parseBody(res)).toMatchObject({ ok: true, id: '777' });
  });

  it('rejects unknown actions', async () => {
    const res = mockRes();
    await handler(postReq({ action: 'delete' }), res, { env });
    expect(res.statusCode).toBe(400);
  });
});
