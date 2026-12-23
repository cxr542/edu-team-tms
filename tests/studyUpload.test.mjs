import { describe, expect, it } from 'vitest';
import { matchesAccept, suggestFromPages } from '../src/utils/studyUpload.js';

const item = (str, x, y, size, width = str.length * size) => ({ str, height: size, width, transform: [size, 0, 0, size, x, y] });

describe('matchesAccept', () => {
  it('checks the extension or the MIME type', () => {
    expect(matchesAccept({ name: 'a.PDF', type: '' }, '.pdf,application/pdf')).toBe(true);
    expect(matchesAccept({ name: 'clip', type: 'video/mp4' }, 'video/mp4')).toBe(true);
    expect(matchesAccept({ name: 'a.ppt', type: '' }, '.pptx')).toBe(false);
  });
});

describe('suggestFromPages', () => {
  it('takes the largest text of the cover as the title and later headings as the description', () => {
    const pages = [
      [item('2026 교육', 10, 700, 12), item('CMP', 10, 500, 40, 90), item('기반기술', 112, 500, 40), item('OKESTRO 교육팀', 10, 300, 14)],
      [item('가상화 개요', 10, 700, 28), item('본문 설명', 10, 600, 14)],
      [item('컨테이너', 10, 700, 28)],
      [item('컨테이너', 10, 700, 28)],
    ];
    expect(suggestFromPages(pages, 'x.pdf')).toEqual({ title: 'CMP 기반기술', description: '주요 내용: 가상화 개요, 컨테이너' });
  });

  it('reads the control characters some PDFs use as spaces as spaces', () => {
    expect(suggestFromPages([[item('CMP\u0001기반기술', 10, 500, 40)]], 'x.pdf').title).toBe('CMP 기반기술');
  });

  it('leaves out contents pages and the numbers in front of headings', () => {
    const page = (text) => [item(text, 10, 700, 28)];
    const pages = ['CMP핵심기술', 'CONTENTS', '1 1. 통합 가시성 (Visibility) 개념 정의', '2 2. 통합 인터페이스 개념 정의', '03 자원 효율화', '2.1 프로비저닝', '2026 로드맵', '목 차', 'Q&A', '감사합니다.'].map(page);
    expect(suggestFromPages(pages, 'x.pdf').description).toBe('주요 내용: 통합 가시성 (Visibility) 개념 정의, 통합 인터페이스 개념 정의, 자원 효율화, 프로비저닝, 2026 로드맵');
  });

  it('falls back to the file name when the PDF has no text', () => {
    expect(suggestFromPages([[], []], '1강_CMP_개요.pdf')).toEqual({ title: '1강 CMP 개요', description: '' });
  });
});
