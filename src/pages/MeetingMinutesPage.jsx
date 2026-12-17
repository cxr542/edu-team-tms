import React from 'react';
import LectureJournalPage from './LectureJournalPage.jsx';
import { MEETING_MINUTES_OKSS_URL } from '../constants/okssLinks.js';

/** 예전 북마크(?module=meeting-minutes)로 들어온 경우의 안내 화면. 사이드바 메뉴는 바로 OKSS로 연결한다. */
export default function MeetingMinutesPage() {
  return (
    <LectureJournalPage
      title="회의록"
      tagline="OKSS 「회의록」에서 열립니다 · 사내 계정 로그인이 필요합니다"
      url={MEETING_MINUTES_OKSS_URL}
    />
  );
}
