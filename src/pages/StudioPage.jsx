import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { Loader2 } from 'lucide-react';
import {
  createStudioSession,
  createLectureJob,
  getLectureJob,
  pollLectureJob,
  fetchSlideImage,
  startRender,
  downloadLectureVideo,
  StudioError,
  studioErrorMessage,
} from '../utils/studioApi.js';
import {
  initReview,
  editScript,
  confirmAll,
  confirmAndNext,
  unconfirmedCount,
  goTo,
  goPrev,
  confirmedCount,
  canRender,
  markDownloaded,
  shouldWarnBeforeUnload,
  lectureVideoFilename,
  prepareProgressLabel,
  renderProgressLabel,
  isRetryableRenderFailure,
  renderRecoveryAction,
} from '../utils/studioReview.js';
import './StudioPage.css';

const EMPTY_REVIEW = initReview([]);
const RESET_CODES = new Set(['job_missing', 'job_failed']);
const RECHECK_CODES = new Set(['connection', 'session_expired']);
const needsReset = (err) => RESET_CODES.has(err?.code) || Boolean(err?.detail?.startsWith?.('unexpected_status'));

function StepBar({ stage, review }) {
  const total = review.slides.length;
  const steps = [
    { key: 'upload', label: '1. 업로드' },
    { key: 'review', label: total ? `2. 대본 확인 ${confirmedCount(review)}/${total}` : '2. 대본 확인' },
    { key: 'video', label: '3. 영상' },
  ];
  const current = stage === 'upload' || stage === 'prepare' ? 0 : stage === 'review' ? 1 : 2;
  return (
    <ol className="studio-steps" aria-label="진행 단계">
      {steps.map((s, i) => (
        <li
          key={s.key}
          className={`studio-steps__item ${i < current ? 'is-done' : i === current ? 'is-active' : ''}`}
          aria-current={i === current ? 'step' : undefined}
        >
          {s.label}
        </li>
      ))}
    </ol>
  );
}

