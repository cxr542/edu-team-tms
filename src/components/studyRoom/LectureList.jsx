import React from 'react';
import { TEAM_KPI_MEMBERS } from '../../constants/kpiMembers.js';
import { STUDY_LANGS } from '../../utils/studyLangs.js';
import { statusOf } from '../../utils/studyStore.js';

export default function LectureList({ role, lectures, progress, onOpen, onNew }) {
  const resume = lectures.find((l) => {
    const p = progress[`${l.id}:${role.userCode}`];
    return p?.seen.length && !p.done;
  });

  return (
    <>
      <div className="study-bar">
        <h2>강의 {lectures.length}개</h2>
        <div className="study-actions">
          {resume && (
            <button type="button" className="study-btn study-btn--ghost" onClick={() => onOpen(resume.id)}>
              이어보기: {resume.title}
            </button>
          )}
          {role.isAdmin && (
            <button type="button" className="study-btn" onClick={onNew}>강의 올리기</button>
          )}
        </div>
      </div>
      {lectures.length === 0 ? (
        <p className="study-card">
          {role.isAdmin ? '아직 강의가 없습니다. 첫 강의를 올려 주세요.' : '아직 강의가 없습니다.'}
        </p>
      ) : (
        <div className="study-table-wrap">
          <table className="study-table">
            <thead>
              <tr>
                <th scope="col">강의</th>
                <th scope="col">분량</th>
                {TEAM_KPI_MEMBERS.map((m) => (
                  <th scope="col" key={m.code}>{m.displayName}</th>
                ))}
              </tr>
            </thead>
            <tbody>
              {lectures.map((l) => (
                <tr key={l.id}>
                  <td>
                    <button type="button" className="study-link" onClick={() => onOpen(l.id)}>{l.title}</button>
                  </td>
                  <td>{l.pages}쪽{l.videoId ? ' · 영상' : ''}{STUDY_LANGS.filter((x) => l.langs?.[x.code]).map((x) => ` · ${x.name}`)}</td>
                  {TEAM_KPI_MEMBERS.map((m) => (
                    <td key={m.code}>{statusOf(progress[`${l.id}:${m.code}`], l.pages)}</td>
                  ))}
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}
    </>
  );
}
