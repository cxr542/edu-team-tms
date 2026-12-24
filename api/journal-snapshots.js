import { createClient } from '@supabase/supabase-js';
import { hasValidAdminSession } from '../server/api-utils/adminSession.js';
import { isAllowedPublishOrigin } from '../server/api-utils/publishOrigin.js';
import {
  isAdminRouteReferer,
  isSameMemberRouteReferer,
  memberCodeFromReferer,
} from '../server/api-utils/requestScope.js';
import { isMemberJournalEmpty } from '../src/utils/journalCloudSnapshot.js';
import { mergeJournalSlices } from '../src/utils/journalDayMerge.js';
import { mergeKpiApprovalSlices } from '../src/utils/journalKpiApprovalSlice.js';
import { normalizeMemberJournalSlice } from '../src/utils/journalMemberStore.js';

const JOURNAL_SNAPSHOTS_TABLE = 'journal_snapshots';
const SYNC_EVENTS_TABLE = 'sync_events';
const PAYLOAD_VERSION = 1;
const TEAM_MEMBER_CODES = ['A', 'B', 'C'];
const JOURNAL_SYNC_EVENT_SOURCE = 'journal';
const JOURNAL_SYNC_EVENT_TYPE = 'snapshot_updated';
const MAX_CLIENT_UPDATED_AT_FUTURE_MS = 5 * 60 * 1000;

function json(res, status, body) {
  res.statusCode = status;
  res.setHeader('Content-Type', 'application/json; charset=utf-8');
  res.end(JSON.stringify(body));
}

function getServiceClient() {
  const url = String(process.env.SUPABASE_URL || process.env.VITE_SUPABASE_URL || '').trim();
  const serviceRoleKey = String(process.env.SUPABASE_SERVICE_ROLE_KEY || '').trim();
  if (!url || !serviceRoleKey) return null;
  return createClient(url, serviceRoleKey, {
    auth: { persistSession: false, autoRefreshToken: false },
  });
}

function canUseAdminWrite(req) {
  const referer = req.headers.referer || req.headers.origin || '';
  if (!isAllowedPublishOrigin(referer)) return false;
  if (!isAdminRouteReferer(req)) return false;
  return hasValidAdminSession(req);
}

function normalizeMemberCode(value) {
  return String(value || '').trim();
}

/**
 * J7b: admin-session (/admin) or same-member referer (B/C team-share dual-write).
 * @returns {{ ok: true, mode: 'admin'|'member' } | { ok: false, status: number, message: string, kind?: string }}
 */
export function resolveJournalSnapshotsAccess(req, memberCode) {
  const referer = req.headers.referer || req.headers.origin || '';
  if (!isAllowedPublishOrigin(referer)) {
    return {
      ok: false,
      status: 403,
      kind: 'origin',
      message: '허용되지 않은 origin 입니다.',
    };
  }

  if (canUseAdminWrite(req)) {
    return { ok: true, mode: 'admin' };
  }

  // /admin without a valid session must not fall through to the member path.
  if (isAdminRouteReferer(req)) {
    return {
      ok: false,
      status: 403,
      kind: 'admin',
      message: '관리자 세션이 필요합니다. /admin 에서 비밀번호를 다시 입력하세요.',
    };
  }

  const code = normalizeMemberCode(memberCode);
  if (!code) {
    return {
      ok: false,
      status: 400,
      kind: 'member-code',
      message: 'memberCode is required.',
    };
  }

  if (!isSameMemberRouteReferer(req, code)) {
    return {
      ok: false,
      status: 403,
      kind: 'member',
      message: '현재 구성원 URL과 다른 일지는 접근할 수 없습니다.',
    };
  }

  return { ok: true, mode: 'member' };
}

/**
 * J7c: team read for peer pull — admin-session or any A/B/C member referer.
 * Write path remains own-member-only (resolveJournalSnapshotsAccess).
 */
export function resolveJournalSnapshotsTeamReadAccess(req) {
  const referer = req.headers.referer || req.headers.origin || '';
  if (!isAllowedPublishOrigin(referer)) {
    return {
      ok: false,
      status: 403,
      kind: 'origin',
      message: '허용되지 않은 origin 입니다.',
    };
  }

  if (canUseAdminWrite(req)) {
    return { ok: true, mode: 'admin' };
  }

  if (isAdminRouteReferer(req)) {
    return {
      ok: false,
      status: 403,
      kind: 'admin',
      message: '관리자 세션이 필요합니다. /admin 에서 비밀번호를 다시 입력하세요.',
    };
  }

  if (memberCodeFromReferer(req)) {
    return { ok: true, mode: 'member' };
  }

  return {
    ok: false,
    status: 403,
    kind: 'member',
    message: '구성원 URL 또는 관리자 세션이 필요합니다.',
  };
}

