import React, { useRef, useState } from 'react';
import { matchesAccept } from '../../utils/studyUpload.js';

/** 파일 선택 버튼에 끌어다 놓기를 더한다. 놓은 파일도 input 에 담아 required 검사가 그대로 동작한다. */
export default function FileDrop({ label, accept, onFile, required, hint }) {
  const input = useRef(null);
  const [over, setOver] = useState(false);
  const [error, setError] = useState('');

  const drop = (e) => {
    e.preventDefault();
    setOver(false);
    const file = e.dataTransfer.files[0];
    if (!file) return;
    if (!matchesAccept(file, accept)) {
      setError(`${file.name} 파일은 이 칸에 올릴 수 없습니다.`);
      return;
    }
    const picked = new DataTransfer();
    picked.items.add(file);
    input.current.files = picked.files;
    setError('');
    onFile(file);
  };

  return (
    <label
      className={`study-drop${over ? ' is-over' : ''}`}
      onDragOver={(e) => {
        e.preventDefault();
        setOver(true);
      }}
      onDragLeave={(e) => !e.currentTarget.contains(e.relatedTarget) && setOver(false)}
      onDrop={drop}
    >
      {label}
      <input ref={input} type="file" accept={accept} required={required} onChange={(e) => {
        setError('');
        onFile(e.target.files[0]);
      }} />
      {hint && <span className="study-hint">{hint}</span>}
      <span className="study-hint">여기에 파일을 끌어다 놓아도 됩니다.</span>
      {error && <span className="study-error" role="alert">{error}</span>}
    </label>
  );
}
