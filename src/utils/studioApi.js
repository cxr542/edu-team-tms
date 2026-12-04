/**
 * Browser client for the engine's lecture-video API (Academy Studio beta).
 * Short-lived admin token comes from the same-origin token endpoint; every engine
 * call carries it as a Bearer header.
 */
import { CONNECTION_ERROR_MESSAGE } from './academizerApi.js';

const TOKEN_URL = '/api/academizer?action=studio-token';
const REFRESH_MARGIN_MS = 5 * 60 * 1000;

const UNCONFIGURED_MESSAGE = '강의영상 기능이 아직 설정되지 않았어요. 관리자에게 문의해 주세요.';

export class StudioError extends Error {
  /**
   * @param {'session_expired'|'job_missing'|'job_failed'|'connection'|'rejected'} code
   * @param {string} [detail]
   * @param {number|null} [slide] 1-based slide the engine failed on (job_failed only)
   */
  constructor(code, detail, slide) {
    super(detail ? `${code}: ${detail}` : code);
    this.name = 'StudioError';
    this.code = code;
    this.detail = detail;
    this.slide = slide;
  }
}

export function studioErrorMessage(err) {
  const code = err?.code;
  const detail = err?.detail;
  switch (code) {
    case 'session_expired':
      return '관리자 로그인이 필요해요. /admin 에서 다시 로그인한 뒤 이어서 진행해 주세요.';
    case 'job_missing':
      return '작업을 찾을 수 없어요. 서버가 다시 시작됐을 수 있어요. 파일을 다시 올려 주세요.';
    case 'job_failed': {
      const where = Number.isInteger(err.slide) && err.slide > 0 ? `영상 서버가 ${err.slide}장에서` : '영상 서버에서 처리하다';
      return `${where} 멈췄어요. (오류 코드: ${detail || '알 수 없음'}) 잠시 뒤 처음부터 다시 해 주세요.`;
    }
    case 'connection':
      return CONNECTION_ERROR_MESSAGE;
    case 'cancelled':
      return '작업을 취소했어요.';
    case 'rejected':
      if (detail === 'unconfigured') return UNCONFIGURED_MESSAGE;
      if (detail === 'not_ready') return '아직 영상을 만들 수 있는 상태가 아니에요. 잠시 뒤 다시 시도해 주세요.';
      if (detail === 'count_mismatch') return '슬라이드 수가 맞지 않아요. 처음부터 다시 해 주세요.';
      if (detail === 'not_found') return '아직 준비되지 않았거나 찾을 수 없어요. 잠시 뒤 다시 시도해 주세요.';
      if (detail && !/^\d{3}$/.test(String(detail))) return String(detail);
      return `요청을 처리하지 못했어요. (${detail || '알 수 없음'})`;
    default:
      return err?.message || '알 수 없는 오류가 발생했어요.';
  }
}

async function safeFetch(fetchImpl, url, init) {
  try {
    return await fetchImpl(url, init);
  } catch (e) {
    if (e instanceof TypeError) {
      const err = new StudioError('connection');
      err.cause = e;
      throw err;
    }
    throw e;
  }
}

function parseExpiry(v) {
  if (typeof v === 'number') return v < 1e12 ? v * 1000 : v;
  const t = Date.parse(v);
  return Number.isFinite(t) ? t : 0;
}

async function readDetail(res) {
  try {
    const data = await res.json();
    const d = data?.detail ?? data?.message;
    if (typeof d === 'string' && d) return d;
    if (d && typeof d.message === 'string') return d.message;
  } catch {
    /* no body */
  }
  return '';
}

/**
 * @param {{ fetchImpl?: typeof fetch, now?: () => number }} [opts]
 * @returns {{ request: (path: string, init?: object) => Promise<Response> }}
 * `init.body` may be a function returning the body, so FormData is rebuilt per attempt.
 */
