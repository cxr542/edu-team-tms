import React, { useCallback, useEffect, useRef, useState } from 'react';
import { CheckCircle2 } from 'lucide-react';
import { studyStore } from '../../hooks/useStudyRoom.js';
import { COMPLETE_RATIO, meetsRule, neededPages, READ_SECONDS, watchedRatio } from '../../utils/studyCompletion.js';
import { STUDY_LANGS } from '../../utils/studyLangs.js';
import { createDwellTimer, createSaver, createWatchTracker, missesQuiz, showsVideo } from '../../utils/studyTracking.js';
import ConfirmDialog from './ConfirmDialog.jsx';
import PostList from './PostList.jsx';
import QuizEditor from './QuizEditor.jsx';
import QuizPanel from './QuizPanel.jsx';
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

const VIDEO_SEND_MS = 15000;
const RETRY_MS = 10000;
const REPLACED = '강의 자료가 바뀌어 새로 불러왔습니다.';

/**
 * 수강생의 읽은 쪽과 재생 구간을 재서 보낸다. 기록은 자료(파일 ID)별로 쌓아, 도중에 자료가 바뀌면 섞이지 않는다.
 * 보낼 때마다 지금까지의 전부를 보내므로 실패한 전송은 다음 전송에서 회복된다.
 */
