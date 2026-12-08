/**
 * Confluence Cloud (강의일지) read helpers — server-only.
 */

export const DEFAULT_CONFLUENCE_BASE_URL = 'https://okestro.atlassian.net';
export const DEFAULT_CONFLUENCE_SPACE_KEY = 'rDzwjbV6p8qL';
/** Phase 0 confirmed: 「02. 강의일지 폴더」 */
export const DEFAULT_LECTURE_FOLDER_ID = '1867843025';
/** 「회의록」 폴더 (강의일지 하단 메뉴) */
export const DEFAULT_MEETING_FOLDER_ID = '3580297995';

/**
 * @param {NodeJS.ProcessEnv | Record<string, string | undefined>} [env]
 */
export function resolveConfluenceConfig(env = process.env) {
  const baseUrl = String(env.CONFLUENCE_BASE_URL || DEFAULT_CONFLUENCE_BASE_URL)
    .trim()
    .replace(/\/$/, '');
  const email = String(env.CONFLUENCE_EMAIL || '').trim();
  const apiToken = String(env.CONFLUENCE_API_TOKEN || '').trim();
  const folderId = String(
    env.CONFLUENCE_LECTURE_FOLDER_ID || DEFAULT_LECTURE_FOLDER_ID
  ).trim();
  const meetingFolderId = String(
    env.CONFLUENCE_MEETING_FOLDER_ID || DEFAULT_MEETING_FOLDER_ID
  ).trim();
  const parentType = String(env.CONFLUENCE_LECTURE_PARENT_TYPE || 'folder')
    .trim()
    .toLowerCase();
  const spaceKey = String(env.CONFLUENCE_SPACE_KEY || DEFAULT_CONFLUENCE_SPACE_KEY).trim();

  const configured = Boolean(email && apiToken && folderId);
  return {
    baseUrl,
    email,
    apiToken,
    folderId,
    meetingFolderId,
    parentType: parentType === 'page' ? 'page' : 'folder',
    spaceKey,
    configured,
  };
}

/** @param {string} email @param {string} apiToken */
export function buildBasicAuthHeader(email, apiToken) {
  const raw = `${email}:${apiToken}`;
  const encoded =
    typeof Buffer !== 'undefined'
      ? Buffer.from(raw, 'utf8').toString('base64')
      : btoa(raw);
  return `Basic ${encoded}`;
}

/**
 * @param {{ baseUrl: string, spaceKey: string, type: string, id: string }} opts
 */
export function buildWebUiUrl({ baseUrl, spaceKey, type, id }) {
  const root = `${baseUrl.replace(/\/$/, '')}/wiki/spaces/${encodeURIComponent(spaceKey)}`;
  if (type === 'page') return `${root}/pages/${id}`;
  if (type === 'folder') return `${root}/folder/${id}`;
  return `${root}`;
}

/** @param {unknown} raw */
export function sanitizeContentId(raw) {
  const id = String(raw ?? '').trim();
  if (!/^\d{1,20}$/.test(id)) return '';
  return id;
}

/**
 * Ensure ad-hoc parentId requests stay inside the configured lecture root.
 * @param {{
 *   config: ReturnType<typeof resolveConfluenceConfig>,
 *   parentId: string,
 *   parentType: 'folder' | 'page',
 *   fetchImpl?: typeof fetch,
 * }} opts
 */
export async function assertContentInLectureScope({
  config,
  parentId,
  parentType,
  fetchImpl = fetch,
}) {
  const id = sanitizeContentId(parentId);
  const rootId = sanitizeContentId(config.folderId);
  if (!id || !rootId) {
    const err = new Error('Invalid parentId');
    err.status = 400;
    throw err;
  }
  if (id === rootId) return;

  const kind = parentType === 'page' ? 'page' : 'folder';
  const path =
    kind === 'page'
      ? `/wiki/api/v2/pages/${id}/ancestors`
      : `/wiki/api/v2/folders/${id}/ancestors`;
  const url = new URL(path, `${config.baseUrl}/`);
  url.searchParams.set('limit', '250');

  const upstream = await fetchImpl(url.toString(), {
    headers: {
      Authorization: buildBasicAuthHeader(config.email, config.apiToken),
      Accept: 'application/json',
    },
  });

  const text = await upstream.text();
  let data;
  try {
    data = text ? JSON.parse(text) : null;
  } catch {
    data = null;
  }

  if (!upstream.ok) {
    const message =
      (data && (data.message || data.errorMessage || data.error)) ||
      `Confluence API error (${upstream.status})`;
    const err = new Error(String(message));
    err.status = upstream.status;
    err.upstream = data;
    throw err;
  }

  const ancestors = Array.isArray(data?.results) ? data.results : [];
  const isInScope = ancestors.some((row) => String(row?.id ?? '').trim() === rootId);
  if (!isInScope) {
    const err = new Error('Requested Confluence parent is outside the lecture journal root.');
    err.status = 403;
    throw err;
  }
}

