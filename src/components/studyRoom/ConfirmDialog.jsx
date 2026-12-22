import React, { useEffect, useRef } from 'react';

export default function ConfirmDialog({ title, message, confirmLabel, onConfirm, onCancel }) {
  const ref = useRef(null);

  useEffect(() => {
    const opener = document.activeElement;
    ref.current.showModal();
    return () => {
      if (opener?.isConnected) opener.focus();
    };
  }, []);

  return (
    <dialog ref={ref} className="study-dialog" aria-labelledby="study-dialog-title" onCancel={(e) => { e.preventDefault(); onCancel(); }}>
      <h2 id="study-dialog-title">{title}</h2>
      <p>{message}</p>
      <div className="study-actions">
        <button type="button" className="study-btn study-btn--ghost" onClick={onCancel} autoFocus>취소</button>
        <button type="button" className="study-btn study-btn--danger" onClick={onConfirm}>{confirmLabel}</button>
      </div>
    </dialog>
  );
}
