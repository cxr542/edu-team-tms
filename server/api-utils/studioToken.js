import { createHmac } from 'node:crypto';

export const STUDIO_TOKEN_TTL_MS = 2 * 60 * 60 * 1000;

/** v1.<expiry ms>.<lowercase hex HMAC-SHA256(secret, "v1.<expiry ms>")> */
export function createStudioToken(secret, expiresAt) {
  const payload = `v1.${expiresAt}`;
  const sig = createHmac('sha256', secret).update(payload).digest('hex');
  return `${payload}.${sig}`;
}
