// SUPERSTATE playtest bug catcher.
// F8 (or the small bug button, bottom-left) pauses the game, shows the last 30 seconds
// of snapshots + events + errors, and lets you tap anywhere to pin a numbered comment
// (B1, B2...). "Copy bug report" puts a plain-text report on the clipboard to paste to Claude.
//
// export function installBugCatcher({ canvas, getState, pause, resume, log })
//   -> { open(), close(), toggle(), record(event), captureFrame(), report(), isOpen() }
// Pure helpers (createRing, trimState, formatReport, ...) are exported for Node tests.

export const STORE_KEY = 'superstate-bugs';
export const WINDOW_MS = 30000;
const FRAME_EVERY_MS = 1000;
const THUMB_W = 240;
const MAX_EVENTS_STORED = 120;
const MAX_ERRORS_KEPT = 30;

// ---------------------------------------------------------------- pure helpers

export function createRing(windowMs = WINDOW_MS, maxItems = 600) {
  let buf = [];
  function prune(now) {
    const cut = now - windowMs;
    let i = 0;
    while (i < buf.length && buf[i].t < cut) i++;
    if (i) buf.splice(0, i);
  }
  return {
    push(item) {
      buf.push(item);
      if (buf.length > maxItems) buf.splice(0, buf.length - maxItems);
    },
    prune,
    items(now) { if (now != null) prune(now); return buf.slice(); },
    clear() { buf = []; },
    get size() { return buf.length; },
  };
}

const PASSES = [
  { depth: 5, arr: 24, str: 200, keys: 40 },
  { depth: 4, arr: 12, str: 120, keys: 24 },
  { depth: 3, arr: 6, str: 80, keys: 16 },
  { depth: 2, arr: 4, str: 48, keys: 10 },
  { depth: 1, arr: 3, str: 32, keys: 8 },
];

function simplify(v, p, d, stack) {
  const t = typeof v;
  if (v === null || v === undefined) return null;
  if (t === 'number') return Number.isFinite(v) ? Math.round(v * 1000) / 1000 : String(v);
  if (t === 'boolean') return v;
  if (t === 'string') return v.length > p.str ? v.slice(0, p.str) + '…' : v;
  if (t === 'bigint') return String(v);
  if (t === 'function' || t === 'symbol') return undefined;
  if (t !== 'object') return String(v);
  if (stack.includes(v)) return '[cycle]';
  try {
    if (v instanceof Date) return isNaN(v) ? 'Invalid Date' : v.toISOString();
    if (v instanceof Error) return `${v.name}: ${v.message}`;
    if (v.isObject3D) return `[${v.type || 'Object3D'}${v.name ? ' ' + v.name : ''}]`;
    if (typeof v.nodeType === 'number' && typeof v.nodeName === 'string') return `[${v.nodeName}]`;
    const isArr = Array.isArray(v) || (typeof ArrayBuffer !== 'undefined' && ArrayBuffer.isView(v));
    if (v instanceof Set) return simplify(Array.from(v), p, d, stack);
    if (v instanceof Map) return simplify(Object.fromEntries(Array.from(v.entries()).map(([k, x]) => [String(k), x])), p, d, stack);
    if (d >= p.depth) return isArr ? `[${v.length} items]` : `{${Object.keys(v).length} keys}`;
    stack.push(v);
    let out;
    if (isArr) {
      const n = v.length;
      out = [];
      for (let i = 0; i < Math.min(n, p.arr); i++) {
        const s = simplify(v[i], p, d + 1, stack);
        out.push(s === undefined ? null : s);
      }
      if (n > p.arr) out.push(`…+${n - p.arr} more`);
    } else {
      out = {};
      const keys = Object.keys(v);
      let used = 0;
      for (const k of keys) {
        if (used >= p.keys) break;
        let x;
        try { x = v[k]; } catch { x = '[getter threw]'; }
        const s = simplify(x, p, d + 1, stack);
        if (s !== undefined) { out[k] = s; used++; }
      }
      if (keys.length > used && keys.length > p.keys) out['…'] = `+${keys.length - used} keys`;
    }
    stack.pop();
    return out;
  } catch {
    stack.length = 0;
    return '[unreadable]';
  }
}

/** JSON text of value, trimmed to about maxBytes characters. Never throws. */
export function trimState(value, maxBytes = 2048) {
  let last = 'null';
  for (const p of PASSES) {
    let out;
    try { out = JSON.stringify(simplify(value, p, 0, [])); } catch { out = undefined; }
    if (out === undefined) return 'null';
    last = out;
    if (out.length <= maxBytes) return out;
  }
  return last.slice(0, Math.max(0, maxBytes - 8)) + '…(cut)';
}

/** One-line summary of a trimState JSON string. */
export function summarizeState(json, max = 520) {
  let obj;
  try { obj = typeof json === 'string' ? JSON.parse(json) : json; } catch { obj = null; }
  let s;
  if (obj && typeof obj === 'object' && !Array.isArray(obj)) {
    s = Object.keys(obj).map((k) => {
      const v = obj[k];
      let txt = (v !== null && typeof v === 'object') ? JSON.stringify(v) : String(v);
      if (txt.length > 90) txt = txt.slice(0, 89) + '…';
      return `${k}=${txt}`;
    }).join(' | ');
  } else {
    s = typeof json === 'string' ? json : String(json);
  }
  if (!s) s = '(empty)';
  return s.length > max ? s.slice(0, max - 1) + '…' : s;
}

export function screenRegion(x, y) {
  const v = y < 100 / 3 ? 'top' : y < 200 / 3 ? 'middle' : 'bottom';
  const h = x < 100 / 3 ? 'left' : x < 200 / 3 ? 'centre' : 'right';
  if (v === 'middle' && h === 'centre') return 'centre';
  return `${v} ${h}`;
}

