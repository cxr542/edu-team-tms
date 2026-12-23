import React, { useEffect, useRef, useState } from 'react';
import { openPdf } from '../../utils/studyPdf.js';

const isTyping = (el) => Boolean(el?.closest?.('input, textarea, select, video, dialog, [contenteditable="true"]'));

export default function SlideViewer({ file, page, pages, onPage }) {
  const canvasRef = useRef(null);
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
      if (!stale) setError('이 쪽을 표시하지 못했습니다.');
    });
    return () => {
      stale = true;
      task?.cancel();
    };
  }, [doc, page]);

  useEffect(() => {
    const onKey = (e) => {
      if (e.altKey || e.ctrlKey || e.metaKey || isTyping(e.target)) return;
      if (e.key === 'ArrowLeft') onPage(-1);
      if (e.key === 'ArrowRight') onPage(1);
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [onPage]);

  return (
    <div>
      {error && <p className="study-error" role="alert">{error}</p>}
      <canvas ref={canvasRef} className="study-slide" role="img" aria-label={`슬라이드 ${page} / ${pages}`} />
      <div className="study-actions">
        <button type="button" className="study-btn study-btn--ghost" onClick={() => onPage(-1)} disabled={page <= 1}>이전</button>
        <span aria-live="polite">{page} / {pages}</span>
        <button type="button" className="study-btn study-btn--ghost" onClick={() => onPage(1)} disabled={page >= pages}>다음</button>
      </div>
    </div>
  );
}
