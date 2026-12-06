// Work Action Logger - content script
// ページ内の操作（クリック・入力確定・送信・一部キー・クリップボード操作）を記録して service worker へ送る。
// ・キー入力を1文字ずつ記録することはしない（入力は change / blur 時の確定値のみ）
// ・パスワード等の機微な欄の値は [REDACTED]（recordSecrets=true のときはそのまま記録）
// ・クリップボードは操作があったことだけ記録（recordSecrets=true のときは中身も記録）
// ※ ES Module を import できないため、src/lib/settings.js の一部を複製している。
(() => {
  'use strict';
  if (window.__workActionLoggerLoaded) return;
  window.__workActionLoggerLoaded = true;

  const IS_TOP = window === window.top;
  const DEFAULTS = { recording: false, filterMode: 'denylist', allowlist: [], denylist: [], valueMode: 'shape', recordSecrets: false };
  let settings = null;

  const ready = chrome.storage.local.get('settings')
    .then(({ settings: s }) => { settings = { ...DEFAULTS, ...(s || {}) }; })
    .catch(() => { settings = { ...DEFAULTS }; });

  chrome.storage.onChanged.addListener((changes, area) => {
    if (area === 'local' && changes.settings) settings = { ...DEFAULTS, ...(changes.settings.newValue || {}) };
  });

  // ---------------- settings.js と同等の処理 ----------------
  function hostPathMatches(url, pattern) {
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
  function urlAllowed(url, s) {
    if (!url || !/^(https?|file):/i.test(url)) return false;
    if (s.filterMode === 'allowlist') return (s.allowlist || []).some((p) => hostPathMatches(url, p));
    return !(s.denylist || []).some((p) => hostPathMatches(url, p));
  }
  function shape(v) {
    return String(v ?? '').slice(0, 100)
      .replace(/[0-9０-９]/g, '9').replace(/[a-zａ-ｚ]/g, 'a').replace(/[A-ZＡ-Ｚ]/g, 'A').replace(/[^\x00-\x7F]/g, 'あ');
  }
  function maskValue(v) {
    const mode = settings.valueMode;
    if (mode === 'none') return undefined;
    if (mode === 'raw') return String(v ?? '').slice(0, 200);
    return shape(v);
  }
  const SENSITIVE_PARAM = /(token|code|session|sid|key|secret|sig|auth|pass|pwd|otp|ticket|nonce|state|saml|jwt|credential)/i;
  function redactUrl(raw) {
    const mode = settings.valueMode;
    let u;
    try { u = new URL(raw); } catch { return raw; }
    if (!/^https?:$/.test(u.protocol)) return `${u.protocol}${u.pathname ? '//' + u.pathname : ''}`;
    let path = u.pathname;
    try { path = decodeURI(path); } catch { /* keep */ }
    if (mode !== 'raw') path = path.split('/').map((seg) => (/\d{3,}|^[0-9a-f-]{16,}$/i.test(seg) ? shape(seg) : seg)).join('/');
    const params = [...u.searchParams.entries()];
    const q = params.length
      ? '?' + params.map(([k, v]) => `${k}=${SENSITIVE_PARAM.test(k) ? (settings.recordSecrets ? v : 'REDACTED') : mode === 'raw' ? v : mode === 'none' ? '*' : shape(v)}`).join('&')
      : '';
    let hash = u.hash;
    if (!settings.recordSecrets && hash && /(token|code|state|session|key)=/i.test(hash)) hash = '#REDACTED';
    return `${u.protocol}//${u.host}${path}${q}${hash}`;
  }
  // ---------------------------------------------------------

  function frameAllowed() {
    const href = location.href;
    const anc = location.ancestorOrigins;
    const hasAnc = anc && anc.length > 0;
    if (/^(about|blob|data):/i.test(href)) { if (!hasAnc) return false; }
    else if (!urlAllowed(href, settings)) return false;
    if (hasAnc && !urlAllowed(anc[anc.length - 1] + '/', settings)) return false; // トップページ側も判定
    return true;
  }
  function contextAlive() { try { return !!chrome.runtime?.id; } catch { return false; } }
  function active() { return !!(settings && settings.recording && frameAllowed()); }

  function emit(type, data) {
    if (!active() || !contextAlive()) return;
    const ev = { type, ts: Date.now(), url: redactUrl(location.href), title: (document.title || '').slice(0, 120), ...data };
    if (!IS_TOP) ev.inFrame = true;
    try { chrome.runtime.sendMessage({ kind: 'wal:event', event: ev }).catch(() => {}); } catch { /* 拡張再読込後など */ }
  }

  // ---------------- 要素の記述 ----------------
  const clean = (s, n = 80) => String(s || '').replace(/\s+/g, ' ').trim().slice(0, n);
  const SENSITIVE_HINT = /(pass(word|code)?|pwd|secret|token|otp|cvv|cvc|card.?(no|num)|暗証|パスワード|ワンタイム|認証コード|マイナンバー|個人番号|口座番号|セキュリティコード)/i;
  const SENSITIVE_AUTOCOMPLETE = /(cc-|one-time-code|current-password|new-password)/i;

  function byIds(el, ids) {
    const root = el.getRootNode();
    return ids.split(/\s+/).map((id) => (root.getElementById ? root.getElementById(id) : document.getElementById(id))?.innerText || '').join(' ');
  }
  function labelText(el) {
    if (el.labels && el.labels.length) return clean(el.labels[0].innerText);
    const lb = el.getAttribute('aria-labelledby');
    if (lb) return clean(byIds(el, lb));
    const wrap = el.closest('label');
    if (wrap && wrap !== el) return clean(wrap.innerText);
    return '';
  }
  function isSensitive(el) {
    if (!(el instanceof Element)) return false;
    if (el.tagName === 'INPUT' && el.type === 'password') return true;
    if (SENSITIVE_AUTOCOMPLETE.test(el.getAttribute('autocomplete') || '')) return true;
    const hints = [el.getAttribute('name'), el.id, el.getAttribute('aria-label'), el.getAttribute('placeholder'),
      /^(INPUT|TEXTAREA)$/.test(el.tagName) ? labelText(el) : ''].join(' ');
    return SENSITIVE_HINT.test(hints);
  }
  function roleOf(el) {
    const r = el.getAttribute('role');
    if (r) return r.split(/\s+/)[0];
    const tag = el.tagName;
    if (el.isContentEditable) return 'textbox';
    switch (tag) {
      case 'A': return el.hasAttribute('href') ? 'link' : null;
      case 'BUTTON': case 'SUMMARY': return 'button';
      case 'SELECT': return el.multiple || el.size > 1 ? 'listbox' : 'combobox';
      case 'TEXTAREA': return 'textbox';
      case 'IMG': return 'img';
      case 'OPTION': return 'option';
      case 'TD': return 'cell';
      case 'TH': return 'columnheader';
      case 'LI': return 'listitem';
      case 'LABEL': return 'label';
      case 'INPUT': {
        const t = (el.type || 'text').toLowerCase();
        if (['button', 'submit', 'reset', 'image'].includes(t)) return 'button';
        if (t === 'checkbox' || t === 'radio') return t;
        if (t === 'range') return 'slider';
        if (t === 'number') return 'spinbutton';
        if (t === 'search') return 'searchbox';
        if (t === 'file') return 'file';
        return 'textbox';
      }
      default: return /^H[1-6]$/.test(tag) ? 'heading' : null;
    }
  }
  function accName(el) {
    const al = el.getAttribute('aria-label');
    if (al) return clean(al);
    const lb = el.getAttribute('aria-labelledby');
    if (lb) { const t = clean(byIds(el, lb)); if (t) return t; }
    const tag = el.tagName;
    if (tag === 'FORM') {
      return clean(el.getAttribute('name') || el.id || el.querySelector('legend,h1,h2,h3')?.innerText);
    }
    if (/^(INPUT|SELECT|TEXTAREA)$/.test(tag)) {
      if (tag === 'INPUT' && /^(button|submit|reset)$/i.test(el.type)) return clean(el.value || el.type);
      if (tag === 'INPUT' && el.type === 'image') return clean(el.alt);
      return labelText(el) || clean(el.getAttribute('placeholder') || el.getAttribute('title'));
    }
    if (tag === 'IMG') return clean(el.alt || el.title);
    const txt = clean(el.innerText);
    if (txt) return txt;
    const img = el.querySelector('img[alt]');
    if (img) return clean(img.alt);
    const svgTitle = el.querySelector('svg title');
    if (svgTitle) return clean(svgTitle.textContent);
    return clean(el.getAttribute('title'));
  }
  const looksDynamic = (id) => /(\d{4,}|[0-9a-f]{8,}|^:r|^ember\d|^v-\d|^el-id-|^mui-\d|-\d+$)/i.test(id);
  function cssPath(el) {
    const parts = [];
    let n = el;
    for (let depth = 0; n && n.nodeType === 1 && depth < 6; depth++) {
      if (n.id && !looksDynamic(n.id)) { parts.unshift('#' + CSS.escape(n.id)); break; }
      let sel = n.tagName.toLowerCase();
      const p = n.parentElement;
      if (p) {
        const same = [...p.children].filter((c) => c.tagName === n.tagName);
        if (same.length > 1) sel += `:nth-of-type(${same.indexOf(n) + 1})`;
      }
      parts.unshift(sel);
      n = p;
    }
    const prefix = el.getRootNode() instanceof ShadowRoot ? '(shadow) ' : '';
    return prefix + parts.join(' > ');
  }
  const q = (s) => `'${String(s).replace(/\\/g, '\\\\').replace(/'/g, "\\'")}'`;
  function locatorHint(d) {
    if (d.testId) return `getByTestId(${q(d.testId)})`;
    const nameOk = d.name && !d.nameMasked;
    if (d.role && nameOk && !['textbox', 'searchbox', 'combobox', 'spinbutton', 'label', 'cell', 'file'].includes(d.role)) {
      return `getByRole(${q(d.role)}, { name: ${q(d.name)} })`;
    }
    if (d.label) return `getByLabel(${q(d.label)})`;
    if (d.placeholder) return `getByPlaceholder(${q(d.placeholder)})`;
    if (d.role && nameOk) return `getByRole(${q(d.role)}, { name: ${q(d.name)} })`;
    if (nameOk) return `getByText(${q(d.name)})`;
    return `locator(${q(d.css)})`;
  }
  // 機微な欄の値：recordSecrets のときはそのまま、そうでなければ記録しない
  function secretValue(v) { return settings.recordSecrets ? String(v ?? '').slice(0, 200) : undefined; }
  function maskData(text) {
    if (settings.valueMode === 'raw') return text;
    if (settings.valueMode === 'none') return undefined;
    return shape(text);
  }
  function contextHint(el) {
    const ctx = {};
    const dlg = el.closest('dialog,[role=dialog],[role=alertdialog]');
    if (dlg) ctx.dialog = clean(dlg.getAttribute('aria-label') || dlg.querySelector('h1,h2,h3,[class*=title]')?.innerText || 'dialog', 60);
    const fs = el.closest('fieldset');
    const lg = fs?.querySelector('legend');
    if (lg) ctx.fieldset = clean(lg.innerText, 60);
    const tr = el.closest('tr,[role=row]');
    if (tr && tr.parentElement) {
      const first = tr.querySelector('th,td,[role=gridcell],[role=cell],[role=rowheader]');
      const row = first && maskData(clean(first.innerText, 60));
      if (row) ctx.row = row;
      ctx.rowIndex = [...tr.parentElement.children].indexOf(tr);
    }
    return Object.keys(ctx).length ? ctx : undefined;
  }
  function repeatedInOtherRow(el, name) {
    const tr = el.closest('tr,[role=row]');
    const body = tr?.parentElement;
    if (!body) return false;
    const sel = el.tagName.toLowerCase();
    let n = 0;
    for (const row of [...body.children].slice(0, 50)) {
      if (row === tr) continue;
      if ([...row.querySelectorAll(sel)].some((x) => clean(x.innerText) === name)) n++;
      if (n >= 1) return true;
    }
    return false;
  }
  function describe(el) {
    const tag = el.tagName.toLowerCase();
    const d = { tag, role: roleOf(el) || undefined };
    let name = accName(el);
    // 表のセル内のリンク/テキストは業務データ（顧客名など）の可能性が高いのでマスク。
    // ただしボタン、または他の行にも同じ文言がある（「詳細」など）ものはUI文言とみなしてそのまま。
    if (name && settings.valueMode !== 'raw' && !['button', 'checkbox', 'radio', 'tab', 'menuitem'].includes(d.role)
        && el.closest('td,[role=gridcell],[role=cell]') && !repeatedInOtherRow(el, name)) {
      name = maskData(name); d.nameMasked = true;
    }
    if (name) d.name = name;
    if (el.id && !looksDynamic(el.id)) d.id = el.id;
    const attr = (a) => el.getAttribute(a);
    if (attr('name')) d.nameAttr = attr('name');
    if (attr('type')) d.type = attr('type');
    const testId = attr('data-testid') || attr('data-test') || attr('data-qa') || attr('data-cy');
    if (testId) d.testId = testId;
    if (attr('placeholder')) d.placeholder = clean(attr('placeholder'));
    if (tag === 'a' && el.href) d.href = redactUrl(el.href);
    if (/^(input|select|textarea)$/.test(tag)) { const l = labelText(el) || clean(attr('aria-label')); if (l) d.label = l; }
    if (isSensitive(el)) d.sensitive = true;
    d.css = cssPath(el);
    d.locator = locatorHint(d);
    const ctx = contextHint(el);
    if (ctx) d.context = ctx;
    return d;
  }
  function modStr(e) {
    return [e.ctrlKey && 'ctrl', e.metaKey && 'meta', e.altKey && 'alt', e.shiftKey && 'shift'].filter(Boolean).join('+') || undefined;
  }

  // ---------------- イベント ----------------
  const INTERACTIVE = 'a[href],button,input,select,textarea,summary,label,[role=button],[role=link],[role=menuitem],[role=menuitemcheckbox],[role=menuitemradio],[role=tab],[role=checkbox],[role=radio],[role=option],[role=switch],[role=treeitem],[role=gridcell],[role=combobox],[contenteditable=""],[contenteditable=true],[onclick]';

  function clickTarget(e) {
    const path = e.composedPath().filter((n) => n instanceof Element);
    for (const n of path) {
      if (n === document.body || n === document.documentElement) break;
      if (n.matches(INTERACTIVE)) return n;
    }
    // フレームワーク製のdivボタン等: cursor:pointer の一番外側の要素を採用
    let found = null;
    for (let i = 0; i < path.length && i < 8; i++) {
      const n = path[i];
      if (n === document.body) break;
      let pointer = false;
      try { pointer = getComputedStyle(n).cursor === 'pointer'; } catch { /* noop */ }
      if (pointer) found = n; else if (found) break;
    }
    return found;
  }

  window.addEventListener('click', (e) => {
    try {
      if (!e.isTrusted || !active()) return;
      const el = clickTarget(e);
      if (!el) return;
      const ctl = el.tagName === 'LABEL' ? el.control : el;
      if (ctl && ctl.tagName === 'INPUT' && /^(checkbox|radio|file)$/i.test(ctl.type)) return; // change で記録
      if (ctl && ctl.tagName === 'SELECT') return;
      emit('click', { target: describe(el), mod: modStr(e) });
    } catch { /* ページを壊さない */ }
  }, true);

  window.addEventListener('change', (e) => {
    try {
      if (!active()) return;
      const el = e.composedPath()[0];
      if (!(el instanceof Element)) return;
      const tag = el.tagName;
      const target = describe(el);
      if (tag === 'INPUT' && el.type === 'file') {
        const files = [...(el.files || [])];
        emit('file_select', { target, fileCount: files.length, extensions: [...new Set(files.map((f) => (f.name.includes('.') ? f.name.split('.').pop() : '').toLowerCase()))] });
      } else if (tag === 'INPUT' && (el.type === 'checkbox' || el.type === 'radio')) {
        emit('toggle', { target, checked: el.checked });
      } else if (tag === 'SELECT') {
        const v = [...el.selectedOptions].map((o) => clean(o.text, 60)).join(', ');
        emit('select', { target, value: settings.valueMode === 'none' ? undefined : v });
      } else if (tag === 'INPUT' || tag === 'TEXTAREA') {
        const sensitive = target.sensitive;
        emit('input', { target, sensitive: sensitive || undefined, value: sensitive ? secretValue(el.value) : maskValue(el.value), length: sensitive && !settings.recordSecrets ? undefined : String(el.value).length });
      }
    } catch { /* noop */ }
  }, true);

  // contenteditable（リッチエディタ等）は focus を外した時点で変化があれば記録
  const editStart = new WeakMap();
  window.addEventListener('focusin', (e) => {
    const el = e.composedPath()[0];
    if (el instanceof HTMLElement && el.isContentEditable) editStart.set(el, el.innerText);
  }, true);
  window.addEventListener('focusout', (e) => {
    try {
      const el = e.composedPath()[0];
      if (!(el instanceof HTMLElement) || !el.isContentEditable || !editStart.has(el)) return;
      const before = editStart.get(el);
      editStart.delete(el);
      if (before === el.innerText || !active()) return;
      const target = describe(el);
      emit('input', { target, sensitive: target.sensitive || undefined, value: target.sensitive ? secretValue(el.innerText) : maskValue(el.innerText), length: el.innerText.length });
    } catch { /* noop */ }
  }, true);

  window.addEventListener('submit', (e) => {
    try { if (active() && e.target instanceof Element) emit('submit', { target: describe(e.target) }); } catch { /* noop */ }
  }, true);

  window.addEventListener('keydown', (e) => {
    try {
      if (!e.isTrusted || e.repeat || e.isComposing || !active()) return;
      const el = e.composedPath()[0];
      const mod = modStr(e);
      if (e.key === 'Enter' || e.key === 'Escape') {
        emit('key', { key: e.key, mod, target: el instanceof Element ? describe(el) : undefined });
        return;
      }
      if (/^F\d{1,2}$/.test(e.key)) { emit('shortcut', { combo: mod ? `${mod}+${e.key}` : e.key }); return; }
      if ((e.ctrlKey || e.metaKey || e.altKey) && !['Control', 'Meta', 'Alt', 'Shift', 'Process'].includes(e.key)) {
        const k = e.key.length === 1 ? e.key.toLowerCase() : e.key;
        if ((e.ctrlKey || e.metaKey) && ['c', 'v', 'x'].includes(k)) return; // clipboard イベントで記録
        emit('shortcut', { combo: `${mod}+${k}` });
      }
    } catch { /* noop */ }
  }, true);

  for (const action of ['copy', 'cut', 'paste']) {
    window.addEventListener(action, (e) => {
      try {
        if (!e.isTrusted || !active()) return;
        let el = e.composedPath()[0];
        if (action !== 'paste' && (!(el instanceof Element) || el === document.body)) el = document.getSelection()?.anchorNode?.parentElement || el;
        const selText = action === 'paste' ? '' : String(document.getSelection() || '');
        const sel = selText.length || undefined;
        let text;
        if (settings.recordSecrets) {
          // input/textarea 内の選択は getSelection() に出ないので selectionStart/End から取る
          let copied = selText;
          if (!copied && (el instanceof HTMLInputElement || el instanceof HTMLTextAreaElement)) {
            try { copied = el.value.slice(el.selectionStart ?? 0, el.selectionEnd ?? 0); } catch { /* type=email 等 */ }
          }
          text = (action === 'paste' ? e.clipboardData?.getData('text/plain') : copied) || undefined;
          if (text) text = text.slice(0, 1000);
        }
        emit('clipboard', { action, target: el instanceof Element && el !== document.body ? describe(el) : undefined, selectionLength: sel ?? (text ? text.length : undefined), text });
      } catch { /* noop */ }
    }, true);
  }

  // ページ表示（トップフレームのみ）
  if (IS_TOP) {
    const pageView = (navType) => ready.then(() => setTimeout(() => {
      try {
        const nav = navType || performance.getEntriesByType('navigation')[0]?.type;
        emit('page_view', { navType: nav, h1: clean(document.querySelector('h1')?.innerText, 80) || undefined });
      } catch { /* noop */ }
    }, 500));
    if (document.readyState === 'loading') document.addEventListener('DOMContentLoaded', () => pageView(), { once: true });
    else pageView();
    window.addEventListener('pageshow', (e) => { if (e.persisted) pageView('back_forward_cache'); });
  }
})();
