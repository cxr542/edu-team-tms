import React, { useEffect, useState } from 'react';
import { studyStore } from '../../hooks/useStudyRoom.js';
import { courseRows, learnerCourses, summarize } from '../../utils/studyDashboard.js';
import { koreaDay } from '../../utils/studyCourses.js';
import { statusOf } from '../../utils/studyStore.js';

const percentText = (value) => (value === null ? '-' : `${value}%`);
const dueText = (day) => (day ? `${Number(day.slice(5, 7))}월 ${Number(day.slice(8, 10))}일` : '없음');
const doneText = (mine) => (mine.length ? `${mine.filter((c) => c.complete).length} / ${mine.length}` : '-');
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

function Stats({ items }) {
  return (
    <dl className="study-stats">
      {items.map(([label, value]) => (
        <div className="study-card" key={label}>
          <dt className="study-hint">{label}</dt>
          <dd>{value}</dd>
        </div>
      ))}
    </dl>
  );
}

function Posts({ items, empty, action, onOpen, children }) {
  if (items.length === 0) return <p className="study-card">{empty}</p>;
  return (
    <ul className="study-card">
      {items.map((p) => (
        <li className="study-post" key={p.id}>
          {children(p)}
          <button type="button" className="study-link" onClick={() => onOpen(p.lectureId)}>{action}</button>
        </li>
      ))}
    </ul>
  );
}

/** 수강생 본인의 현황. */
export function MyDashboard({ data, raw, code, onOpen }) {
  const { totals, learners: [me], unanswered, replies, next } = data;
  const mine = learnerCourses(raw, code, koreaDay(Date.now()));
  return (
    <>
      <Stats items={[['완료한 과정', doneText(mine)], ['완료한 강의', `${me.done} / ${totals.lectures}`], ['내 진도', percentText(me.percent)], ['최근 학습', dayOf(me.lastAt)], ['답변 기다리는 글', `${unanswered.length}건`]]} />
      {next && (
        <div className="study-actions">
          <button type="button" className="study-btn" onClick={() => onOpen(next.id)}>이어서 학습: {next.title}</button>
        </div>
      )}

      <h2>내 과정</h2>
      {mine.length === 0 ? <p className="study-card">아직 수강 중인 과정이 없습니다.</p> : (
        <Table head={['과정', '진도', '상태', '기한']}
          rows={mine.map((c) => [c.id, c.name, `${c.percent}%`, c.complete ? '완료' : c.overdue ? '기한 지남' : '진행 중', dueText(c.dueDate)])} />
      )}

      <h2>내 강의</h2>
      {raw.lectures.length === 0 ? <p className="study-card">아직 강의가 없습니다.</p> : (
        <Table head={['강의', '분량', '상태']}
          rows={raw.lectures.map((l) => [
            l.id,
            <button type="button" className="study-link" onClick={() => onOpen(l.id)}>{l.title}</button>,
            `${l.pages}쪽${l.videoId ? ' · 영상' : ''}`,
            statusOf(raw.progress[`${l.id}:${code}`], l.pages),
          ])} />
      )}

      <h2>받은 답변</h2>
      <Posts items={replies} empty="아직 받은 답변이 없습니다." action="강의에서 보기" onOpen={onOpen}>
        {(p) => (
          <>
            <p className="study-hint">{dayOf(p.createdAt)} · {p.title} · 내 글: {p.question}</p>
            <p className="study-post__body">{p.body}</p>
          </>
        )}
      </Posts>
    </>
  );
}

export default function Dashboard({ role, onOpen }) {
  const [data, setData] = useState(null);
  const [error, setError] = useState('');

  useEffect(() => {
    studyStore.loadDashboard().then((d) => setData({ ...summarize(d), raw: d }), (err) => setError(err.message));
  }, []);

  if (error) return <p className="study-error" role="alert">{error}</p>;
  if (!data) return <p>불러오는 중입니다.</p>;
  if (!role.isAdmin) return <MyDashboard data={data} raw={data.raw} code={role.userCode} onOpen={onOpen} />;
  return <AdminDashboard data={data} onOpen={onOpen} />;
}

/** 관리자 현황. */
export function AdminDashboard({ data, onOpen }) {
  const { totals, learners, lectures, unanswered } = data;
  const nameOf = (code) => data.raw.names[code] || code;
  const study = courseRows({ ...data.raw, courses: data.raw.courses || [], enrollments: data.raw.enrollments || [] });
  const today = koreaDay(Date.now());

  return (
    <>
      <Stats items={[['수강생', `${totals.learners}명`], ['강의', `${totals.lectures}개`], ['평균 진도', percentText(totals.percent)], ['승인 대기', `${study.pending}건`], ['답변 안 한 글', `${totals.unanswered}건`]]} />

      <h2>과정별</h2>
      {study.courses.length === 0 ? <p className="study-card">아직 과정이 없습니다.</p> : (
        <Table head={['과정', '수강 인원', '완료 인원']}
          rows={study.courses.map((c) => [c.id, c.name, `${c.members}명`, `${c.completed}명`])} />
      )}

      <h2>수강생별</h2>
      <Table head={['수강생', '완료한 과정', '완료한 강의', '평균 진도', '최근 학습', '질문·메모']}
        rows={learners.map((r) => [r.code, nameOf(r.code), doneText(learnerCourses(data.raw, r.code, today)), r.lectures ? `${r.done} / ${r.lectures}` : '-', percentText(r.percent), dayOf(r.lastAt), r.posts])} />

      <h2>강의별</h2>
      {lectures.length === 0 ? <p className="study-card">아직 강의가 없습니다.</p> : (
        <Table head={['강의', '완료 인원', '평균 진도', '질문·메모']}
          rows={lectures.map((l) => [
            l.id,
            <button type="button" className="study-link" onClick={() => onOpen(l.id)}>{l.title}</button>,
            l.learners ? `${l.done} / ${l.learners}` : '-',
            percentText(l.percent),
            l.posts,
          ])} />
      )}

      <h2>답변 안 한 글</h2>
      <Posts items={unanswered} empty="답변을 기다리는 글이 없습니다." action="강의에서 답변하기" onOpen={onOpen}>
        {(p) => (
          <>
            <p>
              <strong>{nameOf(p.userCode)}</strong> <span className="study-hint">{dayOf(p.createdAt)} · {p.title}</span>
            </p>
            <p className="study-post__body">{p.body}</p>
          </>
        )}
      </Posts>
    </>
  );
}
