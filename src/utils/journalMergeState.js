/** 저장·가져오기 결과를 로컬 store에 반영하는 순수 함수. 기준은 store.meta.syncBase[code]. */
import { ENTRY_SECTIONS, entryHash, mergeJournalSlices, sectionEntries } from './journalDayMerge.js';

function cloneStore(store, memberCode) {
  const meta = store.meta || {};
  const slice = JSON.parse(JSON.stringify(store.memberJournals?.[memberCode] || {}));
  const base = JSON.parse(JSON.stringify(meta.syncBase?.[memberCode] || {}));
  ENTRY_SECTIONS.forEach((section) => {
    base[section] = base[section] || {};
    if (section !== 'prefs') slice[section] = slice[section] || {};
  });
  return { slice, base };
}

function setEntry(slice, section, key, value) {
  const missing = value === undefined || value === null;
  if (section === 'prefs') slice.prefs = missing ? null : value;
  else if (missing) delete slice[section][key];
  else slice[section][key] = value;
}

function setBase(base, section, key, hash) {
  if (hash) base[section][key] = hash;
  else delete base[section][key];
}

function entryKeys(section, ...slices) {
  return new Set(slices.flatMap((slice) => Object.keys(sectionEntries(slice, section))));
}

function withMember(store, memberCode, { slice, base, conflicts, updatedAt }) {
  const meta = store.meta || {};
  return {
    ...store,
    memberJournals: { ...store.memberJournals, [memberCode]: slice },
    meta: {
      ...meta,
      syncBase: { ...meta.syncBase, [memberCode]: base },
      ...(conflicts ? { syncConflicts: { ...meta.syncConflicts, [memberCode]: conflicts } } : {}),
      ...(updatedAt
        ? { memberUpdatedAt: { ...meta.memberUpdatedAt, [memberCode]: updatedAt } }
        : {}),
    },
  };
}

export function applySaveResult(store, memberCode, sentSlice, result) {
  const server = result?.data?.payload;
  if (!server) return store;
  const conflicts = result.conflicts || [];
  const { slice, base } = cloneStore(store, memberCode);
  const local = store.memberJournals?.[memberCode];
  let matchesServer = true;

  ENTRY_SECTIONS.forEach((section) => {
    entryKeys(section, local, sentSlice, server).forEach((key) => {
      const value = sectionEntries(server, section)[key];
      const l = entryHash(section, sectionEntries(local, section)[key]);
      const t = entryHash(section, sectionEntries(sentSlice, section)[key]);
      const s = entryHash(section, value);
      const conflicted = conflicts.some((c) => c.section === section && c.key === key);
      if (!conflicted && l === t) {
        setEntry(slice, section, key, s === null ? null : value);
        setBase(base, section, key, s);
        return;
      }
      if (!conflicted && s === t) setBase(base, section, key, s);
      if (l !== s) matchesServer = false;
    });
  });

  return withMember(store, memberCode, {
    slice,
    base,
    conflicts,
    updatedAt: matchesServer ? result.data.updated_at : null,
  });
}

/** 서버에서 가져오기: 보내지 않은 수정과 충돌 항목은 로컬을 유지한다. */
export function applyServerPull(store, memberCode, serverSlice, updatedAt = null) {
  const local = store.memberJournals?.[memberCode];
  const merged = mergeJournalSlices({
    base: store.meta?.syncBase?.[memberCode] || null,
    mine: local,
    server: serverSlice,
  });
  const { slice, base } = cloneStore(store, memberCode);
  let matchesServer = true;

  ENTRY_SECTIONS.forEach((section) => {
    entryKeys(section, local, serverSlice).forEach((key) => {
      const conflicted = merged.conflicts.some((c) => c.section === section && c.key === key);
      const value = sectionEntries(conflicted ? local : merged.slice, section)[key];
      const s = entryHash(section, sectionEntries(serverSlice, section)[key]);
      setEntry(slice, section, key, value);
      if (entryHash(section, value) === s) setBase(base, section, key, s);
      else matchesServer = false;
    });
  });

  return withMember(store, memberCode, {
    slice,
    base,
    conflicts: merged.conflicts,
    updatedAt: matchesServer ? updatedAt : null,
  });
}

/** 파일·Blob 가져오기로 바뀐 항목은 기준을 잊어, 서버와 다르면 충돌로 묻게 한다. */
export function dropBaseForChanged(store, memberCode, previousSlice) {
  if (!store.meta?.syncBase?.[memberCode]) return store;
  const { base } = cloneStore(store, memberCode);
  const current = store.memberJournals?.[memberCode];
  ENTRY_SECTIONS.forEach((section) => {
    entryKeys(section, previousSlice, current).forEach((key) => {
      const before = entryHash(section, sectionEntries(previousSlice, section)[key]);
      const after = entryHash(section, sectionEntries(current, section)[key]);
      if (before !== after) delete base[section][key];
    });
  });
  return withMember(store, memberCode, { slice: current, base });
}

export function resolveConflict(store, memberCode, conflict, choice) {
  const { section, key, server } = conflict;
  const { slice, base } = cloneStore(store, memberCode);
  setBase(base, section, key, entryHash(section, server));
  if (choice === 'server') setEntry(slice, section, key, server);
  const conflicts = (store.meta?.syncConflicts?.[memberCode] || []).filter(
    (c) => !(c.section === section && c.key === key)
  );
  return withMember(store, memberCode, { slice, base, conflicts });
}

/** 아직 서버를 본 적 없는 브라우저의 손대지 않은 예시 데이터는 보내지 않는다. */
export function stripSeedEntries(payload, seedSlice) {
  const next = { ...payload };
  ['days', 'kpiWeekMemos'].forEach((section) => {
    next[section] = Object.fromEntries(
      Object.entries(payload?.[section] || {}).filter(
        ([key, value]) => entryHash(section, value) !== entryHash(section, seedSlice?.[section]?.[key])
      )
    );
  });
  return next;
}
