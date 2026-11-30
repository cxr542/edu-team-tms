import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import handler from '../api/academizer.js';
import { createAdminSessionCookie } from '../server/api-utils/adminSession.js';
import { STUDIO_TOKEN_TTL_MS, createStudioToken } from '../server/api-utils/studioToken.js';

const ORIGIN = 'https://edu-team-tms-ten.vercel.app';
const adminHeaders = () => ({ referer: `${ORIGIN}/admin`, cookie: createAdminSessionCookie().split(';')[0] });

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
const parse = (res) => JSON.parse(res.body || '{}');
const call = async (headers, env) => {
  const res = mockRes();
  await handler(
    { method: 'GET', url: '/api/academizer?action=studio-token', headers: { host: 'localhost', ...headers } },
    res,
    { env },
  );
  return res;
};

describe('studio token', () => {
  let prev;
  let prevGate;
  beforeEach(() => {
    prev = process.env.TMS_ADMIN_SESSION_SECRET;
    prevGate = process.env.TMS_ADMIN_GATE_PASSWORD;
    process.env.TMS_ADMIN_GATE_PASSWORD = 'secret-gate';
    process.env.TMS_ADMIN_SESSION_SECRET = 'session-secret';
  });
  afterEach(() => {
    if (prev === undefined) delete process.env.TMS_ADMIN_SESSION_SECRET;
    else process.env.TMS_ADMIN_SESSION_SECRET = prev;
    if (prevGate === undefined) delete process.env.TMS_ADMIN_GATE_PASSWORD;
    else process.env.TMS_ADMIN_GATE_PASSWORD = prevGate;
  });

  it('matches the shared vector', () => {
    expect(createStudioToken('test-secret', 1767225600000)).toBe(
      'v1.1767225600000.2f940389caeb8198e5d5bf6960cdbc4215924f58a95021f65e45d0123feb57ba',
    );
  });

  it('401 without admin session', async () => {
    const res = await call({ referer: `${ORIGIN}/admin` }, { STUDIO_TOKEN_SECRET: 'test-secret' });
    expect(res.statusCode).toBe(401);
    expect(parse(res).token).toBeUndefined();
  });

  it('403 without the admin route referer even with an admin session', async () => {
    const res = await call(
      { referer: `${ORIGIN}/yhkim`, cookie: createAdminSessionCookie().split(';')[0] },
      { STUDIO_TOKEN_SECRET: 'test-secret', PPT_ACADEMIZER_API_URL: 'https://engine.example' },
    );
    expect(res.statusCode).toBe(403);
    expect(parse(res).token).toBeUndefined();
  });

  it('503 when STUDIO_TOKEN_SECRET is missing', async () => {
    const res = await call(adminHeaders(), { PPT_ACADEMIZER_API_URL: 'https://engine.example' });
    expect(res.statusCode).toBe(503);
    expect(parse(res)).toEqual({
      error: 'unconfigured',
      message: '강의영상 기능이 아직 설정되지 않았어요. 관리자에게 문의해 주세요.',
    });
  });

  it('issues a 2h token with apiBase for admins', async () => {
    const now = Date.now();
    const res = await call(adminHeaders(), {
      STUDIO_TOKEN_SECRET: 'test-secret',
      PPT_ACADEMIZER_API_URL: 'https://engine.example',
    });
    const body = parse(res);
    expect(res.statusCode).toBe(200);
    expect(res.headers['Cache-Control']).toBe('no-store');
    expect(body.apiBase).toBe('https://engine.example');
    expect(body.expiresAt - now).toBeGreaterThan(STUDIO_TOKEN_TTL_MS - 5000);
    expect(body.expiresAt - now).toBeLessThanOrEqual(STUDIO_TOKEN_TTL_MS + 5000);
    expect(body.token).toBe(createStudioToken('test-secret', body.expiresAt));
  });

  it('keeps health action unchanged', async () => {
    const res = mockRes();
    await handler(
      { method: 'GET', url: '/api/academizer?action=health', headers: { host: 'localhost', referer: `${ORIGIN}/admin` } },
      res,
      { env: { PPT_ACADEMIZER_API_URL: 'https://engine.example' }, fetchImpl: async () => ({ ok: true, json: async () => ({ ok: true }) }) },
    );
    expect(res.statusCode).toBe(200);
    expect(parse(res).available).toBe(true);
  });
});
