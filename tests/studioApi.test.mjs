import { describe, expect, it } from 'vitest';
import {
  StudioError,
  createLectureJob,
  createStudioSession,
  downloadLectureVideo,
  fetchSlideImage,
  getLectureJob,
  pollLectureJob,
  startRender,
  studioErrorMessage,
} from '../src/utils/studioApi.js';
import { CONNECTION_ERROR_MESSAGE } from '../src/utils/academizerApi.js';

const BASE = 'https://engine.test';
const T0 = 1_000_000_000_000;

function json(status, body) {
  return new Response(JSON.stringify(body), { status, headers: { 'Content-Type': 'application/json' } });
}

function makeFetch(handlers) {
  const calls = [];
  const fn = async (url, init = {}) => {
    calls.push({ url: String(url), init });
    const h = handlers.shift();
    if (!h) throw new Error(`unexpected fetch ${url}`);
    return typeof h === 'function' ? h(String(url), init) : h;
  };
  fn.calls = calls;
  return fn;
}

const tokenRes = (token, expiresAt = new Date(T0 + 3_600_000).toISOString()) =>
  json(200, { token, expiresAt, apiBase: BASE });

describe('studioApi session', () => {
  it('sends bearer token to the engine and reuses it', async () => {
    const f = makeFetch([tokenRes('tk1'), json(200, { job_id: 'a' }), json(200, { job_id: 'a', status: 'queued' })]);
    const s = createStudioSession({ fetchImpl: f, now: () => T0 });
    await getLectureJob(s, 'a');
    await getLectureJob(s, 'a');
    const tokenCalls = f.calls.filter((c) => c.url.includes('action=studio-token'));
    const engine = f.calls.filter((c) => c.url.startsWith(BASE));
    expect(tokenCalls).toHaveLength(1);
    expect(tokenCalls[0].init.credentials).toBe('same-origin');
    expect(engine).toHaveLength(2);
    expect(engine[0].init.headers.Authorization).toBe('Bearer tk1');
    expect(engine[1].init.headers.Authorization).toBe('Bearer tk1');
    expect(engine[0].url).toBe(`${BASE}/lecture/jobs/a`);
  });

  it('refreshes the token when it expires within 5 minutes', async () => {
    let t = T0;
    const f = makeFetch([
      tokenRes('tk1'),
      json(200, { job_id: 'a' }),
      tokenRes('tk2'),
      json(200, { job_id: 'a' }),
    ]);
    const s = createStudioSession({ fetchImpl: f, now: () => t });
    await getLectureJob(s, 'a');
    t = T0 + 3_600_000 - 4 * 60_000;
    await getLectureJob(s, 'a');
    expect(f.calls.filter((c) => c.url.includes('studio-token'))).toHaveLength(2);
    expect(f.calls[3].init.headers.Authorization).toBe('Bearer tk2');
  });

  it('retries once on 401 with a fresh token', async () => {
    const f = makeFetch([tokenRes('tk1'), json(401, {}), tokenRes('tk2'), json(200, { job_id: 'a' })]);
    const s = createStudioSession({ fetchImpl: f, now: () => T0 });
    const job = await getLectureJob(s, 'a');
    expect(job.job_id).toBe('a');
    expect(f.calls[3].init.headers.Authorization).toBe('Bearer tk2');
  });

  it('throws session_expired when token endpoint says 401', async () => {
    const f = makeFetch([json(401, {})]);
    const s = createStudioSession({ fetchImpl: f, now: () => T0 });
    await expect(getLectureJob(s, 'a')).rejects.toMatchObject({ code: 'session_expired' });
  });

  it('throws session_expired when the retry after refresh still gets 401 from engine', async () => {
    const f = makeFetch([tokenRes('tk1'), json(401, {}), tokenRes('tk2'), json(401, {})]);
    const s = createStudioSession({ fetchImpl: f, now: () => T0 });
    await expect(getLectureJob(s, 'a')).rejects.toMatchObject({ code: 'session_expired' });
  });

  it('maps 404 on job to job_missing', async () => {
    const f = makeFetch([tokenRes('tk1'), json(404, { detail: 'nope' })]);
    const s = createStudioSession({ fetchImpl: f, now: () => T0 });
    await expect(getLectureJob(s, 'a')).rejects.toMatchObject({ code: 'job_missing' });
  });

  it('maps 503 from token endpoint or engine to rejected/unconfigured', async () => {
    const s1 = createStudioSession({
      fetchImpl: makeFetch([json(503, { error: 'unconfigured', message: 'x' })]),
      now: () => T0,
    });
    const e1 = await getLectureJob(s1, 'a').catch((e) => e);
    expect(e1).toMatchObject({ code: 'rejected', detail: 'unconfigured' });
    expect(studioErrorMessage(e1)).toBe('강의영상 기능이 아직 설정되지 않았어요. 관리자에게 문의해 주세요.');
    const s2 = createStudioSession({ fetchImpl: makeFetch([tokenRes('t'), json(503, {})]), now: () => T0 });
    await expect(getLectureJob(s2, 'a')).rejects.toMatchObject({ code: 'rejected', detail: 'unconfigured' });
  });

  it('maps other 4xx to rejected with the server detail', async () => {
    const f = makeFetch([tokenRes('t'), json(400, { detail: '슬라이드가 너무 많아요' })]);
    const s = createStudioSession({ fetchImpl: f, now: () => T0 });
    const f2 = await createLectureJob(s, new File(['x'], 'a.pptx')).catch((e) => e);
    expect(f2).toMatchObject({ code: 'rejected', detail: '슬라이드가 너무 많아요' });
    expect(studioErrorMessage(f2)).toBe('슬라이드가 너무 많아요');
    const bare = new StudioError('rejected', '413');
    expect(studioErrorMessage(bare)).toBe('요청을 처리하지 못했어요. (413)');
  });

  it('maps slide/video/upload 404 to rejected not_found, but render 404 to job_missing', async () => {
    const mk = () =>
      createStudioSession({
        fetchImpl: makeFetch([tokenRes('t'), json(404, {}), json(404, {}), json(404, {}), json(404, {})]),
        now: () => T0,
      });
    const s = mk();
    const a = await fetchSlideImage(s, 'j', 1).catch((e) => e);
    const b = await downloadLectureVideo(s, 'j').catch((e) => e);
    const c = await createLectureJob(s, new File(['x'], 'a.pptx')).catch((e) => e);
    const d = await startRender(s, 'j', ['a']).catch((e) => e);
    for (const e of [a, b, c]) {
      expect(e).toMatchObject({ code: 'rejected', detail: 'not_found' });
      expect(studioErrorMessage(e)).toBe('아직 준비되지 않았거나 찾을 수 없어요. 잠시 뒤 다시 시도해 주세요.');
    }
    expect(d).toMatchObject({ code: 'job_missing' });
  });

  it('shares one token request across parallel calls', async () => {
    let tokenCalls = 0;
    const f = async (url) => {
      if (String(url).includes('studio-token')) {
        tokenCalls += 1;
        await Promise.resolve();
        return tokenRes('tk', T0 + 3_600_000);
      }
      return new Response(new Blob(['p']), { status: 200 });
    };
    const s = createStudioSession({ fetchImpl: f, now: () => T0 });
    await Promise.all([1, 2, 3].map((n) => fetchSlideImage(s, 'j', n)));
    expect(tokenCalls).toBe(1);
  });

  it('accepts epoch-ms number expiresAt', async () => {
    const f = makeFetch([
      json(200, { token: 't1', expiresAt: T0 + 3_600_000, apiBase: BASE }),
      json(200, {}),
      json(200, {}),
    ]);
    const s = createStudioSession({ fetchImpl: f, now: () => T0 });
    await getLectureJob(s, 'a');
    await getLectureJob(s, 'a');
    expect(f.calls.filter((c) => c.url.includes('studio-token'))).toHaveLength(1);
  });

  it('wraps body read failures as connection', async () => {
    const bad = new Response('not json', { status: 200 });
    const s = createStudioSession({ fetchImpl: makeFetch([tokenRes('t'), bad]), now: () => T0 });
    await expect(getLectureJob(s, 'a')).rejects.toMatchObject({ code: 'connection' });
  });

  it('maps fetch TypeError to connection', async () => {
    const f = async () => {
      throw new TypeError('Failed to fetch');
    };
    const s = createStudioSession({ fetchImpl: f, now: () => T0 });
    const e = await getLectureJob(s, 'a').catch((x) => x);
    expect(e).toMatchObject({ code: 'connection' });
    expect(studioErrorMessage(e)).toBe(CONNECTION_ERROR_MESSAGE);
  });

  it('uploads file as multipart and rebuilds FormData on the 401 retry', async () => {
    const f = makeFetch([tokenRes('tk1'), json(401, {}), tokenRes('tk2'), json(202, { job_id: 'j1' })]);
    const s = createStudioSession({ fetchImpl: f, now: () => T0 });
    const file = new File(['x'], 'a.pptx');
    const r = await createLectureJob(s, file);
    expect(r).toEqual({ job_id: 'j1' });
    const posts = f.calls.filter((c) => c.url.endsWith('/lecture/jobs'));
    expect(posts).toHaveLength(2);
    expect(posts[0].init.body).toBeInstanceOf(FormData);
    expect(posts[1].init.body).toBeInstanceOf(FormData);
    expect(posts[1].init.body).not.toBe(posts[0].init.body);
    expect(posts[1].init.body.get('file').name).toBe('a.pptx');
    expect(posts[0].init.method).toBe('POST');
  });

  it('posts scripts as JSON to render', async () => {
    const f = makeFetch([tokenRes('t'), json(202, {})]);
    const s = createStudioSession({ fetchImpl: f, now: () => T0 });
    await startRender(s, 'j', ['a', '']);
    const c = f.calls[1];
    expect(c.url).toBe(`${BASE}/lecture/jobs/j/render`);
    expect(c.init.body).toBe('{"scripts":["a",""]}');
    expect(c.init.headers['Content-Type']).toBe('application/json');
  });

  it('fetches slide image and video as blobs', async () => {
    const f = makeFetch([
      tokenRes('t'),
      new Response(new Blob(['png'], { type: 'image/png' }), { status: 200 }),
      new Response(new Blob(['mp4'], { type: 'video/mp4' }), { status: 200 }),
    ]);
    const s = createStudioSession({ fetchImpl: f, now: () => T0 });
    const img = await fetchSlideImage(s, 'j', 3);
    const vid = await downloadLectureVideo(s, 'j');
    expect(img).toBeInstanceOf(Blob);
    expect(vid).toBeInstanceOf(Blob);
    expect(f.calls[1].url).toBe(`${BASE}/lecture/jobs/j/slides/3.png`);
    expect(f.calls[2].url).toBe(`${BASE}/lecture/jobs/j/video`);
  });
});

