// Work Action Logger - service worker
// content script からのイベント保存、ページ遷移・タブ・ウィンドウフォーカス・ダウンロードの記録、記録ON/OFF、古いログの自動削除。
import { getSettings, saveSettings, urlAllowed, redactUrl, DEFAULT_SETTINGS } from './lib/settings.js';
import { addEvent, deleteOlderThan } from './lib/db.js';

const pad = (n) => String(n).padStart(2, '0');
function newSessionId() {
  const d = new Date();
  return `${d.getFullYear()}${pad(d.getMonth() + 1)}${pad(d.getDate())}-${pad(d.getHours())}${pad(d.getMinutes())}-${Math.random().toString(36).slice(2, 6)}`;
}

async function store(s, ev) {
  ev.ts ??= Date.now();
  ev.session = s.sessionId || undefined;
  await addEvent(ev);
}

async function updateBadge(recording) {
  await chrome.action.setBadgeText({ text: recording ? 'REC' : '' });
  await chrome.action.setBadgeBackgroundColor({ color: '#d93025' });
}

async function setRecording(on) {
  let s = await getSettings();
  if (on === s.recording) return s;
  if (on) {
    s = await saveSettings({ recording: true, sessionId: newSessionId() });
    await store(s, { type: 'recording_start' });
  } else {
    await store(s, { type: 'recording_stop' });
    s = await saveSettings({ recording: false });
  }
  await updateBadge(on);
  return s;
}

async function addMarker(markType, label) {
  const s = await getSettings();
  await store(s, { type: 'marker', markType: markType || 'note', label: String(label || '').slice(0, 200) });
}

// ---------- メッセージ ----------
chrome.runtime.onMessage.addListener((msg, sender, sendResponse) => {
  if (msg?.kind === 'wal:event') {
    (async () => {
      const s = await getSettings();
      if (!s.recording) return;
      if (sender.tab?.url && !urlAllowed(sender.tab.url, s)) return; // 二重チェック
      const ev = msg.event;
      ev.tabId = sender.tab?.id;
      ev.windowId = sender.tab?.windowId;
      if (sender.frameId) ev.frameId = sender.frameId;
      await store(s, ev);
    })().catch((e) => console.warn('[WAL] store failed', e));
    return false;
  }
  if (msg?.kind === 'wal:setRecording') {
    setRecording(!!msg.on).then((s) => sendResponse({ ok: true, settings: s }), (e) => sendResponse({ ok: false, error: String(e) }));
    return true;
  }
  if (msg?.kind === 'wal:marker') {
    addMarker(msg.markType, msg.label).then(() => sendResponse({ ok: true }), (e) => sendResponse({ ok: false, error: String(e) }));
    return true;
  }
  return false;
});

// ---------- ページ遷移 ----------
const isWeb = (url) => /^(https?|file):/i.test(url || '');

chrome.webNavigation.onCommitted.addListener(async (d) => {
  if (d.frameId !== 0 || !isWeb(d.url)) return;
  const s = await getSettings();
  if (!s.recording || !urlAllowed(d.url, s)) return;
  await store(s, { type: 'navigate', tabId: d.tabId, url: redactUrl(d.url, s.valueMode, s.recordSecrets), transition: d.transitionType, qualifiers: d.transitionQualifiers?.length ? d.transitionQualifiers : undefined });
});

chrome.webNavigation.onHistoryStateUpdated.addListener(async (d) => {
  if (d.frameId !== 0 || !isWeb(d.url)) return;
  const s = await getSettings();
  if (!s.recording || !urlAllowed(d.url, s)) return;
  await store(s, { type: 'spa_navigate', tabId: d.tabId, url: redactUrl(d.url, s.valueMode, s.recordSecrets) });
});

// ---------- タブ・ウィンドウ ----------
chrome.tabs.onActivated.addListener(async ({ tabId, windowId }) => {
  const s = await getSettings();
  if (!s.recording) return;
  let tab;
  try { tab = await chrome.tabs.get(tabId); } catch { return; }
  const ok = urlAllowed(tab.url, s);
  await store(s, { type: 'tab_activate', tabId, windowId, url: ok ? redactUrl(tab.url, s.valueMode, s.recordSecrets) : '[対象外]', title: ok ? (tab.title || '').slice(0, 120) : undefined });
});

chrome.tabs.onCreated.addListener(async (tab) => {
  const s = await getSettings();
  if (s.recording) await store(s, { type: 'tab_open', tabId: tab.id, openerTabId: tab.openerTabId });
});

chrome.tabs.onRemoved.addListener(async (tabId) => {
  const s = await getSettings();
  if (s.recording) await store(s, { type: 'tab_close', tabId });
});

let lastFocus = null;
chrome.windows.onFocusChanged.addListener(async (windowId) => {
  const s = await getSettings();
  if (!s.recording) return;
  const state = windowId === chrome.windows.WINDOW_ID_NONE ? 'browser_blur' : 'browser_focus';
  if (state === lastFocus) return;
  lastFocus = state;
  await store(s, { type: state });
});

// ---------- ダウンロード（定型作業の終点になりやすい） ----------
const basename = (p) => String(p || '').split(/[\\/]/).pop();

chrome.downloads.onCreated.addListener(async (item) => {
  if (item.byExtensionId === chrome.runtime.id) return; // 自分の書き出しは除外
  const s = await getSettings();
  if (!s.recording) return;
  const src = item.finalUrl || item.url;
  if (isWeb(src) && !urlAllowed(src, s)) return;
  await store(s, { type: 'download_start', downloadId: item.id, url: isWeb(src) ? redactUrl(src, s.valueMode, s.recordSecrets) : src.split(':')[0] + ':', mime: item.mime || undefined });
});

chrome.downloads.onChanged.addListener(async (delta) => {
  if (delta.state?.current !== 'complete') return;
  const s = await getSettings();
  if (!s.recording) return;
  const [item] = await chrome.downloads.search({ id: delta.id });
  if (!item || item.byExtensionId === chrome.runtime.id) return;
  await store(s, { type: 'download_complete', downloadId: item.id, filename: basename(item.filename) });
});

// ---------- ショートカット ----------
chrome.commands.onCommand.addListener(async (command) => {
  if (command === 'toggle-recording') {
    const s = await getSettings();
    await setRecording(!s.recording);
  } else if (command === 'add-marker') {
    const s = await getSettings();
    if (s.recording) await addMarker('note', 'ショートカットで挿入');
  }
});

// ---------- 初期化・保持期間 ----------
async function cleanup() {
  const s = await getSettings();
  const days = Math.max(1, Number(s.retentionDays) || DEFAULT_SETTINGS.retentionDays);
  const n = await deleteOlderThan(Date.now() - days * 86400000);
  if (n) console.info(`[WAL] ${n} 件の古いイベントを削除`);
}

chrome.runtime.onInstalled.addListener(async () => {
  const { settings } = await chrome.storage.local.get('settings');
  if (!settings) await chrome.storage.local.set({ settings: { ...DEFAULT_SETTINGS } });
  await chrome.alarms.create('cleanup', { periodInMinutes: 360 });
  await updateBadge((await getSettings()).recording);
  await cleanup();
});

chrome.runtime.onStartup.addListener(async () => {
  await updateBadge((await getSettings()).recording);
});

chrome.alarms.onAlarm.addListener((a) => { if (a.name === 'cleanup') cleanup(); });
