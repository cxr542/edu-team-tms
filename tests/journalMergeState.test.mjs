import { describe, expect, it } from 'vitest';
import { buildBaseHashes, entryHash, mergeJournalSlices } from '../src/utils/journalDayMerge.js';
import { normalizeJournalCloudSnapshot } from '../src/utils/journalCloudSnapshot.js';
import {
  applySaveResult,
  applyServerPull,
  dropBaseForChanged,
  resolveConflict,
  stripSeedEntries,
} from '../src/utils/journalMergeState.js';

const day = (title) => ({ tasks: [{ title, hours: 1 }] });
const slice = (days) => ({ days, weekSummaries: {}, nextWeekPlans: {}, kpiWeekMemos: {}, prefs: null });
const storeOf = (days, baseDays = null) => ({
  memberJournals: { A: slice(days) },
  meta: { memberUpdatedAt: {}, ...(baseDays ? { syncBase: { A: buildBaseHashes(slice(baseDays)) } } : {}) },
});
const saved = (days, conflicts = []) => ({
  data: { payload: slice(days), updated_at: '2026-12-24T01:00:00.000Z' },
  conflicts,
});

describe('applySaveResult', () => {
  it('takes the server value for days not edited since sending', () => {
    const next = applySaveResult(
      storeOf({ d1: day('mine') }),
      'A',
      slice({ d1: day('mine') }),
      saved({ d1: day('mine'), d2: day('server') })
    );
    expect(next.memberJournals.A.days).toEqual({ d1: day('mine'), d2: day('server') });
    expect(next.meta.memberUpdatedAt.A).toBe('2026-12-24T01:00:00.000Z');
  });

  it('keeps an in-flight edit and does not conflict with itself on the next save', () => {
    const next = applySaveResult(
      storeOf({ d1: day('typed more') }, { d1: day('old') }),
      'A',
      slice({ d1: day('sent') }),
      saved({ d1: day('sent') })
    );
    expect(next.memberJournals.A.days.d1).toEqual(day('typed more'));
    expect(next.meta.syncBase.A.days.d1).toBe(entryHash('days', day('sent')));
    const again = mergeJournalSlices({
      base: next.meta.syncBase.A,
      mine: next.memberJournals.A,
      server: slice({ d1: day('sent') }),
    });
    expect(again.conflicts).toEqual([]);
    expect(again.slice.days.d1).toEqual(day('typed more'));
  });

  it('keeps my content and records the conflict', () => {
    const conflicts = [{ section: 'days', key: 'd1', server: day('theirs') }];
    const next = applySaveResult(
      storeOf({ d1: day('mine') }, { d1: day('old') }),
      'A',
      slice({ d1: day('mine') }),
      saved({ d1: day('theirs') }, conflicts)
    );
    expect(next.memberJournals.A.days.d1).toEqual(day('mine'));
    expect(next.meta.syncBase.A.days.d1).toBe(entryHash('days', day('old')));
    expect(next.meta.syncConflicts.A).toEqual(conflicts);
  });
});

describe('applyServerPull', () => {
  it('keeps unsent edits and applies server-only changes', () => {
    const next = applyServerPull(
      storeOf({ d1: day('unsent'), d2: day('b') }, { d1: day('a'), d2: day('b') }),
      'A',
      slice({ d1: day('a'), d2: day('B') })
    );
    expect(next.memberJournals.A.days).toEqual({ d1: day('unsent'), d2: day('B') });
    expect(next.meta.syncBase.A.days.d1).toBe(entryHash('days', day('a')));
    expect(next.meta.syncBase.A.days.d2).toBe(entryHash('days', day('B')));
  });
});

describe('dropBaseForChanged', () => {
  it('forgets the base only for changed days', () => {
    const next = dropBaseForChanged(
      storeOf({ d1: day('imported'), d2: day('b') }, { d1: day('a'), d2: day('b') }),
      'A',
      slice({ d1: day('a'), d2: day('b') })
    );
    expect(Object.keys(next.meta.syncBase.A.days)).toEqual(['d2']);
  });
});

describe('resolveConflict', () => {
  const conflict = { section: 'days', key: 'd1', server: day('theirs') };
  const store = storeOf({ d1: day('mine') }, { d1: day('old') });
  store.meta.syncConflicts = { A: [conflict] };

  it('mine: keeps local and bases on the server value', () => {
    const next = resolveConflict(store, 'A', conflict, 'mine');
    expect(next.memberJournals.A.days.d1).toEqual(day('mine'));
    expect(next.meta.syncBase.A.days.d1).toBe(entryHash('days', day('theirs')));
    expect(next.meta.syncConflicts.A).toEqual([]);
  });

  it('server: replaces local with the server value', () => {
    const next = resolveConflict(store, 'A', conflict, 'server');
    expect(next.memberJournals.A.days.d1).toEqual(day('theirs'));
  });
});

describe('stripSeedEntries', () => {
  it('drops untouched sample days only', () => {
    const out = stripSeedEntries(slice({ s1: day('seed'), d1: day('real') }), slice({ s1: day('seed') }));
    expect(Object.keys(out.days)).toEqual(['d1']);
  });
});

describe('sync base persistence', () => {
  it('survives the store round trip', () => {
    const store = storeOf({ d1: day('a') }, { d1: day('a') });
    expect(normalizeJournalCloudSnapshot(store).meta.syncBase).toEqual(store.meta.syncBase);
  });
});
