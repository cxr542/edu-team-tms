// Pure state helpers for the Academy Studio script-review step.
// Every function returns a new state object and never mutates its input.

export function initReview(slides) {
  const list = Array.isArray(slides) ? slides : [];
  return {
    slides: list.slice(),
    scripts: list.map((s) => (typeof s?.script === 'string' ? s.script : '')),
    confirmed: list.map(() => false),
    current: 0,
    edited: false,
    downloaded: false,
  };
}

export function editScript(state, i, text) {
  if (!Number.isInteger(i) || i < 0 || i >= state.scripts.length) {
    return { ...state };
  }
  const scripts = state.scripts.slice();
  scripts[i] = String(text ?? '');
  return { ...state, scripts, edited: true, downloaded: false };
}

export function confirmAndNext(state) {
  const n = state.confirmed.length;
  if (n === 0) {
    return { ...state };
  }
  const confirmed = state.confirmed.slice();
  confirmed[state.current] = true;
  let current = state.current;
  if (confirmed.every(Boolean)) {
    current = Math.max(0, n - 1);
  } else {
    for (let step = 1; step <= n; step += 1) {
      const candidate = (state.current + step) % n;
      if (!confirmed[candidate]) {
        current = candidate;
        break;
      }
    }
  }
  return { ...state, confirmed, current };
}

// Confirm every slide at once (for long decks). The current slide and all edits stay as they are.
export function confirmAll(state) {
  if (state.confirmed.length === 0) {
    return { ...state };
  }
  return { ...state, confirmed: state.confirmed.map(() => true) };
}

export function unconfirmedCount(state) {
  return state.confirmed.filter((c) => !c).length;
}

export function goTo(state, i) {
  const max = Math.max(0, state.confirmed.length - 1);
  const current = Math.max(0, Math.min(i, max));
  return { ...state, current };
}

export function goPrev(state) {
  return goTo(state, state.current - 1);
}

export function confirmedCount(state) {
  return state.confirmed.filter(Boolean).length;
}

export function canRender(state) {
  return (
    state.slides.length > 0 &&
    state.confirmed.length === state.slides.length &&
    state.confirmed.every(Boolean)
  );
}

export function markDownloaded(state) {
  return { ...state, downloaded: true };
}

export function shouldWarnBeforeUnload(state) {
  return state.slides.length > 0 && !state.downloaded;
}

export function lectureVideoFilename(originalName) {
  const base = String(originalName || '').replace(/\.pptx$/i, '').trim();
  return `${base || '강의'}-강의영상.mp4`;
}

export function prepareProgressLabel(job) {
  const progress = Math.min(1, Math.max(0, Number(job?.progress) || 0));
  return `슬라이드 그림과 대본을 만드는 중… (${Math.round(progress * 100)}%)`;
}

export function renderProgressLabel(job) {
  const progress = Math.min(1, Math.max(0, Number(job?.progress) || 0));
  return `음성과 영상을 만드는 중… (${Math.round(progress * 100)}%)`;
}

export function isRetryableRenderFailure(err) {
  return err?.code === 'job_failed' && (err.detail === 'tts_failed' || err.detail === 'render_failed');
}

// What to do when a render re-check finds a job that is neither rendering, done nor failed.
// scripts_ready means the render request never reached the engine: return to review so it can be pressed again.
export function renderRecoveryAction(status) {
  return status === 'scripts_ready' ? 'back_to_review' : 'reset';
}
