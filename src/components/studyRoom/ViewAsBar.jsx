import React from 'react';

/** 관리자가 가상 수강생의 화면을 보는 동안 위에 둔다. */
export default function ViewAsBar({ name, onExit }) {
  return (
    <div className="study-actions study-account">
      <span><strong>{name} 수강생의 화면입니다.</strong> 학습 기록은 이 수강생에게 남습니다.</span>
      <button type="button" className="study-btn study-btn--ghost" onClick={onExit}>관리자로 돌아가기</button>
    </div>
  );
}
