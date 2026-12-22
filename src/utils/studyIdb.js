export const STUDY_DB_NAME = 'tms-study-room-v1';
const STORES = ['lectures', 'files', 'progress', 'posts', 'lab'];

function done(request) {
  return new Promise((resolve, reject) => {
    request.onsuccess = () => resolve(request.result);
    request.onerror = () => reject(request.error);
  });
}

export function createIdbBackend() {
  let opening = null;
  const open = () => {
    if (!opening) {
      const request = indexedDB.open(STUDY_DB_NAME, 1);
      request.onupgradeneeded = () => STORES.forEach((s) => request.result.createObjectStore(s, { keyPath: 'id' }));
      opening = done(request).catch((error) => {
        opening = null;
        throw error;
      });
    }
    return opening;
  };

  return {
    async get(store, key) {
      return done((await open()).transaction(store).objectStore(store).get(key));
    },
    async getAll(store) {
      return done((await open()).transaction(store).objectStore(store).getAll());
    },
    async batch(ops) {
      if (!ops.length) return;
      const db = await open();
      const tx = db.transaction([...new Set(ops.map((o) => o.store))], 'readwrite');
      const finished = new Promise((resolve, reject) => {
        tx.oncomplete = () => resolve();
        tx.onabort = () => reject(tx.error);
      });
      ops.forEach((o) => {
        const target = tx.objectStore(o.store);
        if (o.type === 'put') target.put(o.value);
        else target.delete(o.key);
      });
      await finished;
    },
  };
}
