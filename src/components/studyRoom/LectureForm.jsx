import React, { useState } from 'react';
import { studyStore } from '../../hooks/useStudyRoom.js';
import { readPdfPageCount } from '../../utils/studyPdf.js';

export default function LectureForm({ role, lecture, onClose, onSaved }) {
  const [title, setTitle] = useState(lecture?.title || '');
  const [description, setDescription] = useState(lecture?.description || '');
  const [syntheticVoice, setSyntheticVoice] = useState(lecture?.syntheticVoice || false);
  const [files, setFiles] = useState({});
  const [removeVideo, setRemoveVideo] = useState(false);
  const [removePptx, setRemovePptx] = useState(false);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');

  const pick = (key) => (e) => setFiles((f) => ({ ...f, [key]: e.target.files[0] }));

  const submit = async (e) => {
    e.preventDefault();
    setBusy(true);
    setError('');
    try {
      const pages = files.slides ? await readPdfPageCount(files.slides) : undefined;
      await studyStore.saveLecture(role, {
        id: lecture?.id,
        title,
        description,
        syntheticVoice,
        pages,
        slides: files.slides,
        video: files.video || (removeVideo ? null : undefined),
        pptx: files.pptx || (removePptx ? null : undefined),
      });
      await onSaved();
    } catch (err) {
      setError(err.message);
      setBusy(false);
    }
  };

  return (
    <form className="study-card study-form" onSubmit={submit}>
      <h2>{lecture ? '강의를 수정해 주세요.' : '강의를 올려 주세요.'}</h2>
      <label>
        제목
        <input type="text" value={title} onChange={(e) => setTitle(e.target.value)} required autoFocus />
      </label>
      <label>
        설명
        <textarea rows="2" value={description} onChange={(e) => setDescription(e.target.value)} />
      </label>
      <label>
        슬라이드 PDF {lecture ? '(바꿀 때만)' : '(필수)'}
        <input type="file" accept=".pdf,application/pdf" onChange={pick('slides')} required={!lecture} />
        <span className="study-hint">PowerPoint에서 PDF로 내보낸 파일을 올려 주세요. 바꾸면 완료 표시가 해제됩니다.</span>
      </label>
      <label>
        영상 MP4 (선택)
        <input type="file" accept="video/mp4" onChange={pick('video')} />
      </label>
      {lecture?.videoId && (
        <label className="study-check">
          <input type="checkbox" checked={removeVideo} onChange={(e) => setRemoveVideo(e.target.checked)} />
          지금 영상 삭제
        </label>
      )}
      <label className="study-check">
        <input type="checkbox" checked={syntheticVoice} onChange={(e) => setSyntheticVoice(e.target.checked)} />
        영상에 AI 합성 음성을 사용했습니다.
      </label>
      <label>
        원본 PPTX (선택)
        <input type="file" accept=".pptx" onChange={pick('pptx')} />
      </label>
      {lecture?.pptxId && (
        <label className="study-check">
          <input type="checkbox" checked={removePptx} onChange={(e) => setRemovePptx(e.target.checked)} />
          지금 원본({lecture.pptxName}) 삭제
        </label>
      )}
      {error && <p className="study-error" role="alert">{error}</p>}
      <div className="study-actions">
        <button type="submit" className="study-btn" disabled={busy}>
          {busy ? '저장 중입니다.' : '저장'}
        </button>
        <button type="button" className="study-btn study-btn--ghost" onClick={onClose} disabled={busy}>
          취소
        </button>
      </div>
    </form>
  );
}
