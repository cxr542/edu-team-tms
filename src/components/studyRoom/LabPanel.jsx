import React, { useState } from 'react';
import { studyStore } from '../../hooks/useStudyRoom.js';
import ConfirmDialog from './ConfirmDialog.jsx';

function LabForm({ role, onClose, onSaved }) {
  const [title, setTitle] = useState('');
  const [description, setDescription] = useState('');
  const [file, setFile] = useState(null);
  const [url, setUrl] = useState('');
  const [error, setError] = useState('');

  const submit = async (e) => {
    e.preventDefault();
    try {
      await studyStore.addLab(role, { title, description, url, html: file ? await file.text() : null });
      await onSaved();
      onClose();
    } catch (err) {
      setError(err.message);
    }
  };

  return (
    <form className="study-card study-form" onSubmit={submit}>
      <h2>실험을 올려 주세요.</h2>
      <label>
        제목
        <input type="text" value={title} onChange={(e) => setTitle(e.target.value)} required autoFocus />
      </label>
      <label>
        설명
        <textarea rows="2" value={description} onChange={(e) => setDescription(e.target.value)} />
      </label>
      <label>
        HTML 파일
        <input type="file" accept=".html,text/html" onChange={(e) => setFile(e.target.files[0] || null)} />
      </label>
      <label>
        또는 링크
        <input type="url" value={url} onChange={(e) => setUrl(e.target.value)} placeholder="https://" />
      </label>
      {error && <p className="study-error" role="alert">{error}</p>}
      <div className="study-actions">
        <button type="submit" className="study-btn">저장</button>
        <button type="button" className="study-btn study-btn--ghost" onClick={onClose}>취소</button>
      </div>
    </form>
  );
}

export default function LabPanel({ role, items, onChanged }) {
  const [adding, setAdding] = useState(false);
  const [openId, setOpenId] = useState(null);
  const [removing, setRemoving] = useState(null);
  const [error, setError] = useState('');
  const open = items.find((i) => i.id === openId);

  if (adding && role.isAdmin) return <LabForm role={role} onClose={() => setAdding(false)} onSaved={onChanged} />;

  return (
    <>
      <div className="study-bar">
        <h2>실험 {items.length}개</h2>
        {role.isAdmin && <button type="button" className="study-btn" onClick={() => setAdding(true)}>실험 올리기</button>}
      </div>
      {error && <p className="study-error" role="alert">{error}</p>}
      {items.length === 0 && <p className="study-card">아직 실험이 없습니다.</p>}
      <div className="study-grid">
        {items.map((item) => (
          <div className="study-card" key={item.id}>
            <h3>{item.title}</h3>
            <p className="study-hint">{item.description}</p>
            <div className="study-actions">
              {item.url ? (
                <a href={item.url} target="_blank" rel="noopener noreferrer">새 탭에서 열기</a>
              ) : (
                <button type="button" className="study-btn study-btn--ghost" aria-expanded={openId === item.id}
                  onClick={() => setOpenId(openId === item.id ? null : item.id)}>
                  {openId === item.id ? '닫기' : '열기'}
                </button>
              )}
              {role.isAdmin && <button type="button" className="study-link" onClick={() => setRemoving(item)}>삭제</button>}
            </div>
          </div>
        ))}
      </div>
      {/* 올린 HTML 은 TMS 데이터에 접근하지 못하도록 allow-same-origin 없이 연다. */}
      {open?.html && <iframe className="study-frame" title={open.title} sandbox="allow-scripts" srcDoc={open.html} />}
      {removing && (
        <ConfirmDialog title="실험을 삭제할까요?" message={removing.title} confirmLabel="삭제"
          onCancel={() => setRemoving(null)}
          onConfirm={async () => {
            try {
              await studyStore.deleteLab(role, removing.id);
              await onChanged();
            } catch (err) {
              setError(err.message);
            }
            setRemoving(null);
          }} />
      )}
    </>
  );
}
