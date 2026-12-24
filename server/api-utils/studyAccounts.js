/**
 * 학습실 수강생 계정. study_users(id = 로그인 아이디, data jsonb)를 서버만 읽고 쓴다.
 * 비밀번호는 계정별 salt 를 쓴 scrypt 해시만 저장한다.
 */
import crypto from 'node:crypto';

const TABLE = 'study_users';
const ID_RE = /^[a-z0-9_-]{3,20}$/;
/** 계정이 생기기 전부터 쓰던 학습 기록 코드. */
const LEGACY_CODES = { yhkim: 'A' };

export const normalizeLoginId = (value) => String(value || '').trim().toLowerCase();
export const userCodeOf = (loginId) => (Object.hasOwn(LEGACY_CODES, loginId) ? LEGACY_CODES[loginId] : loginId);

const derive = (password, salt) => crypto.scryptSync(String(password), salt, 32);

export function hashPassword(password) {
  const salt = crypto.randomBytes(16);
  return `${salt.toString('base64url')}:${derive(password, salt).toString('base64url')}`;
}

// 계정이 없어도 같은 계산을 해서, 응답 시간으로 아이디 유무를 알 수 없게 한다.
const DUMMY = hashPassword(crypto.randomBytes(16).toString('base64url'));

export function checkPassword(password, stored) {
  const [salt, hash] = String(stored || DUMMY).split(':');
  const expected = Buffer.from(hash || '', 'base64url');
  const actual = derive(password || '', Buffer.from(salt, 'base64url'));
  const same = expected.length === actual.length && crypto.timingSafeEqual(expected, actual);
  return Boolean(stored) && same;
}

function unwrap({ data, error }) {
  if (error) throw new TypeError(error.message || String(error));
  return data;
}

function validPassword(password) {
  if (typeof password !== 'string' || password.length < 8 || password.length > 200) {
    throw new Error('비밀번호는 8자 이상이어야 합니다.');
  }
  return password;
}

export async function getAccount(client, loginId) {
  return unwrap(await client.from(TABLE).select('data').eq('id', loginId))?.[0]?.data || null;
}

export async function listAccounts(client) {
  const rows = unwrap(await client.from(TABLE).select('data')) || [];
  return rows
    .map((r) => r.data)
    .sort((a, b) => a.createdAt - b.createdAt)
    .map(({ id, name, active, passwordHash }) => ({ id, name, active, userCode: userCodeOf(id), virtual: !passwordHash }));
}

/** virtual 이 true 면 비밀번호 없는 시험 계정을 만든다. 해시가 없어 로그인할 수 없다. */
export async function createAccount(client, { loginId, name, password, virtual } = {}, now = Date.now()) {
  const id = normalizeLoginId(loginId);
  if (!ID_RE.test(id) || id === 'admin') {
    throw new Error('아이디는 영문 소문자, 숫자, _, - 로 3~20자여야 합니다(admin 은 쓸 수 없습니다).');
  }
  const label = String(name || '').trim();
  if (!label || label.length > 30) throw new Error('이름은 1~30자로 입력해 주세요.');
  const credentials = virtual === true ? {} : { passwordHash: hashPassword(validPassword(password)) };
  const data = { id, name: label, ...credentials, active: true, createdAt: now };
  const { error } = await client.from(TABLE).insert([{ id, data }]);
  if (error?.code === '23505') throw new Error('이미 있는 아이디입니다.');
  unwrap({ error });
  return id;
}

async function change(client, loginId, patch) {
  const account = await getAccount(client, loginId);
  if (!account) throw new Error('계정을 찾을 수 없습니다.');
  unwrap(await client.from(TABLE).update({ data: { ...account, ...patch } }).eq('id', account.id));
}

export const setAccountPassword = async (client, loginId, password) =>
  change(client, loginId, { passwordHash: hashPassword(validPassword(password)) });

// 중지한 때를 남겨 두면, 다시 사용해도 중지 전의 로그인 쿠키는 살아나지 않는다.
export const setAccountActive = (client, loginId, active) =>
  change(client, loginId, active ? { active: true } : { active: false, stoppedAt: Date.now() });
