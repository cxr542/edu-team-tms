import React, { Fragment, useCallback, useEffect, useState } from 'react';
import { studyStore } from '../../hooks/useStudyRoom.js';
import ConfirmDialog from './ConfirmDialog.jsx';

function ResetForm({ user, onSave, onCancel }) {
  const [password, setPassword] = useState('');
  return (
    <form className="study-form" onSubmit={(e) => { e.preventDefault(); onSave(password); }}>
      <label>
        {user.name}의 새 비밀번호(8자 이상)
        <input type="password" autoComplete="new-password" minLength={8} value={password} onChange={(e) => setPassword(e.target.value)} required autoFocus />
      </label>
      <div className="study-actions">
        <button type="submit" className="study-btn">저장</button>
        <button type="button" className="study-btn study-btn--ghost" onClick={onCancel}>취소</button>
      </div>
    </form>
  );
}

export function UserTable({ users, onReset, onToggle, onViewAs, resetting = null, onSaveReset, onCancelReset }) {
  if (users.length === 0) return <p className="study-card">아직 계정이 없습니다. 계정을 추가해 주세요.</p>;
  return (
    <div className="study-table-wrap">
      <table className="study-table">
        <thead>
          <tr>
            <th scope="col">이름</th>
            <th scope="col">아이디</th>
            <th scope="col">상태</th>
            <th scope="col">관리</th>
          </tr>
        </thead>
        <tbody>
          {users.map((u) => (
            <Fragment key={u.id}>
              <tr>
                <td>{u.name}</td>
                <td>{u.id}</td>
                <td>{u.active ? '사용' : '중지'}{u.virtual && <span className="study-hint"> · 로그인 없음</span>}</td>
                <td>
                  <div className="study-actions">
                    {u.virtual
                      ? u.active && <button type="button" className="study-link" onClick={() => onViewAs(u)}>이 수강생으로 보기</button>
                      : <button type="button" className="study-link" onClick={() => onReset(u)}>비밀번호 재설정</button>}
                    <button type="button" className="study-link" onClick={() => onToggle(u)}>{u.active ? '중지' : '재개'}</button>
                  </div>
                </td>
              </tr>
              {resetting === u.id && (
                <tr>
                  <td colSpan={4}><ResetForm user={u} onSave={onSaveReset} onCancel={onCancelReset} /></td>
                </tr>
              )}
            </Fragment>
          ))}
        </tbody>
      </table>
    </div>
  );
}

const BLANK = { name: '', loginId: '', password: '', virtual: false };

/** 관리자 「수강생」 탭: 계정 추가, 비밀번호 재설정, 중지·재개. */
export default function UserPanel({ onChanged, onViewAs }) {
  const [users, setUsers] = useState(null);
  const [form, setForm] = useState(null);
  const [resetting, setResetting] = useState(null);
  const [stopping, setStopping] = useState(null);
  const [error, setError] = useState('');
  const [notice, setNotice] = useState('');

  const load = useCallback(() => studyStore.listUsers().then(setUsers, (err) => setError(err.message)), []);
  useEffect(() => {
    load();
  }, [load]);

  const run = async (work, done) => {
    setError('');
    setNotice('');
    try {
      await work();
      setNotice(done);
      await load();
      await onChanged();
      return true;
    } catch (err) {
      setError(err.message);
      return false;
    }
  };

  const add = async (e) => {
    e.preventDefault();
    if (await run(() => studyStore.addUser(form), `${form.name} 계정을 추가했습니다.`)) setForm(null);
  };

  const field = (key, label, props) => (
    <label>
      {label}
      <input {...props} value={form[key]} onChange={(e) => setForm({ ...form, [key]: e.target.value })} required />
    </label>
  );

  return (
    <>
      <div className="study-bar">
        <h2>수강생 계정</h2>
        <button type="button" className="study-btn" onClick={() => setForm(BLANK)}>계정 추가</button>
      </div>
      {error && <p className="study-error" role="alert">{error}</p>}
      {notice && <p role="status">{notice}</p>}
      {form && (
        <form className="study-card study-form" onSubmit={add}>
          {field('name', '이름', { type: 'text', maxLength: 30, autoFocus: true })}
          {field('loginId', '아이디(영문 소문자·숫자 3~20자)', { type: 'text', autoCapitalize: 'none', spellCheck: false, autoComplete: 'off' })}
          <label className="study-check">
            <input type="checkbox" checked={form.virtual} onChange={(e) => setForm({ ...form, virtual: e.target.checked, password: '' })} />
            로그인 없는 시험 수강생(비밀번호 없음)
          </label>
          {!form.virtual && field('password', '비밀번호(8자 이상)', { type: 'password', autoComplete: 'new-password', minLength: 8 })}
          <div className="study-actions">
            <button type="submit" className="study-btn">추가</button>
            <button type="button" className="study-btn study-btn--ghost" onClick={() => setForm(null)}>취소</button>
          </div>
        </form>
      )}
      {!users ? (!error && <p>불러오는 중입니다.</p>) : (
        <UserTable
          users={users}
          resetting={resetting}
          onReset={(u) => setResetting(u.id)}
          onCancelReset={() => setResetting(null)}
          onViewAs={onViewAs}
          onSaveReset={async (password) => {
            if (await run(() => studyStore.setUserPassword(resetting, password), '비밀번호를 바꿨습니다.')) setResetting(null);
          }}
          onToggle={(u) => (u.active ? setStopping(u) : run(() => studyStore.setUserActive(u.id, true), `${u.name} 계정을 다시 사용합니다.`))}
        />
      )}
      {stopping && (
        <ConfirmDialog title="계정을 중지할까요?" message={`${stopping.name} 계정은 로그인할 수 없게 됩니다. 학습 기록은 남습니다.`} confirmLabel="중지"
          onCancel={() => setStopping(null)}
          onConfirm={async () => {
            const { id, name } = stopping;
            setStopping(null);
            await run(() => studyStore.setUserActive(id, false), `${name} 계정을 중지했습니다.`);
          }} />
      )}
    </>
  );
}
