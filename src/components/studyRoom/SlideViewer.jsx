import React, { useEffect, useRef, useState } from 'react';
import { openPdf } from '../../utils/studyPdf.js';
import { slideStep } from '../../utils/studySlideKeys.js';

const isTyping = (el) => Boolean(el?.closest?.('input, textarea, select, video, dialog, [contenteditable="true"]'));

function SlidePage({ doc, page, pages, onError, ...props }) {
  const canvasRef = useRef(null);

  // 쪽마다 새 canvas 에 그린 뒤 옮겨 그려, 늦게 끝난 이전 쪽이 덮어쓰지 않게 한다.
  useEffect(() => {
    if (!doc || page > doc.numPages) return undefined;
    let stale = false;
    let task = null;
    (async () => {
      const pdfPage = await doc.getPage(page);
      if (stale) return;
      const base = pdfPage.getViewport({ scale: 1 });
      const viewport = pdfPage.getViewport({ scale: 1920 / base.width });
      const buffer = document.createElement('canvas');
      buffer.width = viewport.width;
      buffer.height = viewport.height;
      task = pdfPage.render({ canvas: buffer, viewport });
      await task.promise;
      const canvas = canvasRef.current;
      if (stale || !canvas) return;
      canvas.width = buffer.width;
      canvas.height = buffer.height;
      canvas.getContext('2d').drawImage(buffer, 0, 0);
    })().catch(() => {
      if (!stale) onError('이 쪽을 표시하지 못했습니다.');
    });
    return () => {
      stale = true;
      task?.cancel();
    };
  }, [doc, page, onError]);

  return <canvas ref={canvasRef} className="study-slide" role="img" aria-label={`슬라이드 ${page} / ${pages}`} {...props} />;
}

function Pager({ page, pages, onPage }) {
  return (
    <>
      <button type="button" className="study-btn study-btn--ghost" onClick={() => onPage(-1)} disabled={page <= 1}>이전</button>
      <span aria-live="polite">{page} / {pages}</span>
      <button type="button" className="study-btn study-btn--ghost" onClick={() => onPage(1)} disabled={page >= pages}>다음</button>
    </>
  );
}

/** 창을 가득 채워 보기. Esc 와 「닫기」로 닫고, 닫으면 연 버튼으로 포커스가 돌아간다. */
function SlideDialog({ doc, page, pages, onPage, onError, onClose }) {
  const ref = useRef(null);
  useEffect(() => {
    if (!ref.current.open) ref.current.showModal();
  }, []);
  return (
    <dialog ref={ref} className="study-viewer" aria-modal="true" aria-label="슬라이드 크게 보기" onClose={onClose}>
      <div className="study-viewer__stage">
        <SlidePage doc={doc} page={page} pages={pages} onError={onError} />
      </div>
      <div className="study-actions study-viewer__bar">
        <Pager page={page} pages={pages} onPage={onPage} />
        <button type="button" className="study-btn" onClick={() => ref.current.close()} autoFocus>닫기</button>
      </div>
    </dialog>
  );
}

export default function SlideViewer({ file, page, pages, onPage }) {
  const [enlarged, setEnlarged] = useState(false);
  const [doc, setDoc] = useState(null);
  const [error, setError] = useState('');

  useEffect(() => {
    let stale = false;
    let close = () => {};
    setDoc(null);
    setError('');
    openPdf(file).then(
      (pdf) => {
        if (stale) return pdf.close();
        close = pdf.close;
        setDoc(pdf.doc);
      },
      (err) => !stale && setError(err.message)
    );
    return () => {
      stale = true;
      close();
    };
  }, [file]);

  useEffect(() => {
    const onKey = (e) => {
      // 크게 보기 안에서는 입력칸이 없으므로 어디에 포커스가 있든 넘긴다.
      if (e.altKey || e.ctrlKey || e.metaKey || (!enlarged && isTyping(e.target))) return;
      const step = slideStep(e.key, enlarged);
      if (!step) return;
      if (enlarged) e.preventDefault();
      onPage(step);
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [onPage, enlarged]);

  return (
    <div>
      {error && <p className="study-error" role="alert">{error}</p>}
      <SlidePage doc={doc} page={page} pages={pages} onError={setError} />
      <div className="study-actions">
        <Pager page={page} pages={pages} onPage={onPage} />
        <button type="button" className="study-btn study-btn--ghost" onClick={() => setEnlarged(true)}>크게 보기</button>
      </div>
      {enlarged && <SlideDialog doc={doc} page={page} pages={pages} onPage={onPage} onError={setError} onClose={() => setEnlarged(false)} />}
    </div>
  );
}
