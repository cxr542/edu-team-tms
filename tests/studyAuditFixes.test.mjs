import React from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import { describe, expect, it } from 'vitest';
import LearnerLogin from '../src/components/studyRoom/LearnerLogin.jsx';
import { createSingleFlight, resumePage } from '../src/utils/studyForms.js';

describe('study room audit fixes', () => {
  it('shows why the room could not be loaded after signing in', () => {
    const html = renderToStaticMarkup(React.createElement(LearnerLogin, { onDone() {}, loadError: '서버에 연결하지 못했습니다.' }));
    expect(html).toContain('서버에 연결하지 못했습니다.');
  });

  it('ignores a second submit while the first one is still being saved', async () => {
    let release;
    let calls = 0;
    const once = createSingleFlight();
    const save = () => { calls += 1; return new Promise((resolve) => { release = resolve; }); };

    const first = once(save);
    const second = once(save);
    release();

    expect(await first).toBe(true);
    expect(await second).toBe(false);
    expect(calls).toBe(1);
  });

  it('accepts a new submit after a failed one', async () => {
    const once = createSingleFlight();
    await expect(once(() => Promise.reject(new Error('저장 실패')))).rejects.toThrow('저장 실패');
    expect(await once(async () => {})).toBe(true);
  });

  it('resumes at the page viewed last, not the furthest one', () => {
    expect(resumePage({ seen: [1, 2, 3, 4, 5], lastPage: 2 }, 5)).toBe(2);
    expect(resumePage({ seen: [1, 3] }, 5)).toBe(3); // 예전 기록에는 lastPage 가 없다
    expect(resumePage({ seen: [1], lastPage: 9 }, 4)).toBe(4);
    expect(resumePage(undefined, 4)).toBe(1);
  });
});
