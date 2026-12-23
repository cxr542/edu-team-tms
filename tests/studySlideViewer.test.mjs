import React from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import { describe, expect, it } from 'vitest';
import SlideViewer from '../src/components/studyRoom/SlideViewer.jsx';
import { slideStep } from '../src/utils/studySlideKeys.js';

const render = (props) => renderToStaticMarkup(React.createElement(SlideViewer, { file: new Blob(), pages: 9, onPage: () => {}, ...props }));

describe('slide viewer enlarge', () => {
  it('offers a larger view and keeps the dialog closed until asked', () => {
    const html = render({ page: 8 });
    expect(html).toContain('>크게 보기</button>');
    expect(html).not.toContain('<dialog');
  });

  it('moves with arrows and presenter keys, and ignores other keys', () => {
    expect(['ArrowLeft', 'PageUp'].map((k) => slideStep(k, true))).toEqual([-1, -1]);
    expect(['ArrowRight', 'PageDown'].map((k) => slideStep(k, true))).toEqual([1, 1]);
    expect(['a', 'Escape', 'Enter', ' '].map((k) => slideStep(k, true))).toEqual([0, 0, 0, 0]);
    // 작은 화면에서는 PageUp/Down 이 페이지 스크롤로 남는다.
    expect(['PageUp', 'PageDown'].map((k) => slideStep(k, false))).toEqual([0, 0]);
  });
});
