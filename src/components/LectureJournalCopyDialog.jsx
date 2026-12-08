import React, { useState } from 'react';
import { ExternalLink, X } from 'lucide-react';
import { useDialogA11y } from '../hooks/useDialogA11y';
import { TEAM_KPI_MEMBERS } from '../constants/kpiMembers';
import { copyLectureJournal, previewJournalTitle } from '../utils/confluenceLectureApi';

function todayYmd() {
  const d = new Date();
  return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`;
}

/**
 * 이전 일지(source)를 복사해 새 일지 페이지를 만드는 대화상자.
 * @param {{ source: { id: string, title: string }, defaultAuthor?: string, onClose: () => void, onCreated?: () => void }} props
 */
export default function LectureJournalCopyDialog({ source, defaultAuthor = '', onClose, onCreated }) {
  const dialogRef = useDialogA11y({ open: true, onClose });
  const [date, setDate] = useState(todayYmd);
  const [author, setAuthor] = useState(defaultAuthor || TEAM_KPI_MEMBERS[0].displayName);
  const [target, setTarget] = useState('');
  const [subject, setSubject] = useState('');
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  const [created, setCreated] = useState(null);

  const ready = date && author.trim() && target.trim() && subject.trim();

  async function handleSubmit(e) {
    e.preventDefault();
    if (!ready || busy) return;
    setBusy(true);
    setError('');
    const res = await copyLectureJournal({ sourceId: source.id, date, author, target, subject });
    setBusy(false);
    if (!res.ok) {
      setError(res.message);
      return;
    }
    setCreated(res);
    onCreated?.();
  }

  return (
    <div className="modal-overlay active" onClick={onClose} role="presentation">
      <div
        className="modal-content"
        style={{ maxWidth: 480, maxHeight: '88vh', overflowY: 'auto' }}
        onClick={(e) => e.stopPropagation()}
        role="dialog"
        aria-modal="true"
        aria-labelledby="lj-copy-title"
        ref={dialogRef}
      >
        <div className="modal-header-row">
          <h3 id="lj-copy-title">이전 일지를 복사해 새 일지 만들기</h3>
          <button type="button" className="modal-close-btn" onClick={onClose} aria-label="닫기">
            <X size={20} />
          </button>
        </div>

        {created ? (
          <div className="modal-body-stack">
            <p role="status">새 일지를 만들었습니다.</p>
            <p style={{ fontWeight: 600, wordBreak: 'break-all' }}>{created.title}</p>
            <p style={{ fontSize: '0.85rem', color: 'var(--text-secondary)', lineHeight: 1.5 }}>
              Confluence에서 열어 교육일자·인원·피드백·만족도 등 이번 강의 내용으로 고쳐 주세요.
              첨부파일(이미지 등)은 복사되지 않습니다.
            </p>
            <a className="btn btn-primary" href={created.webUi} target="_blank" rel="noopener noreferrer">
              Confluence에서 열기 <ExternalLink size={14} aria-hidden />
            </a>
          </div>
        ) : (
          <form onSubmit={handleSubmit}>
            <div className="modal-body-stack">
              <p style={{ fontSize: '0.85rem', color: 'var(--text-secondary)', lineHeight: 1.5 }}>
                「{source.title}」의 본문을 복사해 해당 월 폴더에 새 페이지로 만듭니다. 원본은 그대로 둡니다.
              </p>
              <div className="form-group">
                <label htmlFor="lj-copy-date">교육일자</label>
                <input id="lj-copy-date" className="form-input" type="date" value={date} onChange={(e) => setDate(e.target.value)} required />
              </div>
              <div className="form-group">
                <label htmlFor="lj-copy-author">작성자</label>
                <select id="lj-copy-author" className="form-input" value={author} onChange={(e) => setAuthor(e.target.value)}>
                  {TEAM_KPI_MEMBERS.map((m) => (
                    <option key={m.code} value={m.displayName}>
                      {m.displayName}
                    </option>
                  ))}
                </select>
              </div>
              <div className="form-group">
                <label htmlFor="lj-copy-target">교육 대상</label>
                <input id="lj-copy-target" className="form-input" value={target} maxLength={30} placeholder="예: 고객사" onChange={(e) => setTarget(e.target.value)} required />
              </div>
              <div className="form-group">
                <label htmlFor="lj-copy-subject">교육 제목</label>
                <input id="lj-copy-subject" className="form-input" value={subject} maxLength={100} placeholder="예: VIOLA 3.0.6 소개 및 기능 교육" onChange={(e) => setSubject(e.target.value)} required />
              </div>
              <p style={{ fontSize: '0.8rem', color: 'var(--text-secondary)', wordBreak: 'break-all' }}>
                새 제목: <strong>{previewJournalTitle({ date, author, target, subject })}</strong>
              </p>
              {error && (
                <p role="alert" style={{ color: 'var(--danger, #b91c1c)', fontSize: '0.85rem' }}>
                  {error}
                </p>
              )}
              <div style={{ display: 'flex', gap: '0.5rem', justifyContent: 'flex-end' }}>
                <button type="button" className="btn btn-secondary" onClick={onClose}>
                  취소
                </button>
                <button type="submit" className="btn btn-primary" disabled={!ready || busy}>
                  {busy ? '만드는 중…' : '새 일지 만들기'}
                </button>
              </div>
            </div>
          </form>
        )}
      </div>
    </div>
  );
}