describe('pollLectureJob', () => {
  const sessionWith = (jobs) => ({
    request: async () => json(200, jobs.shift()),
  });

  it('polls until predicate, calling onUpdate and sleeping between', async () => {
    const s = sessionWith([{ status: 'queued' }, { status: 'preparing' }, { status: 'scripts_ready' }]);
    const seen = [];
    let sleeps = 0;
    const job = await pollLectureJob(s, 'j', {
      until: (j) => j.status === 'scripts_ready',
      onUpdate: (j) => seen.push(j.status),
      sleep: async () => {
        sleeps += 1;
      },
    });
    expect(job.status).toBe('scripts_ready');
    expect(seen).toEqual(['queued', 'preparing', 'scripts_ready']);
    expect(sleeps).toBe(2);
  });

  it('throws cancelled when aborted', async () => {
    const ac = new AbortController();
    const s = sessionWith([{ status: 'queued' }, { status: 'queued' }]);
    const p = pollLectureJob(s, 'j', {
      until: () => false,
      signal: ac.signal,
      sleep: async () => ac.abort(),
    });
    await expect(p).rejects.toMatchObject({ code: 'cancelled' });
  });

  it('throws on done when until does not match, and on missing until', async () => {
    const s = sessionWith([{ status: 'done' }]);
    await expect(
      pollLectureJob(s, 'j', { until: (j) => j.status === 'scripts_ready', sleep: async () => {} }),
    ).rejects.toMatchObject({ code: 'rejected', detail: 'unexpected_status:done' });
    await expect(pollLectureJob(sessionWith([]), 'j', {})).rejects.toMatchObject({
      code: 'rejected',
      detail: 'missing_until',
    });
  });

  it('tolerates 15 consecutive connection errors (~30 s) but not 16', async () => {
    const mkSession = (seq) => ({
      request: async () => {
        const x = seq.shift();
        if (x === 'err') throw new StudioError('connection');
        return json(200, x);
      },
    });
    const ok = await pollLectureJob(mkSession([...Array(15).fill('err'), { status: 'done' }]), 'j', {
      until: (j) => j.status === 'done',
      sleep: async () => {},
    });
    expect(ok.status).toBe('done');
    await expect(
      pollLectureJob(mkSession(Array(16).fill('err')), 'j', { until: () => true, sleep: async () => {} }),
    ).rejects.toMatchObject({ code: 'connection' });
  });

  it('carries error_slide from a failed job into the error', async () => {
    const s = sessionWith([{ status: 'failed', error_code: 'tts_failed', error_slide: 4 }]);
    await expect(
      pollLectureJob(s, 'j', { until: () => false, sleep: async () => {} }),
    ).rejects.toMatchObject({ code: 'job_failed', detail: 'tts_failed', slide: 4 });
  });

  it('stops polling on failed with job_failed and error code', async () => {
    const s = sessionWith([{ status: 'preparing' }, { status: 'failed', error_code: 'script_failed' }]);
    const p = pollLectureJob(s, 'j', { until: (j) => j.status === 'scripts_ready', sleep: async () => {} });
    await expect(p).rejects.toMatchObject({ code: 'job_failed', detail: 'script_failed' });
    expect(studioErrorMessage(new StudioError('job_failed', 'script_failed'))).toBe(
      '영상 서버에서 처리하다 멈췄어요. (오류 코드: script_failed) 잠시 뒤 처음부터 다시 해 주세요.',
    );
  });
});

