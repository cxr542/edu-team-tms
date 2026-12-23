import React, { useRef, useState } from 'react';
import { FileCheck2, UploadCloud } from 'lucide-react';
import { matchesAccept } from '../../utils/studyUpload.js';

/** 파일 선택 버튼에 끌어다 놓기를 더한다. 놓은 파일도 input 에 담아 required 검사가 그대로 동작한다. */
export default function FileDrop({ label, accept, onFile, required, hint }) {
  const input = useRef(null);
  const [over, setOver] = useState(false);
  const [error, setError] = useState('');
  const [name, setName] = useState('');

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
    setName(file.name);
    onFile(file);
  };

  const Icon = name ? FileCheck2 : UploadCloud;

  return (
    <label
      className={`study-drop${over ? ' is-over' : ''}${name ? ' has-file' : ''}`}
      onDragOver={(e) => {
        e.preventDefault();
        setOver(true);
      }}
      onDragLeave={(e) => !e.currentTarget.contains(e.relatedTarget) && setOver(false)}
      onDrop={drop}
    >
      {label}
      <span className="study-drop__zone">
        <Icon aria-hidden="true" size={32} />
        <span className="study-drop__body">
          <span className="study-drop__prompt">
            {over ? '여기에 놓으세요.' : name ? '파일을 담았습니다. 다른 파일을 끌어다 놓으면 바뀝니다.' : '파일을 여기로 끌어다 놓거나 눌러서 선택하세요.'}
          </span>
          <input ref={input} type="file" accept={accept} required={required} onChange={(e) => {
            setError('');
            setName(e.target.files[0]?.name || '');
            onFile(e.target.files[0]);
          }} />
        </span>
      </span>
      {hint && <span className="study-hint">{hint}</span>}
      {error && <span className="study-error" role="alert">{error}</span>}
    </label>
  );
}
