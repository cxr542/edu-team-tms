/**
 * 참고문서 '강의 가이드' 관리자 쓰기 (service role).
 *  - PUT/DELETE ?docId=  : 숨김/복구 (파일은 그대로, 숨김 목록만 기록)
 *  - POST                : HTML 업로드 (서버에서 정화·마스킹을 다시 적용한 뒤 저장)
 *  - POST {docId, ...}   : 업로드본 수정 (제목·그룹·요약·태그·본문). 본문을 바꾸면 이전 본문 1개를 보관한다
 *  - POST {docId, action:'revert'} : 보관해 둔 이전 본문과 현재 본문을 맞바꾼다 (되돌리기도 되돌릴 수 있다)
 *  - DELETE ?docId=&purge=1 : 업로드본 완전 삭제 (저장소에 포함된 가이드는 삭제 불가)
 *  - POST {submit:true}  : 구성원 제출 (관리자 세션 불필요). '승인 대기' 테이블에만 저장되고 목록에는 안 보인다
 *  - GET                 : 승인 대기 목록 / ?submissionId= 본문 (관리자)
 *  - POST {action:'approve', submissionId} : 승인 → 업로드본으로 공개 (관리자).
 *    같은 제목·그룹의 업로드본이 이미 있으면 새로 만들지 않고 그 가이드의 본문을 교체한다 (이전 본문 1개는 보관)
 *  - DELETE ?submissionId= : 거절·삭제 (관리자)
 * 읽기는 브라우저가 anon 으로 직접 한다 (승인 대기 테이블은 anon 읽기 불가).
 */
import { canUseAdminWrite } from './adminWriteGuard.js';
import { isAllowedPublishOrigin } from './publishOrigin.js';
import { parseQuery, readJsonBody } from './announcementEngagement.js';
import { REFERENCE_DOCS } from '../../src/constants/referenceDocs.js';
import { MAX_GUIDE_HTML_BYTES, processGuideHtml } from '../../src/utils/lectureGuideSanitize.js';
import { RESEARCH_GROUP, normalizeCategory, normalizeTags } from '../../src/utils/referenceDocSearch.js';

const HIDDEN_TABLE = 'reference_doc_hidden';
const UPLOAD_TABLE = 'reference_doc_uploads';
const SUBMISSION_TABLE = 'reference_doc_submissions';
/** 승인 대기가 이만큼 쌓이면 더 받지 않는다 (본인 확인이 없는 제출 경로의 남용 방지). */
export const MAX_PENDING_SUBMISSIONS = 50;
const STATIC_IDS = new Set(REFERENCE_DOCS.filter((d) => d.category === 'lecture' && d.format === 'html').map((d) => d.id));
export const UPLOAD_ID_PREFIX = 'lecture-u-';

function json(res, status, body) {
  res.statusCode = status;
  res.setHeader('Content-Type', 'application/json; charset=utf-8');
  res.end(JSON.stringify(body));
}

const fail = (res, status, message) => json(res, status, { ok: false, status: 'error', message });

async function isUploadedId(client, docId) {
  if (!docId.startsWith(UPLOAD_ID_PREFIX)) return false;
  const { data, error } = await client.from(UPLOAD_TABLE).select('id').eq('id', docId);
  return !error && Array.isArray(data) && data.length > 0;
}

async function isHideable(client, docId) {
  return STATIC_IDS.has(docId) || (await isUploadedId(client, docId));
}

/**
 * 문서 종류·태그 필드. 강의 가이드이고 태그가 없으면 아무 컬럼도 보내지 않아,
 * 종류 컬럼 SQL 을 아직 안 돌렸어도 기존 업로드·제출이 그대로 동작한다.
 */
function kindColumns(category, tags) {
  return category === 'lecture' && tags.length === 0 ? {} : { category, tags };
}

/** 제목·그룹·종류·태그 공통 파싱. 리서치 자료는 그룹을 받지 않는다. */
function readMeta(body, fallback = {}) {
  const category = normalizeCategory(body?.category ?? fallback.category);
  const group = category === 'research' ? RESEARCH_GROUP : String(body?.group ?? fallback.grp ?? '').trim().slice(0, 40);
  const tags = normalizeTags(body?.tags ?? fallback.tags ?? []);
  return { category, group, tags };
}

function newUploadId() {
  return `${UPLOAD_ID_PREFIX}${Date.now().toString(36)}${Math.random().toString(36).slice(2, 6)}`;
}

/** 같은 제목·그룹의 기존 업로드본(저장소 가이드는 제외). 승인 시 교체 대상을 찾는 데 쓴다. */
async function loadUploadIndex(client) {
  const { data, error } = await client.from(UPLOAD_TABLE).select('id, title, grp');
  if (error) return { error, rows: [] };
  return { error: null, rows: data || [] };
}

