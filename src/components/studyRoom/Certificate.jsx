import React from 'react';
import { createPortal } from 'react-dom';
import { useDialogA11y } from '../../hooks/useDialogA11y.js';

const dayText = (day) => `${day.slice(0, 4)}년 ${Number(day.slice(5, 7))}월 ${Number(day.slice(8, 10))}일`;

/** 인쇄되는 수료증 한 장. 공식 증명서로 오해되지 않게 로고·직인 없이 「시험용」을 적는다. */
export function CertificateSheet({ certificate }) {
  return (
    <div className="study-cert">
      <h2 id="study-cert-title">수 료 증</h2>
      <dl>
        <dt>번호</dt><dd>제 {certificate.no}호</dd>
        <dt>성명</dt><dd>{certificate.name}</dd>
        <dt>과정</dt><dd>{certificate.course}</dd>
      </dl>
      <p>위 사람은 위 과정의 모든 강의를 마쳤습니다.</p>
      <p>발급일 {dayText(certificate.issuedOn)}</p>
      <p><strong>교육팀 학습실 · 시험용</strong></p>
    </div>
  );
}

/**
 * 수료증 보기. body 바로 아래에 띄워, 인쇄할 때 나머지 화면을 통째로 숨긴다.
 * 용지 설정(@page)은 다른 화면의 인쇄에 영향이 없게 열려 있는 동안만 넣는다.
 */
export default function Certificate({ certificate, onClose }) {
  const ref = useDialogA11y({ onClose });
  return createPortal(
    <div className="study-cert-layer" role="dialog" aria-modal="true" aria-labelledby="study-cert-title" ref={ref}>
      <style>{'@page { size: A4 portrait; margin: 0; }'}</style>
      <div className="study-cert-tools">
        <div className="study-actions">
          <button type="button" className="study-btn" onClick={() => window.print()}>PDF로 저장</button>
          <button type="button" className="study-btn study-btn--ghost" onClick={onClose}>닫기</button>
        </div>
        <p className="study-hint">인쇄 창에서 「PDF로 저장」을 고릅니다. 아이폰에서는 인쇄 미리보기의 공유 버튼으로 저장합니다.</p>
      </div>
      <CertificateSheet certificate={certificate} />
    </div>,
    document.body,
  );
}
