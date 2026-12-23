import React, { useMemo, useState } from 'react';
import { useStudyRoom } from '../hooks/useStudyRoom.js';
import Dashboard from '../components/studyRoom/Dashboard.jsx';
import LabPanel from '../components/studyRoom/LabPanel.jsx';
import LectureDetail from '../components/studyRoom/LectureDetail.jsx';
import LectureForm from '../components/studyRoom/LectureForm.jsx';
import LectureList from '../components/studyRoom/LectureList.jsx';
import LearnerLogin from '../components/studyRoom/LearnerLogin.jsx';

function StudyRoom({ role: { isAdmin, userCode } }) {
  const role = useMemo(() => ({ isAdmin, userCode }), [isAdmin, userCode]);
  const { loading, error, needsLogin, lectures, lab, progress, reload } = useStudyRoom();
  const [view, setView] = useState({ name: 'dashboard' });
  const current = lectures.find((l) => l.id === view.id);
  const toList = () => setView({ name: 'list' });

  if (loading) return <p>불러오는 중입니다.</p>;
  if (needsLogin) return <LearnerLogin onDone={reload} />;

  return (
    <>
      {error && <p className="study-error" role="alert">{error}</p>}
      <div className="study-tabs" role="group" aria-label="학습실 구분">
        <button type="button" aria-pressed={view.name === 'dashboard'} onClick={() => setView({ name: 'dashboard' })}>{isAdmin ? '현황' : '내 현황'}</button>
        <button type="button" aria-pressed={view.name !== 'lab' && view.name !== 'dashboard'} onClick={toList}>강의</button>
        <button type="button" aria-pressed={view.name === 'lab'} onClick={() => setView({ name: 'lab' })}>실험실</button>
      </div>
      {view.name === 'lab' ? (
        <LabPanel role={role} items={lab} onChanged={reload} />
      ) : view.name === 'dashboard' ? (
        <Dashboard role={role} onOpen={(id) => setView({ name: 'lecture', id })} />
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
          onBack={toList}
          onEdit={() => setView({ name: 'form', id: current.id })}
          onChanged={reload}
        />
      ) : (
        <LectureList
          role={role}
          lectures={lectures}
          progress={progress}
          onOpen={(id) => setView({ name: 'lecture', id })}
          onNew={() => setView({ name: 'form' })}
        />
      )}
    </>
  );
}

export default function StudyRoomPage({ role }) {
  return (
    <main className="study-room">
      <h1>학습실</h1>
      {role ? <StudyRoom key={`${role.isAdmin}:${role.userCode}`} role={role} /> : <p>관리자 또는 구성원 주소로 접속해 주세요.</p>}
    </main>
  );
}