export function createStudioSession({ fetchImpl = (...a) => fetch(...a), now = Date.now } = {}) {
  let cached = null; // { token, expiresAt, apiBase }

  async function loadToken() {
    const res = await safeFetch(fetchImpl, TOKEN_URL, {
      method: 'GET',
      credentials: 'same-origin',
      headers: { Accept: 'application/json' },
    });
    if (res.status === 401) throw new StudioError('session_expired');
    if (res.status === 503) throw new StudioError('rejected', 'unconfigured');
    if (!res.ok) throw new StudioError('rejected', String(res.status));
    let data;
    try {
      data = await res.json();
    } catch {
      throw new StudioError('rejected', String(res.status));
    }
    if (!data?.token || !data?.apiBase) throw new StudioError('rejected', String(res.status));
    cached = {
      token: data.token,
      expiresAt: parseExpiry(data.expiresAt),
      apiBase: String(data.apiBase).replace(/\/$/, ''),
    };
    return cached;
  }

  let inflight = null;

  function loadTokenShared() {
    if (!inflight) {
      inflight = loadToken().finally(() => {
        inflight = null;
      });
    }
    return inflight;
  }

  async function ensureToken() {
    if (cached && cached.expiresAt - now() > REFRESH_MARGIN_MS) return cached;
    return loadTokenShared();
  }

  async function send(t, path, init) {
    const body = typeof init.body === 'function' ? init.body() : init.body;
    return safeFetch(fetchImpl, `${t.apiBase}${path}`, {
      ...init,
      body,
      headers: { ...(init.headers || {}), Authorization: `Bearer ${t.token}` },
    });
  }

  /**
   * @param {{ notFound?: 'job_missing'|'not_found' }} [opts] how an engine 404 is reported
   */
  async function request(path, init = {}, { notFound = 'job_missing' } = {}) {
    const first = await ensureToken();
    let res = await send(first, path, init);
    if (res.status === 401) {
      if (cached && cached.token === first.token) cached = null;
      res = await send(await ensureToken(), path, init);
      if (res.status === 401) throw new StudioError('session_expired');
    }
    if (res.ok) return res;
    if (res.status === 503) throw new StudioError('rejected', 'unconfigured');
    if (res.status === 404) {
      if (notFound === 'not_found') throw new StudioError('rejected', 'not_found');
      throw new StudioError('job_missing');
    }
    const detail = await readDetail(res);
    throw new StudioError('rejected', detail || String(res.status));
  }

  return { request };
}

const enc = encodeURIComponent;

async function readBody(res, kind) {
  try {
    return await res[kind]();
  } catch (e) {
    const err = new StudioError('connection');
    err.cause = e;
    throw err;
  }
}

export async function createLectureJob(session, file) {
  const res = await session.request(
    '/lecture/jobs',
    {
      method: 'POST',
      body: () => {
        const fd = new FormData();
        fd.append('file', file);
        return fd;
      },
    },
    { notFound: 'not_found' },
  );
  return readBody(res, 'json');
}

export async function getLectureJob(session, jobId) {
  const res = await session.request(`/lecture/jobs/${enc(jobId)}`, { method: 'GET' });
  return readBody(res, 'json');
}

export async function fetchSlideImage(session, jobId, n) {
  const res = await session.request(
    `/lecture/jobs/${enc(jobId)}/slides/${enc(n)}.png`,
    { method: 'GET' },
    { notFound: 'not_found' },
  );
  return readBody(res, 'blob');
}

export async function startRender(session, jobId, scripts) {
  await session.request(`/lecture/jobs/${enc(jobId)}/render`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ scripts }),
  });
}

export async function downloadLectureVideo(session, jobId) {
  const res = await session.request(
    `/lecture/jobs/${enc(jobId)}/video`,
    { method: 'GET' },
    { notFound: 'not_found' },
  );
  return readBody(res, 'blob');
}

const defaultSleep = (ms, signal) =>
  new Promise((resolve) => {
    const t = setTimeout(resolve, ms);
    signal?.addEventListener(
      'abort',
      () => {
        clearTimeout(t);
        resolve();
      },
      { once: true },
    );
  });

const MAX_CONSECUTIVE_CONNECTION_ERRORS = 15; // ~30 s at the default 2 s interval

export async function pollLectureJob(
  session,
  jobId,
  { until, intervalMs = 2000, onUpdate, sleep = defaultSleep, signal } = {},
) {
  if (typeof until !== 'function') throw new StudioError('rejected', 'missing_until');
  let connectionErrors = 0;
  for (;;) {
    if (signal?.aborted) throw new StudioError('cancelled');
    let job;
    try {
      job = await getLectureJob(session, jobId);
      connectionErrors = 0;
    } catch (e) {
      if (e?.code === 'connection' && connectionErrors < MAX_CONSECUTIVE_CONNECTION_ERRORS) {
        connectionErrors += 1;
        await sleep(intervalMs, signal);
        continue;
      }
      throw e;
    }
    if (signal?.aborted) throw new StudioError('cancelled');
    if (onUpdate) onUpdate(job);
    if (job.status === 'failed') throw new StudioError('job_failed', job.error_code, job.error_slide);
    if (until(job)) return job;
    if (job.status === 'done') throw new StudioError('rejected', 'unexpected_status:done');
    await sleep(intervalMs, signal);
  }
}
