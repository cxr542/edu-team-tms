import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { Loader2 } from 'lucide-react';
import {
  createStudioSession,
  createLectureJob,
  pollLectureJob,
  fetchSlideImage,
  startRender,
  downloadLectureVideo,
  studioErrorMessage,
} from '../utils/studioApi.js';
import {
  initReview,
  editScript,
  confirmAndNext,
  goTo,
  goPrev,
  confirmedCount,
  canRender,
  markDownloaded,
  shouldWarnBeforeUnload,
  lectureVideoFilename,
  prepareProgressLabel,
  isRetryableRenderFailure,
} from '../utils/studioReview.js';
import './StudioPage.css';

const EMPTY_REVIEW = initReview([]);
const RESET_CODES = new Set(['job_missing', 'job_failed']);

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
      setStage('prepare');
      try {
        const { job_id: id } = await createLectureJob(session, file);
        if (signal.aborted || unmountedRef.current) return;
        setJobId(id);
        const done = await pollLectureJob(session, id, {
          until: (j) => j.status === 'scripts_ready',
          onUpdate: setJob,
          signal,
        });
        if (signal.aborted || unmountedRef.current) return;
        setReview(initReview(done.slides || []));
        setStage('review');
      } catch (err) {
        if (err?.code === 'cancelled' || signal.aborted || unmountedRef.current) return;
        setError({ message: studioErrorMessage(err), reset: RESET_CODES.has(err?.code) || err?.detail?.startsWith?.('unexpected_status') });
        setStage('upload');
      }
    },
    [session, getSignal],
  );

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
      return true;
    },
    [session, jobId, fileName],
  );

  const render = useCallback(async () => {
    const signal = getSignal();
    setError(null);
    setStage('render');
    try {
      await startRender(session, jobId, review.scripts);
      if (signal.aborted || unmountedRef.current) return;
      await pollLectureJob(session, jobId, {
        until: (j) => j.status === 'done',
        onUpdate: setJob,
        signal,
      });
      if (!(await saveVideo(signal))) return;
      setReview((r) => markDownloaded(r));
      setStage('done');
    } catch (err) {
      if (err?.code === 'cancelled' || signal.aborted || unmountedRef.current) return;
      setError({
        message: studioErrorMessage(err),
        reset: RESET_CODES.has(err?.code) || err?.detail?.startsWith?.('unexpected_status'),
        retry: isRetryableRenderFailure(err),
      });
      setStage('review');
    }
  }, [session, jobId, review.scripts, getSignal, saveVideo]);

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
          <p className="studio-status">
            <Loader2 size={16} className="studio-spin" aria-hidden /> {prepareProgressLabel(job)}
          </p>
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
          </div>

          <div className="studio-render">
            <button type="button" className="studio-primary" disabled={!canRender(review) || locked} onClick={render}>
              영상 만들기
            </button>
            {!canRender(review) && !finished && (
              <p className="studio-hint">
                모든 슬라이드를 확인하면 영상을 만들 수 있어요 ({confirmedCount(review)}/{total})
              </p>
            )}
            {rendering && (
              <p className="studio-status" aria-live="polite">
                <Loader2 size={16} className="studio-spin" aria-hidden /> 음성과 영상을 만드는 중…
              </p>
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