/**
 * @param {Record<string, unknown>} item
 * @param {{ baseUrl: string, spaceKey: string }} ctx
 */
export function normalizeChildItem(item, ctx) {
  const id = String(item?.id ?? '').trim();
  const type = String(item?.type ?? '').trim().toLowerCase() || 'page';
  const title = String(item?.title ?? '').trim() || '(제목 없음)';
  const status = String(item?.status ?? '').trim() || 'current';
  return {
    id,
    type,
    title,
    status,
    childPosition: item?.childPosition ?? null,
    webUi: id ? buildWebUiUrl({ ...ctx, type, id }) : '',
  };
}

/**
 * @param {{
 *   config: ReturnType<typeof resolveConfluenceConfig>,
 *   parentId: string,
 *   parentType: 'folder' | 'page',
 *   limit?: number,
 *   fetchImpl?: typeof fetch,
 * }} opts
 */
export async function fetchDirectChildren({
  config,
  parentId,
  parentType,
  limit = 50,
  fetchImpl = fetch,
}) {
  const id = sanitizeContentId(parentId);
  if (!id) {
    const err = new Error('Invalid parentId');
    err.status = 400;
    throw err;
  }
  const kind = parentType === 'page' ? 'page' : 'folder';
  const path =
    kind === 'page'
      ? `/wiki/api/v2/pages/${id}/direct-children`
      : `/wiki/api/v2/folders/${id}/direct-children`;
  const url = new URL(path, `${config.baseUrl}/`);
  url.searchParams.set('limit', String(Math.min(Math.max(limit, 1), 250)));

  const upstream = await fetchImpl(url.toString(), {
    headers: {
      Authorization: buildBasicAuthHeader(config.email, config.apiToken),
      Accept: 'application/json',
    },
  });

  const text = await upstream.text();
  let data;
  try {
    data = text ? JSON.parse(text) : null;
  } catch {
    data = null;
  }

  if (!upstream.ok) {
    const message =
      (data && (data.message || data.errorMessage || data.error)) ||
      `Confluence API error (${upstream.status})`;
    const err = new Error(String(message));
    err.status = upstream.status;
    err.upstream = data;
    throw err;
  }

  const results = Array.isArray(data?.results) ? data.results : [];
  const ctx = { baseUrl: config.baseUrl, spaceKey: config.spaceKey };
  return {
    parentId: id,
    parentType: kind,
    items: results.map((row) => normalizeChildItem(row, ctx)),
  };
}

/* ───────── 이전 일지 복사 (쓰기) ───────── */

const YEAR_FOLDER_SUFFIX = '년 강의일지';

function httpError(status, message) {
  const err = new Error(message);
  err.status = status;
  return err;
}

async function confluenceJson(config, fetchImpl, path, { method = 'GET', body, query } = {}) {
  const url = new URL(path, `${config.baseUrl}/`);
  for (const [k, v] of Object.entries(query || {})) url.searchParams.set(k, String(v));
  const upstream = await fetchImpl(url.toString(), {
    method,
    headers: {
      Authorization: buildBasicAuthHeader(config.email, config.apiToken),
      Accept: 'application/json',
      ...(body ? { 'Content-Type': 'application/json' } : {}),
    },
    ...(body ? { body: JSON.stringify(body) } : {}),
  });
  const text = await upstream.text();
  let data;
  try {
    data = text ? JSON.parse(text) : null;
  } catch {
    data = null;
  }
  if (!upstream.ok) {
    const message =
      (data && (data.message || data.errorMessage || data.error)) ||
      `Confluence API error (${upstream.status})`;
    const err = httpError(upstream.status, String(message));
    err.upstream = data;
    throw err;
  }
  return data;
}

/** 'YYYY-MM-DD' → { yy, mm, yymmdd } (실제 달력에 있는 날짜만) */
export function parseLectureDate(raw) {
  const m = /^(\d{4})-(\d{2})-(\d{2})$/.exec(String(raw ?? '').trim());
  if (!m) return null;
  const [y, mo, d] = [Number(m[1]), Number(m[2]), Number(m[3])];
  const date = new Date(Date.UTC(y, mo - 1, d));
  if (date.getUTCFullYear() !== y || date.getUTCMonth() !== mo - 1 || date.getUTCDate() !== d) return null;
  const yy = String(y).slice(-2);
  return { yy, mm: m[2], yymmdd: `${yy}${m[2]}${m[3]}` };
}

function cleanPart(raw, max) {
  const text = String(raw ?? '')
    // eslint-disable-next-line no-control-regex -- 제목에 제어문자는 넣지 않는다
    .replace(/[\u0000-\u001f\u007f]/g, ' ')
    .replace(/[_\s]+/g, ' ')
    .trim();
  return text.length > 0 && text.length <= max ? text : '';
}

/**
 * 새 일지 제목: YYMMDD_작성자_대상_제목
 * @returns {{ ok: true, title: string, yy: string, mm: string } | { ok: false, message: string }}
 */
