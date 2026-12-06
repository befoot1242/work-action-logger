// 書き出し先フォルダ（File System Access API）の管理。popup / options 用（service worker からは使わない）。
// フォルダのハンドルは IndexedDB に保存する（ハンドルは chrome.storage には保存できないため）。
// フォルダ名以外のパスはブラウザから取得できない。
const DB_NAME = 'work-action-logger-fs';
const STORE = 'kv';
const KEY = 'outDir';

function kv(mode, fn) {
  return new Promise((resolve, reject) => {
    const req = indexedDB.open(DB_NAME, 1);
    req.onupgradeneeded = () => req.result.createObjectStore(STORE);
    req.onerror = () => reject(req.error);
    req.onsuccess = () => {
      const db = req.result;
      const tx = db.transaction(STORE, mode);
      const r = fn(tx.objectStore(STORE));
      tx.oncomplete = () => { db.close(); resolve(r?.result); };
      tx.onerror = () => { db.close(); reject(tx.error); };
    };
  });
}

export const getOutDir = () => kv('readonly', (st) => st.get(KEY)).catch(() => undefined);
export const clearOutDir = () => kv('readwrite', (st) => st.delete(KEY));

/** フォルダ選択ダイアログを開いて保存する（クリック操作の中で呼ぶこと。popup では開くと閉じてしまうので options で使う） */
export async function pickOutDir() {
  const dir = await window.showDirectoryPicker({ id: 'wal-logs', mode: 'readwrite' });
  await kv('readwrite', (st) => st.put(dir, KEY));
  return dir;
}

/**
 * 書き込み権限を確認する。interactive=true なら必要に応じて許可を求める（クリック操作の中で呼ぶこと）。
 * @returns {'granted'|'prompt'|'denied'}
 */
export async function outDirPermission(dir, interactive = false) {
  const opts = { mode: 'readwrite' };
  let state = await dir.queryPermission(opts);
  if (state === 'prompt' && interactive) {
    try { state = await dir.requestPermission(opts); } catch { /* popup などで許可ダイアログを出せない */ }
  }
  return state;
}

/** フォルダにファイルを書く（同名ファイルは上書き） */
export async function writeToDir(dir, filename, blob) {
  const fh = await dir.getFileHandle(filename, { create: true });
  const w = await fh.createWritable();
  await w.write(blob);
  await w.close();
}
