import React from 'react';
import StudyRoomPage from './StudyRoomPage.jsx';
import './StudyRoomPage.css';

const LEARNER = { isAdmin: false };

/** /study: TMS 메뉴와 팀 자료 없이 학습실만 띄운다. */
export default function StudyOnlyPage() {
  return (
    <div className="project-app theme-tms is-study-only">
      <StudyRoomPage role={LEARNER} />
    </div>
  );
}
