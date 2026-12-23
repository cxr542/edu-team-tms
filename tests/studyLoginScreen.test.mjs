import React from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import { describe, expect, it } from 'vitest';
import LearnerLogin from '../src/components/studyRoom/LearnerLogin.jsx';
import { isStudyOnlyPath } from '../src/utils/studyEntry.js';

describe('study login screen', () => {
  it('asks for an id and a password', () => {
    const html = renderToStaticMarkup(React.createElement(LearnerLogin, { onDone() {} }));
    expect(html).toMatch(/<label>아이디<input[^>]*autoComplete="username"/i);
    expect(html).toMatch(/<label>비밀번호<input[^>]*autoComplete="current-password"/i);
  });

  it('treats only /study as the study-only address', () => {
    expect(['/study', '/study/'].map(isStudyOnlyPath)).toEqual([true, true]);
    expect(['/yhkim', '/studyx', '/admin', '/'].map(isStudyOnlyPath)).toEqual([false, false, false, false]);
  });
});