export function nearestFrameIndex(frames, t) {
  let best = -1, bd = Infinity;
  for (let i = 0; i < frames.length; i++) {
    const dd = Math.abs(frames[i].t - t);
    if (dd < bd) { bd = dd; best = i; }
  }
  return best;
}

function rel(ms) {
  const s = Math.abs(ms) < 50 ? 0 : ms / 1000;
  return (s >= 0 ? '+' : '') + s.toFixed(1) + 's';
}

function clock(ts) {
  const d = new Date(ts);
  const p = (n) => String(n).padStart(2, '0');
  return `${p(d.getHours())}:${p(d.getMinutes())}:${p(d.getSeconds())}`;
}

function fmtLine(e, ref) {
  const tag = e.k === 'err' ? 'ERR ' : e.k === 'warn' ? 'WARN ' : '';
  return `  ${rel(e.t - ref).padStart(7)} ${tag}${e.m}`;
}

/** Compact plain-text report for a list of saved bugs. */
export function formatReport(bugs, opts = {}) {
  const { now = Date.now(), device = '', viewport = '', maxEvents = 15, maxErrors = 5 } = opts;
  const list = Array.isArray(bugs) ? bugs : [];
  const d = new Date(now);
  const p = (n) => String(n).padStart(2, '0');
  const stamp = `${d.getFullYear()}-${p(d.getMonth() + 1)}-${p(d.getDate())} ${p(d.getHours())}:${p(d.getMinutes())}`;
  const head = ['SUPERSTATE BUG REPORT', `${list.length} bug${list.length === 1 ? '' : 's'}`, stamp];
  if (device) head.push(device);
  if (viewport) head.push(viewport);
  const out = [head.join(' · ')];
  if (!list.length) { out.push('(no open bugs)'); return out.join('\n'); }
  for (const b of list) {
    const ref = b.pinAt || b.at || now;
    out.push('----');
    const where = `screen x${Math.round(b.x)}% y${Math.round(b.y)}% (${screenRegion(b.x, b.y)})`;
    const frame = b.frame >= 0 && b.frameCount
      ? ` · frame ${b.frame + 1}/${b.frameCount} (${b.frameAgo > 0 ? '-' + b.frameAgo + 's before pause' : 'at pause'})`
      : ' · no frame';
    out.push(`[${b.id}] ${clock(b.at || now)} · ${where}${frame}`);
    out.push(`Comment: ${b.comment && b.comment.trim() ? b.comment.trim().replace(/\s*\n\s*/g, ' / ') : '(none)'}`);
    out.push(`State: ${summarizeState(b.state)}`);
    if (b.gameLog && b.gameLog.length) out.push(`Game log: ${b.gameLog.join(' / ')}`);
    const evs = (b.events || []).filter((e) => e.k === 'ev').slice(-maxEvents);
    out.push(`Events (last ${evs.length}, time vs pin):`);
    if (!evs.length) out.push('  (none)');
    for (const e of evs) out.push(fmtLine(e, ref));
    const errs = (b.errors || []).slice(-maxErrors);
    if (!errs.length) out.push('Errors: none');
    else {
      out.push(`Errors (last ${errs.length}):`);
      for (const e of errs) out.push(fmtLine(e, ref));
    }
  }
  return out.join('\n');
}

export function loadStore(storage) {
  const empty = { counter: 0, bugs: [] };
  try {
    const raw = storage && storage.getItem(STORE_KEY);
    if (!raw) return empty;
    const s = JSON.parse(raw);
    const bugs = Array.isArray(s && s.bugs) ? s.bugs.filter((b) => b && typeof b.id === 'string') : [];
    let counter = Number.isFinite(s && s.counter) ? s.counter : 0;
    for (const b of bugs) if (Number.isFinite(b.n) && b.n > counter) counter = b.n;
    return { counter, bugs };
  } catch {
    return empty;
  }
}

export function saveStore(storage, store) {
  if (!storage) return false;
  try { storage.setItem(STORE_KEY, JSON.stringify(store)); return true; } catch { /* quota */ }
  try {
    const slim = { counter: store.counter, bugs: store.bugs.map((b) => ({ ...b, events: (b.events || []).slice(-15) })) };
    storage.setItem(STORE_KEY, JSON.stringify(slim));
    return true;
  } catch { return false; }
}

export function eventText(ev, max = 300) {
  let s;
  try {
    if (ev == null) s = String(ev);
    else if (typeof ev === 'string') s = ev;
    else if (ev instanceof Error) s = `${ev.name}: ${ev.message}`;
    else s = trimState(ev, max);
  } catch { s = '[unprintable event]'; }
  return s.length > max ? s.slice(0, max - 1) + '…' : s;
}

function argText(a) {
  if (a instanceof Error) {
    const line = (a.stack || '').split('\n').slice(1, 3).map((x) => x.trim()).join(' ');
    return `${a.name}: ${a.message}${line ? ' ' + line : ''}`;
  }
  return typeof a === 'string' ? a : eventText(a, 200);
}

function deviceString(nav) {
  const ua = (nav && nav.userAgent) || '';
  const os = /Android/i.test(ua) ? 'Android' : /iPhone|iPad|iPod/i.test(ua) ? 'iOS' : /Mac/i.test(ua) ? 'Mac' : /Win/i.test(ua) ? 'Windows' : /Linux/i.test(ua) ? 'Linux' : 'unknown OS';
  const br = /Edg\//.test(ua) ? 'Edge' : /SamsungBrowser/.test(ua) ? 'Samsung Internet' : /Firefox\//.test(ua) ? 'Firefox' : /Chrome\//.test(ua) ? 'Chrome' : /Safari\//.test(ua) ? 'Safari' : 'browser';
  return `${os} ${br}`;
}

