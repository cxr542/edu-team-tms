import React from 'react';
import { STUDY_LANGS } from '../../utils/studyLangs.js';
import { statusOf } from '../../utils/studyStore.js';

/** 관리자 「강의」 탭. 수강생은 과정 탭(MyCourses)에서 강의를 연다. */
export default function LectureList({ lectures, progress, learners, access, onOpen, onNew }) {
  // 그 수강생이 볼 수 없는 강의는 「-」로 둔다.
  const cell = (lecture, code) => (access && !access[code]?.includes(lecture.id)
    ? '-'
    : statusOf(progress[`${lecture.id}:${code}`], lecture.pages, lecture.hasQuiz));

  return (
    <>
      <div className="study-bar">
        <h2>강의 {lectures.length}개</h2>
        <div className="study-actions">
          <button type="button" className="study-btn" onClick={onNew}>강의 올리기</button>
        </div>
      </div>
      {lectures.length === 0 ? (
        <p className="study-card">
          아직 강의가 없습니다. 첫 강의를 올려 주세요.
        </p>
      ) : (
        <div className="study-table-wrap">
          <table className="study-table">
            <thead>
              <tr>
                <th scope="col">강의</th>
                <th scope="col">분량</th>
                {learners.map((m) => (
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
                  {learners.map((m) => (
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