const sameGuide = (row, title, group) => row.title === title && row.grp === group;

async function handleUpload(req, res, client, body) {
  const title = String(body?.title || '').trim().slice(0, 120);
  const { category, group, tags } = readMeta(body);
  const summary = String(body?.summary || '').trim().slice(0, 200);
  const rawHtml = typeof body?.html === 'string' ? body.html : '';
  if (!title || !group) return fail(res, 400, '제목과 그룹을 입력해 주세요.');
  const invalid = validateHtml(rawHtml);
  if (invalid) return fail(res, 400, invalid);

  const processed = processGuideHtml(rawHtml, { extraDomains: body?.extraDomains });
  if (processed.sizeBytes > MAX_GUIDE_HTML_BYTES) return fail(res, 400, sizeError());

  const id = newUploadId();
  const { error } = await client.from(UPLOAD_TABLE).insert([
    { id, title, grp: group, summary, html: processed.html, size_bytes: processed.sizeBytes, ...kindColumns(category, tags) },
  ]);
  if (error) return fail(res, 500, error.message);
  return json(res, 200, {
    ok: true,
    status: 'ok',
    data: {
      id,
      sizeBytes: processed.sizeBytes,
      removed: processed.sanitize,
      masked: processed.changes.reduce((n, c) => n + c.count, 0),
    },
  });
}

function validateHtml(rawHtml) {
  if (!rawHtml.trim()) return 'HTML 내용이 비어 있습니다.';
  if (!/<(html|body|h1|h2|p|div|table)\b/i.test(rawHtml)) return 'HTML 문서로 보이지 않습니다.';
  return '';
}

const sizeError = () =>
  `HTML 크기는 ${Math.floor(MAX_GUIDE_HTML_BYTES / 1024 / 1024)}MB 이하여야 합니다. (이미지 용량을 줄여 주세요)`;

async function handleUpdate(req, res, client, body) {
  const docId = String(body.docId || '').trim();
  if (!(await isUploadedId(client, docId))) return fail(res, 400, '업로드한 가이드만 수정할 수 있습니다.');
  const { data: rows, error: readError } = await client
    .from(UPLOAD_TABLE)
    .select('id, html, size_bytes, prev_html, prev_size_bytes')
    .eq('id', docId);
  if (readError || !rows?.[0]) return fail(res, 500, readError?.message || '가이드를 불러오지 못했습니다.');
  const cur = rows[0];
  const patch = { updated_at: new Date().toISOString() };

  if (body.action === 'revert') {
    if (!cur.prev_html) return fail(res, 400, '되돌릴 이전 버전이 없습니다.');
    Object.assign(patch, {
      html: cur.prev_html,
      size_bytes: cur.prev_size_bytes,
      prev_html: cur.html,
      prev_size_bytes: cur.size_bytes,
    });
  } else {
    if (body.title !== undefined) {
      const title = String(body.title || '').trim().slice(0, 120);
      if (!title) return fail(res, 400, '제목을 입력해 주세요.');
      patch.title = title;
    }
    if (body.group !== undefined) {
      const group = String(body.group || '').trim().slice(0, 40);
      if (!group) return fail(res, 400, '그룹을 입력해 주세요.');
      patch.grp = group;
    }
    if (body.category !== undefined) {
      // 문서 종류 이동: 리서치 자료는 그룹이 고정이고, 강의 가이드로 옮길 때는 그룹을 반드시 함께 받는다.
      const category = normalizeCategory(body.category);
      if (category === 'research') {
        patch.grp = RESEARCH_GROUP;
      } else if (!patch.grp || patch.grp === RESEARCH_GROUP) {
        return fail(res, 400, '강의 가이드로 옮길 그룹을 입력해 주세요.');
      }
      patch.category = category;
    }
    if (body.tags !== undefined) patch.tags = normalizeTags(body.tags);
    if (body.summary !== undefined) patch.summary = String(body.summary || '').trim().slice(0, 200);
    if (body.html !== undefined) {
      const rawHtml = typeof body.html === 'string' ? body.html : '';
      const invalid = validateHtml(rawHtml);
      if (invalid) return fail(res, 400, invalid);
      const processed = processGuideHtml(rawHtml, { extraDomains: body.extraDomains });
      if (processed.sizeBytes > MAX_GUIDE_HTML_BYTES) return fail(res, 400, sizeError());
      if (processed.html !== cur.html) {
        Object.assign(patch, {
          html: processed.html,
          size_bytes: processed.sizeBytes,
          prev_html: cur.html,
          prev_size_bytes: cur.size_bytes,
        });
      }
    }
  }

  const { error } = await client.from(UPLOAD_TABLE).update(patch).eq('id', docId);
  if (error) return fail(res, 500, error.message);
  return json(res, 200, {
    ok: true,
    status: 'ok',
    data: { id: docId, sizeBytes: patch.size_bytes ?? cur.size_bytes, hasPrevious: Boolean(patch.prev_html ?? cur.prev_html) },
  });
}

