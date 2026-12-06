import { getEvents } from './db.js';
import { toJsonl, toText, fmtDate } from './format.js';

/** 期間を指定してダウンロードフォルダの work-action-log/ に書き出す */
export async function exportRange(from, to, format = 'jsonl') {
  const events = await getEvents({ from, to });
  const isText = format === 'text';
  const body = isText ? toText(events) : toJsonl(events);
  const blob = new Blob([body], { type: isText ? 'text/plain;charset=utf-8' : 'application/x-ndjson;charset=utf-8' });
  const url = URL.createObjectURL(blob);
  const a = fmtDate(from), b = fmtDate(to);
  const filename = `work-action-log/${a === b ? a : `${a}_${b}`}${isText ? '_ai' : ''}.${isText ? 'txt' : 'jsonl'}`;
  await chrome.downloads.download({ url, filename, saveAs: false, conflictAction: 'uniquify' });
  setTimeout(() => URL.revokeObjectURL(url), 60_000);
  return events.length;
}

export function dayRange(dateStr) {
  const d = dateStr ? new Date(`${dateStr}T00:00:00`) : new Date();
  d.setHours(0, 0, 0, 0);
  const from = d.getTime();
  return { from, to: from + 86400000 - 1 };
}
