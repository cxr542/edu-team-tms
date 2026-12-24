import React, { useCallback, useEffect, useState } from 'react';
import { createSingleFlight } from '../../utils/studyForms.js';
import { studyStore } from '../../hooks/useStudyRoom.js';
import { STUDY_ADMIN_CODE } from '../../utils/studyRoomAccess.js';
import ConfirmDialog from './ConfirmDialog.jsx';

function PostForm({ label, initial = '', submitLabel, onSubmit, onCancel }) {
  const [body, setBody] = useState(initial);
  const [error, setError] = useState('');
  const [busy, setBusy] = useState(false);
  const [once] = useState(createSingleFlight);
  const submit = async (e) => {
    e.preventDefault();
    await once(async () => {
      setBusy(true);
      try {
        await onSubmit(body);
        setBody('');
        setError('');
      } catch (err) {
        setError(err.message);
      } finally {
        setBusy(false);
      }
    });
  };
  return (
    <form onSubmit={submit} className="study-post-form">
      <label className="study-field">
        {label}
        <textarea rows="3" value={body} onChange={(e) => setBody(e.target.value)} required />
      </label>
      <p className="study-hint">다른 수강생도 볼 수 있습니다.</p>
      {error && <p className="study-error" role="alert">{error}</p>}
      <div className="study-actions">
        <button type="submit" className="study-btn" disabled={busy}>{submitLabel}</button>
        {onCancel && <button type="button" className="study-btn study-btn--ghost" onClick={onCancel}>취소</button>}
      </div>
    </form>
  );
}

export default function PostList({ role, lectureId, names }) {
  const [posts, setPosts] = useState([]);
  const [open, setOpen] = useState(null); // { id, mode: 'reply' | 'edit' }
  const [removing, setRemoving] = useState(null);
  const [error, setError] = useState('');

  const reload = useCallback(
    () => studyStore.listPosts(lectureId).then(setPosts, (err) => setError(err.message)),
    [lectureId]
  );
  useEffect(() => {
    reload();
  }, [reload]);

  const act = async (work) => {
    await work();
    setOpen(null);
    await reload();
  };

  const renderPost = (post) => {
    const mine = post.userCode === role.userCode;
    const editing = open?.id === post.id && open.mode === 'edit';
    return (
      <div className="study-post" key={post.id}>
        <p>
          <strong>{post.userCode === STUDY_ADMIN_CODE ? '관리자' : names[post.userCode] || post.userCode}</strong>{' '}
          <span className="study-hint">{new Date(post.createdAt).toLocaleString('ko-KR', { dateStyle: 'short', timeStyle: 'short' })}</span>
        </p>
        {editing ? (
          <PostForm label="글 수정" initial={post.body} submitLabel="저장" onCancel={() => setOpen(null)}
            onSubmit={(body) => act(() => studyStore.editPost(role, post.id, body))} />
        ) : (
          <p className="study-post__body">{post.body}</p>
        )}
        <div className="study-actions">
          {!post.parentId && <button type="button" className="study-link" onClick={() => setOpen({ id: post.id, mode: 'reply' })}>답글</button>}
          {mine && <button type="button" className="study-link" onClick={() => setOpen({ id: post.id, mode: 'edit' })}>수정</button>}
          {(mine || role.isAdmin) && <button type="button" className="study-link" onClick={() => setRemoving(post.id)}>삭제</button>}
        </div>
        {!post.parentId && (
          <div className="study-replies">
            {posts.filter((r) => r.parentId === post.id).map(renderPost)}
            {open?.id === post.id && open.mode === 'reply' && (
              <PostForm label="답글" submitLabel="남기기" onCancel={() => setOpen(null)}
                onSubmit={(body) => act(() => studyStore.addPost(role, lectureId, body, post.id))} />
            )}
          </div>
        )}
      </div>
    );
  };

  return (
    <aside className="study-card">
      <h2>질문·메모</h2>
      {error && <p className="study-error" role="alert">{error}</p>}
      {posts.filter((p) => !p.parentId).map(renderPost)}
      <PostForm label="새 글" submitLabel="남기기" onSubmit={(body) => act(() => studyStore.addPost(role, lectureId, body))} />
      {removing && (
        <ConfirmDialog title="글을 삭제할까요?" message="답글도 함께 삭제됩니다." confirmLabel="삭제"
          onCancel={() => setRemoving(null)}
          onConfirm={async () => {
            try {
              await act(() => studyStore.deletePost(role, removing));
            } catch (err) {
              setError(err.message);
            }
            setRemoving(null);
          }} />
      )}
    </aside>
  );
}
