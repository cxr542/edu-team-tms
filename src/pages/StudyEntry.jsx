import React, { Suspense, lazy } from 'react';

const StudyOnlyPage = lazy(() => import('./StudyOnlyPage.jsx'));

/** /study 진입점. 학습실 화면은 열 때만 내려받는다. */
export default function StudyEntry() {
  return (
    <Suspense fallback={<p>불러오는 중입니다.</p>}>
      <StudyOnlyPage />
    </Suspense>
  );
}