export default function StudioPage() {
  const [session] = useState(() => createStudioSession());
  const abortRef = useRef(null);
  const [stage, setStage] = useState('upload'); // upload | prepare | review | render | done
  const [fileName, setFileName] = useState('');
  const [jobId, setJobId] = useState('');
  const [job, setJob] = useState(null);
  const [review, setReview] = useState(EMPTY_REVIEW);
  // true while the "전체 확인" question is on screen; any move to another slide or stage closes it
  const [askConfirmAll, setAskConfirmAll] = useState(false);
  const confirmAllBtnRef = useRef(null);
  const closeConfirmAll = useCallback(() => {
    setAskConfirmAll(false);
    confirmAllBtnRef.current?.focus();
  }, []);
  const [error, setError] = useState(null);
  const [slideImg, setSlideImg] = useState(null);
  const [downloading, setDownloading] = useState(false);
  const [slideError, setSlideError] = useState('');

  const unmountedRef = useRef(false);

  const getSignal = useCallback(() => {
    if (!abortRef.current) abortRef.current = new AbortController();
    return abortRef.current.signal;
  }, []);

  useEffect(() => {
    unmountedRef.current = false;
    abortRef.current = new AbortController();
    return () => {
      unmountedRef.current = true;
      abortRef.current?.abort();
    };
  }, []);

  const warn = shouldWarnBeforeUnload(review) || stage === 'prepare' || stage === 'render';
  useEffect(() => {
    if (!warn) return undefined;
    const handler = (e) => {
      e.preventDefault();
      e.returnValue = '';
    };
    window.addEventListener('beforeunload', handler);
    return () => window.removeEventListener('beforeunload', handler);
  }, [warn]);

  const reviewCurrent = review.current;
  useEffect(() => {
    setAskConfirmAll(false);
  }, [reviewCurrent, stage]);

  const hasSlides = review.slides.length > 0;
  const slideNumber = review.slides[review.current]?.index ?? review.current + 1;
  useEffect(() => {
    if (!jobId || !hasSlides) return undefined;
    let cancelled = false;
    let url = '';
    setSlideImg(null);
    setSlideError('');
    fetchSlideImage(session, jobId, slideNumber)
      .then((blob) => {
        if (cancelled) return;
        url = URL.createObjectURL(blob);
        setSlideImg({ n: slideNumber, url });
      })
      .catch((e) => {
        if (!cancelled) setSlideError(studioErrorMessage(e));
      });
    return () => {
      cancelled = true;
      if (url) URL.revokeObjectURL(url);
    };
  }, [session, jobId, slideNumber, hasSlides]);

  const reset = useCallback(() => {
    if (unmountedRef.current) return;
    abortRef.current?.abort();
    abortRef.current = new AbortController();
    setStage('upload');
    setFileName('');
    setJobId('');
    setJob(null);
    setReview(EMPTY_REVIEW);
    setError(null);
    setSlideImg(null);
    setSlideError('');
  }, []);

  const waitForScripts = useCallback(
    async (id, signal) => {
      const done = await pollLectureJob(session, id, {
        until: (j) => j.status === 'scripts_ready',
        onUpdate: setJob,
        signal,
      });
      if (signal.aborted || unmountedRef.current) return;
      setReview(initReview(done.slides || []));
      setStage('review');
    },
    [session],
  );

  const handlePrepareError = useCallback((err, signal, id) => {
    if (err?.code === 'cancelled' || signal.aborted || unmountedRef.current) return;
    if (id && RECHECK_CODES.has(err?.code)) {
      // job may still be running on the engine: keep the id and let the admin re-check
      setError({ message: studioErrorMessage(err), reset: true, recheck: 'prepare' });
      return;
    }
    setError({ message: studioErrorMessage(err), reset: needsReset(err) });
    setStage('upload');
  }, []);

  const onFile = useCallback(
    async (e) => {
      const file = e.target.files?.[0];
      e.target.value = '';
      if (!file) return;
      if (!/\.pptx$/i.test(file.name)) {
        setError({ message: '.pptx 파일만 올릴 수 있어요.', reset: false });
        return;
      }
      const signal = getSignal();
      setError(null);
      setFileName(file.name);
      setJob(null);
      setJobId('');
      setStage('prepare');
      let id = '';
      try {
        ({ job_id: id } = await createLectureJob(session, file));
        if (signal.aborted || unmountedRef.current) return;
        setJobId(id);
        await waitForScripts(id, signal);
      } catch (err) {
        handlePrepareError(err, signal, id);
      }
    },
    [session, getSignal, waitForScripts, handlePrepareError],
  );

  const recheckPrepare = useCallback(async () => {
    const signal = getSignal();
    setError(null);
    try {
      await waitForScripts(jobId, signal);
    } catch (err) {
      handlePrepareError(err, signal, jobId);
    }
  }, [getSignal, jobId, waitForScripts, handlePrepareError]);

  const saveVideo = useCallback(
    async (signal) => {
      const blob = await downloadLectureVideo(session, jobId);
      if (signal.aborted || unmountedRef.current) return false;
      const url = URL.createObjectURL(blob);
      const a = document.createElement('a');
      a.href = url;
      a.download = lectureVideoFilename(fileName);
      document.body.appendChild(a);
      a.click();
      a.remove();
      setTimeout(() => URL.revokeObjectURL(url), 0);
      setReview((r) => markDownloaded(r));
      return true;
    },
    [session, jobId, fileName],
  );

  const finishRender = useCallback(
    async (signal) => {
      setStage('done');
      try {
        await saveVideo(signal);
      } catch (err) {
        if (signal.aborted || unmountedRef.current) return;
        // stay in `done`: the video exists, only the download failed
        setError({ message: studioErrorMessage(err), reset: false });
      }
    },
    [saveVideo],
  );

  const handleRenderError = useCallback((err, signal) => {
    if (err?.code === 'cancelled' || signal.aborted || unmountedRef.current) return;
    if (isRetryableRenderFailure(err)) {
      setError({ message: studioErrorMessage(err), reset: false, retry: true });
      setStage('review');
      return;
    }
    if (RECHECK_CODES.has(err?.code)) {
      setError({ message: studioErrorMessage(err), reset: false, recheck: 'render' });
      setStage('render');
      return;
    }
    setError({ message: studioErrorMessage(err), reset: needsReset(err) });
    setStage('review');
  }, []);

  const recheckRender = useCallback(
    async (signal) => {
      setError(null);
      setStage('render');
      try {
        const j = await getLectureJob(session, jobId);
        if (signal.aborted || unmountedRef.current) return;
        setJob(j);
        if (j.status === 'done') return await finishRender(signal);
        if (j.status === 'rendering') {
          await pollLectureJob(session, jobId, { until: (x) => x.status === 'done', onUpdate: setJob, signal });
          if (signal.aborted || unmountedRef.current) return;
          return await finishRender(signal);
        }
        if (j.status === 'failed') {
          throw new StudioError('job_failed', j.error_code, j.error_slide);
        }
        if (renderRecoveryAction(j.status) === 'back_to_review') {
          // the render request never reached the engine: keep the confirmed scripts and let the admin press render again
          setError({ message: '영상 만들기 요청이 전달되지 않았어요. 다시 눌러 주세요.', reset: false });
          setStage('review');
          return;
        }
        setError({
          message: studioErrorMessage(new StudioError('rejected', 'not_ready')),
          reset: true,
          recheck: 'render',
        });
      } catch (err) {
        handleRenderError(err, signal);
      }
    },
    [session, jobId, finishRender, handleRenderError],
  );

  const render = useCallback(async () => {
    const signal = getSignal();
    setError(null);
    setStage('render');
    try {
      await startRender(session, jobId, review.scripts);
    } catch (err) {
      if (err?.code === 'rejected' && err.detail === 'not_ready') {
        // the engine may already be rendering (e.g. a lost response): check the job before complaining
        return recheckRender(signal);
      }
      return handleRenderError(err, signal);
    }
    if (signal.aborted || unmountedRef.current) return;
    try {
      await pollLectureJob(session, jobId, {
        until: (j) => j.status === 'done',
        onUpdate: setJob,
        signal,
      });
      if (signal.aborted || unmountedRef.current) return;
    } catch (err) {
      return handleRenderError(err, signal);
    }
    await finishRender(signal);
  }, [session, jobId, review.scripts, getSignal, recheckRender, handleRenderError, finishRender]);

  const onRecheck = useCallback(() => {
    if (error?.recheck === 'prepare') return recheckPrepare();
    return recheckRender(getSignal());
  }, [error, recheckPrepare, recheckRender, getSignal]);

  const redownload = useCallback(async () => {
    const signal = getSignal();
    setError(null);
    setDownloading(true);
    try {
      await saveVideo(signal);
    } catch (err) {
      if (signal.aborted || unmountedRef.current) return;
      setError({ message: studioErrorMessage(err), reset: false });
    } finally {
      if (!unmountedRef.current) setDownloading(false);
    }
  }, [getSignal, saveVideo]);

  const total = review.slides.length;
  const cur = review.current;
  const slide = review.slides[cur];
  const rendering = stage === 'render';
  const finished = stage === 'done';
  const locked = rendering || finished;
  const emptyScript = useMemo(() => review.scripts[cur]?.trim() === '', [review.scripts, cur]);
  const progressPct = Math.round(Math.min(1, Math.max(0, Number(job?.progress) || 0)) * 100);

  return (
    <div className="studio-page">
      <header className="studio-header">
        <h1>아카데미 스튜디오 (베타)</h1>
        <p>PPT를 올리면 슬라이드별 대본을 만들고, 확인한 대본으로 강의 영상을 만들어 드려요.</p>
        {fileName && stage !== 'upload' && <p className="studio-file">파일: {fileName}</p>}
      </header>
      <StepBar stage={stage} review={review} />

      {error && (
        <div className="studio-banner studio-banner--error" role="alert">
          <p>{error.message}</p>
          <div className="studio-actions">
            {error.retry && (
              <button type="button" className="studio-secondary" onClick={render}>
                영상 다시 만들기
              </button>
            )}
            {error.recheck && (
              <button type="button" className="studio-secondary" onClick={onRecheck}>
                진행 상황 다시 확인
              </button>
            )}
            {error.reset && (
              <button type="button" className="studio-secondary" onClick={reset}>
                처음부터 다시
              </button>
            )}
          </div>
        </div>
      )}

      {stage === 'upload' && (
        <section className="studio-card">
          <label className="studio-upload">
            <span>.pptx 파일 선택</span>
            <input type="file" accept=".pptx" onChange={onFile} />
          </label>
        </section>
      )}

      {stage === 'prepare' && (
        <section className="studio-card" aria-live="polite">
          {!error && (
            <p className="studio-status">
              <Loader2 size={16} className="studio-spin" aria-hidden /> {prepareProgressLabel(job)}
            </p>
          )}
          <div className="studio-progress" role="progressbar" aria-valuemin={0} aria-valuemax={100} aria-valuenow={progressPct}>
            <div className="studio-progress__bar" style={{ width: `${progressPct}%` }} />
          </div>
        </section>
      )}

      {(stage === 'review' || stage === 'render' || stage === 'done') && slide && (
        <section className="studio-card">
          <div className="studio-review">
            <div className="studio-slide">
              {slideImg && slideImg.n === slideNumber ? (
                <img src={slideImg.url} alt={`슬라이드 ${cur + 1}`} />
              ) : (
                <p className="studio-muted">{slideError || '슬라이드 그림을 불러오는 중…'}</p>
              )}
            </div>
            <div className="studio-script">
              <label htmlFor="studio-script-text">슬라이드 {cur + 1} / {total} 대본</label>
              <textarea
                id="studio-script-text"
                value={review.scripts[cur]}
                disabled={locked}
                readOnly={locked}
                onChange={(e) => setReview((r) => editScript(r, cur, e.target.value))}
              />
              {emptyScript && <p className="studio-hint">이 슬라이드는 3초 동안 소리 없이 보여요</p>}
            </div>
          </div>

          <ol className="studio-list">
            {review.slides.map((s, i) => (
              <li key={s.index ?? i}>
                <button
                  type="button"
                  className={`studio-list__btn ${i === cur ? 'is-current' : ''}`}
                  disabled={rendering}
                  onClick={() => setReview((r) => goTo(r, i))}
                >
                  {review.confirmed[i] && <span aria-label="확인함">✓ </span>}
                  {i + 1}
                  {s.has_notes && <span className="studio-badge">노트</span>}
                </button>
              </li>
            ))}
          </ol>

          <div className="studio-actions">
            <button type="button" className="studio-secondary" disabled={rendering || cur === 0} onClick={() => setReview((r) => goPrev(r))}>
              이전
            </button>
            <button type="button" className="studio-primary" disabled={rendering} onClick={() => setReview((r) => confirmAndNext(r))}>
              확인, 다음
            </button>
            <button
              type="button"
              className="studio-secondary"
              ref={confirmAllBtnRef}
              disabled={locked || unconfirmedCount(review) === 0}
              aria-expanded={askConfirmAll}
              onClick={() => setAskConfirmAll(true)}
            >
              전체 확인
            </button>
          </div>
          {askConfirmAll && !locked && unconfirmedCount(review) > 0 && (
            <div
              className="studio-banner studio-banner--warn"
              role="group"
              aria-label="전체 확인"
              onKeyDown={(e) => {
                if (e.key === 'Escape') {
                  e.stopPropagation();
                  closeConfirmAll();
                }
              }}
            >
              <p>
                아직 확인하지 않은 {unconfirmedCount(review)}장을 모두 확인한 것으로 처리해요. 대본을 읽어 보지 않았다면 취소해 주세요.
              </p>
              <div className="studio-actions">
                <button
                  type="button"
                  className="studio-primary"
                  autoFocus
                  onClick={() => {
                    setReview((r) => confirmAll(r));
                    setAskConfirmAll(false);
                  }}
                >
                  모두 확인했어요
                </button>
                <button type="button" className="studio-secondary" onClick={closeConfirmAll}>
                  취소
                </button>
              </div>
            </div>
          )}

          <div className="studio-render">
            <button type="button" className="studio-primary" disabled={!canRender(review) || locked} onClick={render}>
              영상 만들기
            </button>
            {!canRender(review) && !finished && (
              <p className="studio-hint">
                모든 슬라이드를 확인하면 영상을 만들 수 있어요 ({confirmedCount(review)}/{total})
              </p>
            )}
            {rendering && !error && (
              <div aria-live="polite">
                <p className="studio-status">
                  <Loader2 size={16} className="studio-spin" aria-hidden /> {renderProgressLabel(job)}
                </p>
                <div className="studio-progress" role="progressbar" aria-valuemin={0} aria-valuemax={100} aria-valuenow={progressPct}>
                  <div className="studio-progress__bar" style={{ width: `${progressPct}%` }} />
                </div>
              </div>
            )}
            {finished && (
              <>
                <p className="studio-hint">영상이 만들어졌어요 ({lectureVideoFilename(fileName)})</p>
                <button type="button" className="studio-secondary" disabled={downloading} onClick={redownload}>
                  다시 내려받기
                </button>
              </>
            )}
          </div>
        </section>
      )}
    </div>
  );
}
