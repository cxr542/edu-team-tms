import React, { useCallback, useEffect, useMemo, useState } from 'react';
import { useDialogA11y } from '../hooks/useDialogA11y';
import AutoGrowTextarea from '../components/AutoGrowTextarea';
import { Check, ChevronLeft, ChevronRight, X } from 'lucide-react';
import AppModuleLink from '../components/AppModuleLink';
import { useJournal } from '../context/JournalProvider';
import { useJournalPeriod } from '../hooks/useJournalPeriod';
import { listPendingApprovals, summarizePendingApprovals } from '../utils/kpiReportData';
import { loadAdminKpiPendingApprovals } from '../utils/kpiApprovePendingApprovals';
import { KPI1_NAME, KPI2_NAME, KPI3_NAME, kpiTypeLabel } from '../constants/kpiDisplayNames';
import { URL_ACCESS_ADMIN } from '../constants/teamAccess';
import { WAIVED_APPROVAL_LABEL, splitWaivedApprovalItems } from '../constants/kpiApprovalPolicy';
import { isHandledLocally, isMirrorFailure, selectBulkApprovalTargets } from '../utils/kpiApprovalHandled';
import { uiTooltip } from '../utils/uiTooltip';
import './TeamKpiPage.css';
import './KpiReportPage.css';

function formatRequestedAt(iso) {
  if (!iso) return null;
  try {
    return new Date(iso).toLocaleString('ko-KR', { dateStyle: 'short', timeStyle: 'short' });
  } catch {
    return null;
  }
}

