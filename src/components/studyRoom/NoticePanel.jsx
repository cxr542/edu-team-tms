import React, { useEffect, useState } from 'react';
import { studyStore } from '../../hooks/useStudyRoom.js';
import ConfirmDialog from './ConfirmDialog.jsx';
import { noticeDay, noticeTarget } from '../../utils/studyNoticeText.js';

/** 올린 공지와 읽은 수. */
export function NoticeRows({ notices, busy, onDelete }) {
  if (notices.length === 0) return <p className="study-card">아직 올린 공지가 없습니다.</p>;
  return (
    <ul className="study-card study-notices">
      {notices.map((n) => (
        <li className="study-post" key={n.id}>
          <p><strong>{noticeTarget(n)} {n.title}</strong> <span className="study-hint">· {noticeDay(n.createdAt)} · 읽음 {n.readCount}/{n.targetCount}</span></p>
          <p className="study-post__body">{n.body}</p>
          <button type="button" className="study-btn study-btn--ghost" disabled={busy} onClick={() => onDelete(n)}>삭제</button>
        </li>
      ))}
    </ul>
  );
}

export default function NoticePanel({ courses }) {
  const [notices, setNotices] = useState(null);
  const [courseId, setCourseId] = useState('');
  const [title, setTitle] = useState('');
  const [body, setBody] = useState('');
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  const [removing, setRemoving] = useState(null);

  const load = async () => setNotices(await studyStore.loadNotices());
  useEffect(() => {
    load().catch((err) => setError(err.message));
  }, []);

  const run = async (work) => {
    setBusy(true);
    setError('');
    try {
      await work();
      await load();
    } catch (err) {
      setError(err.message);
    } finally {
      setBusy(false);
    }
  };
  const submit = (e) => {
    e.preventDefault();
    run(async () => {
      await studyStore.postNotice({ title, body, courseId });
      setTitle('');
      setBody('');
    });
  };

  return (
    <>
      <form className="study-card study-form" onSubmit={submit}>
        <label>대상
          <select value={courseId} onChange={(e) => setCourseId(e.target.value)}>
            <option value="">전체</option>
            {courses.map((c) => <option key={c.id} value={c.id}>{c.name}</option>)}
          </select>
        </label>
        <label>제목<input type="text" value={title} maxLength={80} required onChange={(e) => setTitle(e.target.value)} /></label>
        <label>내용<textarea value={body} maxLength={2000} rows={5} required onChange={(e) => setBody(e.target.value)} /></label>
        <div className="study-actions">
          <button type="submit" className="study-btn" disabled={busy}>올리기</button>
        </div>
      </form>
      {error && <p className="study-error" role="alert">{error}</p>}
      <h2>올린 공지</h2>
      {notices === null ? <p>불러오는 중입니다.</p> : <NoticeRows notices={notices} busy={busy} onDelete={setRemoving} />}
      {removing && (
        <ConfirmDialog title="공지를 삭제할까요?" message={`「${removing.title}」 공지와 읽음 기록이 함께 삭제됩니다.`} confirmLabel="삭제"
          onCancel={() => setRemoving(null)}
          onConfirm={() => {
            const { id } = removing;
            setRemoving(null);
            run(() => studyStore.deleteNotice(id));
          }} />
      )}
    </>
  );
}
