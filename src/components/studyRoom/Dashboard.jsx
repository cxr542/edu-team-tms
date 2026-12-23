import React, { useEffect, useState } from 'react';
import { findKpiMember } from '../../constants/kpiMembers.js';
import { studyStore } from '../../hooks/useStudyRoom.js';
import { summarize } from '../../utils/studyDashboard.js';

const nameOf = (code) => findKpiMember(code)?.displayName || code;
const dayOf = (at) => (at ? new Date(at).toLocaleDateString('ko-KR', { month: 'long', day: 'numeric' }) : '기록 없음');

function Table({ head, rows }) {
  return (
    <div className="study-table-wrap">
      <table className="study-table">
        <thead>
          <tr>{head.map((h) => <th scope="col" key={h}>{h}</th>)}</tr>
        </thead>
        <tbody>
          {rows.map(([key, ...cells]) => (
            <tr key={key}>{cells.map((cell, i) => <td key={head[i]}>{cell}</td>)}</tr>
          ))}
        </tbody>
      </table>
    </div>
  );
}

export default function Dashboard({ onOpen }) {
  const [data, setData] = useState(null);
  const [error, setError] = useState('');

  useEffect(() => {
    studyStore.loadDashboard().then((d) => setData(summarize(d)), (err) => setError(err.message));
  }, []);

  if (error) return <p className="study-error" role="alert">{error}</p>;
  if (!data) return <p>불러오는 중입니다.</p>;
  const { totals, learners, lectures, unanswered } = data;

  return (
    <>
      <dl className="study-stats">
        {[['수강생', `${totals.learners}명`], ['강의', `${totals.lectures}개`], ['평균 진도', `${totals.percent}%`], ['답변 안 한 글', `${totals.unanswered}건`]].map(([label, value]) => (
          <div className="study-card" key={label}>
            <dt className="study-hint">{label}</dt>
            <dd>{value}</dd>
          </div>
        ))}
      </dl>

      <h2>수강생별</h2>
      <Table head={['수강생', '완료', '평균 진도', '최근 학습', '질문·메모']}
        rows={learners.map((r) => [r.code, nameOf(r.code), `${r.done} / ${totals.lectures}`, `${r.percent}%`, dayOf(r.lastAt), r.posts])} />

      <h2>강의별</h2>
      {lectures.length === 0 ? <p className="study-card">아직 강의가 없습니다.</p> : (
        <Table head={['강의', '완료 인원', '평균 진도', '질문·메모']}
          rows={lectures.map((l) => [
            l.id,
            <button type="button" className="study-link" onClick={() => onOpen(l.id)}>{l.title}</button>,
            `${l.done} / ${totals.learners}`,
            `${l.percent}%`,
            l.posts,
          ])} />
      )}

      <h2>답변 안 한 글</h2>
      {unanswered.length === 0 ? <p className="study-card">답변을 기다리는 글이 없습니다.</p> : (
        <ul className="study-card">
          {unanswered.map((p) => (
            <li className="study-post" key={p.id}>
              <p>
                <strong>{nameOf(p.userCode)}</strong> <span className="study-hint">{dayOf(p.createdAt)} · {p.title}</span>
              </p>
              <p className="study-post__body">{p.body}</p>
              <button type="button" className="study-link" onClick={() => onOpen(p.lectureId)}>강의에서 답변하기</button>
            </li>
          ))}
        </ul>
      )}
    </>
  );
}
