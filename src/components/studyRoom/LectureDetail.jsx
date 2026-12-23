import React, { useCallback, useEffect, useState } from 'react';
import { studyStore } from '../../hooks/useStudyRoom.js';
import { STUDY_LANGS } from '../../utils/studyLangs.js';
import ConfirmDialog from './ConfirmDialog.jsx';
import PostList from './PostList.jsx';
import SlideViewer from './SlideViewer.jsx';

/** 저장된 파일을 읽어 { blob, url } 로 돌려준다. url 은 화면을 벗어나면 해제한다. */
function useStoredFile(fileId, onError) {
  const [file, setFile] = useState(null);
  useEffect(() => {
    let stale = false;
    let url = '';
    setFile(null);
    if (fileId) {
      studyStore.getFile(fileId).then((row) => {
        if (stale) return;
        if (!row) {
          onError('파일을 찾을 수 없습니다. 관리자에게 다시 올려 달라고 해 주세요.');
          return;
        }
        url = URL.createObjectURL(row.blob);
        setFile({ blob: row.blob, url });
      }, (err) => {
        if (!stale) onError(err.message);
      });
    }
    return () => {
      stale = true;
      if (url) URL.revokeObjectURL(url);
    };
  }, [fileId, onError]);
  return file;
}

export default function LectureDetail({ role, lecture, progress, names, onBack, onEdit, onChanged }) {
  const [tab, setTab] = useState('slides');
  const [page, setPage] = useState(() => Math.min(progress?.seen.at(-1) || 1, lecture.pages));
  const [confirming, setConfirming] = useState(false);
  const [error, setError] = useState('');
  const [lang, setLang] = useState('ko');
  const langs = STUDY_LANGS.filter(({ code }) => lecture.langs?.[code]);
  const set = lecture.langs?.[lang] || lecture;
  const slides = useStoredFile(set.slidesId, setError);
  const video = useStoredFile(set.videoId, setError);
  const pptx = useStoredFile(set.pptxId, setError);

  const save = useCallback(
    async (work) => {
      try {
        await work();
        setError('');
        await onChanged();
      } catch (err) {
        setError(err.message);
        // 보는 중에 과정에서 빠졌을 수 있다. 다시 읽어 볼 수 없는 강의면 과정 목록으로 돌아간다.
        if (!role.isAdmin) await onChanged();
      }
    },
    [onChanged, role.isAdmin]
  );

  useEffect(() => {
    if (!role.isAdmin && tab === 'slides' && slides) save(() => studyStore.markSeen(role, lecture.id, page));
  }, [tab, slides, page, role, lecture.id, save]);

  const move = useCallback((delta) => setPage((p) => Math.min(lecture.pages, Math.max(1, p + delta))), [lecture.pages]);

  return (
    <>
      <div className="study-bar">
        <div>
          <button type="button" className="study-link" onClick={onBack}>{role.isAdmin ? '강의 목록' : '과정 목록'}</button>
          <h2>{lecture.title}</h2>
          <p className="study-hint">{lecture.description}</p>
        </div>
        <div className="study-actions">
          {role.isAdmin ? (
            <>
              <button type="button" className="study-btn study-btn--ghost" onClick={onEdit}>수정</button>
              <button type="button" className="study-btn study-btn--ghost" onClick={() => setConfirming(true)}>삭제</button>
            </>
          ) : (
            <button type="button" className="study-btn" onClick={() => save(() => studyStore.setDone(role, lecture.id, !progress?.done))}>
              {progress?.done ? '완료 해제' : '완료로 표시'}
            </button>
          )}
        </div>
      </div>
      {error && <p className="study-error" role="alert">{error}</p>}
      <div className="study-cols">
        <div>
          {langs.length > 0 && (
            <div className="study-tabs" role="group" aria-label="자료 언어">
              {[{ code: 'ko', native: '한국어' }, ...langs].map(({ code, native }) => (
                <button type="button" key={code} lang={code} aria-pressed={lang === code} onClick={() => { setError(''); setLang(code); }}>{native}</button>
              ))}
            </div>
          )}
          <div className="study-tabs" role="group" aria-label="자료 종류">
            <button type="button" aria-pressed={tab === 'slides'} onClick={() => setTab('slides')}>슬라이드</button>
            {set.videoId && <button type="button" aria-pressed={tab === 'video'} onClick={() => setTab('video')}>영상</button>}
          </div>
          {tab === 'video' && set.videoId ? (
            <>
              {video && <video className="study-video" src={video.url} controls />}
              {lecture.syntheticVoice && <p className="study-hint">AI 합성 음성입니다.</p>}
            </>
          ) : (
            slides && <SlideViewer file={slides.blob} page={page} pages={lecture.pages} onPage={move} />
          )}
          {pptx && (
            <p>
              <a href={pptx.url} download={set.pptxName}>원본 받기</a>
            </p>
          )}
        </div>
        <PostList role={role} lectureId={lecture.id} names={names} />
      </div>
      {confirming && (
        <ConfirmDialog title="강의를 삭제할까요?" message="파일, 진도, 질문·메모가 함께 삭제됩니다." confirmLabel="삭제"
          onCancel={() => setConfirming(false)}
          onConfirm={async () => {
            setConfirming(false);
            try {
              await studyStore.deleteLecture(role, lecture.id);
              await onChanged();
              onBack();
            } catch (err) {
              setError(err.message);
            }
          }} />
      )}
    </>
  );
}
