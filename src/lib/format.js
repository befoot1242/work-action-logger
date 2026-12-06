// ログ整形（拡張機能と Node の tools/summarize.js の両方から使う。chrome API は使わないこと）

const pad = (n, w = 2) => String(n).padStart(w, '0');
export const fmtTime = (ts) => { const d = new Date(ts); return `${pad(d.getHours())}:${pad(d.getMinutes())}:${pad(d.getSeconds())}`; };
export const fmtDate = (ts) => { const d = new Date(ts); return `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}`; };

export function toJsonl(events) {
  return events.map((e) => JSON.stringify(e)).join('\n') + (events.length ? '\n' : '');
}

export function targetLabel(t) {
  if (!t) return '';
  const role = t.role || t.tag || '?';
  const name = t.name || t.label || t.placeholder || t.testId || t.id || t.nameAttr || '';
  let s = name ? `${role} "${name}"` : role;
  if (t.context) {
    const c = t.context;
    const parts = [c.dialog && `dialog「${c.dialog}」`, c.fieldset && `枠「${c.fieldset}」`, c.row && `行「${c.row}」`].filter(Boolean);
    if (parts.length) s += ` in ${parts.join(' / ')}`;
  }
  return s;
}

const val = (v) => (v === undefined ? '(値は記録しない設定)' : JSON.stringify(v));

export function eventLine(e) {
  const t = targetLabel(e.target);
  switch (e.type) {
    case 'navigate': return `NAV ${e.url} (${e.transition || '?'}${e.qualifiers?.length ? '/' + e.qualifiers.join('+') : ''})`;
    case 'spa_navigate': return `NAV(SPA) ${e.url}`;
    case 'page_view': return `PAGE 「${e.title || ''}」${e.h1 ? ` h1「${e.h1}」` : ''}${e.navType && e.navType !== 'navigate' ? ` (${e.navType})` : ''}`;
    case 'click': return `CLICK ${t}${e.mod ? ` [${e.mod}]` : ''}`;
    case 'input': return `INPUT ${t} = ${e.sensitive && e.value === undefined ? '[REDACTED]' : val(e.value)}${e.length != null ? ` (len ${e.length})` : ''}`;
    case 'select': return `SELECT ${t} = ${val(e.value)}`;
    case 'toggle': return `${e.checked ? 'CHECK' : 'UNCHECK'} ${t}`;
    case 'file_select': return `FILE ${t} (${e.fileCount}件: ${(e.extensions || []).join(',')})`;
    case 'submit': return `SUBMIT ${t}`;
    case 'key': return `KEY ${e.mod ? e.mod + '+' : ''}${e.key}${t ? ` on ${t}` : ''}`;
    case 'shortcut': return `SHORTCUT ${e.combo}`;
    case 'clipboard': return `${String(e.action).toUpperCase()}${t ? ` on ${t}` : ''}${e.selectionLength ? ` (${e.selectionLength}文字)` : ''}${e.text !== undefined ? ` = ${JSON.stringify(e.text)}` : ''}`;
    case 'tab_activate': return `TAB切替 → ${e.url}${e.title ? ` 「${e.title}」` : ''}`;
    case 'tab_open': return `TAB作成${e.openerTabId != null ? ` (from t${e.openerTabId})` : ''}`;
    case 'tab_close': return 'TABを閉じる';
    case 'browser_blur': return '--- ブラウザ外（他アプリ）へ ---';
    case 'browser_focus': return '--- ブラウザに戻る ---';
    case 'download_start': return `DOWNLOAD開始 ${e.url || ''}${e.mime ? ` (${e.mime})` : ''}`;
    case 'download_complete': return `DOWNLOAD完了 ${e.filename || ''}`;
    case 'marker': return `===== ${e.markType || 'note'}: ${e.label || ''} =====`;
    case 'recording_start': return '##### 記録開始 #####';
    case 'recording_stop': return '##### 記録停止 #####';
    default: return e.type;
  }
}

const PAGE_EVENTS = new Set(['click', 'input', 'select', 'toggle', 'file_select', 'submit', 'key', 'clipboard', 'page_view']);
const NAV_EVENTS = new Set(['navigate', 'spa_navigate', 'tab_activate']);
const LOCATOR_EVENTS = new Set(['click', 'input', 'select', 'toggle', 'file_select']);
const TEXT_ROLES = new Set(['textbox', 'searchbox', 'combobox', 'spinbutton']);

function redundantClick(e, next) {
  return e.type === 'click' && TEXT_ROLES.has(e.target?.role) && next
    && (next.type === 'input' || next.type === 'select') && next.tabId === e.tabId
    && next.target?.css === e.target?.css;
}

/** AIに渡しやすい圧縮テキスト形式 */
export function toText(events) {
  const out = [
    '# Work Action Log',
    `# events: ${events.length}`,
    '# 凡例: [tN]=タブID / "@ URL"=以降の操作が行われたページ / ⤷=Playwrightロケータ候補',
    '# 値は記録モードにより形だけ残している場合あり（9=数字, a/A=英字, あ=全角文字）',
  ];
  let lastDay = '', lastSession, lastUrl = '', lastLine = '', lastIdx = -1, repeat = 0, base = '';
  events.forEach((e, i) => {
    if (redundantClick(e, events[i + 1])) return;
    const day = fmtDate(e.ts);
    if (day !== lastDay) { out.push('', `## ${day}`); lastDay = day; lastUrl = ''; lastLine = ''; }
    if (e.session && e.session !== lastSession) { out.push(`### session ${e.session}`); lastSession = e.session; }
    if (PAGE_EVENTS.has(e.type) && e.url && e.url !== lastUrl) {
      out.push(`@ ${e.url}${e.inFrame ? ' (iframe)' : ''}`);
      lastUrl = e.url; lastLine = '';
    }
    if (NAV_EVENTS.has(e.type) && e.url) lastUrl = e.url;
    const line = `${e.tabId != null ? `[t${e.tabId}] ` : ''}${eventLine(e)}`;
    if (line === lastLine) { repeat++; out[lastIdx] = `${base} (×${repeat + 1})`; return; }
    repeat = 0;
    base = `${fmtTime(e.ts)} ${line}`;
    out.push(base);
    lastIdx = out.length - 1;
    lastLine = line;
    if (LOCATOR_EVENTS.has(e.type) && e.target?.locator) out.push(`         ⤷ ${e.target.locator}`);
  });
  return out.join('\n') + '\n';
}
