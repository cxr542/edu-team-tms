import { randomUUID } from 'node:crypto';
import { beforeEach, describe, expect, it } from 'vitest';
import {
  checkPassword, createAccount, getAccount, listAccounts, normalizeLoginId,
  setAccountActive, setAccountPassword, userCodeOf,
} from '../server/api-utils/studyAccounts.js';
import { makeFakeStudySupabase } from './helpers/fakeStudySupabase.mjs';

let db;
let password;
beforeEach(() => {
  db = makeFakeStudySupabase();
  password = randomUUID();
});
const add = (loginId, extra = {}) => createAccount(db, { loginId, name: '시험', password, ...extra });

describe('study accounts', () => {
  it('stores a salted hash, never the password', async () => {
    await add('test01');
    await add('test02');
    expect(JSON.stringify(db.tables.study_users)).not.toContain(password);
    const [a, b] = [await getAccount(db, 'test01'), await getAccount(db, 'test02')];
    expect(a.passwordHash).not.toBe(b.passwordHash);
    expect(checkPassword(password, a.passwordHash)).toBe(true);
    expect(checkPassword(`${password}x`, a.passwordHash)).toBe(false);
    expect(checkPassword(password, undefined)).toBe(false);
  });

  it('refuses bad ids, names and passwords', async () => {
    for (const bad of ['ab', 'a b', 'admin', 'a.b.c', 'a'.repeat(21)]) await expect(add(bad)).rejects.toThrow('아이디');
    await expect(add('test01', { name: '  ' })).rejects.toThrow('이름');
    await expect(add('test01', { password: '1234567' })).rejects.toThrow('비밀번호');
    expect(db.tables.study_users).toHaveLength(0);
    await add(' Test01 ');
    expect(normalizeLoginId(' Test01 ')).toBe('test01');
    expect((await getAccount(db, 'test01')).name).toBe('시험');
  });

  it('refuses a duplicate id and keeps the first password', async () => {
    await add('test01');
    await expect(add('TEST01', { password: randomUUID() })).rejects.toThrow('이미 있는 아이디입니다.');
    expect(checkPassword(password, (await getAccount(db, 'test01')).passwordHash)).toBe(true);
  });

  it('maps yhkim to the old learner code', () => {
    expect(userCodeOf('yhkim')).toBe('A');
    expect(userCodeOf('test01')).toBe('test01');
  });

  it('lists accounts without hashes and changes password and state', async () => {
    await createAccount(db, { loginId: 'later', name: '나중', password }, 2);
    await createAccount(db, { loginId: 'yhkim', name: '먼저', password }, 1);
    expect(await listAccounts(db)).toEqual([
      { id: 'yhkim', name: '먼저', active: true, userCode: 'A', virtual: false },
      { id: 'later', name: '나중', active: true, userCode: 'later', virtual: false },
    ]);
    await setAccountActive(db, 'later', false);
    expect((await getAccount(db, 'later')).active).toBe(false);
    const next = randomUUID();
    await setAccountPassword(db, 'later', next);
    expect(checkPassword(next, (await getAccount(db, 'later')).passwordHash)).toBe(true);
    await expect(setAccountActive(db, 'nobody', false)).rejects.toThrow('계정을 찾을 수 없습니다.');
    await expect(setAccountPassword(db, 'later', 'short')).rejects.toThrow('비밀번호');
  });
});
