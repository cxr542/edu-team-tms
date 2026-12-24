import React, { useEffect, useRef, useState } from 'react';
import { courseProgress } from '../../utils/studyCourses.js';
import { statusOf } from '../../utils/studyStore.js';
import Certificate from './Certificate.jsx';
import CourseSurvey from './CourseSurvey.jsx';

const dueText = (day) => `${Number(day.slice(5, 7))}월 ${Number(day.slice(8, 10))}일까지`;

/** 수강생 「과정」 탭: 내 과정의 강의와, 신청할 수 있는 과정. */
export default function MyCourses({ courses, openCourses, lectures, progress, userCode, today, onOpen, onRequest, onCancel, focusId, surveys = {}, onSurvey, certificates = {}, onCertificate }) {
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  const [shown, setShown] = useState(null); // 열어 둔 수료증
  const opener = useRef(null);

  // 현황에서 고른 과정으로 바로 내려간다.
  useEffect(() => {
    if (!focusId) return;
    const target = document.getElementById(`course-${focusId}`);
    target?.focus({ preventScroll: true });
    target?.scrollIntoView({ block: 'start' });
  }, [focusId]);

  const run = async (work) => {
    setBusy(true);
    setError('');
    try {
      await work();
    } catch (err) {
      setError(err.message);
    } finally {
      setBusy(false);
    }
  };

  // 발급하는 동안 버튼이 비활성화되어 초점을 잃으므로, 닫을 때 누른 버튼으로 직접 돌려놓는다.
  const closeCertificate = () => {
    setShown(null);
    setTimeout(() => opener.current?.focus(), 0);
  };

  if (courses.length === 0 && openCourses.length === 0) {
    return <p className="study-card">아직 수강 중인 과정이 없습니다. 관리자가 배정하면 여기에 보입니다.</p>;
  }

  const button = (course, text, work) => (
    <button type="button" className="study-btn study-btn--ghost" disabled={busy} aria-label={`${course.name} ${text}`} onClick={() => run(() => work(course.id))}>{text}</button>
  );

  return (
    <>
      {error && <p className="study-error" role="alert">{error}</p>}
      <h2>내 과정</h2>
      {courses.length === 0 && <p className="study-card">아직 수강 중인 과정이 없습니다.</p>}
      {courses.map((c) => {
        const state = courseProgress(c, progress, userCode, lectures, today);
        const rows = c.lectureIds.map((id) => lectures.find((l) => l.id === id)).filter(Boolean);
        return (
          <section className="study-card" key={c.id}>
            <h3 id={`course-${c.id}`} tabIndex={-1}>{c.name}</h3>
            <p className="study-hint">
              {c.dueDate ? `${dueText(c.dueDate)} · ` : ''}
              {state.complete ? '완료' : `진도 ${state.percent}%`}
              {state.overdue && <strong className="study-error"> · 기한 지남</strong>}
            </p>
            {c.description && <p>{c.description}</p>}
            <ol className="study-order">
              {rows.map((l) => (
                <li key={l.id}>
                  <button type="button" className="study-link" onClick={() => onOpen(l.id)}>{l.title}</button>
                  <span className="study-hint">{l.pages}쪽{l.videoId ? ' · 영상' : ''} · {statusOf(progress[`${l.id}:${userCode}`], l.pages, l.hasQuiz)}</span>
                </li>
              ))}
            </ol>
            {(state.complete || certificates[c.id]) && (
              <div className="study-actions">
                <button type="button" className="study-btn study-btn--ghost" disabled={busy}
                  onClick={(e) => {
                    opener.current = e.currentTarget;
                    if (certificates[c.id]) setShown(certificates[c.id]);
                    else run(async () => setShown(await onCertificate(c.id)));
                  }}>수료증 보기</button>
              </div>
            )}
            {(state.complete || surveys[c.id]) && (
              <CourseSurvey course={c} answer={surveys[c.id]} busy={busy}
                onSubmit={(scores, comment) => run(() => onSurvey(c.id, scores, comment))} />
            )}
          </section>
        );
      })}
      {openCourses.length > 0 && (
        <>
          <h2>신청할 수 있는 과정</h2>
          <ul className="study-card study-open-list">
            {openCourses.map((c) => (
              <li className="study-open" key={c.id}>
                <div>
                  <strong>{c.name}</strong>
                  {c.description && <p className="study-hint">{c.description}</p>}
                  <p className="study-hint">
                    {c.dueDate ? `${dueText(c.dueDate)} · ` : ''}
                    {c.status === 'requested' ? '승인 대기 중' : c.status === 'rejected' ? (c.accepting ? '반려되었습니다.' : '반려되었습니다. 지금은 신청을 받지 않습니다.') : c.full ? '정원이 찼습니다.' : c.remaining === null ? '정원 제한 없음' : `남은 자리 ${c.remaining}`}
                  </p>
                </div>
                {c.status === 'requested' ? button(c, '신청 취소', onCancel)
                  : c.full || !c.accepting ? null
                    : button(c, c.status === 'rejected' ? '다시 신청' : '수강 신청', onRequest)}
              </li>
            ))}
          </ul>
        </>
      )}
      {shown && <Certificate certificate={shown} onClose={closeCertificate} />}
    </>
  );
}