const clamp = (v, a, b) => Math.max(a, Math.min(b, v));
const round1 = (v) => Math.round(v * 10) / 10;

const BUG_SVG = '<svg viewBox="0 0 24 24" width="18" height="18" aria-hidden="true" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round"><ellipse cx="12" cy="14" rx="5" ry="6.2"/><path d="M12 8v12M9 6.5 7.5 4.5M15 6.5l1.5-2M7 12H3.5M20.5 12H17M7.3 16.5 4 18.5M16.7 16.5l3.3 2M8.6 8.4a3.6 3.6 0 0 1 6.8 0"/></svg>';

// ---------------------------------------------------------------- install

export function installBugCatcher({ canvas, getState, pause, resume, log } = {}) {
  if (typeof window === 'undefined' || typeof document === 'undefined') {
    const noop = () => {};
    return { open: noop, close: noop, toggle: noop, record: noop, captureFrame: () => false, report: () => '', isOpen: () => false };
  }
  if (window.__superstateBugCatcher) return window.__superstateBugCatcher;

  let storage = null;
  try { storage = window.localStorage; } catch { storage = null; }
  let store = loadStore(storage);

  const frames = createRing(WINDOW_MS + 1500, 40);
  const events = createRing(WINDOW_MS, 600);
  const errors = createRing(Infinity, MAX_ERRORS_KEPT);
  const sessionThumbs = new Map(); // bug id -> dataURL (this session only)

  let open_ = false;
  let snap = null;         // { at, frames, events }
  let sel = -1;            // selected frame index in snap.frames, -1 = live
  let draft = null;        // { x, y } new pin before save
  let editing = null;      // { bug | null }
  let tab = 'bugs';
  let sideOpen = false;
  let clearArmed = false;
  let manualOpen = false;
  let lastCap = -Infinity;
  let inHook = false;
  let ui = null;

  // ---- css
  try {
    if (!document.getElementById('bc-css')) {
      const link = document.createElement('link');
      link.id = 'bc-css';
      link.rel = 'stylesheet';
      link.href = new URL('../css/bugcatcher.css', import.meta.url).href;
      (document.head || document.documentElement).appendChild(link);
    }
  } catch { /* css optional */ }

  // ---- event + error capture
  function push(k, m) {
    const e = { t: Date.now(), k, m };
    events.push(e);
    if (k !== 'ev') errors.push(e);
    if (open_ && ui && tab === 'log' && sideOpen) renderSide();
    return e;
  }

  function record(event) {
    try { push('ev', eventText(event)); } catch { /* never throw */ }
  }

  function onError(ev) {
    try {
      const msg = ev && (ev.message || (ev.error && ev.error.message)) || 'Script error';
      const where = ev && ev.filename ? ` @ ${String(ev.filename).split('/').pop()}:${ev.lineno || 0}:${ev.colno || 0}` : '';
      const stack = ev && ev.error && ev.error.stack ? ' ' + String(ev.error.stack).split('\n').slice(1, 3).map((x) => x.trim()).join(' ') : '';
      push('err', (msg + where + stack).slice(0, 400));
    } catch { /* ignore */ }
  }
  function onRejection(ev) {
    try {
      const r = ev && ev.reason;
      push('err', ('Unhandled promise: ' + argText(r)).slice(0, 400));
    } catch { /* ignore */ }
  }
  try { window.addEventListener('error', onError); } catch { /* ignore */ }
  try { window.addEventListener('unhandledrejection', onRejection); } catch { /* ignore */ }

  function wrapConsole(name, kind) {
    try {
      const orig = console[name];
      if (typeof orig !== 'function' || orig.__bcWrapped) return;
      const wrapped = function (...args) {
        if (!inHook) {
          inHook = true;
          try { push(kind, args.map(argText).join(' ').slice(0, 400)); } catch { /* ignore */ }
          inHook = false;
        }
        return orig.apply(this, args);
      };
      wrapped.__bcWrapped = true;
      console[name] = wrapped;
    } catch { /* ignore */ }
  }
  wrapConsole('error', 'err');
  wrapConsole('warn', 'warn');

  // ---- frame capture (call right after renderer.render, same task)
  let thumb = null, tctx = null;
  function looksBlank(ctx, w, h) {
    try {
      const data = ctx.getImageData(0, 0, w, h).data;
      const step = 4 * 37;
      for (let i = 0; i < data.length; i += step) {
        if (data[i + 3] !== 0 && (data[i] | data[i + 1] | data[i + 2]) > 2) return false;
      }
      return true;
    } catch {
      return false; // can't read pixels; let toDataURL decide
    }
  }
  function captureFrame(force = false) {
    if (open_) return false;
    const now = Date.now();
    if (!force && now - lastCap < FRAME_EVERY_MS) return false;
    lastCap = now;
    let url = null;
    try {
      const cw = canvas && canvas.width, ch = canvas && canvas.height;
      if (cw > 0 && ch > 0) {
        if (!thumb) thumb = document.createElement('canvas');
        const w = THUMB_W, hgt = Math.max(1, Math.round(THUMB_W * ch / cw));
        if (thumb.width !== w) thumb.width = w;
        if (thumb.height !== hgt) { thumb.height = hgt; tctx = null; }
        if (!tctx) tctx = thumb.getContext('2d');
        if (tctx) {
          tctx.clearRect(0, 0, w, hgt);
          tctx.drawImage(canvas, 0, 0, w, hgt);
          if (!looksBlank(tctx, w, hgt)) {
            const u = thumb.toDataURL('image/jpeg', 0.62);
            if (typeof u === 'string' && u.startsWith('data:image') && u.length > 200) url = u;
          }
        }
      }
    } catch { url = null; }
    frames.push({ t: now, url });
    return true;
  }

  // ---- DOM helpers
  function h(tag, cls, text) {
    const e = document.createElement(tag);
    if (cls) e.className = cls;
    if (text != null) e.textContent = text;
    return e;
  }
  function btn(label, cls, onClick, title) {
    const b = h('button', 'bc-btn' + (cls ? ' ' + cls : ''), label);
    b.type = 'button';
    if (title) b.title = title;
    b.addEventListener('click', (e) => { e.stopPropagation(); try { onClick(e); } catch (err) { safeLog(err); } });
    return b;
  }
  function clear(e) { while (e.firstChild) e.removeChild(e.firstChild); }
  function safeLog(err) { try { push('err', 'bugcatcher: ' + argText(err)); } catch { /* ignore */ } }
  function safeCall(fn) { try { if (typeof fn === 'function') fn(); } catch (err) { safeLog(err); } }
  function vw() { return window.innerWidth || (document.documentElement && document.documentElement.clientWidth) || 1; }
  function vh() { return window.innerHeight || (document.documentElement && document.documentElement.clientHeight) || 1; }

  // ---- floating bug button
  let fab = null, fabBadge = null;
  function buildFab() {
    if (fab || !document.body) return;
    fab = h('button', 'bc-fab');
    fab.type = 'button';
    fab.title = 'Bug catcher (F8)';
    fab.setAttribute('aria-label', 'Open bug catcher');
    fab.innerHTML = BUG_SVG;
    fabBadge = h('span', 'bc-fab-badge');
    fab.appendChild(fabBadge);
    fab.addEventListener('click', (e) => { e.stopPropagation(); toggle(); });
    for (const t of ['pointerdown', 'mousedown', 'touchstart']) fab.addEventListener(t, (e) => e.stopPropagation(), { passive: true });
    document.body.appendChild(fab);
    updateBadge();
  }
  function updateBadge() {
    if (!fabBadge) return;
    const n = store.bugs.length;
    fabBadge.textContent = n ? String(n) : '';
    fabBadge.style.display = n ? '' : 'none';
  }

  // ---- overlay
  function buildUI() {
    if (ui || !document.body) return;
    const root = h('div', 'bc-root');
    root.setAttribute('role', 'dialog');
    root.setAttribute('aria-label', 'Bug catcher');

    const stage = h('div', 'bc-stage');
    const backdrop = h('img', 'bc-backdrop');
    backdrop.alt = '';
    const nofr = h('div', 'bc-noframe', 'No snapshot for this second');
    const pins = h('div', 'bc-pins');
    stage.appendChild(backdrop);
    stage.appendChild(nofr);
    stage.appendChild(pins);
    stage.addEventListener('click', onStageClick);

    const top = h('div', 'bc-top bc-glass');
    const titleBox = h('div', 'bc-titlebox');
    titleBox.appendChild(h('div', 'bc-title', 'BUG CATCHER'));
    const hint = h('div', 'bc-hint', 'Tap anywhere to pin a bug');
    titleBox.appendChild(hint);
    const actions = h('div', 'bc-actions');
    const bBugs = btn('Bugs', 'bc-ghost', () => toggleSide('bugs'));
    const bLog = btn('Log', 'bc-ghost', () => toggleSide('log'));
    const bCopy = btn('Copy bug report', 'bc-primary', () => copyReport(store.bugs, 'Report'));
    const bClose = btn('Close', 'bc-close', () => close(), 'Close and resume (F8)');
    actions.appendChild(bBugs);
    actions.appendChild(bLog);
    actions.appendChild(bCopy);
    actions.appendChild(bClose);
    top.appendChild(titleBox);
    top.appendChild(actions);

    const side = h('div', 'bc-side bc-glass');
    const sideHead = h('div', 'bc-side-head');
    const sideTitle = h('div', 'bc-side-title');
    const sideX = btn('×', 'bc-x', () => { sideOpen = false; renderSide(); }, 'Hide panel');
    sideHead.appendChild(sideTitle);
    sideHead.appendChild(sideX);
    const sideBody = h('div', 'bc-side-body');
    const sideFoot = h('div', 'bc-side-foot');
    side.appendChild(sideHead);
    side.appendChild(sideBody);
    side.appendChild(sideFoot);

    const film = h('div', 'bc-film bc-glass');
    const filmHead = h('div', 'bc-film-head');
    filmHead.appendChild(h('span', 'bc-film-label', 'LAST 30 S'));
    const range = h('input', 'bc-range');
    range.type = 'range';
    range.min = '0';
    range.step = '1';
    range.setAttribute('aria-label', 'Scrub snapshots');
    range.addEventListener('input', () => {
      const n = snap ? snap.frames.length : 0;
      const v = parseInt(range.value, 10) || 0;
      select(v >= n ? -1 : v, true);
    });
    const readout = h('span', 'bc-readout', 'LIVE');
    filmHead.appendChild(range);
    filmHead.appendChild(readout);
    const thumbs = h('div', 'bc-thumbs');
    film.appendChild(filmHead);
    film.appendChild(thumbs);

    const editor = h('div', 'bc-editor bc-glass');
    const edHead = h('div', 'bc-ed-head');
    const edThumb = h('img', 'bc-ed-thumb');
    edThumb.alt = '';
    const ta = h('textarea', 'bc-ta');
    ta.rows = 3;
    ta.maxLength = 1000;
    ta.placeholder = 'What went wrong? What did you expect?';
    const edBtns = h('div', 'bc-ed-btns');
    editor.appendChild(edHead);
    editor.appendChild(edThumb);
    editor.appendChild(ta);
    editor.appendChild(edBtns);
    editor.addEventListener('click', (e) => e.stopPropagation());

    const toast = h('div', 'bc-toast');

    // Report panel: always shown on Copy, because a sandboxed page may refuse the clipboard
    // (or claim success without copying). The text stays visible so it can be copied by hand.
    const manual = h('div', 'bc-manual bc-glass');
    manual.appendChild(h('div', 'bc-side-title', 'BUG REPORT'));
    const manualStatus = h('div', 'bc-hint bc-status', '');
    manualStatus.setAttribute('role', 'status');
    manualStatus.setAttribute('aria-live', 'polite');
    manual.appendChild(manualStatus);
    const manualTa = h('textarea', 'bc-ta bc-manual-ta');
    manualTa.readOnly = true;
    manualTa.setAttribute('aria-label', 'Bug report text');
    manual.appendChild(manualTa);
    const manualBtns = h('div', 'bc-ed-btns');
    manualBtns.appendChild(btn('Select all', 'bc-ghost', () => selectManual()));
    manualBtns.appendChild(btn('Copy', 'bc-ghost', () => { copyManual(); }));
    manualBtns.appendChild(btn('Done', 'bc-primary', () => hideManual()));
    manual.appendChild(manualBtns);
    manual.addEventListener('click', (e) => e.stopPropagation());

    root.appendChild(stage);
    root.appendChild(top);
    root.appendChild(side);
    root.appendChild(film);
    root.appendChild(editor);
    root.appendChild(manual);
    root.appendChild(toast);

    // keep game input handlers (on document/window, bubble phase) from seeing overlay input
    const stop = (e) => e.stopPropagation();
    for (const t of ['pointerdown', 'pointermove', 'pointerup', 'mousedown', 'mousemove', 'mouseup', 'touchstart', 'touchmove', 'touchend', 'wheel', 'click', 'dblclick', 'contextmenu']) {
      root.addEventListener(t, stop, { passive: true });
    }

    document.body.appendChild(root);
    ui = { root, stage, backdrop, nofr, pins, hint, bBugs, bLog, side, sideTitle, sideBody, sideFoot, range, readout, thumbs, editor, edHead, edThumb, ta, edBtns, toast, manual, manualTa, manualStatus };
  }

  // ---- open / close
  function open() {
    if (open_) return;
    buildFab();
    buildUI();
    if (!ui) return;
    const now = Date.now();
    snap = { at: now, frames: frames.items(now), events: events.items(now) };
    open_ = true;
    sel = -1;
    draft = null;
    editing = null;
    clearArmed = false;
    sideOpen = vw() >= 760 && store.bugs.length > 0;
    tab = 'bugs';
    safeCall(pause);
    ui.root.classList.add('bc-open');
    if (fab) fab.classList.add('bc-hidden');
    renderFilm();
    select(-1);
    renderPins();
    renderSide();
    hideEditor();
  }

  function close() {
    if (!open_) return;
    open_ = false;
    draft = null;
    editing = null;
    if (ui) {
      hideEditor();
      hideManual();
      ui.root.classList.remove('bc-open');
    }
    if (fab) fab.classList.remove('bc-hidden');
    snap = null;
    lastCap = -Infinity;
    safeCall(resume);
  }

  function toggle() { if (open_) close(); else open(); }

  // ---- filmstrip
  function renderFilm() {
    const fr = snap ? snap.frames : [];
    ui.range.max = String(fr.length);
    ui.range.value = String(fr.length);
    ui.range.disabled = fr.length === 0;
    clear(ui.thumbs);
    fr.forEach((f, i) => {
      const cell = h('button', 'bc-thumb');
      cell.type = 'button';
      if (f.url) {
        const img = h('img');
        img.alt = '';
        img.src = f.url;
        cell.appendChild(img);
      } else {
        cell.appendChild(h('span', 'bc-thumb-empty', 'no frame'));
      }
      cell.appendChild(h('span', 'bc-thumb-t', ago(f.t)));
      cell.addEventListener('click', (e) => { e.stopPropagation(); select(sel === i ? -1 : i); });
      ui.thumbs.appendChild(cell);
    });
    const live = h('button', 'bc-thumb bc-live');
    live.type = 'button';
    live.appendChild(h('span', 'bc-live-dot'));
    live.appendChild(h('span', 'bc-thumb-t', 'LIVE'));
    live.addEventListener('click', (e) => { e.stopPropagation(); select(-1); });
    ui.thumbs.appendChild(live);
    try { ui.thumbs.scrollLeft = 1e6; } catch { /* ignore */ }
  }

  function ago(t) {
    const s = Math.max(0, Math.round(((snap ? snap.at : Date.now()) - t) / 1000));
    return s ? `-${s}s` : 'now';
  }

  function select(i, fromRange = false) {
    if (!ui || !snap) return;
    const fr = snap.frames;
    sel = i >= 0 && i < fr.length ? i : -1;
    const kids = ui.thumbs.children;
    for (let k = 0; k < kids.length; k++) {
      const on = sel === -1 ? k === kids.length - 1 : k === sel;
      kids[k].classList.toggle('bc-sel', on);
      if (on && !fromRange) { try { kids[k].scrollIntoView({ block: 'nearest', inline: 'nearest' }); } catch { /* ignore */ } }
    }
    if (!fromRange) ui.range.value = String(sel === -1 ? fr.length : sel);
    if (sel === -1) {
      ui.backdrop.classList.remove('bc-show');
      ui.nofr.classList.remove('bc-show');
      ui.readout.textContent = 'LIVE';
      ui.hint.textContent = 'Tap anywhere to pin a bug';
      ui.root.classList.remove('bc-viewing');
    } else {
      const f = fr[sel];
      placeBackdrop();
      if (f.url) {
        ui.backdrop.src = f.url;
        ui.backdrop.classList.add('bc-show');
        ui.nofr.classList.remove('bc-show');
      } else {
        ui.backdrop.classList.remove('bc-show');
        ui.nofr.classList.add('bc-show');
      }
      ui.readout.textContent = ago(f.t);
      ui.hint.textContent = `Viewing ${ago(f.t)} · tap to pin a bug at this moment`;
      ui.root.classList.add('bc-viewing');
    }
  }

  function placeBackdrop() {
    if (!ui) return;
    let r = null;
    try { r = canvas && canvas.getBoundingClientRect ? canvas.getBoundingClientRect() : null; } catch { r = null; }
    const s = ui.backdrop.style;
    if (r && r.width > 4 && r.height > 4) {
      s.left = r.left + 'px'; s.top = r.top + 'px'; s.width = r.width + 'px'; s.height = r.height + 'px';
    } else {
      s.left = '0px'; s.top = '0px'; s.width = '100%'; s.height = '100%';
    }
  }

  // ---- pins
  function makePin(label, x, y, cls) {
    const p = h('button', 'bc-pin' + (cls ? ' ' + cls : ''));
    p.type = 'button';
    p.style.left = x + '%';
    p.style.top = y + '%';
    p.appendChild(h('span', 'bc-pin-head'));
    p.appendChild(h('span', 'bc-pin-num', label));
    p.appendChild(h('span', 'bc-pin-dot'));
    return p;
  }

  function renderPins() {
    if (!ui) return;
    clear(ui.pins);
    for (const b of store.bugs) {
      const p = makePin(b.id, b.x, b.y, editing && editing.bug && editing.bug.id === b.id ? 'bc-active' : '');
      p.title = `${b.id}: ${b.comment || ''}`;
      p.addEventListener('click', (e) => { e.stopPropagation(); openEditor(b); });
      ui.pins.appendChild(p);
    }
    if (draft) ui.pins.appendChild(makePin('+', draft.x, draft.y, 'bc-draft'));
  }

  function onStageClick(e) {
    if (!open_) return;
    if (manualOpen) { hideManual(); return; }
    if (editing) { cancelEditor(); return; }
    const x = round1(clamp((e.clientX / vw()) * 100, 0, 100));
    const y = round1(clamp((e.clientY / vh()) * 100, 0, 100));
    draft = { x, y };
    openEditor(null);
  }

  // ---- editor
  function openEditor(bug) {
    if (!ui) return;
    editing = { bug };
    const pos = bug || draft;
    if (!pos) return;
    clear(ui.edHead);
    clear(ui.edBtns);
    ui.edHead.appendChild(h('span', 'bc-ed-id', bug ? bug.id : 'NEW BUG'));
    ui.edHead.appendChild(h('span', 'bc-ed-meta', bug ? `${clock(bug.at)} · ${screenRegion(bug.x, bug.y)}` : (sel >= 0 ? `at ${ago(snap.frames[sel].t)}` : 'at pause')));
    const tUrl = bug ? sessionThumbs.get(bug.id) : (sel >= 0 ? snap.frames[sel].url : null);
    if (tUrl) { ui.edThumb.src = tUrl; ui.edThumb.classList.add('bc-show'); } else ui.edThumb.classList.remove('bc-show');
    ui.ta.value = bug ? (bug.comment || '') : '';
    ui.edBtns.appendChild(btn(bug ? 'Save' : 'Save bug', 'bc-primary', saveEditor));
    if (bug) {
      ui.edBtns.appendChild(btn('Copy', 'bc-ghost', () => copyReport([bug], bug.id)));
      ui.edBtns.appendChild(btn('Clear', 'bc-danger', () => deleteBug(bug.id)));
    }
    ui.edBtns.appendChild(btn(bug ? 'Close' : 'Cancel', 'bc-ghost', cancelEditor));
    renderPins();
    ui.editor.classList.add('bc-show');
    placeEditor(pos.x, pos.y);
    if (tUrl) ui.edThumb.onload = () => { try { if (editing) placeEditor(pos.x, pos.y); } catch { /* ignore */ } };
    setTimeout(() => { try { if (editing) ui.ta.focus(); } catch { /* ignore */ } }, 30);
  }

  function placeEditor(xp, yp) {
    const W = vw(), H = vh();
    const px = (xp / 100) * W, py = (yp / 100) * H;
    const ew = Math.min(300, W - 16);
    const s0 = ui.editor.style;
    s0.width = ew + 'px';
    const eh = Math.min(H - 16, (ui.editor.offsetHeight || 0) > 40 ? ui.editor.offsetHeight : 240);
    const left = clamp(px - ew / 2, 8, Math.max(8, W - ew - 8));
    let topY = py + 16;
    if (topY + eh > H - 8) topY = py - 52 - eh;
    topY = clamp(topY, 8, Math.max(8, H - eh - 8));
    s0.left = left + 'px';
    s0.top = topY + 'px';
  }

  function hideEditor() {
    if (!ui) return;
    ui.editor.classList.remove('bc-show');
    try { ui.ta.blur(); } catch { /* ignore */ }
  }

  function cancelEditor() {
    editing = null;
    draft = null;
    hideEditor();
    renderPins();
  }

  function saveEditor() {
    if (!editing) return;
    const comment = String(ui.ta.value || '').slice(0, 1000);
    const existing = editing.bug;
    if (existing) {
      existing.comment = comment;
      persist();
      toast(`${existing.id} updated`);
    } else if (draft) {
      const bug = buildBug(draft, comment);
      store.bugs.push(bug);
      persist();
      toast(`Saved ${bug.id}`);
      if (vw() >= 760) { sideOpen = true; tab = 'bugs'; }
    }
    editing = null;
    draft = null;
    hideEditor();
    renderPins();
    renderSide();
    updateBadge();
  }

  function buildBug(pos, comment) {
    const now = Date.now();
    const fr = snap ? snap.frames : [];
    const pinAt = sel >= 0 && fr[sel] ? fr[sel].t : (snap ? snap.at : now);
    const fi = nearestFrameIndex(fr, pinAt);
    const n = store.counter + 1;
    store.counter = n;
    let state = 'null';
    try { state = trimState(typeof getState === 'function' ? getState() : null, 2048); } catch (err) { state = JSON.stringify('getState threw: ' + argText(err)); }
    let gameLog = null;
    try {
      const L = typeof log === 'function' ? log() : log;
      if (Array.isArray(L)) gameLog = L.slice(-6).map((x) => eventText(x, 160));
    } catch { gameLog = null; }
    const evs = (snap ? snap.events : events.items(now))
      .filter((e) => e.t >= pinAt - WINDOW_MS && e.t <= (snap ? snap.at : now) + 1)
      .slice(-MAX_EVENTS_STORED)
      .map((e) => ({ t: e.t, k: e.k, m: e.m }));
    const errs = errors.items().slice(-10).map((e) => ({ t: e.t, k: e.k, m: e.m }));
    const bug = {
      id: 'B' + n, n,
      time: new Date(now).toISOString(), at: now, pinAt,
      x: pos.x, y: pos.y,
      comment,
      state,
      gameLog,
      events: evs,
      errors: errs,
      frame: fi,
      frameCount: fr.length,
      frameAgo: fi >= 0 && snap ? Math.round((snap.at - fr[fi].t) / 1000) : null,
      viewport: `${vw()}x${vh()}`,
    };
    if (fi >= 0 && fr[fi].url) sessionThumbs.set(bug.id, fr[fi].url);
    return bug;
  }

  function deleteBug(id) {
    store.bugs = store.bugs.filter((b) => b.id !== id);
    sessionThumbs.delete(id);
    persist();
    toast(`Cleared ${id}`);
    editing = null;
    hideEditor();
    renderPins();
    renderSide();
    updateBadge();
  }

  function clearAll() {
    if (!clearArmed) { clearArmed = true; renderSide(); return; }
    clearArmed = false;
    store.bugs = [];
    sessionThumbs.clear();
    persist();
    toast('All bugs cleared');
    cancelEditor();
    renderSide();
    updateBadge();
  }

  function persist() {
    if (!saveStore(storage, store)) toast('Could not save to this browser (storage full or blocked)');
  }

  // ---- side panel (bugs / log)
  function toggleSide(which) {
    if (sideOpen && tab === which) sideOpen = false;
    else { sideOpen = true; tab = which; }
    clearArmed = false;
    renderSide();
  }

  function renderSide() {
    if (!ui) return;
    ui.side.classList.toggle('bc-show', sideOpen);
    ui.bBugs.textContent = store.bugs.length ? `Bugs ${store.bugs.length}` : 'Bugs';
    ui.bBugs.classList.toggle('bc-on', sideOpen && tab === 'bugs');
    ui.bLog.classList.toggle('bc-on', sideOpen && tab === 'log');
    if (!sideOpen) return;
    clear(ui.sideBody);
    clear(ui.sideFoot);
    if (tab === 'bugs') {
      ui.sideTitle.textContent = 'OPEN BUGS';
      if (!store.bugs.length) ui.sideBody.appendChild(h('div', 'bc-empty', 'No bugs yet. Tap the screen to pin one.'));
      for (const b of store.bugs.slice().reverse()) {
        const row = h('div', 'bc-row');
        const top = h('div', 'bc-row-top');
        top.appendChild(h('span', 'bc-tag', b.id));
        top.appendChild(h('span', 'bc-row-meta', `${clock(b.at)} · ${screenRegion(b.x, b.y)}`));
        row.appendChild(top);
        row.appendChild(h('div', 'bc-row-text', b.comment && b.comment.trim() ? b.comment : '(no comment)'));
        const acts = h('div', 'bc-row-acts');
        acts.appendChild(btn('Copy', 'bc-ghost bc-sm', () => copyReport([b], b.id)));
        acts.appendChild(btn('Clear', 'bc-danger bc-sm', () => deleteBug(b.id)));
        row.appendChild(acts);
        row.addEventListener('click', (e) => { e.stopPropagation(); openEditor(b); });
        ui.sideBody.appendChild(row);
      }
      if (store.bugs.length) ui.sideFoot.appendChild(btn(clearArmed ? 'Tap again to clear all' : 'Clear all', 'bc-danger bc-sm', clearAll));
    } else {
      ui.sideTitle.textContent = 'LAST 30 S · EVENTS + ERRORS';
      const ref = snap ? snap.at : Date.now();
      const list = (snap ? snap.events : []).slice();
      const seen = new Set(list);
      const older = errors.items().filter((e) => !seen.has(e));
      const live = events.items().filter((e) => e.t > ref && !seen.has(e));
      const rows = list.concat(live).reverse();
      if (!rows.length && !older.length) ui.sideBody.appendChild(h('div', 'bc-empty', 'Nothing logged in the last 30 seconds.'));
      for (const e of rows) ui.sideBody.appendChild(logRow(e, ref));
      if (older.length) {
        ui.sideBody.appendChild(h('div', 'bc-sub', 'EARLIER ERRORS'));
        for (const e of older.slice().reverse()) ui.sideBody.appendChild(logRow(e, ref));
      }
    }
  }

  function logRow(e, ref) {
    const r = h('div', 'bc-log bc-log-' + e.k);
    r.appendChild(h('span', 'bc-log-t', rel(e.t - ref)));
    r.appendChild(h('span', 'bc-log-m', e.m));
    return r;
  }

  // ---- copy
  function reportText(bugs) {
    return formatReport(bugs, { now: Date.now(), device: deviceString(window.navigator), viewport: `${vw()}x${vh()}` });
  }

  async function copyText(text) {
    try {
      const nav = window.navigator;
      if (nav && nav.clipboard && typeof nav.clipboard.writeText === 'function' && window.isSecureContext !== false) {
        // Some embedded pages leave the promise hanging; give up after 1.5 s and fall back.
        const ok = await Promise.race([
          nav.clipboard.writeText(text).then(() => true, () => false),
          new Promise((r) => setTimeout(() => r(false), 1500)),
        ]);
        if (ok) return true;
      }
    } catch { /* fall through */ }
    try {
      const ta = h('textarea');
      ta.value = text;
      ta.setAttribute('readonly', '');
      ta.style.cssText = 'position:fixed;left:-9999px;top:0;opacity:0;';
      document.body.appendChild(ta);
      try { ta.focus({ preventScroll: true }); } catch { ta.focus(); }
      ta.select();
      try { ta.setSelectionRange(0, text.length); } catch { /* ignore */ }
      const ok = typeof document.execCommand === 'function' && document.execCommand('copy');
      document.body.removeChild(ta);
      if (ok) return true;
    } catch { /* fall through */ }
    return false;
  }

  let copySeq = 0;
  async function copyReport(bugs, label) {
    let text = '';
    try { text = reportText(bugs); } catch (err) { text = 'SUPERSTATE BUG REPORT (could not build: ' + argText(err) + ')'; }
    // Show the text first (same tap), then try the clipboard.
    showManual(text, 'Copying...');
    const seq = ++copySeq;
    let ok = false;
    try { ok = await copyText(text); } catch { ok = false; }
    if (seq !== copySeq || !manualOpen) return ok;
    setStatus(ok
      ? `${label} copied${bugs.length > 1 ? ` (${bugs.length} bugs)` : ''}. Paste it to Claude.`
      : 'This page cannot use the clipboard. Tap Select all, then copy it by hand.', ok);
    if (ok) toast(`${label} copied`);
    return ok;
  }

  async function copyManual() {
    if (!ui) return;
    const seq = ++copySeq;
    let ok = false;
    try { ok = await copyText(ui.manualTa.value || ''); } catch { ok = false; }
    if (seq !== copySeq || !manualOpen) return;
    setStatus(ok ? 'Copied. Paste it to Claude.' : 'Clipboard blocked. Tap Select all, then copy it by hand.', ok);
    if (!ok) selectManual();
  }

  function setStatus(msg, ok) {
    if (!ui) return;
    ui.manualStatus.textContent = msg;
    ui.manualStatus.classList.toggle('bc-ok', ok === true);
    ui.manualStatus.classList.toggle('bc-bad', ok === false);
  }

  function selectManual() {
    if (!ui) return;
    try {
      ui.manualTa.focus({ preventScroll: true });
      ui.manualTa.select();
      ui.manualTa.setSelectionRange(0, ui.manualTa.value.length);
    } catch { /* ignore */ }
  }

  function showManual(text, status) {
    if (!ui) return;
    manualOpen = true;
    hideEditor();
    editing = null;
    draft = null;
    renderPins();
    ui.manualTa.value = text;
    ui.manualTa.scrollTop = 0;
    setStatus(status || '', null);
    ui.manual.classList.add('bc-show');
  }
  function hideManual() {
    manualOpen = false;
    copySeq++;
    if (ui) {
      ui.manual.classList.remove('bc-show');
      try { ui.manualTa.blur(); } catch { /* ignore */ }
    }
  }

  let toastTimer = null;
  function toast(msg) {
    if (!ui) return;
    ui.toast.textContent = msg;
    ui.toast.classList.add('bc-show');
    clearTimeout(toastTimer);
    toastTimer = setTimeout(() => { try { ui.toast.classList.remove('bc-show'); } catch { /* ignore */ } }, 1800);
  }

  // ---- keyboard
  function onKey(e) {
    const k = e.key;
    if (k === 'F8' || e.code === 'F8') {
      if (e.type === 'keydown' && !e.repeat) toggle();
      e.preventDefault();
      e.stopPropagation();
      return;
    }
    if (!open_ || e.type !== 'keydown') { if (open_) e.stopPropagation(); return; }
    if (k === 'Escape') {
      e.preventDefault();
      if (manualOpen) hideManual();
      else if (editing) cancelEditor();
      else close();
    } else if (k === 'Enter' && (e.ctrlKey || e.metaKey) && editing) {
      e.preventDefault();
      saveEditor();
    } else if (!editing && !manualOpen && snap && (k === 'ArrowLeft' || k === 'ArrowRight')) {
      e.preventDefault();
      const n = snap.frames.length;
      const cur = sel === -1 ? n : sel;
      const next = clamp(cur + (k === 'ArrowLeft' ? -1 : 1), 0, n);
      select(next >= n ? -1 : next);
    }
    e.stopPropagation(); // the game never sees keys while the catcher is open
  }
  window.addEventListener('keydown', onKey, true);
  window.addEventListener('keyup', onKey, true);
  window.addEventListener('resize', () => {
    if (!open_ || !ui) return;
    if (sel >= 0) placeBackdrop();
    const pos = editing && (editing.bug || draft);
    if (pos) placeEditor(pos.x, pos.y);
  });

  if (document.body) buildFab();
  else document.addEventListener('DOMContentLoaded', buildFab, { once: true });

  const api = {
    open, close, toggle, record, captureFrame,
    report: () => reportText(store.bugs),
    isOpen: () => open_,
  };
  try { window.__superstateBugCatcher = api; } catch { /* ignore */ }
  return api;
}
