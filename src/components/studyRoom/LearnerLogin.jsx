import React, { useState } from 'react';
import { studyStore } from '../../hooks/useStudyRoom.js';

export default function LearnerLogin({ onDone }) {
  const [password, setPassword] = useState('');
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');

  const submit = async (e) => {
    e.preventDefault();
    setBusy(true);
    setError('');
    try {
      await studyStore.login(password);
      await onDone();
    } catch (err) {
      setError(err.message);
      setBusy(false);
    }
  };

  return (
    <form className="study-card study-form" onSubmit={submit}>
      <h2>수강생 로그인이 필요합니다.</h2>
      <label>
        수강생 비밀번호
        <input type="password" autoComplete="current-password" value={password} onChange={(e) => setPassword(e.target.value)} required autoFocus />
      </label>
      {error && <p className="study-error" role="alert">{error}</p>}
      <div className="study-actions">
        <button type="submit" className="study-btn" disabled={busy}>{busy ? '확인 중입니다.' : '로그인'}</button>
      </div>
    </form>
  );
}
