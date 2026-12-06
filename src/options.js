import { getSettings, saveSettings } from './lib/settings.js';
import { countEvents, oldestTs, clearAll } from './lib/db.js';
import { fmtDate } from './lib/format.js';
import { exportRange, dayRange } from './lib/export.js';
import { getOutDir, pickOutDir, clearOutDir, outDirPermission } from './lib/outdir.js';

const $ = (id) => document.getElementById(id);
const lines = (t) => t.split(/\r?\n/).map((s) => s.trim()).filter(Boolean);
const flash = (el, msg) => { el.textContent = msg; setTimeout(() => { el.textContent = ''; }, 4000); };

async function load() {
  const s = await getSettings();
  document.querySelector(`input[name=valueMode][value=${s.valueMode}]`).checked = true;
  document.querySelector(`input[name=filterMode][value=${s.filterMode}]`).checked = true;
  $('allowlist').value = s.allowlist.join('\n');
  $('denylist').value = s.denylist.join('\n');
  $('retentionDays').value = s.retentionDays;
  $('recordSecrets').checked = !!s.recordSecrets;
  const [n, oldest] = await Promise.all([countEvents(), oldestTs()]);
  $('stats').textContent = n ? `保存中：${n} 件（${fmtDate(oldest)} 〜）` : '保存中の記録はありません';
  const today = fmtDate(Date.now());
  $('from').value ||= today;
  $('to').value ||= today;
}

$('save').onclick = async () => {
  const s = await saveSettings({
    valueMode: document.querySelector('input[name=valueMode]:checked').value,
    filterMode: document.querySelector('input[name=filterMode]:checked').value,
    allowlist: lines($('allowlist').value),
    denylist: lines($('denylist').value),
    retentionDays: Math.min(365, Math.max(1, Number($('retentionDays').value) || 14)),
    recordSecrets: $('recordSecrets').checked,
  });
  if (s.filterMode === 'allowlist' && !s.allowlist.length) flash($('saved'), '保存しました（許可リストが空なので何も記録されません）');
  else flash($('saved'), '保存しました');
};

async function doExport(fmt) {
  const from = dayRange($('from').value).from;
  const to = dayRange($('to').value).to;
  if (from > to) { flash($('expMsg'), '期間が逆です'); return; }
  const { count, dest } = await exportRange(from, to, fmt);
  flash($('expMsg'), `${count} 件を書き出しました → ${dest}`);
}

// 書き出し先フォルダ
async function renderOutDir() {
  const dir = await getOutDir();
  if (!dir) { $('outDir').textContent = 'ダウンロード/work-action-log/（初期設定）'; $('outDirReset').hidden = true; return; }
  const perm = await outDirPermission(dir).catch(() => 'denied');
  $('outDir').textContent = `フォルダ「${dir.name}」${perm === 'granted' ? '' : '（次の書き出し時に書き込みの許可を求めます）'}`;
  $('outDirReset').hidden = false;
}
$('outDirPick').onclick = async () => {
  try {
    await pickOutDir();
    flash($('outDirMsg'), 'フォルダを設定しました');
  } catch (e) {
    if (e?.name !== 'AbortError') flash($('outDirMsg'), 'フォルダを設定できませんでした: ' + e);
  }
  renderOutDir();
};
$('outDirReset').onclick = async () => { await clearOutDir(); flash($('outDirMsg'), 'ダウンロードフォルダに戻しました'); renderOutDir(); };
renderOutDir();
$('expJsonl').onclick = () => doExport('jsonl');
$('expText').onclick = () => doExport('text');

// 誤操作防止：2回押しで削除
let armed = null;
$('clear').onclick = async () => {
  if (!armed) {
    $('clear').textContent = 'もう一度押すと削除（元に戻せません）';
    armed = setTimeout(() => { armed = null; $('clear').textContent = 'すべての記録を削除'; }, 4000);
    return;
  }
  clearTimeout(armed); armed = null;
  await clearAll();
  $('clear').textContent = 'すべての記録を削除';
  flash($('clearMsg'), '削除しました');
  load();
};

load();
