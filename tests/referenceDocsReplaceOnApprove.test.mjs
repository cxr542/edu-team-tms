import { beforeEach, describe, expect, it, vi } from 'vitest';
import { createAdminSessionCookie } from '../server/api-utils/adminSession.js';
import { handleReferenceDocsAdmin } from '../server/api-utils/referenceDocsAdmin.js';
import { makeFakeSupabase } from './helpers/fakeSupabase.mjs';

const ORIGIN = 'https://edu-team-tms-ten.vercel.app';
const adminHeaders = () => ({ referer: `${ORIGIN}/admin`, cookie: createAdminSessionCookie().split(';')[0] });
const OLD_HTML = '<html><body><h1>old</h1><p>예전 본문</p></body></html>';
const NEW_HTML = '<html><body><h1>new</h1><p>새 본문</p></body></html>';

function createRes() {
  return {
    statusCode: 200,
    headers: {},
    setHeader(k, v) {
      this.headers[k.toLowerCase()] = v;
    },
    end(body) {
      this.body = body ? JSON.parse(body) : null;
    },
  };
}

async function call(db, req) {
  const res = createRes();
  await handleReferenceDocsAdmin({ headers: {}, ...req }, res, db);
  return res;
}

const submit = (db, fields) =>
  call(db, { method: 'POST', headers: { referer: `${ORIGIN}/yhkim` }, body: { submit: true, html: NEW_HTML, ...fields } });

describe('approving a submission with the same title', () => {
  let db;
  beforeEach(() => {
    vi.stubEnv('TMS_ADMIN_GATE_PASSWORD', 'gate-for-test');
    vi.stubEnv('TMS_ADMIN_SESSION_SECRET', 'session-for-test');
    db = makeFakeSupabase({ reference_doc_hidden: [], reference_doc_uploads: [], reference_doc_submissions: [] });
    db.tables.reference_doc_uploads.push({
      id: 'lecture-u-old',
      title: '영상 가이드',
      grp: '기타 가이드',
      summary: '예전 요약',
      html: OLD_HTML,
      size_bytes: OLD_HTML.length,
    });
  });

  it('replaces the existing guide body instead of creating a duplicate, keeping the previous body', async () => {
    await submit(db, { title: '영상 가이드', group: '기타 가이드', summary: '새 요약' });
    const [sub] = db.tables.reference_doc_submissions;

    const res = await call(db, { method: 'POST', headers: adminHeaders(), body: { action: 'approve', submissionId: sub.id } });
    expect(res.statusCode).toBe(200);
    expect(res.body.data).toEqual({ id: 'lecture-u-old', replaced: true });

    expect(db.tables.reference_doc_uploads).toHaveLength(1);
    const [row] = db.tables.reference_doc_uploads;
    expect(row.id).toBe('lecture-u-old');
    expect(row.html).toContain('새 본문');
    expect(row.prev_html).toBe(OLD_HTML);
    expect(row.summary).toBe('새 요약');
    expect(db.tables.reference_doc_submissions).toHaveLength(0);
  });

  it('still creates a new guide when the group differs', async () => {
    await submit(db, { title: '영상 가이드', group: 'VIOLA' });
    const [sub] = db.tables.reference_doc_submissions;

    const res = await call(db, { method: 'POST', headers: adminHeaders(), body: { action: 'approve', submissionId: sub.id } });
    expect(res.body.data.replaced).toBe(false);
    expect(db.tables.reference_doc_uploads).toHaveLength(2);
  });

  it('flags which existing guide a pending submission would replace', async () => {
    await submit(db, { title: '영상 가이드', group: '기타 가이드' });
    await submit(db, { title: '다른 가이드', group: '기타 가이드' });

    const res = await call(db, { method: 'GET', headers: adminHeaders(), url: '/api/reference-docs-admin' });
    const byTitle = Object.fromEntries(res.body.data.map((r) => [r.title, r.replacesId]));
    expect(byTitle).toEqual({ '영상 가이드': 'lecture-u-old', '다른 가이드': '' });
  });
});