export function buildLectureJournalTitle({ date, author, target, subject }) {
  const parsed = parseLectureDate(date);
  if (!parsed) return { ok: false, message: '교육일자가 올바르지 않습니다.' };
  const a = cleanPart(author, 20);
  const t = cleanPart(target, 30);
  const s = cleanPart(subject, 100);
  if (!a) return { ok: false, message: '작성자를 입력해 주세요.' };
  if (!t) return { ok: false, message: '교육 대상을 입력해 주세요.' };
  if (!s) return { ok: false, message: '교육 제목을 입력해 주세요.' };
  return { ok: true, title: `${parsed.yymmdd}_${a}_${t}_${s}`, yy: parsed.yy, mm: parsed.mm };
}

/**
 * 폴더 아래에서 제목이 같은 폴더를 찾는다. 없으면 null.
 */
async function findChildFolder({ config, fetchImpl, parentId, parentType, title }) {
  const listed = await fetchDirectChildren({ config, parentId, parentType, limit: 250, fetchImpl });
  return listed.items.find((i) => i.type === 'folder' && i.title === title) || null;
}

async function createFolder({ config, fetchImpl, spaceId, parentId, title }) {
  const created = await confluenceJson(config, fetchImpl, '/wiki/api/v2/folders', {
    method: 'POST',
    body: { spaceId, title, parentId },
  });
  const id = sanitizeContentId(created?.id);
  if (!id) throw httpError(502, 'Confluence 폴더를 만들지 못했습니다.');
  return id;
}

/**
 * 이전 일지(sourceId)의 본문을 복사해 해당 연·월 폴더 아래에 새 페이지로 만든다.
 * 연·월 폴더가 없으면 만든다. 첨부파일은 복사하지 않는다.
 * @param {{
 *   config: ReturnType<typeof resolveConfluenceConfig>,
 *   sourceId: string,
 *   date: string, author: string, target: string, subject: string,
 *   fetchImpl?: typeof fetch,
 * }} opts
 */
export async function copyLectureJournal({ config, sourceId, date, author, target, subject, fetchImpl = fetch }) {
  const id = sanitizeContentId(sourceId);
  if (!id) throw httpError(400, 'Invalid sourceId');
  const built = buildLectureJournalTitle({ date, author, target, subject });
  if (!built.ok) throw httpError(400, built.message);

  // 원본은 강의일지 루트 아래 페이지여야 한다.
  await assertContentInLectureScope({ config, parentId: id, parentType: 'page', fetchImpl });
  const source = await confluenceJson(config, fetchImpl, `/wiki/api/v2/pages/${id}`, {
    query: { 'body-format': 'storage' },
  });
  const spaceId = String(source?.spaceId ?? '').trim();
  const bodyValue = source?.body?.storage?.value;
  if (!spaceId || typeof bodyValue !== 'string') throw httpError(502, '원본 일지 본문을 읽지 못했습니다.');

  const yearTitle = `${built.yy}${YEAR_FOLDER_SUFFIX}`;
  const monthTitle = `${built.yy}_${built.mm}월`;

  const yearFolder = await findChildFolder({
    config,
    fetchImpl,
    parentId: config.folderId,
    parentType: config.parentType,
    title: yearTitle,
  });
  const yearId = yearFolder ? yearFolder.id : await createFolder({ config, fetchImpl, spaceId, parentId: config.folderId, title: yearTitle });

  const monthFolder = await findChildFolder({
    config,
    fetchImpl,
    parentId: yearId,
    parentType: 'folder',
    title: monthTitle,
  });
  const monthId = monthFolder ? monthFolder.id : await createFolder({ config, fetchImpl, spaceId, parentId: yearId, title: monthTitle });

  // 같은 월 폴더에 같은 제목이 있으면 만들지 않는다.
  const siblings = await fetchDirectChildren({ config, parentId: monthId, parentType: 'folder', limit: 250, fetchImpl });
  if (siblings.items.some((i) => i.title === built.title)) {
    throw httpError(409, '같은 제목의 일지가 이미 있습니다.');
  }

  let created;
  try {
    created = await confluenceJson(config, fetchImpl, '/wiki/api/v2/pages', {
      method: 'POST',
      body: {
        spaceId,
        status: 'current',
        title: built.title,
        parentId: monthId,
        body: { representation: 'storage', value: bodyValue },
      },
    });
  } catch (e) {
    // Confluence 는 같은 공간 안에서 제목이 겹치면 거절한다(다른 폴더의 일지 포함).
    if (e.status === 400 && /title/i.test(String(e.message))) {
      throw httpError(409, '같은 제목의 페이지가 Confluence 에 이미 있습니다. 제목을 조금 바꿔 주세요.');
    }
    throw e;
  }
  const newId = sanitizeContentId(created?.id);
  if (!newId) throw httpError(502, 'Confluence 페이지를 만들지 못했습니다.');
  return {
    id: newId,
    title: built.title,
    monthFolderId: monthId,
    webUi: buildWebUiUrl({ baseUrl: config.baseUrl, spaceKey: config.spaceKey, type: 'page', id: newId }),
  };
}
