import { describe, expect, it } from 'vitest';
import { buildBaseHashes, entryHash, mergeJournalSlices } from '../src/utils/journalDayMerge.js';
import { applySaveResult, applyServerPull, stripSeedEntries } from '../src/utils/journalMergeState.js';
import { createMemberSaveRunner } from '../src/utils/journalSaveQueue.js';
import { apply2026PublicHolidaysToDays } from '../src/utils/journalHoliday2026.js';

const day = (title) => ({ tasks: [{ title, actual: 1, done: true }], mm: { work: 0.13, improve: 0, leave: 0 } });
const slice = (days) => ({ days, weekSummaries: {}, nextWeekPlans: {}, kpiWeekMemos: {}, prefs: null });
const seed = slice({ s1: day('seed1'), s2: day('seed2') });

/** 서버를 흉내낸 가짜: 실제 병합 함수를 쓴다. */
function fakeServer(days = {}) {
  const server = { payload: slice(days), sent: [] };
  server.save = (mine, base) => {
    server.sent.push(mine);
    const merged = mergeJournalSlices({ base, mine, server: server.payload });
    server.payload = merged.slice;
    return { ok: true, data: { payload: merged.slice, updated_at: '2026-12-24T01:00:00.000Z' }, conflicts: merged.conflicts };
  };
  return server;
}

function saveOnce(store, server) {
  const base = store.meta.syncBase?.A || null;
  const sent = stripSeedEntries(store.memberJournals.A, seed, base);
  return applySaveResult(store, 'A', sent, server.save(sent, base), seed);
}
const freshStore = () => ({ memberJournals: { A: structuredClone(seed) }, meta: {} });
const edit = (store, key, value) => ({
  ...store,
  memberJournals: { A: { ...store.memberJournals.A, days: { ...store.memberJournals.A.days, [key]: value } } },
});

describe('C1 sample journal never reaches the server', () => {
  it('stays stripped on the second save', () => {
    const server = fakeServer({ r1: day('real') });
    let store = saveOnce(edit(freshStore(), 'd1', day('mine')), server);
    saveOnce(edit(store, 'd1', day('mine again')), server);
    expect(Object.keys(server.payload.days).sort()).toEqual(['d1', 'r1']);
  });

  it('takes the server value over an untouched sample day without a conflict', () => {
    const server = fakeServer({ s1: day('real') });
    const store = saveOnce(edit(freshStore(), 'd1', day('mine')), server);
    expect(store.memberJournals.A.days.s1).toEqual(day('real'));
    expect(store.meta.syncConflicts.A).toEqual([]);
  });

  it('can delete a server day that equals a sample day', () => {
    const server = fakeServer({ s1: day('seed1') });
    let store = saveOnce(edit(freshStore(), 'd1', day('mine')), server);
    const days = { ...store.memberJournals.A.days };
    delete days.s1;
    store = saveOnce({ ...store, memberJournals: { A: { ...store.memberJournals.A, days } } }, server);
    expect(server.payload.days.s1).toBeUndefined();
    expect(store.memberJournals.A.days.s1).toBeUndefined();
  });

  it('pull on a new browser raises no conflict for sample days', () => {
    const store = applyServerPull(freshStore(), 'A', slice({ s1: day('real') }), null, seed);
    expect(store.meta.syncConflicts.A).toEqual([]);
    expect(store.memberJournals.A.days.s1).toEqual(day('real'));
  });
});

describe('I1 overlapping saves run one at a time', () => {
  function setup() {
    const server = fakeServer({ d1: day('b0') });
    let store = {
      memberJournals: { A: slice({ d1: day('b0') }) },
      meta: { syncBase: { A: buildBaseHashes(slice({ d1: day('b0') })) } },
    };
    const gates = [];
    const run = createMemberSaveRunner({
      getStore: () => store,
      send: async (code, snapshot) => {
        await new Promise((resolve) => gates.push(resolve));
        const sent = snapshot.memberJournals.A;
        return { ...server.save(sent, snapshot.meta.syncBase.A), sentPayload: sent };
      },
      applyResult: (code, sent, result) => {
        store = applySaveResult(store, code, sent, result);
      },
    });
    const tick = () => new Promise((resolve) => setTimeout(resolve, 0));
    return { server, run, gates, tick, type: (title) => { store = edit(store, 'd1', day(title)); }, store: () => store };
  }

  it('keeps an undo made while the first save is in flight', async () => {
    const t = setup();
    t.type('m1');
    const first = t.run('A');
    await t.tick();
    t.type('b0');
    const second = t.run('A');
    await t.tick();
    t.gates[0]();
    await first;
    await t.tick();
    t.gates[1]();
    await second;
    expect(t.server.payload.days.d1).toEqual(day('b0'));
    expect(t.store().memberJournals.A.days.d1).toEqual(day('b0'));
    expect(t.store().meta.syncConflicts.A).toEqual([]);
  });
});

describe('I2 base of a deleted day is forgotten', () => {
  it('does not delete a later restored day', () => {
    const store = {
      memberJournals: { A: slice({ d2: day('other') }) },
      meta: { syncBase: { A: buildBaseHashes(slice({ d1: day('gone'), d2: day('other') })) } },
    };
    const next = applySaveResult(store, 'A', slice({ d2: day('other') }), {
      data: { payload: slice({ d2: day('other') }) },
      conflicts: [],
    });
    expect(next.meta.syncBase.A.days.d1).toBeUndefined();
  });
});

describe('I3 holiday correction is not an edit', () => {
  it('hashes a public holiday the same before and after correction', () => {
    const raw = { tasks: [], mm: { work: 0, improve: 0, leave: 0 } };
    const corrected = { tasks: [], holiday: true, mm: { work: 0, improve: 0, leave: 1 } };
    const stored = { tasks: [{ title: '업무', actual: 1, done: true }], mm: { work: 0.13, improve: 0, leave: 0 } };
    const loaded = structuredClone(stored);
    apply2026PublicHolidaysToDays({ '2026-12-25': loaded });
    expect(entryHash('days', stored, '2026-12-25')).toBe(entryHash('days', loaded, '2026-12-25'));
    expect(entryHash('days', raw, '2026-12-25')).toBe(entryHash('days', corrected, '2026-12-25'));
  });
});

describe('server day holding only MM', () => {
  it('is not deleted by a browser that cannot see it', () => {
    const mmOnly = { tasks: [], mm: { work: 1, improve: 0, leave: 0 } };
    const r = mergeJournalSlices({ mine: slice({ d2: day('x') }), server: slice({ d1: mmOnly }) });
    expect(r.slice.days.d1).toEqual(mmOnly);
  });
});
