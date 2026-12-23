/**
 * 학습실 수강생 로그인 쿠키. 관리자 로그인과 별개의 쿠키를 쓴다.
 * 계정은 studyAccounts.js 가 관리하고, 서버는 요청마다 계정을 다시 읽어 쿠키를 확인한다.
 */
import crypto from 'node:crypto';

const COOKIE = 'tms-study-session';
const TTL_MS = 12 * 60 * 60 * 1000;

const secret = () => String(process.env.TMS_ADMIN_SESSION_SECRET || '').trim();
export const isLearnerLoginConfigured = () => Boolean(secret());

function same(a, b) {
  const left = Buffer.from(String(a));
  const right = Buffer.from(String(b));
  return left.length === right.length && crypto.timingSafeEqual(left, right);
}

// 비밀번호 해시와 중지한 때를 서명에 넣으므로, 비밀번호를 바꾸거나 중지하면 기존 로그인이 끝난다.
const sign = (account, expiresAt) =>
  crypto.createHmac('sha256', secret()).update(`study:${account.id}:${expiresAt}:${account.passwordHash}:${account.stoppedAt || ''}`).digest('base64url');

const cookieText = (value, maxAge) => {
  const secure = process.env.NODE_ENV === 'production' ? '; Secure' : '';
  return `${COOKIE}=${value}; Path=/; HttpOnly; SameSite=Lax; Max-Age=${maxAge}${secure}`;
};

export function createLearnerCookie(account) {
  if (!isLearnerLoginConfigured() || !account) return null;
  const expiresAt = Date.now() + TTL_MS;
  return cookieText(`${account.id}.${expiresAt}.${sign(account, expiresAt)}`, TTL_MS / 1000);
}

export const clearLearnerCookie = () => cookieText('', 0);

/** 쿠키에 적힌 값. 아직 믿을 수 없으므로 계정을 읽은 뒤 isValidLearnerSession 으로 확인한다. */
export function readLearnerCookie(req) {
  const raw = String(req?.headers?.cookie || '').match(new RegExp(`(?:^|;\\s*)${COOKIE}=([^;]*)`))?.[1] || '';
  const [id, expiresAt, signature] = raw.split('.');
  return id && signature && Number(expiresAt) > Date.now() ? { id, expiresAt, signature } : null;
}

export function isValidLearnerSession(session, account) {
  if (!isLearnerLoginConfigured() || !session || !account?.active || account.id !== session.id) return false;
  return same(session.signature, sign(account, session.expiresAt));
}
