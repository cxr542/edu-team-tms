import React, { useState } from 'react';
import { studyStore } from '../../hooks/useStudyRoom.js';

export default function LearnerLogin({ onDone, loadError }) {
  const [loginId, setLoginId] = useState('');
  const [password, setPassword] = useState('');
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');

  const submit = async (e) => {
    e.preventDefault();
    setBusy(true);
    setError('');
    try {
      await studyStore.login(loginId, password);
      await onDone();
      // 방을 불러오지 못하면 이 화면에 남는다. 다시 누를 수 있게 풀어 준다.
      setBusy(false);
    } catch (err) {
      setError(err.message);
      setBusy(false);
    }
  };

  return (
    <form className="study-card study-form" onSubmit={submit}>
      <h2>수강생 로그인이 필요합니다.</h2>
      <label>
        아이디
        <input type="text" autoComplete="username" autoCapitalize="none" spellCheck="false" value={loginId} onChange={(e) => setLoginId(e.target.value)} required autoFocus />
      </label>
      <label>
        비밀번호
        <input type="password" autoComplete="current-password" value={password} onChange={(e) => setPassword(e.target.value)} required />
      </label>
      {(error || loadError) && <p className="study-error" role="alert">{error || loadError}</p>}
      <div className="study-actions">
        <button type="submit" className="study-btn" disabled={busy}>{busy ? '확인 중입니다.' : '로그인'}</button>
      </div>
    </form>
  );
}
