import { useCallback, useEffect, useRef } from 'react';

const FOCUSABLE = [
  'a[href]',
  'button:not([disabled])',
  'input:not([disabled]):not([type="hidden"])',
  'select:not([disabled])',
  'textarea:not([disabled])',
  '[tabindex]:not([tabindex="-1"])',
].join(',');

function focusables(root) {
  if (!root) return [];
  return Array.from(root.querySelectorAll(FOCUSABLE)).filter(
    (el) => el.getClientRects().length > 0 && !el.closest('[inert]'),
  );
}

/**
 * 대화상자 키보드 접근성: 열리면 안으로 포커스, Esc로 닫기, (modal이면) Tab 순환, 닫히면 원래 자리로 포커스 복귀.
 *
 * const dialogRef = useDialogA11y({ open, onClose });
 * <div role="dialog" aria-modal="true" ref={dialogRef}>…</div>
 *
 * @param {object} opts
 * @param {boolean} [opts.open=true]  열림 여부. 열릴 때만 렌더링되는 컴포넌트는 생략한다.
 * @param {() => void} [opts.onClose] Esc를 눌렀을 때 호출. 없으면 Esc를 무시한다.
 * @param {boolean} [opts.modal=true] true면 Tab 포커스를 대화상자 안에 가둔다.
 */
export function useDialogA11y({ open = true, onClose, modal = true } = {}) {
  const nodeRef = useRef(null);
  const onCloseRef = useRef(onClose);
  onCloseRef.current = onClose;

  const setRef = useCallback((node) => {
    nodeRef.current = node;
  }, []);

  useEffect(() => {
    if (!open) return undefined;
    const returnTo = document.activeElement;

    // effect는 DOM 반영 뒤에 돌므로 바로 포커스를 대화상자 안으로 옮긴다(이미 안에 있으면 그대로 둔다).
    const node = nodeRef.current;
    if (node && !node.contains(document.activeElement)) {
      const [first] = focusables(node);
      if (first) {
        first.focus();
      } else {
        if (!node.hasAttribute('tabindex')) node.setAttribute('tabindex', '-1');
        node.focus();
      }
    }

    const onKeyDown = (e) => {
      const node = nodeRef.current;
      if (!node) return;
      if (e.key === 'Escape' && onCloseRef.current) {
        // 열린 콤보박스 등 안쪽 요소가 Esc를 먼저 처리했으면 대화상자는 닫지 않는다.
        if (e.defaultPrevented) return;
        e.stopPropagation();
        onCloseRef.current();
        return;
      }
      if (e.key !== 'Tab' || !modal) return;
      const items = focusables(node);
      if (items.length === 0) {
        e.preventDefault();
        return;
      }
      const first = items[0];
      const last = items[items.length - 1];
      const active = document.activeElement;
      if (e.shiftKey && (active === first || !node.contains(active))) {
        e.preventDefault();
        last.focus();
      } else if (!e.shiftKey && (active === last || !node.contains(active))) {
        e.preventDefault();
        first.focus();
      }
    };

    document.addEventListener('keydown', onKeyDown);
    return () => {
      document.removeEventListener('keydown', onKeyDown);
      if (returnTo && typeof returnTo.focus === 'function' && document.contains(returnTo)) {
        returnTo.focus();
      }
    };
  }, [open, modal]);

  return setRef;
}