/** Reject empty journal slices so team share cannot wipe a remote row. */
export function isEmptyJournalSnapshotPayload(payload) {
  return isMemberJournalEmpty(payload);
}

function normalizeSnapshotRow(row) {
  if (!row || typeof row !== 'object') return null;
  const memberCode = normalizeMemberCode(row.member_code || row.memberCode);
  if (!memberCode) return null;
  return {
    member_code: memberCode,
    payload: row.payload ?? null,
    payload_version: Number(row.payload_version || row.payloadVersion || PAYLOAD_VERSION) || PAYLOAD_VERSION,
    updated_at: row.updated_at || row.updatedAt || null,
  };
}

export function isSnapshotWriteStale(currentUpdatedAt, clientUpdatedAt) {
  if (!currentUpdatedAt) return false;
  if (!clientUpdatedAt) return true;
  const currentMs = new Date(currentUpdatedAt).getTime();
  const clientMs = new Date(clientUpdatedAt).getTime();
  if (!Number.isFinite(currentMs)) return false;
  if (!Number.isFinite(clientMs)) return true;
  return currentMs > clientMs;
}

export function resolveSnapshotWriteTimestamps(clientUpdatedAt, now = new Date()) {
  const nowMs = now.getTime();
  const serverUpdatedAt = Number.isFinite(nowMs)
    ? now.toISOString()
    : new Date().toISOString();

  if (!clientUpdatedAt) {
    return { ok: true, clientUpdatedAt: null, updatedAt: serverUpdatedAt };
  }

  const clientMs = new Date(clientUpdatedAt).getTime();
  if (!Number.isFinite(clientMs)) {
    return {
      ok: false,
      status: 400,
      message: 'updatedAt must be a valid ISO timestamp.',
    };
  }

  if (clientMs > nowMs + MAX_CLIENT_UPDATED_AT_FUTURE_MS) {
    return {
      ok: false,
      status: 400,
      message: 'updatedAt is too far in the future.',
    };
  }

  const effectiveUpdatedAt = new Date(Math.min(clientMs, nowMs)).toISOString();
  return {
    ok: true,
    clientUpdatedAt: effectiveUpdatedAt,
    updatedAt: effectiveUpdatedAt,
  };
}

function isUniqueViolation(error) {
  if (!error) return false;
  if (error.code === '23505') return true;
  return /duplicate|unique/i.test(String(error.message || ''));
}

async function readSnapshotRow(client, memberCode) {
  const { data, error } = await client
    .from(JOURNAL_SNAPSHOTS_TABLE)
    .select('member_code, payload, payload_version, updated_at')
    .eq('member_code', memberCode)
    .maybeSingle();
  return { row: normalizeSnapshotRow(data), error };
}

function mergeSnapshotPayloadForWrite(payload, currentPayload, memberCode) {
  const incomingSlice = normalizeMemberJournalSlice(payload);
  const currentSlice = normalizeMemberJournalSlice(currentPayload);
  const mergedApproval = mergeKpiApprovalSlices(
    currentSlice.kpiApproval,
    incomingSlice.kpiApproval,
    memberCode
  );
  const nextPayload = payload && typeof payload === 'object' && !Array.isArray(payload)
    ? { ...payload }
    : incomingSlice;

  if (mergedApproval) {
    nextPayload.kpiApproval = mergedApproval;
  } else {
    delete nextPayload.kpiApproval;
  }

  return nextPayload;
}

const CLIENT_OUTDATED_MESSAGE =
  '일지 화면이 업데이트되었습니다. 새로고침한 뒤 다시 저장해 주세요.';
const WRITE_RACE_MESSAGE =
  'Supabase에 더 최신 업무일지 스냅샷이 있습니다. 최신 원격 상태를 확인한 뒤 다시 저장해 주세요.';
const MERGE_ATTEMPTS = 2;

/** 현재 행을 읽은 뒤에만 쓴다. lost=true면 그 사이 다른 저장이 끼어든 것. */
async function writeRow(client, { memberCode, current, payload, updatedAt }) {
  const values = { payload, payload_version: PAYLOAD_VERSION, updated_at: updatedAt };
  const columns = 'member_code, payload, payload_version, updated_at';
  let result;

  if (!current) {
    result = await client
      .from(JOURNAL_SNAPSHOTS_TABLE)
      .insert({ member_code: memberCode, ...values })
      .select(columns)
      .single();
    if (isUniqueViolation(result.error)) return { lost: true };
  } else {
    let query = client.from(JOURNAL_SNAPSHOTS_TABLE).update(values).eq('member_code', memberCode);
    query = current.updated_at == null
      ? query.is('updated_at', null)
      : query.eq('updated_at', current.updated_at);
    result = await query.select(columns).maybeSingle();
    if (!result.error && !result.data) return { lost: true };
  }

  if (result.error) return { error: result.error };
  return { row: normalizeSnapshotRow(result.data) };
}

