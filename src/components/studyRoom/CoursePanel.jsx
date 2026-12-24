import React, { useState } from 'react';
import { studyStore } from '../../hooks/useStudyRoom.js';
import ConfirmDialog from './ConfirmDialog.jsx';
import CourseForm from './CourseForm.jsx';
import CourseRoster from './CourseRoster.jsx';
import SurveyResult from './SurveyResult.jsx';
import { courseProgress, koreaDay } from '../../utils/studyCourses.js';

const dueText = (day) => (day ? `${Number(day.slice(5, 7))}월 ${Number(day.slice(8, 10))}일` : '-');
const ACTS = {
  assign: ['assignCourse', '수강생을 배정했습니다.'],
  approve: ['approveRequest', '신청을 승인했습니다.'],
  reject: ['rejectRequest', '신청을 반려했습니다.'],
  remove: ['removeEnrollment', '과정에서 제외했습니다.'],
};

/** 관리자 「과정」 탭: 개설·수정·삭제, 배정, 승인·반려, 제외. */
export default function CoursePanel({ courses, enrollments, lectures, learners, names, progress, surveyResults = {}, certificateNos = {}, onChanged }) {
  const [openId, setOpenId] = useState('');
  const [form, setForm] = useState(null); // null | 'new' | 'edit'
  const [confirm, setConfirm] = useState(null);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  const [notice, setNotice] = useState('');
  const open = courses.find((c) => c.id === openId);
  const active = new Set(learners.map((l) => l.code));
  const count = (course, status) => enrollments.filter((e) => e.courseId === course.id && e.status === status && active.has(e.userCode)).length;

  const completed = (course) => enrollments.filter((e) => e.courseId === course.id && e.status === 'approved' && active.has(e.userCode)
    && courseProgress(course, progress, e.userCode, lectures, koreaDay(Date.now())).complete).length;

  const run = async (work, done) => {
    setBusy(true);
    setError('');
    setNotice('');
    try {
      const result = await work();
      setNotice(done);
      await onChanged();
      return result ?? true;
    } catch (err) {
      setError(err.message);
      return false;
    } finally {
      setBusy(false);
    }
  };

  const act = (type, userCode) => {
    const [method, done] = ACTS[type];
    return run(() => studyStore[method](open.id, userCode), done);
  };
  const onAct = (type, userCode) => {
    if (type !== 'remove') return act(type, userCode);
    return setConfirm({
      title: '과정에서 제외할까요?',
      message: `${names[userCode] || userCode}님은 이 과정의 강의를 볼 수 없게 됩니다. 학습 기록은 남습니다.`,
      label: '제외',
      work: () => act('remove', userCode),
    });
  };
  const save = async (input) => {
    const id = await run(() => studyStore.saveCourse(input), '과정을 저장했습니다.');
    if (id) {
      setForm(null);
      if (typeof id === 'string') setOpenId(id);
    }
  };

  return (
    <>
      <div className="study-bar">
        <h2>과정 {courses.length}개</h2>
        <button type="button" className="study-btn" onClick={() => { setOpenId(''); setForm('new'); }}>과정 만들기</button>
      </div>
      {error && <p className="study-error" role="alert">{error}</p>}
      {notice && <p role="status">{notice}</p>}
      {form === 'new' && <CourseForm lectures={lectures} busy={busy} onSave={save} onCancel={() => setForm(null)} />}
      {courses.length === 0 ? <p className="study-card">아직 과정이 없습니다. 과정을 만들어 주세요.</p> : (
        <div className="study-table-wrap">
          <table className="study-table">
            <thead>
              <tr>{['과정', '방식', '수강/정원', '대기', '기한'].map((h) => <th scope="col" key={h}>{h}</th>)}</tr>
            </thead>
            <tbody>
              {courses.map((c) => (
                <tr key={c.id}>
                  <td>
                    <button type="button" className="study-link" aria-expanded={openId === c.id}
                      onClick={() => { setOpenId(openId === c.id ? '' : c.id); setForm(null); }}>{c.name}</button>
                  </td>
                  <td>{c.kind === 'open' ? '신청' : '배정'}</td>
                  <td>{count(c, 'approved')} / {c.capacity ?? '-'}</td>
                  <td>{c.kind === 'open' || count(c, 'requested') ? `${count(c, 'requested')}건` : '-'}</td>
                  <td>{dueText(c.dueDate)}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}
      {open && (
        <>
          <div className="study-bar">
            <h2>{open.name}</h2>
            <div className="study-actions">
              <button type="button" className="study-btn study-btn--ghost" onClick={() => setForm('edit')}>과정 수정</button>
              <button type="button" className="study-btn study-btn--danger" disabled={busy}
                onClick={() => setConfirm({
                  title: '과정을 삭제할까요?',
                  message: '수강 기록이 삭제됩니다. 강의와 학습 진도는 남습니다.',
                  label: '삭제',
                  work: () => run(() => studyStore.deleteCourse(open.id), '과정을 삭제했습니다.'),
                })}>과정 삭제</button>
            </div>
          </div>
          {form === 'edit' ? (
            <CourseForm key={open.id} course={open} lectures={lectures} busy={busy} onSave={save} onCancel={() => setForm(null)} />
          ) : (
            <>
              <CourseRoster key={open.id} course={open} enrollments={enrollments} learners={learners} names={names}
                progress={progress} lectures={lectures} certificates={certificateNos} busy={busy} onAct={onAct} />
              <SurveyResult result={surveyResults[open.id]} completed={completed(open)} />
            </>
          )}
        </>
      )}
      {confirm && (
        <ConfirmDialog title={confirm.title} message={confirm.message} confirmLabel={confirm.label}
          onCancel={() => setConfirm(null)}
          onConfirm={async () => {
            const { work } = confirm;
            setConfirm(null);
            await work();
          }} />
      )}
    </>
  );
}
