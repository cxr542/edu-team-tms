import React, { createContext, useCallback, useContext, useEffect, useMemo, useRef } from 'react';
import { prepareSupabaseSave, useWeeklyJournal } from '../hooks/useWeeklyJournal';
import { useImproveProjects } from '../hooks/useImproveProjects';
import { useKpiOperational } from '../hooks/useKpiOperational';
import { computeTeamKpi } from '../utils/computeTeamKpi';
import { JOURNAL_LINKED_MEMBER_CODE } from '../constants/kpiMembers';
import { buildMemberJournalSavePayload } from '../utils/journalSnapshot';
import { saveJournalSnapshotToSupabase } from '../utils/supabaseJournalSnapshot';
import { SUPABASE_MANUAL_MIRROR_ENABLED } from '../constants/supabaseSync';
import {
  JOURNAL_BLOB_POST_DISABLED_MESSAGE,
  JOURNAL_BLOB_POST_ENABLED,
} from '../constants/journalBlobShare';
import { isMemberJournalEmpty } from '../utils/journalCloudSnapshot';

const JournalContext = createContext(null);

export function JournalProvider({
  children,
  readOnly = false,
  autoSyncCloud = false,
  autoMirrorSupabase = false,
}) {
  const kpiApi = useKpiOperational({ readOnly });
  const improveProjectsApi = useImproveProjects({ readOnly });
  const migratedMemos = useRef(false);
  const kpiOperationalRef = useRef(kpiApi.kpiOperational);

  useEffect(() => {
    kpiOperationalRef.current = kpiApi.kpiOperational;
  }, [kpiApi.kpiOperational]);

  const mirrorMemberToSupabase = useCallback(async (memberCode, storeSnapshot) => {
    const code = String(memberCode || '').trim();
    const memberJournal = storeSnapshot?.memberJournals?.[code] || null;
    const payload = buildMemberJournalSavePayload(
      memberJournal,
      kpiOperationalRef.current,
      code
    );
    const prepared = prepareSupabaseSave(storeSnapshot, code, payload);
    const result = await saveJournalSnapshotToSupabase({
      memberCode: code,
      payload: prepared.payload,
      base: prepared.base,
      updatedAt: storeSnapshot?.meta?.memberUpdatedAt?.[code] || null,
    });
    return { ...result, sentPayload: prepared.payload };
  }, []);

  const journal = useWeeklyJournal({
    readOnly,
    autoSyncCloud,
    autoMirrorSupabase,
    mirrorMemberToSupabase,
  });

  /** legacy: global operational 주간메모 → A 구성원 일지 슬라이스로 1회 이전 */
  useEffect(() => {
    if (readOnly || migratedMemos.current) return;
    const globalMemos = kpiApi.kpiWeekMemos || {};
    if (!Object.keys(globalMemos).length) {
      migratedMemos.current = true;
      return;
    }
    const aMemos = journal.getMemberKpiWeekMemos(JOURNAL_LINKED_MEMBER_CODE);
    if (Object.keys(aMemos).length > 0) {
      migratedMemos.current = true;
      return;
    }
    Object.entries(globalMemos).forEach(([key, text]) => {
      journal.setKpiWeekMemo(key, text, JOURNAL_LINKED_MEMBER_CODE);
    });
    migratedMemos.current = true;
  }, [readOnly, journal, kpiApi.kpiWeekMemos]);

  const importJournalBackup = async (file) => {
    const snapshot = await journal.importFromFile(file);
    if (!readOnly) {
      kpiApi.mergeJournalKpiApproval(snapshot);
    }
    return snapshot;
  };

  const importJournalViewOnlyBackup = async (file, ownMemberCode) => {
    return journal.importViewOnlyFromFile(file, ownMemberCode);
  };

  const saveMemberToCloud = useCallback(async (memberCode = JOURNAL_LINKED_MEMBER_CODE) => {
    const code = String(memberCode || '').trim() || JOURNAL_LINKED_MEMBER_CODE;
    const memberJournal = journal.memberJournals?.[code];
    const payload = buildMemberJournalSavePayload(memberJournal, kpiApi.kpiOperational, code);
    const updatedAt = journal.meta?.memberUpdatedAt?.[code] || journal.meta?.updatedAt || null;

    if (isMemberJournalEmpty(payload)) {
      return {
        ok: false,
        reason: 'empty-payload',
        error: new Error('빈 일지로는 팀 공유 저장소를 덮어쓸 수 없습니다.'),
      };
    }

    const saveToSupabaseWithBase = async (memberCode, journalPayload, at) => {
      const prepared = prepareSupabaseSave(journal.getStore(), memberCode, journalPayload);
      const mirror = await saveJournalSnapshotToSupabase({
        memberCode,
        payload: prepared.payload,
        base: prepared.base,
        updatedAt: at,
      });
      journal.applySupabaseSaveResult(memberCode, prepared.payload, mirror);
      return mirror;
    };

    // J7d: when Blob POST is demoted, Supabase is the primary team-share write.
    if (!JOURNAL_BLOB_POST_ENABLED) {
      if (!SUPABASE_MANUAL_MIRROR_ENABLED) {
        return {
          ok: false,
          reason: 'blob-demoted',
          error: new Error(JOURNAL_BLOB_POST_DISABLED_MESSAGE),
        };
      }
      const supabaseMirror = await saveToSupabaseWithBase(code, payload, updatedAt);
      if (!supabaseMirror.ok) {
        return {
          ok: false,
          reason: supabaseMirror.status || 'error',
          error: new Error(supabaseMirror.message || 'Supabase 팀 공유 저장 실패'),
          supabaseMirror,
        };
      }
      return { ok: true, source: 'supabase', supabaseMirror };
    }

    const result = await journal.saveMemberToCloud(code, payload);
    if (!result?.ok || !SUPABASE_MANUAL_MIRROR_ENABLED) {
      return result ? { ...result, source: result.source || 'blob' } : result;
    }

    // J7b: best-effort Supabase dual-write after Blob success (when Blob POST still enabled).
    const supabaseMirror = await saveToSupabaseWithBase(code, payload, updatedAt);
    return { ...result, source: 'blob', supabaseMirror };
  }, [journal, kpiApi.kpiOperational]);

  const pullFromCloud = useCallback(async (options) => {
    const result = await journal.pullFromCloud(options);
    if (result?.ok && result.snapshot && !readOnly) {
      const ownMemberCode = result.ownMemberCode || options?.ownMemberCode;
      const excludeMemberCodes = ownMemberCode && !result.includeOwnMember ? [ownMemberCode] : [];
      kpiApi.mergeJournalKpiApproval(result.snapshot, { excludeMemberCodes });
    }
    return result;
  }, [journal, kpiApi, readOnly]);

  const applyMemberFromSupabase = useCallback(
    (memberCode, data, options = {}) => {
      const result = journal.applyMemberFromSupabaseSnapshot(memberCode, data, options);
      if (result?.ok && result.snapshot && !readOnly) {
        kpiApi.mergeJournalKpiApproval(result.snapshot);
      }
      return result;
    },
    [journal, kpiApi, readOnly]
  );

  const value = useMemo(
    () => ({
      ...journal,
      ...kpiApi,
      kpiOperationalReadOnly: readOnly,
      improveProjects: improveProjectsApi.projects,
      improveProjectsApi,
      importJournalBackup,
      importJournalViewOnlyBackup,
      pullFromCloud,
      applyMemberFromSupabase,
      saveMemberToCloud,
      downloadJournalBackup: () => journal.downloadJournalBackup(kpiApi.kpiOperational),
    }),
    [
      journal,
      kpiApi,
      improveProjectsApi,
      importJournalBackup,
      importJournalViewOnlyBackup,
      pullFromCloud,
      applyMemberFromSupabase,
      readOnly,
      saveMemberToCloud,
    ]
  );

  return <JournalContext.Provider value={value}>{children}</JournalContext.Provider>;
}

export function useJournal() {
  const ctx = useContext(JournalContext);
  if (!ctx) {
    throw new Error('useJournal must be used within JournalProvider');
  }
  return ctx;
}

export function useTeamKpiMetrics(year, monthIndex, memberCode = JOURNAL_LINKED_MEMBER_CODE) {
  const { getMemberDays, getMemberKpiWeekMemos, improveProjects, kpiOperational, getMonthly01 } =
    useJournal();
  const monthly01 = getMonthly01(year, monthIndex, memberCode);
  const days = getMemberDays(memberCode);
  const kpiWeekMemos = getMemberKpiWeekMemos(memberCode);
  return useMemo(
    () =>
      computeTeamKpi({
        year,
        monthIndex,
        days,
        kpiWeekMemos,
        improveProjects,
        memberCode,
        kpi2RowStatus: kpiOperational?.kpi2RowStatus || {},
        monthly01,
      }),
    [year, monthIndex, days, kpiWeekMemos, improveProjects, memberCode, kpiOperational, monthly01]
  );
}
