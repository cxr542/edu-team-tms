import React, { useRef, useState } from 'react';
import { studyStore } from '../../hooks/useStudyRoom.js';
import { readPdfPageCount, readPdfTextItems } from '../../utils/studyPdf.js';
import { STUDY_LANGS } from '../../utils/studyLangs.js';
import { suggestFromPages } from '../../utils/studyUpload.js';
import FileDrop from './FileDrop.jsx';

export default function LectureForm({ role, lecture, onClose, onSaved }) {
  const [title, setTitle] = useState(lecture?.title || '');
  const [description, setDescription] = useState(lecture?.description || '');
  const [syntheticVoice, setSyntheticVoice] = useState(lecture?.syntheticVoice || false);
  const [files, setFiles] = useState({});
  const [removeVideo, setRemoveVideo] = useState(false);
  const [removePptx, setRemovePptx] = useState(false);
  const [busy, setBusy] = useState(false);
  const [langFiles, setLangFiles] = useState({}); // { en: { slides, video, pptx } }
  const [removeLangs, setRemoveLangs] = useState({});
  const pickLang = (code, key) => (file) => setLangFiles((all) => ({ ...all, [code]: { ...all[code], [key]: file } }));
  const [error, setError] = useState('');

  const [suggested, setSuggested] = useState(false);
  const auto = useRef({ title: '', description: '' }); // 마지막 추천값. 직접 고친 칸은 덮어쓰지 않는다.
  const latest = useRef(null);

  const pick = (key) => (file) => setFiles((f) => ({ ...f, [key]: file }));

  const pickSlides = async (file) => {
    pick('slides')(file);
    latest.current = file;
    setSuggested(false);
    if (!file) return;
    try {
      const next = suggestFromPages(await readPdfTextItems(file), file.name);
      if (latest.current !== file) return;
      const before = auto.current;
      auto.current = next;
      setTitle((v) => (!v || v === before.title ? next.title : v));
      setDescription((v) => (!v || v === before.description ? next.description : v));
      setSuggested(true);
    } catch {
      // 추천은 편의 기능이다. 읽을 수 없는 PDF는 저장할 때 오류로 알린다.
    }
  };

  const submit = async (e) => {
    e.preventDefault();
    setBusy(true);
    setError('');
    try {
      const pages = files.slides ? await readPdfPageCount(files.slides) : undefined;
      const langs = {};
      for (const { code } of STUDY_LANGS) {
        const set = langFiles[code];
        if (removeLangs[code]) langs[code] = null;
        else if (set && Object.values(set).some(Boolean)) {
          langs[code] = { ...set, pages: set.slides ? await readPdfPageCount(set.slides) : undefined };
        }
      }
      await studyStore.saveLecture(role, {
        langs,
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
    <form
      className="study-card study-form"
      onSubmit={submit}
      // 칸 밖에 놓쳐도 브라우저가 파일을 열어 작성 중인 화면을 벗어나지 않게 한다.
      onDragOver={(e) => e.preventDefault()}
      onDrop={(e) => e.preventDefault()}
    >
      <h2>{lecture ? '강의를 수정해 주세요.' : '강의를 올려 주세요.'}</h2>
      <p className="study-hint">올린 파일은 수강생의 강의 화면에 아래 설명대로 보입니다. 파일은 각각 50MB까지입니다.</p>
      <FileDrop
        label={`슬라이드 PDF ${lecture ? '(바꿀 때만)' : '(필수)'}`}
        accept=".pdf,application/pdf"
        onFile={pickSlides}
        required={!lecture}
        hint="「슬라이드」 탭에서 한 장씩 넘겨 봅니다. 10초 이상 머문 쪽이 80% 이상이면 강의가 완료됩니다. PowerPoint에서 PDF로 내보내 올려 주세요. 바꾸면 완료가 해제되고 처음부터 다시 학습합니다."
      />
      <label>
        제목
        <input type="text" value={title} onChange={(e) => setTitle(e.target.value)} required autoFocus />
      </label>
      <label>
        설명
        <textarea rows="2" value={description} onChange={(e) => setDescription(e.target.value)} />
      </label>
      <p className="study-hint" role="status">{suggested ? 'PDF 내용으로 빈 제목·설명을 추천했습니다. 확인하고 고쳐 주세요.' : ''}</p>
      <FileDrop label="영상 MP4 (선택)" accept="video/mp4" onFile={pick('video')} hint="「영상」 탭이 생기고 그 화면에서 재생합니다. 영상의 80% 이상을 재생해도 강의가 완료됩니다." />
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
      <FileDrop label="원본 PPTX (선택)" accept=".pptx" onFile={pick('pptx')} hint="강의 화면에 「원본 받기」 링크가 생겨 내려받을 수 있습니다. 화면에 따로 표시되지는 않습니다." />
      {lecture?.pptxId && (
        <label className="study-check">
          <input type="checkbox" checked={removePptx} onChange={(e) => setRemovePptx(e.target.checked)} />
          지금 원본({lecture.pptxName}) 삭제
        </label>
      )}
      <h3>다른 언어 자료 (선택)</h3>
      <p className="study-hint">수강생이 강의 화면에서 언어를 골라 봅니다. 언어를 추가하려면 그 언어의 PDF가 필요하고, 쪽수는 한국어본과 같아야 합니다.</p>
      {STUDY_LANGS.map(({ code, name }) => {
        const saved = lecture?.langs?.[code];
        return (
          <details className="study-lang" key={code}>
            <summary>{name}{saved ? ' (올려 둔 자료 있음)' : ''}</summary>
            <FileDrop label={`${name} 슬라이드 PDF`} accept=".pdf,application/pdf" onFile={pickLang(code, 'slides')} />
            <FileDrop label={`${name} 영상 MP4`} accept="video/mp4" onFile={pickLang(code, 'video')} />
            <FileDrop label={`${name} 원본 PPTX`} accept=".pptx" onFile={pickLang(code, 'pptx')} />
            {saved && (
              <label className="study-check">
                <input type="checkbox" checked={Boolean(removeLangs[code])}
                  onChange={(e) => setRemoveLangs((all) => ({ ...all, [code]: e.target.checked }))} />
                {name} 자료 모두 삭제
              </label>
            )}
          </details>
        );
      })}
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
