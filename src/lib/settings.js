// 設定・URLフィルタ・マスキングの共通処理（service worker / popup / options 用）
// ※ content.js は ES Module を import できないため、同等の処理を content.js 内に複製している。
//   ここを変更したら content.js 側も合わせること。

export const DEFAULT_SETTINGS = Object.freeze({
  recording: false,
  sessionId: null,
  filterMode: 'denylist', // 'denylist' = 除外リスト以外を記録 / 'allowlist' = 許可リストのみ記録
  allowlist: [],
  denylist: [],
  valueMode: 'shape', // 'none' = 値を記録しない / 'shape' = 形だけ（9=数字, a/A=英字, あ=全角） / 'raw' = そのまま
  retentionDays: 14,
  recordSecrets: false, // true = パスワード欄の値・URLのtoken等・クリップボードの中身もそのまま記録する
});

export async function getSettings() {
  const { settings } = await chrome.storage.local.get('settings');
  return { ...DEFAULT_SETTINGS, ...(settings || {}) };
}

export async function saveSettings(patch) {
  const next = { ...(await getSettings()), ...patch };
  await chrome.storage.local.set({ settings: next });
  return next;
}

/** "example.com" はサブドメインも含む。"example.com/admin" はパス前方一致。"*." と "https://" は無視。 */
export function hostPathMatches(url, pattern) {
  let p = String(pattern || '').trim().toLowerCase().replace(/^https?:\/\//, '').replace(/^\*\./, '');
  if (!p) return false;
  let u;
  try { u = new URL(url); } catch { return false; }
  const slash = p.indexOf('/');
  const pHost = slash >= 0 ? p.slice(0, slash) : p;
  const pPath = slash >= 0 ? p.slice(slash) : '';
  const host = u.hostname.toLowerCase();
  const h = pHost.includes(':') && u.port ? `${host}:${u.port}` : host;
  if (!(h === pHost || h.endsWith('.' + pHost))) return false;
  return !pPath || u.pathname.toLowerCase().startsWith(pPath);
}

export function urlAllowed(url, s) {
  if (!url || !/^(https?|file):/i.test(url)) return false;
  if (s.filterMode === 'allowlist') return (s.allowlist || []).some((p) => hostPathMatches(url, p));
  return !(s.denylist || []).some((p) => hostPathMatches(url, p));
}

/** 値の「形」だけ残す: 2026-12-06 → 9999-99-99, 山田 太郎 → あ あ… */
export function shape(v) {
  return String(v ?? '')
    .slice(0, 100)
    .replace(/[0-9０-９]/g, '9')
    .replace(/[a-zａ-ｚ]/g, 'a')
    .replace(/[A-ZＡ-Ｚ]/g, 'A')
    .replace(/[^\x00-\x7F]/g, 'あ');
}

export function maskValue(v, mode) {
  if (mode === 'none') return undefined;
  if (mode === 'raw') return String(v ?? '').slice(0, 200);
  return shape(v);
}

const SENSITIVE_PARAM = /(token|code|session|sid|key|secret|sig|auth|pass|pwd|otp|ticket|nonce|state|saml|jwt|credential)/i;

/** URLから認証情報系パラメータを除去し、クエリ値・ID的なパスを記録モードに応じてマスクする */
export function redactUrl(raw, mode, recordSecrets = false) {
  let u;
  try { u = new URL(raw); } catch { return raw; }
  if (!/^https?:$/.test(u.protocol)) return `${u.protocol}${u.pathname ? '//' + u.pathname : ''}`;
  let path = u.pathname;
  try { path = decodeURI(path); } catch { /* keep encoded */ }
  if (mode !== 'raw') {
    path = path.split('/').map((seg) => (/\d{3,}|^[0-9a-f-]{16,}$/i.test(seg) ? shape(seg) : seg)).join('/');
  }
  const params = [...u.searchParams.entries()];
  const q = params.length
    ? '?' + params.map(([k, v]) => `${k}=${SENSITIVE_PARAM.test(k) ? (recordSecrets ? v : 'REDACTED') : mode === 'raw' ? v : mode === 'none' ? '*' : shape(v)}`).join('&')
    : '';
  let hash = u.hash;
  if (!recordSecrets && hash && /(token|code|state|session|key)=/i.test(hash)) hash = '#REDACTED';
  return `${u.protocol}//${u.host}${path}${q}${hash}`;
}