function useStudyTracking({ role, lecture, progress, onChanged }) {
  const [mine, setMine] = useState(progress);
  const [notice, setNotice] = useState('');
  const [saveError, setSaveError] = useState('');
  const saver = useRef(null);
  if (!saver.current) saver.current = createSaver();
  const wasDone = useRef(Boolean(progress?.done));
  const dwells = useRef(new Map()); // slidesId → timer
  const videos = useRef(new Map()); // videoId → { lang, slidesId, duration, tracker, sentAt }
  const changed = useRef(onChanged);
  changed.current = onChanged;
  const lectureRef = useRef(lecture);
  lectureRef.current = lecture;

  useEffect(() => {
    setMine(progress);
    wasDone.current = Boolean(progress?.done);
  }, [progress]);

  const apply = useCallback(async (row) => {
    if (!row) return;
    if (row.stale) {
      setNotice(REPLACED);
      await changed.current();
      return;
    }
    setMine(row);
    const first = row.done && !wasDone.current;
    wasDone.current = Boolean(row.done);
    if (first) {
      setNotice('강의를 완료했습니다.');
      await changed.current();
    } else if (missesQuiz(row, lectureRef.current)) {
      await changed.current();
    }
  }, []);

  // 실패하면 기억해 두고 다시 보낸다. 다른 요청이 성공해도 못 보낸 기록이 남아 있으면 오류를 지우지 않는다.
  const send = useCallback(async (key, work) => {
    try {
      const row = await saver.current.save(key, work);
      if (!saver.current.pending()) setSaveError('');
      await apply(row);
    } catch (err) {
      setSaveError(err.message);
    }
  }, [apply]);

  useEffect(() => {
    if (role.isAdmin) return undefined;
    const timer = setInterval(async () => {
      if (!saver.current.pending()) return;
      const rows = await saver.current.retry();
      if (!saver.current.pending()) setSaveError('');
      for (const row of rows) await apply(row);
    }, RETRY_MS);
    return () => clearInterval(timer);
  }, [role.isAdmin, apply]);

  const sendRead = useCallback((slidesId) => {
    if (!dwells.current.get(slidesId)?.pages().length) return null;
    return send(`read:${slidesId}`, async () => {
      const row = await studyStore.markRead(role, lecture.id, slidesId, dwells.current.get(slidesId)?.pages() || []);
      if (row?.stale) dwells.current.delete(slidesId);
      return row;
    });
  }, [send, role, lecture.id]);

  const sendWatched = useCallback((videoId) => {
    const video = videos.current.get(videoId);
    if (!video?.tracker.ranges().length) return null;
    video.sentAt = Date.now();
    return send(`watch:${videoId}`, async () => {
      const row = await studyStore.markWatched(role, lecture.id, video.lang, videoId, video.duration, video.tracker.ranges(), video.slidesId);
      if (row?.stale) videos.current.delete(videoId);
      return row;
    });
  }, [send, role, lecture.id]);

  const tickPage = useCallback((page) => {
    const id = lecture.slidesId;
    if (!dwells.current.has(id)) dwells.current.set(id, createDwellTimer());
    if (dwells.current.get(id).tick(page)) sendRead(id);
  }, [lecture.slidesId, sendRead]);

  const videoEvents = (videoId, lang) => ({
    onTimeUpdate: (e) => {
      const { currentTime, duration, playbackRate, seeking } = e.currentTarget;
      if (!Number.isFinite(duration) || duration <= 0) return;
      if (!videos.current.has(videoId)) {
        videos.current.set(videoId, { lang, slidesId: lecture.slidesId, duration, tracker: createWatchTracker(), sentAt: Date.now() });
      }
      const video = videos.current.get(videoId);
      if (seeking) video.tracker.jump();
      else video.tracker.time(currentTime, playbackRate);
      if (Date.now() - video.sentAt >= VIDEO_SEND_MS) sendWatched(videoId);
    },
    onSeeking: () => videos.current.get(videoId)?.tracker.jump(),
    onPause: () => sendWatched(videoId),
    onEnded: () => sendWatched(videoId),
  });

  // 화면을 나갈 때 남은 기록을 보내고 목록의 진도를 새로 읽는다.
  const leave = useRef(null);
  leave.current = async () => {
    if (role.isAdmin) return;
    await Promise.all([...[...dwells.current.keys()].map(sendRead), ...[...videos.current.keys()].map(sendWatched)]);
    await changed.current();
  };
  useEffect(() => () => { leave.current(); }, []);

  return { mine, notice, saveError, apply, tickPage, videoEvents, sendWatched };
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

  const { mine, notice, saveError, apply, tickPage, videoEvents, sendWatched } = useStudyTracking({ role, lecture, progress, onChanged });
  const showVideo = showsVideo(tab, set.videoId);
  const showQuiz = tab === 'quiz' && (role.isAdmin || Boolean(lecture.hasQuiz));
  // 퀴즈를 푸는 동안은 슬라이드를 본 것으로 치지 않는다.
  const reading = !role.isAdmin && !showVideo && !showQuiz && Boolean(slides);
  const unlocked = Boolean(mine?.done) || meetsRule(mine || {}, lecture.pages);
  const quizLeft = !role.isAdmin && Boolean(lecture.hasQuiz) && !mine?.done;

  useEffect(() => {
    // 본 쪽 위치는 「이어서 학습」에만 쓰여, 실패해도 다시 보내지 않는다.
    if (reading) studyStore.markSeen(role, lecture.id, page).then(apply).catch((err) => setError(err.message));
  }, [reading, slides, page, role, lecture.id, apply]);

  // 자료가 바뀌어 쪽수가 줄면 보던 쪽을 맞춘다.
  useEffect(() => {
    setPage((p) => Math.min(p, lecture.pages));
  }, [lecture.pages]);

  // 탭이 보이는 동안만 머문 시간을 센다.
  useEffect(() => {
    if (!reading) return undefined;
    const timer = setInterval(() => {
      if (document.visibilityState === 'visible') tickPage(page);
    }, 1000);
    return () => clearInterval(timer);
  }, [reading, page, tickPage]);

  const readPages = mine?.read || [];
  const videoId = set.videoId;

  const move = useCallback((delta) => setPage((p) => Math.min(lecture.pages, Math.max(1, p + delta))), [lecture.pages]);

  return (
    <>
      <div className="study-bar">
        <div>
          <button type="button" className="study-link" onClick={onBack}>{role.isAdmin ? '강의 목록' : '과정 목록'}</button>
          <div className="study-title">
            <h2>{lecture.title}</h2>
            {!role.isAdmin && (
              <span className={`study-status${mine?.done ? ' study-status--done' : ''}`}>
                {mine?.done && <CheckCircle2 aria-hidden="true" size={18} />}
                {mine?.done ? '완료' : '학습 중'}
              </span>
            )}
          </div>
          <p className="study-hint">{lecture.description}</p>
        </div>
        {role.isAdmin && (
          <div className="study-actions">
              <button type="button" className="study-btn study-btn--ghost" onClick={onEdit}>수정</button>
              <button type="button" className="study-btn study-btn--ghost" onClick={() => setConfirming(true)}>삭제</button>
          </div>
        )}
      </div>
      <p role="status">{notice}</p>
      {(error || saveError) && <p className="study-error" role="alert">{error || saveError}</p>}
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
            <button type="button" aria-pressed={!showVideo && !showQuiz} onClick={() => { if (videoId) sendWatched(videoId); setTab('slides'); }}>슬라이드</button>
            {set.videoId && <button type="button" aria-pressed={showVideo} onClick={() => setTab('video')}>영상</button>}
            {(role.isAdmin || lecture.hasQuiz) && (
              <button type="button" aria-pressed={showQuiz} onClick={() => { if (videoId) sendWatched(videoId); setTab('quiz'); }}>퀴즈</button>
            )}
          </div>
          {showQuiz ? (
            role.isAdmin ? <QuizEditor role={role} lecture={lecture} onChanged={onChanged} />
              : <QuizPanel role={role} lecture={lecture} unlocked={unlocked} passed={Boolean(mine?.quiz?.passed)} onProgress={apply} onChanged={onChanged} />
          ) : showVideo ? (
            <>
              {video && <video className="study-video" src={video.url} controls {...(role.isAdmin ? {} : videoEvents(videoId, lang))} />}
              {!role.isAdmin && !mine?.done && (
                <p className="study-hint">
                  시청 {Math.floor(watchedRatio({ watched: mine?.watched?.[lang] ? { [lang]: mine.watched[lang] } : {} }) * 100)}% (완료하려면 {COMPLETE_RATIO * 100}%)
                </p>
              )}
              {lecture.syntheticVoice && <p className="study-hint">AI 합성 음성입니다.</p>}
            </>
          ) : (
            <>
              {slides && <SlideViewer file={slides.blob} page={page} pages={lecture.pages} onPage={move} />}
              {!role.isAdmin && !mine?.done && (
                <p className="study-hint">
                  {`읽음 ${readPages.length} / ${lecture.pages}쪽 (완료하려면 ${neededPages(lecture.pages)}쪽)`}
                  <br />
                  {readPages.includes(page) ? '이 쪽은 읽었습니다.' : `${READ_SECONDS}초 머물면 읽음으로 기록합니다.`}
                </p>
              )}
            </>
          )}
          {quizLeft && !showQuiz && (
            <p><strong>{unlocked ? '퀴즈를 통과하면 완료됩니다.' : `${COMPLETE_RATIO * 100}%를 채운 뒤 퀴즈도 통과해야 완료됩니다.`}</strong></p>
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