function newSubmissionId() {
  return `sub-${Date.now().toString(36)}${Math.random().toString(36).slice(2, 6)}`;
}

/** 구성원 제출: 정화·마스킹 후 '승인 대기' 테이블에만 저장한다. */
async function handleSubmit(req, res, client, body) {
  const origin = req.headers?.referer || req.headers?.origin || '';
  if (!isAllowedPublishOrigin(origin)) return fail(res, 403, '허용되지 않은 접근입니다.');
  const title = String(body?.title || '').trim().slice(0, 120);
  const { category, group, tags } = readMeta(body);
  const summary = String(body?.summary || '').trim().slice(0, 200);
  const submitter = String(body?.submitter || '').trim().slice(0, 40);
  const rawHtml = typeof body?.html === 'string' ? body.html : '';
  if (!title || !group) return fail(res, 400, '제목과 그룹을 입력해 주세요.');
  const invalid = validateHtml(rawHtml);
  if (invalid) return fail(res, 400, invalid);

  const processed = processGuideHtml(rawHtml, { extraDomains: body?.extraDomains });
  if (processed.sizeBytes > MAX_GUIDE_HTML_BYTES) return fail(res, 400, sizeError());

  const pending = await client.from(SUBMISSION_TABLE).select('id');
  if (pending.error) return fail(res, 500, pending.error.message);
  if ((pending.data?.length || 0) >= MAX_PENDING_SUBMISSIONS) {
    return fail(res, 400, '승인 대기 중인 가이드가 너무 많습니다. 관리자에게 문의해 주세요.');
  }

  const id = newSubmissionId();
  const { error } = await client
    .from(SUBMISSION_TABLE)
    .insert([
      {
        id,
        title,
        grp: group,
        summary,
        submitter,
        html: processed.html,
        size_bytes: processed.sizeBytes,
        ...kindColumns(category, tags),
      },
    ]);
  if (error) return fail(res, 500, error.message);
  return json(res, 200, { ok: true, status: 'ok', data: { id } });
}

async function handleListSubmissions(req, res, client) {
  const query = parseQuery(req);
  const submissionId = String(query.submissionId || '').trim();
  if (submissionId) {
    const { data, error } = await client.from(SUBMISSION_TABLE).select('id, html').eq('id', submissionId);
    if (error || !data?.[0]) return fail(res, 404, error?.message || '제출을 찾을 수 없습니다.');
    return json(res, 200, { ok: true, status: 'ok', data: { id: data[0].id, html: data[0].html } });
  }
  const { data, error } = await client
    .from(SUBMISSION_TABLE)
    .select('*')
    .order('created_at', { ascending: true });
  if (error) return fail(res, 500, error.message);
  const index = await loadUploadIndex(client);
  return json(res, 200, {
    ok: true,
    status: 'ok',
    data: (data || []).map((r) => ({
      id: r.id,
      title: r.title,
      group: r.grp,
      replacesId: index.rows.find((u) => sameGuide(u, r.title, r.grp))?.id || '',
      category: normalizeCategory(r.category),
      tags: normalizeTags(r.tags),
      summary: r.summary || '',
      submitter: r.submitter || '',
      sizeBytes: r.size_bytes,
      createdAt: r.created_at,
    })),
  });
}

/** 승인: 제출본을 업로드본으로 옮기고(서버가 한 번 더 정화·마스킹) 대기 항목을 지운다. */
async function handleApprove(req, res, client, body) {
  const submissionId = String(body.submissionId || '').trim();
  const { data, error: readError } = await client.from(SUBMISSION_TABLE).select('*').eq('id', submissionId);
  if (readError || !data?.[0]) return fail(res, 404, readError?.message || '제출을 찾을 수 없습니다.');
  const sub = data[0];
  const title = String(body.title ?? sub.title).trim().slice(0, 120);
  const { category, group, tags } = readMeta(body, sub);
  const summary = String(body.summary ?? sub.summary ?? '').trim().slice(0, 200);
  if (!title || !group) return fail(res, 400, '제목과 그룹을 입력해 주세요.');

  const processed = processGuideHtml(sub.html);
  if (processed.sizeBytes > MAX_GUIDE_HTML_BYTES) return fail(res, 400, sizeError());
  const index = await loadUploadIndex(client);
  if (index.error) return fail(res, 500, index.error.message);
  const target = index.rows.find((u) => sameGuide(u, title, group));
  if (target) return replaceGuide(res, client, target.id, submissionId, { processed, summary, category, tags });

  const id = newUploadId();
  const insert = await client
    .from(UPLOAD_TABLE)
    .insert([
      { id, title, grp: group, summary, html: processed.html, size_bytes: processed.sizeBytes, ...kindColumns(category, tags) },
    ]);
  if (insert.error) return fail(res, 500, insert.error.message);
  const del = await client.from(SUBMISSION_TABLE).delete().eq('id', submissionId);
  if (del.error) return fail(res, 500, del.error.message);
  return json(res, 200, { ok: true, status: 'ok', data: { id, replaced: false } });
}