/** 항목별 3자 병합 후 저장. 낙관적 잠금에 지면 다시 읽어 한 번 더 병합한다. */
async function writeMergedSnapshot(client, { memberCode, payload, base }) {
  let latest = null;
  for (let attempt = 0; attempt < MERGE_ATTEMPTS; attempt += 1) {
    const { row: current, error: readError } = await readSnapshotRow(client, memberCode);
    if (readError) return { ok: false, status: 'error', message: readError.message };
    latest = current;

    const merged = mergeJournalSlices({
      base,
      mine: normalizeMemberJournalSlice(payload),
      server: normalizeMemberJournalSlice(current?.payload),
    });
    const written = await writeRow(client, {
      memberCode,
      current,
      payload: {
        ...mergeSnapshotPayloadForWrite(payload, current?.payload, memberCode),
        ...merged.slice,
      },
      // 병합 결과는 새 버전이므로 서버 시각을 쓴다.
      updatedAt: new Date().toISOString(),
    });

    if (written.error) return { ok: false, status: 'error', message: written.error.message };
    if (!written.lost) return { ok: true, data: written.row, conflicts: merged.conflicts };
  }

  const raced = await readSnapshotRow(client, memberCode);
  return { ok: false, status: 'conflict', message: WRITE_RACE_MESSAGE, data: raced.row || latest };
}

/** 병합을 모르는 옛 화면은 행이 없을 때만 만들 수 있다. */
async function insertLegacySnapshot(client, { memberCode, payload, updatedAt }) {
  const { row: current, error: readError } = await readSnapshotRow(client, memberCode);
  if (readError) return { ok: false, status: 'error', message: readError.message };
  if (current) return { ok: false, status: 'client-outdated', message: CLIENT_OUTDATED_MESSAGE };

  const written = await writeRow(client, {
    memberCode,
    current: null,
    payload: mergeSnapshotPayloadForWrite(payload, null, memberCode),
    updatedAt,
  });
  if (written.error) return { ok: false, status: 'error', message: written.error.message };
  if (written.lost) return { ok: false, status: 'client-outdated', message: CLIENT_OUTDATED_MESSAGE };
  return { ok: true, data: written.row, conflicts: [] };
}

/**
 * J7e: best-effort audit row. Never fails the journal upsert.
 * payload holds only { updated_at } — not the journal body.
 */
export async function recordJournalSyncEvent(client, { memberCode, updatedAt } = {}) {
  const code = normalizeMemberCode(memberCode);
  if (!client || !code) return { ok: false, skipped: true };

  try {
    const { error } = await client.from(SYNC_EVENTS_TABLE).insert({
      source: JOURNAL_SYNC_EVENT_SOURCE,
      member_code: code,
      event_type: JOURNAL_SYNC_EVENT_TYPE,
      payload: updatedAt ? { updated_at: updatedAt } : {},
    });
    if (error) {
      return { ok: false, message: error.message };
    }
    return { ok: true };
  } catch (error) {
    return {
      ok: false,
      message: error instanceof Error ? error.message : 'sync_events insert failed',
    };
  }
}

function forbiddenMessage(access) {
  if (access.kind === 'member' || access.kind === 'origin') return access.message;
  return access.message || '관리자 세션이 필요합니다. /admin 에서 비밀번호를 다시 입력하세요.';
}

