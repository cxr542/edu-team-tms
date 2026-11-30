import { afterEach, describe, expect, it, vi } from 'vitest';

const V1 = 'https://edu-team-tms-ten.vercel.app';

async function load() {
  vi.resetModules();
  return import('../src/constants/appUrls');
}

afterEach(() => {
  vi.unstubAllEnvs();
  vi.resetModules();
});

describe('TMS_ORIGIN env 처리', () => {
  it('"[SENSITIVE]" (vercel pull 의 sensitive 마스킹) 이면 기본 origin 으로 대체', async () => {
    vi.stubEnv('VITE_TMS_ORIGIN', '[SENSITIVE]');
    vi.stubEnv('VITE_DEPLOY_ORIGIN', '[SENSITIVE]');
    const { TMS_ORIGIN } = await load();
    expect(TMS_ORIGIN).toBe(V1);
  });

  it('첫 값이 잘못돼도 다음 후보가 유효하면 그것을 사용', async () => {
    vi.stubEnv('VITE_TMS_ORIGIN', '[SENSITIVE]');
    vi.stubEnv('VITE_DEPLOY_ORIGIN', 'https://example.vercel.app/');
    const { TMS_ORIGIN } = await load();
    expect(TMS_ORIGIN).toBe('https://example.vercel.app');
  });

  it('http(s) 가 아닌 프로토콜은 거부', async () => {
    const { pickHttpOrigin } = await load();
    expect(pickHttpOrigin(['javascript:alert(1)', 'ftp://x.y'], 'fb')).toBe('fb');
  });
});

describe('getProductionAppUrl', () => {
  it('"[SENSITIVE]" env 여도 던지지 않고 유효한 URL 반환', async () => {
    vi.stubEnv('VITE_TMS_ORIGIN', '[SENSITIVE]');
    vi.resetModules();
    const { getProductionAppUrl } = await import('../src/constants/appEnv');
    const url = getProductionAppUrl('edit', 'http://localhost:3000/admin');
    expect(() => new URL(url)).not.toThrow();
    expect(url.startsWith(V1)).toBe(true);
  });
});
