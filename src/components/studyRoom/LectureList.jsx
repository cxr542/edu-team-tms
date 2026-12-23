import React from 'react';
import { STUDY_LANGS } from '../../utils/studyLangs.js';
import { statusOf } from '../../utils/studyStore.js';

export default function LectureList({ role, lectures, progress, learners, access, onOpen, onNew }) {
  // 관리자는 수강생별, 수강생은 본인 상태만 본다.
  const columns = role.isAdmin ? learners : [{ code: role.userCode, name: '내 상태' }];
  // 관리자 화면에서는 그 수강생이 볼 수 없는 강의를 「-」로 둔다.
  const cell = (lecture, code) => (role.isAdmin && access && !access[code]?.includes(lecture.id)
    ? '-'
    : statusOf(progress[`${lecture.id}:${code}`], lecture.pages));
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
                {columns.map((m) => (
                  <th scope="col" key={m.code}>{m.name}</th>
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
                  {columns.map((m) => (
                    <td key={m.code}>{cell(l, m.code)}</td>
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