describe('failed slide number', () => {
  it('names the slide in the message when it is known', () => {
    expect(studioErrorMessage(new StudioError('job_failed', 'tts_failed', 4))).toBe(
      '영상 서버가 4장에서 멈췄어요. (오류 코드: tts_failed) 잠시 뒤 처음부터 다시 해 주세요.',
    );
  });

  it('keeps the old text without a usable slide number', () => {
    const old = '영상 서버에서 처리하다 멈췄어요. (오류 코드: render_failed) 잠시 뒤 처음부터 다시 해 주세요.';
    expect(studioErrorMessage(new StudioError('job_failed', 'render_failed'))).toBe(old);
    expect(studioErrorMessage(new StudioError('job_failed', 'render_failed', null))).toBe(old);
    expect(studioErrorMessage(new StudioError('job_failed', 'render_failed', 0))).toBe(old);
    expect(studioErrorMessage(new StudioError('job_failed', 'render_failed', 'x'))).toBe(old);
  });
});

describe('studioErrorMessage', () => {
  it('maps not_ready and count_mismatch', () => {
    expect(studioErrorMessage(new StudioError('rejected', 'not_ready'))).toBe('아직 영상을 만들 수 있는 상태가 아니에요. 잠시 뒤 다시 시도해 주세요.');
    expect(studioErrorMessage(new StudioError('rejected', 'count_mismatch'))).toBe('슬라이드 수가 맞지 않아요. 처음부터 다시 해 주세요.');
  });
  it('has fixed texts', () => {
    expect(studioErrorMessage(new StudioError('session_expired'))).toBe(
      '관리자 로그인이 필요해요. /admin 에서 다시 로그인한 뒤 이어서 진행해 주세요.',
    );
    expect(studioErrorMessage(new StudioError('job_missing'))).toBe(
      '작업을 찾을 수 없어요. 서버가 다시 시작됐을 수 있어요. 파일을 다시 올려 주세요.',
    );
  });
});
