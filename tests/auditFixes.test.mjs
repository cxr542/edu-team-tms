import { afterEach, describe, expect, it, vi } from 'vitest';
import { KPI_STATUS } from '../src/constants/kpiStatuses.js';
import { parseCardNotification } from '../src/utils/cardNotificationParser.js';
import { buildJournalExcelRows, taskSheetTotals } from '../src/utils/journalExcelExport.js';
import { mergeKpiApprovalSlices } from '../src/utils/journalKpiApprovalSlice.js';
import { sanitizeGuideHtml } from '../src/utils/lectureGuideSanitize.js';
import { mergeImportedTransactions } from '../src/utils/ledgerImport.js';

describe('ledger Excel import', () => {
  const row = (id, extra = {}) => ({ id, date: '2026-12-01', description: '커피', amount: 4500, ...extra });

  it('never drops an existing entry, even when two look the same', () => {
    expect(mergeImportedTransactions([row('a'), row('b')], []).map((t) => t.id)).toEqual(['a', 'b']);
  });

  it('adds only the imported rows that are not already there, counting repeats', () => {
    const merged = mergeImportedTransactions([row('a')], [row('x'), row('y'), row('z', { amount: 9000 })]);
    expect(merged.map((t) => t.id)).toEqual(['a', 'y', 'z']);
  });
});

describe('card alert parser', () => {
  afterEach(() => vi.useRealTimers());
  const parse = (text) => parseCardNotification(text);

  it('reads a December alert pasted in January as last year', () => {
    vi.useFakeTimers();
    vi.setSystemTime(new Date(2027, 0, 2, 9));
    expect(parse('승인 36,000원\n일시: 12/31 18:00\n가맹점: 식당').draft.date).toBe('2026-12-31');
    expect(parse('승인 36,000원\n12/31 18:00\n가맹점: 식당').draft.date).toBe('2026-12-31');
    expect(parse('승인 36,000원\n1/2 08:00\n가맹점: 식당').draft.date).toBe('2027-01-02');
  });

  it('does not take the running total as the amount', () => {
    expect(parse('36,000원 승인\n누적금액 512,000원\n가맹점: 식당').draft.amount).toBe(36000);
    expect(parse('누적 금액: 512,000원\n36,000원 승인\n가맹점: 식당').draft.amount).toBe(36000);
  });

  it('refuses a cancellation instead of booking it as an expense', () => {
    const result = parse('승인취소 36,000원\n가맹점: 식당');
    expect(result.ok).toBe(false);
    expect(result.errors.join(' ')).toContain('취소');
  });
});

describe('card cancellation formats', () => {
  it.each(['신한카드(1234)취소 홍*동 4,500원', 'KB국민카드 1234 취소\n4,500원', '[취소] 4,500원'])('refuses %s', (head) => {
    expect(parseCardNotification(`${head}\n가맹점: 커피`).ok).toBe(false);
  });

  it('keeps an approval whose footer only mentions cancellation', () => {
    expect(parseCardNotification('승인 4,500원\n가맹점: 커피\n결제취소 문의 1588-0000').ok).toBe(true);
  });
});

describe('KPI resubmission after rejection', () => {
  const rejected = { status: KPI_STATUS.REJECTED, submittedAt: '2026-12-01T00:00:00.000Z', approvedAt: '2026-12-02T00:00:00.000Z' };
  const resubmitted = { status: KPI_STATUS.SUBMITTED, submittedAt: '2026-12-03T00:00:00.000Z', approvedAt: '2026-12-02T00:00:00.000Z' };
  const slice = (record) => ({ months: { '2026-12': { monthly01: record } }, kpi2RowStatus: {} });

  it.each([
    ['incoming', rejected, resubmitted],
    ['existing', resubmitted, rejected],
  ])('keeps the newer submission when it is %s', (_side, existing, incoming) => {
    const merged = mergeKpiApprovalSlices(slice(existing), slice(incoming));
    expect(merged.months['2026-12'].monthly01.status).toBe(KPI_STATUS.SUBMITTED);
  });
});

describe('journal Excel totals', () => {
  it('totals the same actual hours on the task sheet and the daily summary', () => {
    const days = {
      '2026-06-02': {
        tasks: [
          { cat: 'edu', title: '끝낸 일', plan: 4, actual: 4, done: true },
          { cat: 'edu', title: '못 끝낸 일', plan: 3, actual: 3, done: false },
          { cat: 'edu', title: '출장 교육', plan: 0, actual: 8, done: true },
        ],
      },
    };
    const { taskRows, summaryRows } = buildJournalExcelRows({ days, year: 2026, month: 5, categories: {} });
    const summary = summaryRows.reduce((s, r) => s + r[5], 0);
    expect(summary).toBe(4);
    expect(taskSheetTotals(taskRows)).toEqual({ plan: 7, actual: 4 });
  });
});

describe('guide sanitizer', () => {
  it('removes handlers that are separated by a slash', () => {
    const { html } = sanitizeGuideHtml('<img/src="x"/onerror=alert(1)><svg/onload=alert(2)><p>keep</p>');
    expect(html).not.toMatch(/onerror|onload/i);
    expect(html).toContain('<p>keep</p>');
  });

  it('removes a handler written right after a quoted value', () => {
    expect(sanitizeGuideHtml('<img src="a"onerror=alert(1)>').html).toBe('<img src="a">');
  });

  it('finishes quickly on a long run of unclosed tags', () => {
    const started = Date.now();
    sanitizeGuideHtml('<a'.repeat(2000));
    expect(Date.now() - started).toBeLessThan(500);
  });

  it('leaves a link path that only looks like a handler', () => {
    const link = '<a href="https://a.example/docs/online=1">x</a>';
    expect(sanitizeGuideHtml(link).html).toBe(link);
  });
});
