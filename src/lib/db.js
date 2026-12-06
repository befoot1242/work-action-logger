// IndexedDB ラッパー（service worker / popup / options で共有。拡張機能の同一オリジン）
const DB_NAME = 'work-action-logger';
const STORE = 'events';
const VERSION = 1;

let dbPromise = null;

export function openDb() {
  if (!dbPromise) {
    dbPromise = new Promise((resolve, reject) => {
      const req = indexedDB.open(DB_NAME, VERSION);
      req.onupgradeneeded = () => {
        const st = req.result.createObjectStore(STORE, { keyPath: 'id', autoIncrement: true });
        st.createIndex('ts', 'ts');
      };
      req.onsuccess = () => resolve(req.result);
      req.onerror = () => { dbPromise = null; reject(req.error); };
    });
  }
  return dbPromise;
}

function run(mode, body) {
  return openDb().then((db) => new Promise((resolve, reject) => {
    const tx = db.transaction(STORE, mode);
    const out = { value: undefined };
    body(tx.objectStore(STORE), out);
    tx.oncomplete = () => resolve(out.value);
    tx.onerror = () => reject(tx.error);
    tx.onabort = () => reject(tx.error);
  }));
}

export function addEvent(ev) {
  return run('readwrite', (st) => { st.add(ev); });
}

/** ts の範囲で時系列順に取得 */
export function getEvents({ from = 0, to = Number.MAX_SAFE_INTEGER } = {}) {
  return run('readonly', (st, out) => {
    out.value = [];
    st.index('ts').openCursor(IDBKeyRange.bound(from, to)).onsuccess = (e) => {
      const c = e.target.result;
      if (c) { out.value.push(c.value); c.continue(); }
    };
  });
}

export function getRecent(n = 10) {
  return run('readonly', (st, out) => {
    out.value = [];
    st.index('ts').openCursor(null, 'prev').onsuccess = (e) => {
      const c = e.target.result;
      if (c && out.value.length < n) { out.value.push(c.value); c.continue(); }
    };
  }).then((a) => a.reverse());
}

export function countEvents({ from = 0, to = Number.MAX_SAFE_INTEGER } = {}) {
  return run('readonly', (st, out) => {
    st.index('ts').count(IDBKeyRange.bound(from, to)).onsuccess = (e) => { out.value = e.target.result; };
  });
}

export function oldestTs() {
  return run('readonly', (st, out) => {
    st.index('ts').openCursor().onsuccess = (e) => { out.value = e.target.result?.value.ts; };
  });
}

export function deleteOlderThan(ts) {
  return run('readwrite', (st, out) => {
    out.value = 0;
    st.index('ts').openCursor(IDBKeyRange.upperBound(ts, true)).onsuccess = (e) => {
      const c = e.target.result;
      if (c) { c.delete(); out.value++; c.continue(); }
    };
  });
}

export function clearAll() {
  return run('readwrite', (st) => { st.clear(); });
}
