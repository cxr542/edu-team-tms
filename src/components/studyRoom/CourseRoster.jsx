import React, { useState } from 'react';
import { courseProgress, koreaDay } from '../../utils/studyCourses.js';

/** 과정 하나의 신청 대기와 수강생. 중지한 계정은 보이지 않는다. onAct(종류, userCode) */
export default function CourseRoster({ course, enrollments, learners, names, progress, lectures, certificates = {}, busy, onAct }) {
  const [pick, setPick] = useState('');
  const active = new Set(learners.map((l) => l.code));
  const rows = enrollments.filter((e) => e.courseId === course.id && active.has(e.userCode));
  const pending = rows.filter((e) => e.status === 'requested');
  const members = rows.filter((e) => e.status === 'approved');
  const others = learners.filter((l) => !members.some((e) => e.userCode === l.code));
  const chosen = others.some((l) => l.code === pick) ? pick : others[0]?.code || '';
  const today = koreaDay(Date.now());
  const nameOf = (code) => names[code] || code;

  const button = (type, userCode, text) => (
    <button type="button" className="study-link" disabled={busy} aria-label={`${nameOf(userCode)} ${text}`} onClick={() => onAct(type, userCode)}>{text}</button>
  );

  return (
    <div className="study-card">
      <h3>신청 대기 {pending.length}건</h3>
      {pending.length === 0 ? <p className="study-hint">대기 중인 신청이 없습니다.</p> : (
        <ul className="study-order">
          {pending.map((e) => (
            <li key={e.userCode}>
              <span>{nameOf(e.userCode)}</span>
              {button('approve', e.userCode, '승인')}
              {button('reject', e.userCode, '반려')}
            </li>
          ))}
        </ul>
      )}
      <h3>수강생 {members.length}명</h3>
      {members.length === 0 ? <p className="study-hint">아직 수강생이 없습니다.</p> : (
        <ul className="study-order">
          {members.map((e) => {
            const state = courseProgress(course, progress, e.userCode, lectures, today);
            return (
              <li key={e.userCode}>
                <span>{nameOf(e.userCode)} · {state.complete ? '완료' : `${state.percent}%`}{state.overdue ? ' · 기한 지남' : ''}{certificates[`${course.id}:${e.userCode}`] ? ` · 수료증 ${certificates[`${course.id}:${e.userCode}`]}` : ''}</span>
                {button('remove', e.userCode, '제외')}
              </li>
            );
          })}
        </ul>
      )}
      {others.length > 0 && (
        <div className="study-actions">
          <label>
            배정할 수강생{' '}
            <select value={chosen} onChange={(e) => setPick(e.target.value)}>
              {others.map((l) => <option value={l.code} key={l.code}>{l.name}</option>)}
            </select>
          </label>
          <button type="button" className="study-btn" disabled={busy} onClick={() => onAct('assign', chosen)}>수강생 배정</button>
        </div>
      )}
    </div>
  );
}
