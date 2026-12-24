import React, { useEffect, useMemo, useState } from 'react';
import { studyStore, useStudyRoom } from '../hooks/useStudyRoom.js';
import CoursePanel from '../components/studyRoom/CoursePanel.jsx';
import MyCourses from '../components/studyRoom/MyCourses.jsx';
import Dashboard from '../components/studyRoom/Dashboard.jsx';
import LabPanel from '../components/studyRoom/LabPanel.jsx';
import LectureDetail from '../components/studyRoom/LectureDetail.jsx';
import LectureForm from '../components/studyRoom/LectureForm.jsx';
import LectureList from '../components/studyRoom/LectureList.jsx';
import { koreaDay } from '../utils/studyCourses.js';
import LearnerLogin from '../components/studyRoom/LearnerLogin.jsx';
import UserPanel from '../components/studyRoom/UserPanel.jsx';

function StudyRoom({ role: { isAdmin, userCode: routeCode } }) {
  const { loading, error, needsLogin, lectures, lab, progress, me, names, learners, access, courses, openCourses, enrollments, reload, logout } = useStudyRoom();
  // 수강생의 학습 기록은 주소가 아니라 로그인한 계정에 쌓인다.
  const userCode = isAdmin ? routeCode : me?.userCode;
  const role = useMemo(() => ({ isAdmin, userCode }), [isAdmin, userCode]);
  const [logoutError, setLogoutError] = useState('');
  const [view, setView] = useState({ name: 'dashboard' });
  const current = lectures.find((l) => l.id === view.id);
  // from: 현황에서 들어온 화면에는 돌아가는 링크를 보여 준다.
  const toList = () => setView((v) => ({ name: 'list', from: v.from }));
  const toDashboard = () => setView({ name: 'dashboard' });
  // 수강생이 과정 탭을 열 때는 그사이의 배정·승인이 보이게 다시 읽는다.
  const openList = () => {
    setView({ name: 'list' });
    if (!isAdmin) reload();
  };
  // 현황은 새로 읽지만 강의 목록은 처음 읽은 것일 수 있어, 그사이 생긴 강의가 열리게 다시 읽는다.
  const openFromDashboard = async (id) => {
    if (!lectures.some((l) => l.id === id)) await reload();
    setView({ name: 'lecture', id, from: 'dashboard' });
  };
  const openCourse = async (courseId) => {
    await reload();
    setView({ name: 'list', courseId, from: 'dashboard' });
  };
  const changeRequest = (method) => async (courseId) => {
    try {
      await studyStore[method](courseId);
    } finally {
      await reload();
    }
  };

  // 다음에 로그인한 사람이 앞사람이 보던 화면에 들어가지 않게 한다.
  useEffect(() => {
    if (needsLogin) setView({ name: 'dashboard' });
  }, [needsLogin]);

  if (loading) return <p>불러오는 중입니다.</p>;
  if (needsLogin) return <LearnerLogin onDone={reload} loadError={error} />;

  const onLogout = async () => {
    setLogoutError('');
    try {
      await logout();
    } catch (err) {
      setLogoutError(err.message);
    }
  };

  return (
    <>
      {(error || logoutError) && <p className="study-error" role="alert">{error || logoutError}</p>}
      {!isAdmin && me && (
        <div className="study-actions study-account">
          <span>{me.name}</span>
          <button type="button" className="study-btn study-btn--ghost" onClick={onLogout}>로그아웃</button>
        </div>
      )}
      <div className="study-tabs" role="group" aria-label="학습실 구분">
        <button type="button" aria-pressed={view.name === 'dashboard'} onClick={toDashboard}>{isAdmin ? '현황' : '내 현황'}</button>
        <button type="button" aria-pressed={!['lab', 'dashboard', 'users', 'courses'].includes(view.name)} onClick={openList}>{isAdmin ? '강의' : '과정'}</button>
        {isAdmin && <button type="button" aria-pressed={view.name === 'courses'} onClick={() => { setView({ name: 'courses' }); reload(); }}>과정</button>}
        <button type="button" aria-pressed={view.name === 'lab'} onClick={() => setView({ name: 'lab' })}>실험실</button>
        {isAdmin && <button type="button" aria-pressed={view.name === 'users'} onClick={() => setView({ name: 'users' })}>수강생</button>}
      </div>
      {!isAdmin && view.from === 'dashboard' && (
        <button type="button" className="study-link study-back" onClick={toDashboard}>← 내 현황</button>
      )}
      {view.name === 'lab' ? (
        <LabPanel role={role} items={lab} onChanged={reload} />
      ) : view.name === 'courses' && role.isAdmin ? (
        <CoursePanel courses={courses} enrollments={enrollments} lectures={lectures} learners={learners} names={names} progress={progress} onChanged={reload} />
      ) : view.name === 'users' && role.isAdmin ? (
        <UserPanel onChanged={reload} />
      ) : view.name === 'dashboard' ? (
        <Dashboard role={role} onOpen={openFromDashboard} onOpenCourse={openCourse} />
      ) : view.name === 'form' && role.isAdmin ? (
        <LectureForm
          role={role}
          lecture={current}
          onClose={toList}
          onSaved={async () => { await reload(); toList(); }}
        />
      ) : view.name === 'lecture' && current ? (
        <LectureDetail
          key={current.id}
          role={role}
          lecture={current}
          progress={progress[`${current.id}:${role.userCode}`]}
          names={names}
          onBack={toList}
          onEdit={() => setView({ name: 'form', id: current.id })}
          onChanged={reload}
        />
      ) : role.isAdmin ? (
        <LectureList
          lectures={lectures}
          progress={progress}
          learners={learners}
          access={access}
          onOpen={(id) => setView({ name: 'lecture', id })}
          onNew={() => setView({ name: 'form' })}
        />
      ) : (
        <MyCourses
          courses={courses}
          openCourses={openCourses}
          lectures={lectures}
          progress={progress}
          userCode={role.userCode}
          today={koreaDay(Date.now())}
          onOpen={(id) => setView({ name: 'lecture', id, from: view.from })}
          focusId={view.courseId}
          onRequest={changeRequest('requestCourse')}
          onCancel={changeRequest('cancelRequest')}
        />
      )}
    </>
  );
}

export default function StudyRoomPage({ role }) {
  return (
    <main className="study-room">
      <h1>학습실</h1>
      {role ? <StudyRoom key={`${role.isAdmin}:${role.userCode || ''}`} role={role} /> : <p>관리자 또는 구성원 주소로 접속해 주세요.</p>}
    </main>
  );
}
