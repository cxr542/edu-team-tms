/**
 * 학습실 수강생 로그인. 관리자 로그인과 별개의 비밀번호·쿠키를 쓴다.
 * 수강생을 늘릴 때는 LEARNERS 에 주소를 더하고 TMS_STUDY_PASSWORD_<주소> 환경변수를 넣는다.
 */
import crypto from 'node:crypto';

export const LEARNERS = { yhkim: 'A' };
const COOKIE = 'tms-study-session';
const TTL_MS = 12 * 60 * 60 * 1000;

const env = (name) => String(process.env[name] || '').trim();
const passwordOf = (slug) => (Object.hasOwn(LEARNERS, slug) ? env(`TMS_STUDY_PASSWORD_${slug.toUpperCase()}`) : '');

export const isLearnerLoginConfigured = (slug) => Boolean(passwordOf(slug) && env('TMS_ADMIN_SESSION_SECRET'));

function same(a, b) {
  const left = Buffer.from(String(a));
  const right = Buffer.from(String(b));
  return left.length === right.length && crypto.timingSafeEqual(left, right);
}

export function verifyLearnerPassword(slug, input) {
  return isLearnerLoginConfigured(slug) && same(input || '', passwordOf(slug));
}

// 비밀번호를 서명에 넣으므로 비밀번호를 바꾸면 기존 로그인이 끝난다.
const sign = (slug, expiresAt) =>
  crypto
    .createHmac('sha256', env('TMS_ADMIN_SESSION_SECRET'))
    .update(`study:${slug}:${expiresAt}:${passwordOf(slug)}`)
    .digest('base64url');

export function createLearnerCookie(slug) {
  if (!isLearnerLoginConfigured(slug)) return null;
  const expiresAt = Date.now() + TTL_MS;
  const secure = process.env.NODE_ENV === 'production' ? '; Secure' : '';
  return `${COOKIE}=${slug}.${expiresAt}.${sign(slug, expiresAt)}; Path=/; HttpOnly; SameSite=Lax; Max-Age=${TTL_MS / 1000}${secure}`;
}

export function hasLearnerSession(req, slug) {
  if (!isLearnerLoginConfigured(slug)) return false;
  const raw = String(req?.headers?.cookie || '').match(new RegExp(`(?:^|;\\s*)${COOKIE}=([^;]*)`))?.[1] || '';
  const [owner, expiresAt, signature] = raw.split('.');
  if (owner !== slug || !signature || !(Number(expiresAt) > Date.now())) return false;
  return same(signature, sign(slug, expiresAt));
}
