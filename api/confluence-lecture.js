/**
 * Confluence 강의일지 proxy — 토큰은 서버 환경변수만 사용
 * GET /api/confluence-lecture?action=list&root=lecture|meeting&parentId=&parentType=folder|page
 * POST /api/confluence-lecture {action:'copy', sourceId, date, author, target, subject}
 *   — 이전 강의일지를 복사해 해당 월 폴더에 새 페이지로 만든다 (구성원·관리자만)
 */
import {
  assertContentInLectureScope,
  copyLectureJournal,
  fetchDirectChildren,
  resolveConfluenceConfig,
  sanitizeContentId,
} from '../server/api-utils/confluenceLecture.js';
import { isAllowedPublishOrigin } from '../server/api-utils/publishOrigin.js';
import { hasValidAdminSession } from '../server/api-utils/adminSession.js';
import { clientIp, hashIp } from '../server/api-utils/adminLoginThrottle.js';
import { isAdminRouteReferer, memberCodeFromReferer } from '../server/api-utils/requestScope.js';
import { readJsonBody } from '../server/api-utils/announcementEngagement.js';

function canUse(req) {
  const referer = req.headers.referer || req.headers.origin || '';
  return isAllowedPublishOrigin(referer);
}

/** 쓰기: 허용 origin + (관리자 세션이 있는 /admin 화면 또는 구성원 전용 URL). Referer 는 인증이 아니므로 관리자는 세션까지 본다. */
export function canWriteLectureJournal(req) {
  const referer = req.headers?.referer || req.headers?.origin || '';
  if (!isAllowedPublishOrigin(referer)) return false;
  if (isAdminRouteReferer(req)) return hasValidAdminSession(req);
  return Boolean(memberCodeFromReferer(req));
}

const COPY_WINDOW_MS = 10 * 60 * 1000;
const COPY_MAX_PER_WINDOW = 10;
const copyLog = new Map(); // ipHash -> number[] (인스턴스 메모리 · 최선 노력)

/** 같은 IP 가 짧은 시간에 너무 많이 만들지 못하게 한다. 허용되면 기록하고 true. */
function allowCopy(req, now = Date.now()) {
  const key = hashIp(clientIp(req));
  const recent = (copyLog.get(key) || []).filter((t) => now - t < COPY_WINDOW_MS);
  if (recent.length >= COPY_MAX_PER_WINDOW) {
    copyLog.set(key, recent);
    return false;
  }
  recent.push(now);
  copyLog.set(key, recent);
  return true;
}

function json(res, status, body) {
  res.statusCode = status;
  res.setHeader('Content-Type', 'application/json; charset=utf-8');
  res.setHeader('Cache-Control', 'no-store');
  res.end(JSON.stringify(body));
}

/**
 * @param {import('http').IncomingMessage} req
 * @param {import('http').ServerResponse} res
 * @param {{
 *   env?: Record<string, string | undefined>,
 *   fetchImpl?: typeof fetch,
 * }} [options]
 */
export default async function handler(req, res, options = {}) {
  if (req.method !== 'GET' && req.method !== 'POST') {
    return json(res, 405, { error: 'Method not allowed' });
  }
  if (!canUse(req)) {
    return json(res, 403, { error: 'Forbidden' });
  }

  const env = options.env || process.env;
  const config = resolveConfluenceConfig(env);

  if (req.method === 'POST') {
    if (!(options.canWrite || canWriteLectureJournal)(req)) {
      return json(res, 403, { error: '일지를 만들 권한이 없습니다. 구성원 또는 관리자 URL에서 이용해 주세요.' });
    }
    if (!config.configured) {
      return json(res, 503, { error: 'Confluence 연동이 설정되지 않았습니다.' });
    }
    const body = await readJsonBody(req);
    if (!body || body.action !== 'copy') {
      return json(res, 400, { error: 'Unsupported action' });
    }
    if (!allowCopy(req)) {
      return json(res, 429, { error: '잠시 뒤에 다시 시도해 주세요. (10분에 10건까지)' });
    }
    try {
      const created = await copyLectureJournal({
        config,
        sourceId: body.sourceId,
        date: body.date,
        author: body.author,
        target: body.target,
        subject: body.subject,
        fetchImpl: options.fetchImpl || fetch,
      });
      return json(res, 200, { ok: true, ...created });
    } catch (e) {
      const status = Number(e?.status) || 500;
      return json(res, status >= 400 && status < 600 ? status : 500, {
        error: e?.message || 'Proxy error',
      });
    }
  }

  if (!config.configured) {
    return json(res, 503, {
      available: false,
      message:
        'CONFLUENCE_EMAIL / CONFLUENCE_API_TOKEN 이 설정되지 않았습니다.',
      items: [],
    });
  }

  const url = new URL(req.url, `http://${req.headers.host || 'localhost'}`);
  const action = (url.searchParams.get('action') || 'list').trim().toLowerCase();
  if (action !== 'list') {
    return json(res, 400, { error: 'Unsupported action', available: false, items: [] });
  }

  // root=meeting → 「회의록」 폴더, 그 외 → 「02. 강의일지 폴더」
  const isMeeting = (url.searchParams.get('root') || '').trim().toLowerCase() === 'meeting';
  const rootFolderId = isMeeting ? config.meetingFolderId : config.folderId;
  const scopedConfig = { ...config, folderId: rootFolderId };

  const rawParentId = url.searchParams.get('parentId');
  const requestedId = sanitizeContentId(rawParentId);
  if (rawParentId != null && String(rawParentId).trim() !== '' && !requestedId) {
    return json(res, 400, { error: 'Invalid parentId', available: false, items: [] });
  }
  const parentId = requestedId || rootFolderId;
  const rawType = (url.searchParams.get('parentType') || '').trim().toLowerCase();
  const parentType =
    rawType === 'page' || rawType === 'folder'
      ? rawType
      : requestedId
        ? 'folder'
        : isMeeting
          ? 'folder'
          : config.parentType;
  const fetchImpl = options.fetchImpl || fetch;

  try {
    if (requestedId) {
      await assertContentInLectureScope({
        config: scopedConfig,
        parentId,
        parentType,
        fetchImpl,
      });
    }
    const listed = await fetchDirectChildren({
      config,
      parentId,
      parentType,
      fetchImpl,
    });
    return json(res, 200, {
      available: true,
      rootFolderId,
      spaceKey: config.spaceKey,
      baseUrl: config.baseUrl,
      ...listed,
    });
  } catch (e) {
    const status = Number(e?.status) || 500;
    if (status === 400) {
      return json(res, 400, { error: e.message || 'Bad request', available: false, items: [] });
    }
    return json(res, status >= 400 && status < 600 ? status : 500, {
      available: false,
      error: e.message || 'Proxy error',
      items: [],
    });
  }
}
