import { getEvents } from './db.js';
import { toJsonl, toText, fmtDate } from './format.js';
import { getOutDir, outDirPermission, writeToDir } from './outdir.js';

/**
 * 期間を指定して書き出す。
 * 書き出し先フォルダ（設定画面で選択）があり書き込みが許可されていればそこへ、なければダウンロードフォルダの work-action-log/ へ。
 * @returns {{count:number, dest:string}} dest は表示用の保存先
 */
export async function exportRange(from, to, format = 'jsonl') {
  // 許可ダイアログはクリック直後でないと出せないので、ほかの処理より先に確認する
  const dir = await getOutDir();
  const perm = dir ? await outDirPermission(dir, true).catch(() => 'denied') : undefined;
  const events = await getEvents({ from, to });
  const isText = format === 'text';
  const body = isText ? toText(events) : toJsonl(events);
  const blob = new Blob([body], { type: isText ? 'text/plain;charset=utf-8' : 'application/x-ndjson;charset=utf-8' });
  const a = fmtDate(from), b = fmtDate(to);
  const name = `${a === b ? a : `${a}_${b}`}${isText ? '_ai' : ''}.${isText ? 'txt' : 'jsonl'}`;

  if (dir) {
    try {
      if (perm === 'granted') {
        await writeToDir(dir, name, blob);
        return { count: events.length, dest: `${dir.name}/${name}` };
      }
    } catch (e) { console.warn('[WAL] folder export failed, falling back to downloads', e); }
  }

  const url = URL.createObjectURL(blob);
  await chrome.downloads.download({ url, filename: `work-action-log/${name}`, saveAs: false, conflictAction: 'uniquify' });
  setTimeout(() => URL.revokeObjectURL(url), 60_000);
  return { count: events.length, dest: `ダウンロード/work-action-log/${name}${dir ? '（書き出し先フォルダへの書き込みが許可されていないため）' : ''}` };
}

export function dayRange(dateStr) {
  const d = dateStr ? new Date(`${dateStr}T00:00:00`) : new Date();
  d.setHours(0, 0, 0, 0);
  const from = d.getTime();
  return { from, to: from + 86400000 - 1 };
}
