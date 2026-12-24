import { describe, expect, it } from 'vitest';
import { buildBaseHashes, entryHash, mergeJournalSlices } from '../src/utils/journalDayMerge.js';

const day = (title) => ({ tasks: [{ title, hours: 1 }], mm: { work: 0.13, improve: 0, leave: 0 } });
const slice = (days, extra = {}) => ({ days, weekSummaries: {}, nextWeekPlans: {}, kpiWeekMemos: {}, prefs: null, ...extra });
const base = buildBaseHashes(slice({ d1: day('a'), d2: day('b') }));

describe('mergeJournalSlices', () => {
  it('keeps the server change on a day I did not touch', () => {
    const r = mergeJournalSlices({
      base,
      mine: slice({ d1: day('a2'), d2: day('b') }),
      server: slice({ d1: day('a'), d2: day('B') }),
    });
    expect(r.slice.days).toEqual({ d1: day('a2'), d2: day('B') });
    expect(r.conflicts).toEqual([]);
  });

  it('applies my deletion when the server did not change the day', () => {
    const r = mergeJournalSlices({ base, mine: slice({ d2: day('b') }), server: slice({ d1: day('a'), d2: day('b') }) });
    expect(Object.keys(r.slice.days)).toEqual(['d2']);
  });

  it('keeps a server deletion when I did not change the day', () => {
    const r = mergeJournalSlices({ base, mine: slice({ d1: day('a'), d2: day('b') }), server: slice({ d2: day('b') }) });
    expect(Object.keys(r.slice.days)).toEqual(['d2']);
  });

  it('reports a conflict and keeps the server value', () => {
    const r = mergeJournalSlices({
      base,
      mine: slice({ d1: day('x'), d2: day('b') }),
      server: slice({ d1: day('y'), d2: day('b') }),
    });
    expect(r.conflicts).toEqual([{ section: 'days', key: 'd1', server: day('y') }]);
    expect(r.slice.days.d1).toEqual(day('y'));
    expect(r.nextBase.days.d1).toBe(base.days.d1);
  });

  it('without a base, unions both sides and never deletes', () => {
    const r = mergeJournalSlices({
      mine: slice({ d1: day('mine'), d3: day('new') }),
      server: slice({ d1: day('server'), d2: day('keep') }),
    });
    expect(Object.keys(r.slice.days).sort()).toEqual(['d1', 'd2', 'd3']);
    expect(r.slice.days.d1).toEqual(day('server'));
    expect(r.conflicts.map((c) => c.key)).toEqual(['d1']);
  });

  it('never replaces server prefs with null prefs', () => {
    const r = mergeJournalSlices({ mine: slice({}), server: slice({}, { prefs: { categories: ['x'] } }) });
    expect(r.slice.prefs).toEqual({ categories: ['x'] });
    expect(r.conflicts).toEqual([]);
  });

  it('merges week text sections by key', () => {
    const r = mergeJournalSlices({
      mine: slice({}, { weekSummaries: { w1: 'mine' } }),
      server: slice({}, { weekSummaries: { w2: 'server' } }),
    });
    expect(r.slice.weekSummaries).toEqual({ w1: 'mine', w2: 'server' });
  });

  it('does not treat recalculated MM alone as a change', () => {
    const recalculated = { ...day('a'), mm: { work: 0, improve: 0, leave: 0 } };
    expect(entryHash('days', recalculated)).toBe(entryHash('days', day('a')));
    expect(recalculated.mm.work).toBe(0);
  });
});
