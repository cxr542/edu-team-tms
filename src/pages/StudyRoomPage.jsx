import React from 'react';

export default function StudyRoomPage({ role }) {
  return (
    <main className="study-room">
      <h1>학습실</h1>
      {!role && <p>관리자 또는 구성원 주소로 접속해 주세요.</p>}
    </main>
  );
}