export default function KpiApprovePage({ readOnly = false }) {
  const { year, month, changeMonth } = useJournalPeriod();
  const journal = useJournal();
  const {
    getMemberDays,
    improveProjects,
    kpiOperational,
    approveKpi1,
    rejectKpi1,
    approveKpi2Row,
    rejectKpi2Row,
    lockCompetencyMonth,
    unlockCompetencyMonthSelf,
  } = journal;
  const [toast, setToast] = useState('');
  const [rejecting, setRejecting] = useState(null);
  const rejectDialogRef = useDialogA11y({ open: Boolean(rejecting), onClose: () => setRejecting(null) });
  const [rejectReason, setRejectReason] = useState('');
  const [pendingState, setPendingState] = useState({ status: 'loading', items: [] });
  // 승인·반려 후 서버 반영이 끝나면 목록을 다시 읽는다
  const [refreshTick, setRefreshTick] = useState(0);
  const [bulkBusy, setBulkBusy] = useState(false);

  const showToast = useCallback((msg) => {
    setToast(msg);
    window.setTimeout(() => setToast(''), 3200);
  }, []);

  useEffect(() => {
    let cancelled = false;

    setPendingState({ status: 'loading', items: [] });
    loadAdminKpiPendingApprovals({
      year,
      monthIndex: month,
      getMemberDays,
      improveProjects,
      fallbackPendingApprovals: () =>
        listPendingApprovals({
          year,
          monthIndex: month,
          getMemberDays,
          kpiOperational,
          improveProjects,
        }),
    }).then((result) => {
      if (cancelled) return;
      setPendingState({
        status: result.status,
        items: result.data || [],
      });
    });

    return () => {
      cancelled = true;
    };
  }, [year, month, getMemberDays, kpiOperational, improveProjects, refreshTick]);

  // 승인 생략(구두 승인 간주) 기간의 KPI1·KPI2 제출은 처리할 대기가 아니라 사후 반려 대상
  // 이 브라우저에서 이미 승인·반려한 항목은 서버 목록에 남아 있어도 바로 뺀다 (서버 반영이 늦거나 실패해도 처리한 건이 계속 보이지 않게)
  const { actionable: pending, waived: waivedItems } = useMemo(
    () =>
      splitWaivedApprovalItems(pendingState.items.filter((item) => !isHandledLocally(item, kpiOperational))),
    [pendingState.items, kpiOperational]
  );
  const bulkTargets = useMemo(() => selectBulkApprovalTargets(pending), [pending]);

  /** 승인·반려는 서버 반영(Promise)이 끝나면 목록을 다시 읽는다 */
  const refreshAfter = useCallback(
    (mirrorPromise) => {
      Promise.resolve(mirrorPromise)
        .then((result) => {
          // 서버에 저장하지 못했으면 사유를 알린다(관리자 로그인 만료 등). 이 브라우저에는 처리된 것으로 남는다.
          if (isMirrorFailure(result)) showToast(`서버에 저장하지 못했습니다: ${result.message}`);
        })
        .catch(() => {})
        .finally(() => setRefreshTick((tick) => tick + 1));
    },
    [showToast]
  );

  const handleBulkApprove = useCallback(async () => {
    if (bulkBusy || bulkTargets.length === 0) return;
    const ok = window.confirm(
      `이 달의 KPI1·KPI2 승인 대기 ${bulkTargets.length}건을 모두 승인할까요?\n(월간 역량 팀장 확정(KPI3)은 직접 확정해야 하므로 제외됩니다.)`
    );
    if (!ok) return;
    setBulkBusy(true);
    try {
      const promises = bulkTargets.map((item) =>
        item.type === 'KPI1'
          ? approveKpi1(year, month, item.member.code)
          : approveKpi2Row(item.member.code, item.dayKey, item.taskId)
      );
      showToast(`${bulkTargets.length}건 일괄 승인`);
      const settled = await Promise.allSettled(promises);
      const failed = settled.filter(
        (entry) => entry.status === 'rejected' || isMirrorFailure(entry.value)
      );
      if (failed.length > 0) {
        const firstMessage = failed.find((entry) => entry.value?.message)?.value?.message;
        showToast(
          `${bulkTargets.length}건 중 ${failed.length}건을 서버에 저장하지 못했습니다${firstMessage ? `: ${firstMessage}` : ''}`
        );
      }
    } finally {
      setBulkBusy(false);
      setRefreshTick((tick) => tick + 1);
    }
  }, [bulkBusy, bulkTargets, approveKpi1, approveKpi2Row, year, month, showToast]);
  const pendingSummary = useMemo(() => summarizePendingApprovals(pending), [pending]);

  const handleReject = () => {
    if (!rejecting) return;
    const reason = rejectReason.trim() || '반려';
    if (rejecting.type === 'KPI1') {
      refreshAfter(rejectKpi1(year, month, rejecting.member.code, reason));
      showToast(`${rejecting.member.displayName} ${KPI1_NAME} 반려`);
    } else if (rejecting.type === 'KPI3') {
      unlockCompetencyMonthSelf(year, month, rejecting.member.code);
      showToast(`${rejecting.member.displayName} ${KPI3_NAME} 반려`);
    } else {
      refreshAfter(rejectKpi2Row(rejecting.member.code, rejecting.dayKey, rejecting.taskId, reason));
      showToast(`${KPI2_NAME} 효과 건 반려`);
    }
    setRejecting(null);
    setRejectReason('');
  };

  return (
    <main className="team-kpi-main kpi-approve-page">
      <header className="team-kpi-header">
        <div className="kpi-report-header-row">
          <div className="team-kpi-month-nav kpi-report-month-nav">
            <button
              type="button"
              className="journal-icon-btn"
              onClick={() => changeMonth(-1)}
              aria-label="이전 달"
              {...uiTooltip('이전 달 승인 대기')}
            >
              <ChevronLeft size={18} />
            </button>
            <h1>
              KPI 승인 · {year}년 {month + 1}월
            </h1>
            <button
              type="button"
              className="journal-icon-btn"
              onClick={() => changeMonth(1)}
              aria-label="다음 달"
              {...uiTooltip('다음 달 승인 대기')}
            >
              <ChevronRight size={18} />
            </button>
          </div>
        </div>
        <p className="team-kpi-banner">
          구성원 일지에서 요청한 <strong>KPI1 월 확정</strong> · <strong>KPI2 효과 건</strong>을 이 화면에서 일괄 승인·반려합니다.
          2026-07(3Q)부터는 팀원 3명 소규모 운영으로 이 승인을 <strong>구두 승인으로 간주</strong>하며, 필요할 때만 아래 목록에서 사후 반려합니다.
        </p>
        <p className="kpi-approve-summary" aria-live="polite">
          승인 대기 <strong>{pendingSummary.total}</strong>건
          {pendingSummary.total > 0 ? (
            <>
              {' '}
              · KPI1 <strong>{pendingSummary.kpi1}</strong> · KPI2 <strong>{pendingSummary.kpi2}</strong>
            </>
          ) : null}
        </p>
      </header>

      <section className="team-kpi-section">
        {pendingState.status !== 'loading' && pending.length === 0 && (
          <p className="team-kpi-hint">이 달 승인 대기 건이 없습니다. 구성원이 일지 하단 「KPI 승인 요청」에서 내면 여기에 모입니다.</p>
        )}
        {!readOnly && bulkTargets.length > 0 && (
          <div className="kpi-approve-bulk">
            <button
              type="button"
              className="btn btn-primary"
              disabled={bulkBusy}
              onClick={handleBulkApprove}
              {...uiTooltip('이 달의 KPI1 월 확정·KPI2 효과 건 승인 대기를 한 번에 승인합니다')}
            >
              <Check size={14} /> KPI1·KPI2 일괄 승인 ({bulkTargets.length}건)
            </button>
            <span className="team-kpi-hint">월간 역량 팀장 확정(KPI3)은 직접 확정해야 하므로 제외됩니다.</span>
          </div>
        )}
        <ul className="team-kpi-approve-list">
          {pending.map((item) => {
            const requested = formatRequestedAt(item.submittedAt);
            return (
              <li
                key={
                  item.type === 'KPI2'
                    ? `kpi2-${item.member.code}-${item.dayKey}-${item.taskId}`
                    : `kpi1-${item.member.code}`
                }
                className="team-kpi-approve-item"
              >
                <div>
                  <span className="team-kpi-approve-type">{kpiTypeLabel(item.type)}</span>
                  <strong>{item.label}</strong>
                  {requested && (
                    <p className="team-kpi-hint team-kpi-approve-requested">요청 시각 {requested}</p>
                  )}
                </div>
                {!readOnly && (
                  <div className="team-kpi-approve-actions">
                    <AppModuleLink
                      module={item.type === 'KPI3' ? 'competency' : 'journal'}
                      access={URL_ACCESS_ADMIN}
                      member={item.member.code}
                      year={year}
                      month={month + 1}
                      className="btn btn-secondary btn-sm"
                    >
                      {item.type === 'KPI3' ? '역량 평가 보기' : '업무일지 보기'}
                    </AppModuleLink>
                    <button
                      type="button"
                      className="btn btn-primary btn-sm"
                      onClick={() => {
                        if (item.type === 'KPI1') {
                          refreshAfter(approveKpi1(year, month, item.member.code));
                          showToast(`${item.member.displayName} ${KPI1_NAME} 승인`);
                        } else if (item.type === 'KPI3') {
                          const locked = lockCompetencyMonth(year, month, item.member.code, { side: 'manager' });
                          showToast(
                            locked?.ok === false
                              ? `${item.member.displayName} ${KPI3_NAME} 승인 실패`
                              : `${item.member.displayName} ${KPI3_NAME} 승인`
                          );
                        } else {
                          refreshAfter(approveKpi2Row(item.member.code, item.dayKey, item.taskId));
                          showToast(`${KPI2_NAME} 승인`);
                        }
                      }}
                    >
                      <Check size={14} /> 승인
                    </button>
                    <button
                      type="button"
                      className="btn btn-secondary btn-sm"
                      onClick={() => setRejecting(item)}
                    >
                      <X size={14} /> 반려
                    </button>
                  </div>
                )}
              </li>
            );
          })}
        </ul>
      </section>

      {waivedItems.length > 0 && (
        <section className="team-kpi-section kpi-approve-waived" aria-label="구두 승인 간주 건">
          <h2 className="kpi-approve-waived__title">
            {WAIVED_APPROVAL_LABEL} 건 <strong>{waivedItems.length}</strong>건 · 사후 반려만 가능
          </h2>
          <p className="team-kpi-hint">
            승인 생략 기간의 제출 건입니다. 별도 승인 없이 승인된 것으로 집계됩니다. 내용에 문제가 있으면 반려하세요 (반려하면 집계에서 빠집니다).
          </p>
          <ul className="team-kpi-approve-list">
            {waivedItems.map((item) => (
              <li
                key={
                  item.type === 'KPI2'
                    ? `waived-kpi2-${item.member.code}-${item.dayKey}-${item.taskId}`
                    : `waived-kpi1-${item.member.code}`
                }
                className="team-kpi-approve-item"
              >
                <div>
                  <span className="team-kpi-approve-type">{kpiTypeLabel(item.type)}</span>
                  <strong>{item.label.replace('승인 요청', WAIVED_APPROVAL_LABEL)}</strong>
                </div>
                {!readOnly && (
                  <div className="team-kpi-approve-actions">
                    <AppModuleLink
                      module="journal"
                      access={URL_ACCESS_ADMIN}
                      member={item.member.code}
                      year={year}
                      month={month + 1}
                      className="btn btn-secondary btn-sm"
                    >
                      업무일지 보기
                    </AppModuleLink>
                    <button type="button" className="btn btn-secondary btn-sm" onClick={() => setRejecting(item)}>
                      <X size={14} /> 사후 반려
                    </button>
                  </div>
                )}
              </li>
            ))}
          </ul>
        </section>
      )}

      {rejecting && (
        <div className="team-kpi-modal-backdrop" role="dialog" aria-modal="true" aria-labelledby="kpi-reject-title">
          <div className="team-kpi-modal" ref={rejectDialogRef}>
            <h3 id="kpi-reject-title">반려 사유</h3>
            <p className="muted">{rejecting.label}</p>
            <AutoGrowTextarea
              className="form-input"
              rows={3}
              value={rejectReason}
              onChange={(e) => setRejectReason(e.target.value)}
              placeholder="수정 후 재요청 안내"
            />
            <div className="team-kpi-modal-actions">
              <button type="button" className="btn btn-secondary" onClick={() => setRejecting(null)}>
                취소
              </button>
              <button type="button" className="btn btn-primary" onClick={handleReject}>
                반려 저장
              </button>
            </div>
          </div>
        </div>
      )}

      {toast && <div className="journal-toast">{toast}</div>}
    </main>
  );
}
