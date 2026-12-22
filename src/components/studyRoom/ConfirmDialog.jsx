import React, { useEffect, useRef } from 'react';

export default function ConfirmDialog({ title, message, confirmLabel, onConfirm, onCancel }) {
  const ref = useRef(null);

  // 개발 모드에서는 effect 가 두 번 돌기 때문에, 연 버튼은 처음 렌더할 때 한 번만 기억한다.
  const opener = useRef(document.activeElement);

  useEffect(() => {
    const dialog = ref.current;
    const openedBy = opener.current;
    if (!dialog.open) dialog.showModal();
    return () => {
      dialog.close();
      if (openedBy?.isConnected) openedBy.focus();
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