/** 같은 제목·그룹의 가이드가 있으면 새로 만들지 않고 본문을 교체한다. 바로 이전 본문은 '되돌리기'로 복구할 수 있다. */
async function replaceGuide(res, client, docId, submissionId, { processed, summary, category, tags }) {
  const { data: rows, error: readError } = await client
    .from(UPLOAD_TABLE)
    .select('id, html, size_bytes')
    .eq('id', docId);
  if (readError || !rows?.[0]) return fail(res, 500, readError?.message || '교체할 가이드를 불러오지 못했습니다.');
  const cur = rows[0];
  const patch = { updated_at: new Date().toISOString() };
  if (processed.html !== cur.html) {
    Object.assign(patch, {
      html: processed.html,
      size_bytes: processed.sizeBytes,
      prev_html: cur.html,
      prev_size_bytes: cur.size_bytes,
    });
  }
  if (summary) patch.summary = summary;
  Object.assign(patch, kindColumns(category, tags));
  const update = await client.from(UPLOAD_TABLE).update(patch).eq('id', docId);
  if (update.error) return fail(res, 500, update.error.message);
  const del = await client.from(SUBMISSION_TABLE).delete().eq('id', submissionId);
  if (del.error) return fail(res, 500, del.error.message);
  return json(res, 200, { ok: true, status: 'ok', data: { id: docId, replaced: true } });
}

export async function handleReferenceDocsAdmin(req, res, client) {
  const forbidden = () =>
    json(res, 403, { ok: false, status: 'forbidden', message: '관리자 화면에서만 가이드를 관리할 수 있습니다.' });

  if (req.method === 'POST') {
    const body = await readJsonBody(req);
    // 구성원 제출은 관리자 세션 없이 받되, 승인 대기 테이블에만 쓴다.
    if (body?.submit === true) return handleSubmit(req, res, client, body);
    if (!canUseAdminWrite(req)) return forbidden();
    if (body?.action === 'approve') return handleApprove(req, res, client, body);
    if (body?.docId) return handleUpdate(req, res, client, body);
    return handleUpload(req, res, client, body);
  }

  if (!canUseAdminWrite(req)) return forbidden();

  if (req.method === 'GET') return handleListSubmissions(req, res, client);

  if (req.method === 'PUT') {
    const body = await readJsonBody(req);
    const docId = String(body?.docId || '').trim();
    if (!(await isHideable(client, docId))) return fail(res, 400, '숨길 수 있는 강의 가이드가 아닙니다.');
    const { error } = await client.from(HIDDEN_TABLE).upsert([{ doc_id: docId }], { onConflict: 'doc_id' });
    if (error) return fail(res, 500, error.message);
    return json(res, 200, { ok: true, status: 'ok', data: { docId } });
  }

  if (req.method === 'DELETE') {
    const query = parseQuery(req);
    const submissionId = String(query.submissionId || '').trim();
    if (submissionId) {
      const del = await client.from(SUBMISSION_TABLE).delete().eq('id', submissionId);
      if (del.error) return fail(res, 500, del.error.message);
      return json(res, 200, { ok: true, status: 'ok', data: { id: submissionId } });
    }
    const docId = String(query.docId || '').trim();
    if (String(query.purge || '') === '1') {
      if (!(await isUploadedId(client, docId))) return fail(res, 400, '업로드한 가이드만 삭제할 수 있습니다.');
      const del = await client.from(UPLOAD_TABLE).delete().eq('id', docId);
      if (del.error) return fail(res, 500, del.error.message);
      await client.from(HIDDEN_TABLE).delete().eq('doc_id', docId);
      return json(res, 200, { ok: true, status: 'ok', data: { docId } });
    }
    if (!(await isHideable(client, docId))) return fail(res, 400, '복구할 수 있는 강의 가이드가 아닙니다.');
    const { error } = await client.from(HIDDEN_TABLE).delete().eq('doc_id', docId);
    if (error) return fail(res, 500, error.message);
    return json(res, 200, { ok: true, status: 'ok', data: { docId } });
  }

  res.setHeader('Allow', 'GET, POST, PUT, DELETE');
  return fail(res, 405, 'method not allowed');
}
