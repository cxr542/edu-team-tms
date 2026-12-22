import React, { useMemo, useState } from 'react';
import { useStudyRoom } from '../hooks/useStudyRoom.js';
import LectureDetail from '../components/studyRoom/LectureDetail.jsx';
import LectureForm from '../components/studyRoom/LectureForm.jsx';
import LectureList from '../components/studyRoom/LectureList.jsx';

function StudyRoom({ role: { isAdmin, userCode } }) {
  const role = useMemo(() => ({ isAdmin, userCode }), [isAdmin, userCode]);
  const { loading, error, lectures, progress, reload } = useStudyRoom();
  const [view, setView] = useState({ name: 'list' });
  const current = lectures.find((l) => l.id === view.id);
  const toList = () => setView({ name: 'list' });

  if (loading) return <p>불러오는 중입니다.</p>;

  return (
    <>
      {error && <p className="study-error" role="alert">{error}</p>}
      {view.name === 'form' && role.isAdmin ? (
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
