import { getSettings, saveSettings, urlAllowed } from './lib/settings.js';
import { countEvents, getRecent } from './lib/db.js';
import { eventLine, fmtTime } from './lib/format.js';
import { exportRange, dayRange } from './lib/export.js';

const $ = (id) => document.getElementById(id);
const toast = (msg) => { $('toast').textContent = msg; setTimeout(() => { $('toast').textContent = ''; }, 3000); };

let activeTab = null;

async function render() {
  const s = await getSettings();
  $('dot').classList.toggle('on', s.recording);
  $('state').textContent = s.recording ? '記録中' : '停止中';
  $('session').textContent = s.recording && s.sessionId ? s.sessionId : '';
  $('toggle').textContent = s.recording ? '停止' : '記録開始';
  $('toggle').className = s.recording ? '' : 'rec';
  for (const id of ['markStart', 'markEnd', 'markNote']) $(id).disabled = !s.recording;

  const today = dayRange();
  const [nToday, nAll] = await Promise.all([countEvents(today), countEvents()]);
  $('counts').textContent = `今日 ${nToday} 件 ／ 全体 ${nAll} 件（保持 ${s.retentionDays} 日）`;

  const recent = await getRecent(8);
  $('recent').textContent = recent.length ? recent.map((e) => `${fmtTime(e.ts)} ${eventLine(e)}`).join('\n') : '（まだ記録はありません）';

  // このサイトの記録対象状態
  let host = '';
  try { host = activeTab?.url ? new URL(activeTab.url).hostname : ''; } catch { /* noop */ }
  if (!host) { $('site').textContent = '（記録できないページ）'; $('siteBtn').hidden = true; return; }
  $('siteBtn').hidden = false;
  const allowed = urlAllowed(activeTab.url, s);
  $('site').textContent = `${host}：${allowed ? '記録対象' : '対象外'}`;
  if (s.filterMode === 'allowlist') $('siteBtn').textContent = allowed ? '許可リストから外す' : '許可リストに追加';
  else $('siteBtn').textContent = allowed ? '除外リストに追加' : '除外リストから外す';
  $('siteBtn').onclick = async () => {
    const key = s.filterMode === 'allowlist' ? 'allowlist' : 'denylist';
    const list = new Set(s[key]);
    if (list.has(host)) list.delete(host); else list.add(host);
    await saveSettings({ [key]: [...list] });
    render();
  };
}

$('toggle').onclick = async () => {
  const s = await getSettings();
  const res = await chrome.runtime.sendMessage({ kind: 'wal:setRecording', on: !s.recording });
  if (!res?.ok) toast('切り替えに失敗しました: ' + (res?.error || ''));
  render();
};

async function mark(markType) {
  const label = $('markLabel').value.trim();
  if (markType === 'task_start' && !label) { toast('作業名を入れてください'); $('markLabel').focus(); return; }
  await chrome.runtime.sendMessage({ kind: 'wal:marker', markType, label });
  if (markType !== 'task_start') $('markLabel').value = '';
  toast('マーカーを挿入しました');
  render();
}
$('markStart').onclick = () => mark('task_start');
$('markEnd').onclick = () => mark('task_end');
$('markNote').onclick = () => mark('note');

async function doExport(fmt) {
  const { from, to } = dayRange();
  const { count, dest } = await exportRange(from, to, fmt);
  toast(`${count} 件を書き出しました → ${dest}`);
}
$('expJsonl').onclick = () => doExport('jsonl');
$('expText').onclick = () => doExport('text');
$('openOptions').onclick = (e) => { e.preventDefault(); chrome.runtime.openOptionsPage(); };

[activeTab] = await chrome.tabs.query({ active: true, currentWindow: true });
render();