export default async function handler(req, res) {
  const client = getServiceClient();
  if (!client) {
    return json(res, 501, {
      ok: false,
      status: 'disabled',
      message: 'Supabase service role is not configured on the server.',
    });
  }

  if (req.method === 'GET') {
    const scope = String(req.query?.scope || '').trim().toLowerCase();

    if (scope === 'team') {
      const access = resolveJournalSnapshotsTeamReadAccess(req);
      if (!access.ok) {
        return json(res, access.status, {
          ok: false,
          status: access.status === 400 ? 'error' : 'forbidden',
          message: forbiddenMessage(access),
        });
      }

      try {
        const { data, error } = await client
          .from(JOURNAL_SNAPSHOTS_TABLE)
          .select('member_code, payload, payload_version, updated_at')
          .in('member_code', TEAM_MEMBER_CODES);

        if (error) {
          return json(res, 500, {
            ok: false,
            status: 'error',
            message: error.message,
          });
        }

        const rows = (Array.isArray(data) ? data : [])
          .map(normalizeSnapshotRow)
          .filter(Boolean);

        if (!rows.length) {
          return json(res, 200, {
            ok: true,
            status: 'empty',
            message: 'No journal snapshots found.',
            data: { rows: [] },
          });
        }

        return json(res, 200, {
          ok: true,
          status: 'ok',
          message: 'Team journal snapshots loaded from Supabase.',
          data: { rows },
        });
      } catch (error) {
        return json(res, 500, {
          ok: false,
          status: 'error',
          message: error instanceof Error ? error.message : 'Team journal snapshot read failed.',
        });
      }
    }

    const memberCode = normalizeMemberCode(req.query?.memberCode);
    const access = resolveJournalSnapshotsAccess(req, memberCode);
    if (!access.ok) {
      return json(res, access.status, {
        ok: false,
        status: access.status === 400 ? 'error' : 'forbidden',
        message: forbiddenMessage(access),
      });
    }

    if (!memberCode) {
      return json(res, 400, {
        ok: false,
        status: 'error',
        message: 'memberCode is required.',
      });
    }

    try {
      const { data, error } = await client
        .from(JOURNAL_SNAPSHOTS_TABLE)
        .select('member_code, payload, payload_version, updated_at')
        .eq('member_code', memberCode)
        .maybeSingle();

      if (error) {
        return json(res, 500, {
          ok: false,
          status: 'error',
          message: error.message,
        });
      }

      if (!data) {
        return json(res, 200, {
          ok: true,
          status: 'empty',
          message: 'Journal snapshot was not found.',
          data: null,
        });
      }

      return json(res, 200, {
        ok: true,
        status: 'ok',
        message: 'Journal snapshot loaded from Supabase.',
        data: normalizeSnapshotRow(data),
      });
    } catch (error) {
      return json(res, 500, {
        ok: false,
        status: 'error',
        message: error instanceof Error ? error.message : 'Journal snapshot read failed.',
      });
    }
  }

  if (req.method === 'POST') {
    const memberCode = normalizeMemberCode(req.body?.memberCode);
    const payload = req.body?.payload;
    const clientUpdatedAt = typeof req.body?.updatedAt === 'string' ? req.body.updatedAt : null;

    const access = resolveJournalSnapshotsAccess(req, memberCode);
    if (!access.ok) {
      return json(res, access.status, {
        ok: false,
        status: access.status === 400 ? 'error' : 'forbidden',
        message: forbiddenMessage(access),
      });
    }

    if (!memberCode) {
      return json(res, 400, {
        ok: false,
        status: 'error',
        message: 'memberCode is required.',
      });
    }

    if (payload == null) {
      return json(res, 400, {
        ok: false,
        status: 'error',
        message: 'payload is required.',
      });
    }

    const timestamps = resolveSnapshotWriteTimestamps(clientUpdatedAt);
    if (!timestamps.ok) {
      return json(res, timestamps.status, {
        ok: false,
        status: 'invalid-updated-at',
        message: timestamps.message,
      });
    }

    if (isEmptyJournalSnapshotPayload(payload)) {
      return json(res, 400, {
        ok: false,
        status: 'empty-payload',
        message: '빈 일지로는 원격 스냅샷을 덮어쓸 수 없습니다.',
      });
    }

    try {
      const base = req.body?.base && typeof req.body.base === 'object' ? req.body.base : null;
      const writeResult = req.body?.mergeVersion === 1
        ? await writeMergedSnapshot(client, { memberCode, payload, base })
        : await insertLegacySnapshot(client, { memberCode, payload, updatedAt: timestamps.updatedAt });

      if (!writeResult.ok) {
        const statusCode = writeResult.status === 'error' ? 500 : 409;
        return json(res, statusCode, {
          ok: false,
          status: writeResult.status,
          message: writeResult.message,
          ...(writeResult.data ? { data: writeResult.data } : {}),
        });
      }

      // J7e: audit trail only — do not fail the save if sync_events insert fails.
      await recordJournalSyncEvent(client, {
        memberCode,
        updatedAt: writeResult.data?.updated_at || timestamps.updatedAt,
      });

      return json(res, 200, {
        ok: true,
        status: 'ok',
        message: writeResult.message,
        data: writeResult.data,
        conflicts: writeResult.conflicts,
      });
    } catch (error) {
      return json(res, 500, {
        ok: false,
        status: 'error',
        message: error instanceof Error ? error.message : 'Journal snapshot save failed.',
      });
    }
  }

  res.setHeader('Allow', 'GET, POST');
  return json(res, 405, { error: 'method not allowed' });
}
