import React from 'react';
import { BookOpen, ExternalLink } from 'lucide-react';
import { LECTURE_JOURNAL_OKSS_URL } from '../constants/okssLinks.js';
import './LectureJournalPage.css';

/**
 * OKSS 페이지로 연결하는 입구 화면. 목록은 OKSS에서 직접 본다(로그인 필요).
 * 회의록 페이지도 같은 화면을 url·title 만 바꿔 쓴다.
 */
export default function LectureJournalPage({
  title = '강의일지',
  tagline = 'OKSS 「02. 강의일지 폴더」에서 열립니다 · 사내 계정 로그인이 필요합니다',
  url = LECTURE_JOURNAL_OKSS_URL,
} = {}) {
  return (
    <main className="lecture-journal-page">
      <header className="lecture-journal-header">
        <div className="lecture-journal-header__brand">
          <span className="lecture-journal-header__icon" aria-hidden>
            <BookOpen size={22} />
          </span>
          <div>
            <h1>{title}</h1>
            <p className="lecture-journal-header__tagline">{tagline}</p>
          </div>
        </div>
        <a
          className="lecture-journal-refresh"
          href={url}
          target="_blank"
          rel="noopener noreferrer"
        >
          <ExternalLink size={16} aria-hidden />
          OKSS에서 열기
        </a>
      </header>
      <div className="lecture-journal-empty">
        {title} 내용은 OKSS에서 보고 작성합니다. 위의 「OKSS에서 열기」를 눌러 주세요.
      </div>
    </main>
  );
}
