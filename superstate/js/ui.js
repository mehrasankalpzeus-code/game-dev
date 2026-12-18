// SUPERSTATE 2D interface: screens, HUD, move sheet, modals, toasts.
// main.js drives everything through the exported `ui` object.
import { audio } from './audio.js';
import { NATIONS, nationById, MINIGAMES } from './data.js';

// ---------- tiny DOM helpers ----------

function h(tag, props, ...kids) {
  const el = document.createElement(tag);
  if (props) {
    for (const [k, v] of Object.entries(props)) {
      if (v == null || v === false) continue;
      if (k === 'class') el.className = v;
      else if (k === 'text') el.textContent = v;
      else if (k === 'html') el.innerHTML = v;
      else if (k === 'style' && typeof v === 'object') {
        for (const [sk, sv] of Object.entries(v)) {
          if (sk.startsWith('--')) el.style.setProperty(sk, sv); else el.style[sk] = sv;
        }
      } else if (k.startsWith('on') && typeof v === 'function') el.addEventListener(k.slice(2), v);
      else el.setAttribute(k, v === true ? '' : String(v));
    }
  }
  for (const kid of kids.flat(Infinity)) {
    if (kid == null || kid === false) continue;
    el.append(kid.nodeType ? kid : document.createTextNode(String(kid)));
  }
  return el;
}

function rootUI() {
  let r = document.getElementById('ui');
  if (!r) { r = h('div', { id: 'ui' }); document.body.append(r); }
  return r;
}
function rootOverlay() {
  let r = document.getElementById('overlay');
  if (!r) { r = h('div', { id: 'overlay' }); document.body.append(r); }
  return r;
}

const reduceMotion = () => typeof matchMedia === 'function' && matchMedia('(prefers-reduced-motion: reduce)').matches;
const wait = ms => new Promise(r => setTimeout(r, ms));
const sfx = name => { try { audio.sfx(name); } catch { /* ignore */ } };
// Focus for keyboard users only: on touch phones a programmatic focus draws a ring and can scroll.
const finePointer = () => typeof matchMedia === 'function' && matchMedia('(hover: hover) and (pointer: fine)').matches;
function softFocus(el, delay = 60) {
  if (!el || !finePointer()) return;
  setTimeout(() => { try { if (el.isConnected) el.focus({ preventScroll: true }); } catch { /* ignore */ } }, delay);
}

// Remove an element after its exit animation (or at once with reduced motion).
function leave(el, ms = 260) {
  if (!el || !el.isConnected) return Promise.resolve();
  el.classList.add('is-leaving');
  return new Promise(r => setTimeout(() => { el.remove(); r(); }, reduceMotion() ? 0 : ms));
}

// Unlock audio on the very first gesture anywhere.
if (typeof document !== 'undefined') {
  const unlock = () => { try { audio.init(); } catch { /* ignore */ } };
  document.addEventListener('pointerdown', unlock, { once: true, capture: true });
  document.addEventListener('keydown', unlock, { once: true, capture: true });
}

// ---------- icons (24px stroke) ----------

const ICONS = {
  build: '<path d="M3 21h18"/><path d="M5 21V11l5-3v13"/><path d="M14 21V7l5 2.5V21"/><path d="M12 2v5M9.5 4.5h5"/>',
  expand: '<path d="M12 2.8l8 4.6v9.2l-8 4.6-8-4.6V7.4z"/><path d="M12 8.5v7M8.5 12h7"/>',
  strike: '<path d="M13.5 2L5 13.5h6.2L10 22l9-12.5h-6.3z"/>',
  pact: '<circle cx="8.8" cy="12" r="5.3"/><circle cx="15.2" cy="12" r="5.3"/>',
  hack: '<rect x="3" y="4.5" width="18" height="15" rx="2.5"/><path d="M7 10l3 2.2L7 14.4M12.5 15h4.5"/>',
  shield: '<path d="M12 2.8l7.5 3v5.6c0 4.9-3.4 8.6-7.5 10-4.1-1.4-7.5-5.1-7.5-10V5.8z"/><path d="M8.8 12l2.3 2.3 4.2-4.4"/>',
  airship: '<ellipse cx="11" cy="9" rx="8" ry="4.2"/><path d="M3 9h16M19 9l2.5-2.6v5.2z"/><path d="M8 13.4l1 3.1h4.2l1-3.1"/><path d="M11 16.5V19"/>',
  buyout: '<circle cx="12" cy="12" r="8.6"/><path d="M12 16.5v-9M8.6 10.9L12 7.5l3.4 3.4"/>',
  special: '<path d="M12 2.5l2.4 6.1 6.1 2.4-6.1 2.4L12 19.5l-2.4-6.1L3.5 11l6.1-2.4z"/>',
  commons: '<path d="M12 21v-8.5"/><path d="M12 12.5C12 8.4 9.1 5.4 4.4 5.4c0 4.6 3 7.1 7.6 7.1z"/><path d="M12 14.6c0-3.6 2.7-6.2 6.8-6.2 0 4-2.7 6.2-6.8 6.2z"/>',
  pass: '<path d="M6 3h12M6 21h12"/><path d="M7.5 3c0 4.6 4.5 6 4.5 9s-4.5 4.4-4.5 9M16.5 3c0 4.6-4.5 6-4.5 9s4.5 4.4 4.5 9"/>',
  city: '<path d="M3 21h18"/><path d="M5 21V10l5-3v14"/><path d="M10 21V4l9 4v13"/><path d="M13 10.5h3M13 13.5h3M13 16.5h3"/>',
  menu: '<path d="M4 7h16M4 12h16M4 17h10"/>',
  bug: '<rect x="8" y="7.5" width="8" height="12" rx="4"/><path d="M12 7.5V5.5M9.3 3.8l1.6 1.8M14.7 3.8l-1.6 1.8M8 11.5H4M8 15.5H4.5M16 11.5h4M16 15.5h3.5"/>',
  soundOn: '<path d="M4 9.5h3.8L13 5v14l-5.2-4.5H4z"/><path d="M16.5 9a4.5 4.5 0 010 6M19 6.5a8 8 0 010 11"/>',
  soundOff: '<path d="M4 9.5h3.8L13 5v14l-5.2-4.5H4z"/><path d="M16.5 9.5l5 5M21.5 9.5l-5 5"/>',
  restart: '<path d="M4.5 12a7.5 7.5 0 102.2-5.3L4.5 9"/><path d="M4.5 4v5h5"/>',
  close: '<path d="M6 6l12 12M18 6L6 18"/>',
  credits: '<path d="M12 3l7.5 9L12 21l-7.5-9z"/><path d="M12 7.5l3.7 4.5L12 16.5 8.3 12z"/>',
  region: '<path d="M12 3l7.8 4.5v9L12 21l-7.8-4.5v-9z"/>',
  power: '<path d="M3.5 18.5L5 7.5l4.5 4.2L12 4.5l2.5 7.2L19 7.5l1.5 11z"/><path d="M3.5 21h17"/>',
  lock: '<rect x="5" y="11" width="14" height="10" rx="2.5"/><path d="M8.5 11V8a3.5 3.5 0 017 0v3"/>',
  person: '<circle cx="12" cy="8" r="3.8"/><path d="M4.5 20.5c.9-4.2 4.1-6.2 7.5-6.2s6.6 2 7.5 6.2"/>',
  bot: '<rect x="5.5" y="7" width="13" height="11" rx="3"/><path d="M12 7V3.5M9.5 12h.01M14.5 12h.01M9.5 15h5"/>',
  target: '<circle cx="12" cy="12" r="8"/><circle cx="12" cy="12" r="3"/><path d="M12 1.5v3M12 19.5v3M1.5 12h3M19.5 12h3"/>',
  chevron: '<path d="M6 9.5l6 6 6-6"/>',
  capital: '<path d="M12 3l2.6 5.5 6 .8-4.4 4.2 1.1 6L12 16.6 6.7 19.5l1.1-6L3.4 9.3l6-.8z"/>',
  play: '<path d="M8 5.5v13l10.5-6.5z"/>',
};

function icon(name, cls = '') {
  const body = ICONS[name] || ICONS.special;
  return `<svg class="ico ${cls}" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">${body}</svg>`;
}
const iconEl = (name, cls) => h('span', { class: 'ico-wrap', html: icon(name, cls) });

// ---------- nation emblems (invented geometry, no real symbols) ----------

function gearPath(cx, cy, rOut, rIn, teeth) {
  const pts = [];
  for (let i = 0; i < teeth * 2; i++) {
    const a0 = (i / (teeth * 2)) * Math.PI * 2;
    const a1 = ((i + 1) / (teeth * 2)) * Math.PI * 2;
    const r = i % 2 ? rIn : rOut;
    pts.push([cx + Math.cos(a0 + 0.04) * r, cy + Math.sin(a0 + 0.04) * r]);
    pts.push([cx + Math.cos(a1 - 0.04) * r, cy + Math.sin(a1 - 0.04) * r]);
  }
  return 'M' + pts.map(p => p[0].toFixed(1) + ' ' + p[1].toFixed(1)).join('L') + 'Z';
}

function emblem(id, cls = '') {
  const n = nationById[id];
  const c = n ? n.color : '#9aa4b2';
  const a = n ? n.accent : '#e8eefc';
  let body;
  switch (id) {
    case 'japan': // circuit gate inside a hex
      body = `<path d="M32 5l23.4 13.5v27L32 59 8.6 45.5v-27z" stroke="${c}" stroke-width="3"/>
        <path d="M16.5 23.5Q32 18 47.5 23.5" stroke="${a}" stroke-width="4" stroke-linecap="round"/>
        <path d="M20 30h24" stroke="${a}" stroke-width="3" stroke-linecap="round"/>
        <path d="M24.5 24v21M39.5 24v21" stroke="${c}" stroke-width="4" stroke-linecap="round"/>
        <path d="M24.5 45h-4M39.5 45h4" stroke="${c}" stroke-width="2" stroke-linecap="round"/>
        <circle cx="32" cy="38.5" r="2.6" fill="${a}"/>`;
      break;
    case 'china': // jade disc with a square heart
      body = `<circle cx="32" cy="32" r="25" stroke="${c}" stroke-width="3"/>
        <circle cx="32" cy="32" r="18.5" stroke="${a}" stroke-width="1.6" stroke-dasharray="3 3.4"/>
        <rect x="24" y="24" width="16" height="16" rx="1.5" stroke="${a}" stroke-width="3" transform="rotate(45 32 32)"/>
        <rect x="28.5" y="28.5" width="7" height="7" fill="${c}" transform="rotate(45 32 32)"/>
        <circle cx="32" cy="7" r="2" fill="${a}"/><circle cx="32" cy="57" r="2" fill="${a}"/>
        <circle cx="7" cy="32" r="2" fill="${a}"/><circle cx="57" cy="32" r="2" fill="${a}"/>`;
      break;
    case 'england': // brass cog with clock hands
      body = `<path d="${gearPath(32, 32, 27, 22, 12)}" stroke="${c}" stroke-width="2.6" stroke-linejoin="round"/>
        <circle cx="32" cy="32" r="14" stroke="${a}" stroke-width="2.2"/>
        <path d="M32 32V21.5M32 32l7.5 4.5" stroke="${c}" stroke-width="3" stroke-linecap="round"/>
        <circle cx="32" cy="32" r="2.6" fill="${a}"/>`;
      break;
    case 'usa': // stacked rising chevrons
      body = `<path d="M10 52h44" stroke="${a}" stroke-width="3" stroke-linecap="round"/>
        <path d="M13 44L32 27l19 17" stroke="${c}" stroke-width="4" stroke-linecap="round" stroke-linejoin="round"/>
        <path d="M18 34.5L32 22l14 12.5" stroke="${c}" stroke-width="4" stroke-linecap="round" stroke-linejoin="round" opacity=".75"/>
        <path d="M23 25L32 17l9 8" stroke="${c}" stroke-width="4" stroke-linecap="round" stroke-linejoin="round" opacity=".5"/>
        <path d="M32 6v6" stroke="${a}" stroke-width="3" stroke-linecap="round"/>`;
      break;
    default:
      body = `<circle cx="32" cy="32" r="22" stroke="${c}" stroke-width="3" stroke-dasharray="5 4"/>
        <circle cx="32" cy="32" r="6" fill="${c}"/>`;
  }
  return `<svg class="emblem ${cls}" viewBox="0 0 64 64" fill="none" aria-hidden="true">${body}</svg>`;
}
const emblemEl = (id, cls) => h('span', { class: 'emblem-wrap', html: emblem(id, cls) });

// Best-effort names for a nation-like object from main.js.
function nationNames(n) {
  const data = (n && nationById[n.id]) || {};
  const nationName = data.name || (n && n.name) || 'Nation';
  const short = (n && n.short) || data.short || nationName;
  let player = (n && (n.playerName || n.player)) || '';
  if (!player && n && n.name && n.name !== data.name && n.name !== data.short) player = n.name;
  return { nationName, short, player, color: (n && n.color) || data.color || '#9aa4b2', data };
}

// ---------- screens (loading / title / setup) ----------

let screenEl = null;
function setScreen(el) {
  const old = screenEl;
  screenEl = el;
  if (old && old !== el) leave(old, 420);
  if (el) rootUI().append(el);
}

// ---------- loading ----------

function showLoading(progress = 0, text = '') {
  let el = document.getElementById('loading');
  if (!el) {
    el = h('div', { id: 'loading', class: 'ss-screen ss-loading', role: 'status', 'aria-live': 'polite' },
      h('div', { class: 'ss-loading-inner' },
        h('div', { class: 'ss-loading-mark', 'aria-hidden': 'true' }, h('span'), h('span'), h('span'), h('span')),
        h('div', { class: 'ss-loading-word', text: 'SUPERSTATE' }),
        h('div', { class: 'ss-bar' }, h('i')),
        h('div', { class: 'ss-loading-text' })));
    rootUI().append(el);
  }
  el.classList.remove('is-leaving');
  const p = Math.max(0, Math.min(1, Number(progress) || 0));
  const bar = el.querySelector('.ss-bar i');
  if (bar) bar.style.width = Math.max(4, p * 100).toFixed(1) + '%';
  const t = el.querySelector('.ss-loading-text');
  if (t && text) t.textContent = text;
}

function hideLoading() {
  const el = document.getElementById('loading');
  if (el) leave(el, 500);
}

// ---------- title ----------

function showTitle({ onPlay } = {}) {
  hideLoading();
  const nations = NATIONS.map(n =>
    h('li', { class: 'ss-title-nation', style: { '--c': n.color } },
      emblemEl(n.id),
      h('span', { class: 'ss-title-nation-name', text: n.short })));

  const how = [
    'Every era is five years. Each nation makes one move.',
    'Build your capital, claim land, strike rivals or sign a pact.',
    'Contested moves are settled by a 10-second mini game.',
    'After each round a d100 world event hits everyone.',
    'Most Power in 2066 wins, or take every rival capital.',
  ];

  let started = false;
  const play = () => {
    if (started) return;
    started = true;
    document.removeEventListener('keydown', onKey);
    try { audio.init(); } catch { /* ignore */ }
    sfx('go');
    if (typeof onPlay === 'function') onPlay();
  };

  const el = h('section', { class: 'ss-screen ss-title', 'aria-label': 'Title' },
    h('div', { class: 'ss-title-halo', 'aria-hidden': 'true' }),
    h('div', { class: 'ss-title-main' },
      h('h1', { class: 'ss-logo', text: 'SUPERSTATE' }),
      h('div', { class: 'ss-logo-rule', 'aria-hidden': 'true' }, NATIONS.map(n => h('i', { style: { '--c': n.color } }))),
      h('p', { class: 'ss-subtitle', text: 'Rule the world of 2066' }),
      h('ul', { class: 'ss-title-nations' }, nations),
      h('button', { class: 'ss-btn ss-btn-primary ss-btn-xl', type: 'button', onclick: play },
        h('span', { html: icon('play') }), h('span', { text: 'Play' })),
      h('details', { class: 'ss-how glass' },
        h('summary', { text: 'How to play' }),
        h('ol', null, how.map(t => h('li', { text: t }))))));
  setScreen(el);
  const onKey = e => {
    if (!el.isConnected) { document.removeEventListener('keydown', onKey); return; }
    if (e.key === 'Enter' && !(e.target && e.target.closest && e.target.closest('details'))) { e.preventDefault(); play(); }
  };
  document.addEventListener('keydown', onKey);
  softFocus(el.querySelector('.ss-btn-primary'), 50);
}

// ---------- setup ----------

function showSetup({ nations = NATIONS, onStart } = {}) {
  hideLoading();
  const list = (nations && nations.length ? nations : NATIONS).map(n => ({ ...nationById[n.id], ...n }));
  let mine = list[0].id;
  const seats = {};
  for (const n of list) seats[n.id] = { human: false, name: `${n.short} Bot`, custom: false };
  let myName = 'Player 1';

  const pickGrid = h('div', { class: 'ss-pick-grid', role: 'radiogroup', 'aria-label': 'Your nation' });
  const othersBox = h('div', { class: 'ss-others' });
  const myNameInput = h('input', {
    class: 'ss-input', type: 'text', maxlength: '14', value: myName, 'aria-label': 'Your name', autocomplete: 'off', spellcheck: 'false',
    oninput: e => { myName = e.target.value; },
  });

  function renderPick() {
    pickGrid.textContent = '';
    for (const n of list) {
      const sel = n.id === mine;
      const extra = n.commons ? h('p', { class: 'ss-card-extra' }, h('span', { html: icon('commons') }), h('span', { text: 'Second path: grow the Commons movement.' })) : null;
      pickGrid.append(h('button', {
        class: 'ss-nation-card' + (sel ? ' is-selected' : ''), type: 'button', role: 'radio', 'aria-checked': sel ? 'true' : 'false',
        style: { '--c': n.color, '--a': n.accent },
        onclick: () => { if (mine !== n.id) { mine = n.id; sfx('select'); renderPick(); renderOthers(); } },
      },
        h('span', { class: 'ss-card-top' },
          emblemEl(n.id),
          h('span', { class: 'ss-card-names' },
            h('span', { class: 'ss-card-name', text: n.name }),
            h('span', { class: 'ss-card-from', text: `from ${n.from}` }))),
        h('span', { class: 'ss-card-tag', text: n.tagline }),
        h('span', { class: 'ss-card-special' },
          h('span', { class: 'ss-card-special-ico', html: icon(n.special?.id || 'special') }),
          h('span', null, h('b', { text: n.special?.name || 'Special' }), ' ', h('span', { text: n.special?.text || '' }))),
        extra));
    }
  }

  function renderOthers() {
    othersBox.textContent = '';
    for (const n of list) {
      if (n.id === mine) continue;
      const s = seats[n.id];
      const input = h('input', {
        class: 'ss-input ss-input-sm', type: 'text', maxlength: '14', value: s.name, 'aria-label': `${n.short} player name`,
        autocomplete: 'off', spellcheck: 'false',
        oninput: e => { s.name = e.target.value; s.custom = true; },
      });
      const setMode = human => {
        if (s.human === human) return;
        s.human = human;
        if (!s.custom) {
          const used = new Set(list.filter(o => o.id !== mine && o.id !== n.id && seats[o.id].human).map(o => seats[o.id].name));
          let k = 2;
          while (used.has(`Player ${k}`)) k++;
          s.name = human ? `Player ${k}` : `${n.short} Bot`;
        }
        sfx('click');
        renderOthers();
      };
      othersBox.append(h('div', { class: 'ss-seat glass-soft', style: { '--c': n.color } },
        emblemEl(n.id, 'sm'),
        h('span', { class: 'ss-seat-name', text: n.short }),
        h('div', { class: 'ss-seg', role: 'group', 'aria-label': `${n.short} controlled by` },
          h('button', { type: 'button', class: !s.human ? 'is-on' : '', 'aria-pressed': String(!s.human), onclick: () => setMode(false) },
            h('span', { html: icon('bot') }), h('span', { text: 'Bot' })),
          h('button', { type: 'button', class: s.human ? 'is-on' : '', 'aria-pressed': String(s.human), onclick: () => setMode(true) },
            h('span', { html: icon('person') }), h('span', { text: 'Friend' }))),
        input));
    }
  }

  renderPick();
  renderOthers();

  let started = false;
  const start = () => {
    if (started) return;
    started = true;
    sfx('go');
    const out = list.map(n => {
      if (n.id === mine) return { nationId: n.id, human: true, name: (myName || '').trim() || 'Player 1' };
      const s = seats[n.id];
      return { nationId: n.id, human: !!s.human, name: (s.name || '').trim() || (s.human ? 'Friend' : `${n.short} Bot`) };
    });
    leave(el, 380).then(() => { if (screenEl === el) screenEl = null; });
    if (typeof onStart === 'function') onStart({ seats: out });
  };

  const el = h('section', { class: 'ss-screen ss-setup', 'aria-label': 'Game setup' },
    h('div', { class: 'ss-setup-panel glass' },
      h('header', { class: 'ss-setup-head' },
        h('h2', { class: 'ss-h2', text: 'Choose your nation' }),
        h('p', { class: 'ss-muted', text: 'Four powers, 2026 to 2066. Friends take turns on this device.' })),
      pickGrid,
      h('div', { class: 'ss-setup-row' },
        h('label', { class: 'ss-label' }, h('span', { text: 'Your name' }), myNameInput)),
      h('h3', { class: 'ss-h3', text: 'Rivals' }),
      othersBox,
      h('div', { class: 'ss-setup-foot' },
        h('button', { class: 'ss-btn ss-btn-primary ss-btn-lg', type: 'button', onclick: start },
          h('span', { text: 'Start in 2026' })))));
  setScreen(el);
}

// ---------- HUD ----------

const handlers = {};
let hudEl = null, hudBoard = null, hudYear = null, hudEra = null, hudSegs = null, menuEl = null;
let lastView = null;
const prevVals = {};

function buildHud() {
  hudYear = h('span', { class: 'hud-year', text: '2026' });
  hudEra = h('span', { class: 'hud-era', text: 'Era 1 of 8' });
  hudSegs = h('span', { class: 'hud-segs', 'aria-hidden': 'true' });
  hudBoard = h('ol', { class: 'hud-board', 'aria-label': 'Leaderboard' });
  const btn = (name, label, fn) => h('button', { class: 'hud-btn', type: 'button', 'aria-label': label, title: label, onclick: fn },
    h('span', { html: icon(name) }), h('span', { class: 'hud-btn-label', text: label }));
  hudEl = h('div', { class: 'hud', 'aria-label': 'Game status' },
    h('div', { class: 'hud-bar glass' },
      h('div', { class: 'hud-time' }, hudYear, h('span', { class: 'hud-time-meta' }, hudEra, hudSegs)),
      h('div', { class: 'hud-actions' },
        btn('city', 'My City', () => { sfx('click'); handlers.onMyCity && handlers.onMyCity(); }),
        btn('menu', 'Menu', () => { sfx('click'); toggleMenu(); }),
        btn('bug', 'Bug', () => { sfx('click'); handlers.onBug && handlers.onBug(); }))),
    hudBoard);
  rootUI().append(hudEl);
}

function soundIsOn() { try { return !!audio.enabled; } catch { return false; } }

let menuOutside = null;
function toggleMenu(force) {
  const open = force ?? !menuEl;
  if (!open) {
    if (menuOutside) { document.removeEventListener('pointerdown', menuOutside, true); menuOutside = null; }
    if (menuEl) { leave(menuEl, 180); menuEl = null; }
    return;
  }
  if (menuEl) return;
  let confirmRestart = false;
  const soundBtn = h('button', { class: 'menu-item', type: 'button' });
  const paintSound = () => {
    const on = soundIsOn();
    soundBtn.innerHTML = '';
    soundBtn.append(h('span', { html: icon(on ? 'soundOn' : 'soundOff') }), h('span', { text: on ? 'Sound on' : 'Sound off' }));
    soundBtn.setAttribute('aria-pressed', String(on));
  };
  soundBtn.addEventListener('click', () => {
    const next = !soundIsOn();
    if (typeof handlers.onToggleSound === 'function') handlers.onToggleSound(next);
    else audio.setEnabled(next);
    if (next) { try { audio.init(); } catch { /* ignore */ } }
    setTimeout(() => { paintSound(); sfx('click'); }, 30);
  });
  paintSound();
  const restartBtn = h('button', { class: 'menu-item danger', type: 'button' }, h('span', { html: icon('restart') }), h('span', { text: 'Restart game' }));
  restartBtn.addEventListener('click', () => {
    if (!confirmRestart) {
      confirmRestart = true;
      sfx('error');
      restartBtn.lastChild.textContent = 'Tap again to restart';
      restartBtn.classList.add('is-armed');
      return;
    }
    sfx('click');
    toggleMenu(false);
    handlers.onMenuRestart && handlers.onMenuRestart();
  });
  menuEl = h('div', { class: 'hud-menu glass', role: 'menu' },
    soundBtn, restartBtn,
    h('button', { class: 'menu-item', type: 'button', onclick: () => { sfx('click'); toggleMenu(false); } },
      h('span', { html: icon('close') }), h('span', { text: 'Close' })));
  rootUI().append(menuEl);
  menuOutside = e => {
    if (!menuEl) { toggleMenu(false); return; }
    if (!menuEl.contains(e.target) && !(e.target.closest && e.target.closest('.hud-btn'))) toggleMenu(false);
  };
  document.addEventListener('pointerdown', menuOutside, true);
}

function stat(name, value, cls, label) {
  return h('span', { class: 'hud-stat ' + cls, title: label, 'aria-label': `${label} ${value}` },
    h('span', { html: icon(name) }), h('b', { text: String(value) }));
}

function updateHud(view) {
  if (!view) return;
  lastView = view;
  if (!hudEl) buildHud();
  hudYear.textContent = String(view.year ?? '');
  const eras = Math.max(1, view.eras || 8);
  const era = Math.max(0, Math.min(eras, view.era || 0));
  hudEra.textContent = `Era ${era} of ${eras}`;
  if (hudSegs.childElementCount !== eras) {
    hudSegs.textContent = '';
    for (let i = 0; i < eras; i++) hudSegs.append(h('i'));
  }
  [...hudSegs.children].forEach((s, i) => {
    s.className = i < era - 1 ? 'done' : i === era - 1 ? 'now' : '';
  });

  const nations = [...(view.nations || [])];
  nations.sort((a, b) => (b.alive !== false) - (a.alive !== false) || (b.power || 0) - (a.power || 0));

  // FLIP: remember row positions before reorder.
  const before = {};
  for (const row of hudBoard.children) before[row.dataset.nid] = row.getBoundingClientRect();

  const rows = nations.map(n => {
    const alive = n.alive !== false;
    const active = n.id === view.activeNationId;
    const nn = nationNames(n);
    const badges = [];
    if (n.pact) badges.push(h('span', { class: 'hud-badge', title: 'In a pact', html: icon('pact') }));
    if (n.shield) badges.push(h('span', { class: 'hud-badge', title: 'Shielded', html: icon('shield') }));
    if (n.id === 'usa' && n.commons) badges.push(h('span', { class: 'hud-badge commons', title: `Commons ${n.commons} of 3` }, h('span', { html: icon('commons') }), h('b', { text: String(n.commons) })));
    if (n.human) badges.push(h('span', { class: 'hud-badge', title: nn.player || 'Human player', html: icon('person') }));
    const row = h('li', {
      class: 'hud-row' + (active ? ' is-active' : '') + (alive ? '' : ' is-out'),
      'data-nid': n.id, style: { '--c': n.color || nn.color },
    },
      h('span', { class: 'hud-row-chip', 'aria-hidden': 'true' }),
      h('span', { class: 'hud-row-main' },
        h('span', { class: 'hud-row-name' }, h('span', { class: 'hud-row-short', text: nn.short })),
        badges.length ? h('span', { class: 'hud-row-badges' }, badges) : null,
        alive
          ? h('span', { class: 'hud-row-stats' },
            stat('credits', n.credits ?? 0, 'cr', 'Credits'),
            stat('region', n.regions ?? 0, 'rg', 'Regions'),
            h('span', { class: 'hud-stat tier', title: 'City tier', text: `T${n.tier ?? 1}` }))
          : h('span', { class: 'hud-row-stats out', text: 'Absorbed' })),
      h('span', { class: 'hud-row-power', title: 'Power' }, h('b', { text: String(alive ? (n.power ?? 0) : 0) }), h('small', { text: 'power' })));
    // bump animation on changes
    const prev = prevVals[n.id];
    if (prev) {
      if (prev.power !== n.power) row.querySelector('.hud-row-power b')?.classList.add('bump');
      if (prev.credits !== n.credits) row.querySelector('.hud-stat.cr b')?.classList.add('bump');
      if (prev.regions !== n.regions) row.querySelector('.hud-stat.rg b')?.classList.add('bump');
    }
    prevVals[n.id] = { power: n.power, credits: n.credits, regions: n.regions };
    return row;
  });
  hudBoard.replaceChildren(...rows);
  if (!reduceMotion()) {
    for (const row of rows) {
      const b = before[row.dataset.nid];
      if (!b) continue;
      const a = row.getBoundingClientRect();
      const dx = b.left - a.left, dy = b.top - a.top;
      if (Math.abs(dx) + Math.abs(dy) < 1) continue;
      row.style.transition = 'none';
      row.style.transform = `translate(${dx}px, ${dy}px)`;
      void row.offsetWidth;
      requestAnimationFrame(() => {
        row.style.transition = '';
        row.style.transform = '';
      });
    }
  }
}

const hud = {
  show() { if (!hudEl) buildHud(); hudEl.classList.remove('is-hidden'); if (lastView) updateHud(lastView); },
  hide() { if (hudEl) hudEl.classList.add('is-hidden'); toggleMenu(false); },
  update: updateHud,
};

function setHandlers(hs = {}) {
  for (const k of ['onMyCity', 'onMenuRestart', 'onBug', 'onToggleSound']) {
    if (k in hs) handlers[k] = hs[k];
  }
}

// ---------- move sheet ----------

let sheetEl = null, sheetCleanup = null, sheetRO = null;

// Publish the open sheet's height as --ss-sheet-h (on <html>) so the region card can sit above it.
function trackSheet(el) {
  const root = document.documentElement;
  const set = () => { if (sheetEl === el) root.style.setProperty('--ss-sheet-h', Math.round(el.getBoundingClientRect().height) + 'px'); };
  set();
  try {
    if (typeof ResizeObserver === 'function') { sheetRO = new ResizeObserver(set); sheetRO.observe(el); }
  } catch { sheetRO = null; }
}
function untrackSheet() {
  try { if (sheetRO) sheetRO.disconnect(); } catch { /* ignore */ }
  sheetRO = null;
  document.documentElement.style.removeProperty('--ss-sheet-h');
}

const MOVE_ORDER = ['build', 'expand', 'strike', 'pact', 'special', 'commons', 'pass'];

function moveInfo(type, nat, data) {
  const tier = nat.tier ?? 1;
  switch (type) {
    case 'build': return { title: 'Build', icon: 'build', text: tier >= 5 ? 'Your capital is complete.' : `Grow your capital to tier ${tier + 1}.` };
    case 'expand': return { title: 'Expand', icon: 'expand', text: 'Claim a free neighbour. Beat the locals.' };
    case 'strike': return { title: 'Strike', icon: 'strike', text: 'Seize a rival border region in a duel.' };
    case 'pact': return { title: 'Pact', icon: 'pact', text: 'Both pay 3. +2 income each for 3 eras.' };
    case 'special': return { title: data.special?.name || 'Special', icon: data.special?.id || 'special', text: data.special?.text || 'Your nation\'s signature move.' };
    case 'commons': {
      const c = nat.commons ?? 0;
      return { title: 'Commons', icon: 'commons', text: c >= 3 ? 'The Commons runs your capital.' : `Step ${c + 1} of 3. Best income at 3.` };
    }
    case 'pass': return { title: 'Pass', icon: 'pass', text: 'Skip this era and keep your credits.' };
    default: return { title: type, icon: 'special', text: '' };
  }
}

// Closing the sheet from outside resolves a pending chooseMove with null (main.js re-asks).
function closeSheet() {
  if (sheetCleanup) { const c = sheetCleanup; sheetCleanup = null; c(); }
  if (sheetEl) { untrackSheet(); leave(sheetEl, 260); sheetEl = null; }
}

function chooseMove(view, legal) {
  closeSheet();
  hideRegionCard();
  return new Promise(resolve => {
    const nat = (view?.nations || []).find(n => n.id === view?.activeNationId) || {};
    const nn = nationNames(nat);
    const data = nn.data;
    const moves = MOVE_ORDER.filter(k => legal && legal[k]);
    let done = false;

    const finish = (type, card) => {
      if (done) return;
      done = true;
      sfx('select');
      card && card.classList.add('is-picked');
      setTimeout(() => { closeSheet(); resolve({ type }); }, reduceMotion() ? 0 : 200);
    };

    const cards = moves.map((type, i) => {
      const m = legal[type] || {};
      const info = moveInfo(type, nat, data);
      const ok = !!m.ok;
      const cost = Number(m.cost) || 0;
      const card = h('button', {
        class: 'move-card' + (ok ? '' : ' is-disabled'), type: 'button', 'data-move': type,
        'aria-disabled': ok ? 'false' : 'true',
        'aria-label': `${i + 1}. ${info.title}. ${cost ? cost + ' credits' : 'Free'}. ${ok ? info.text : (m.reason || 'Not available')}`,
      },
        h('span', { class: 'move-key', 'aria-hidden': 'true', text: String(i + 1) }),
        h('span', { class: 'move-ico', html: icon(ok ? info.icon : 'lock') }),
        h('span', { class: 'move-body' },
          h('span', { class: 'move-head' },
            h('span', { class: 'move-title', text: info.title }),
            h('span', { class: 'move-cost' + (cost ? '' : ' free') },
              cost ? h('span', { html: icon('credits') }) : null,
              h('span', { text: cost ? String(cost) : 'Free' }))),
          h('span', { class: 'move-text', text: ok ? info.text : (m.reason || 'Not available now.') })));
      card.addEventListener('click', () => {
        if (done) return;
        if (!ok) {
          sfx('error');
          card.classList.remove('shake'); void card.offsetWidth; card.classList.add('shake');
          return;
        }
        finish(type, card);
      });
      return card;
    });

    const toggle = h('button', { class: 'sheet-toggle', type: 'button', 'aria-label': 'Hide moves to see the map', 'aria-expanded': 'true', html: icon('chevron') });
    toggle.addEventListener('click', () => {
      if (done || !sheetEl) return;
      const c = sheetEl.classList.toggle('is-collapsed');
      toggle.setAttribute('aria-expanded', String(!c));
      toggle.setAttribute('aria-label', c ? 'Show moves' : 'Hide moves to see the map');
      sfx('click');
    });

    sheetEl = h('section', { class: 'sheet glass', style: { '--c': nn.color }, 'aria-label': 'Choose your move' },
      h('header', { class: 'sheet-head' },
        emblemEl(nat.id, 'sm'),
        h('div', { class: 'sheet-titles' },
          h('h2', { class: 'sheet-title', text: `${nn.short}, your move` }),
          h('span', { class: 'sheet-sub' },
            h('span', { html: icon('credits') }), h('span', { text: `${nat.credits ?? 0} credits` }),
            nn.player ? h('span', { class: 'sheet-player', text: nn.player }) : null)),
        toggle),
      h('div', { class: 'move-grid', style: { '--n': cards.length } }, cards));
    rootUI().append(sheetEl);
    trackSheet(sheetEl);

    const onKey = e => {
      if (done || e.ctrlKey || e.metaKey || e.altKey) return;
      if (e.target && /^(INPUT|TEXTAREA)$/.test(e.target.tagName)) return;
      const k = parseInt(e.key, 10);
      if (k >= 1 && k <= cards.length) { e.preventDefault(); cards[k - 1].click(); }
    };
    document.addEventListener('keydown', onKey);
    sheetCleanup = () => {
      document.removeEventListener('keydown', onKey);
      if (!done) { done = true; resolve(null); }
    };
    sfx('whoosh');
  });
}

// ---------- prompt banner ----------

let promptEl = null, promptClose = null;
function prompt(text, { cancelLabel = 'Cancel', onCancel } = {}) {
  if (promptClose) promptClose();
  hideRegionCard();
  const el = h('div', { class: 'prompt glass', role: 'status', 'aria-live': 'polite' },
    h('span', { class: 'prompt-pulse', html: icon('target') }),
    h('span', { class: 'prompt-text', text }),
    onCancel !== null ? h('button', { class: 'ss-btn ss-btn-ghost ss-btn-sm', type: 'button' }, cancelLabel) : null);
  promptEl = el;
  let closed = false;
  const close = () => {
    if (closed) return;
    closed = true;
    document.removeEventListener('keydown', onKey);
    if (promptEl === el) { promptEl = null; promptClose = null; }
    leave(el, 200);
  };
  const cancel = () => { if (closed) return; sfx('click'); close(); if (typeof onCancel === 'function') onCancel(); };
  const onKey = e => { if (e.key === 'Escape') cancel(); };
  el.querySelector('button')?.addEventListener('click', cancel);
  document.addEventListener('keydown', onKey);
  promptClose = close;
  rootUI().append(el);
  return close;
}

// ---------- modal helper (mounted in #overlay) ----------

function openModal(cls, label) {
  const el = h('div', { class: 'ui-modal ' + cls, role: 'dialog', 'aria-modal': 'true', 'aria-label': label || 'Dialog' });
  rootOverlay().append(el);
  return el;
}

// ---------- pick nation ----------

function pickNation(title, nations = []) {
  return new Promise(resolve => {
    const el = openModal('pick', title);
    let done = false;
    const finish = v => {
      if (done) return;
      done = true;
      document.removeEventListener('keydown', onKey);
      leave(el, 240);
      resolve(v);
    };
    const items = nations.map((n, i) => {
      const nn = nationNames(n);
      return h('button', {
        class: 'pick-item', type: 'button', style: { '--c': nn.color },
        onclick: () => { sfx('select'); finish(n.id); },
      },
        h('span', { class: 'pick-key', 'aria-hidden': 'true', text: String(i + 1) }),
        emblemEl(n.id, 'sm'),
        h('span', { class: 'pick-names' },
          h('span', { class: 'pick-name', text: nn.nationName }),
          h('span', { class: 'pick-meta' },
            n.credits != null ? h('span', null, h('span', { html: icon('credits') }), String(n.credits)) : null,
            n.regions != null ? h('span', null, h('span', { html: icon('region') }), String(n.regions)) : null,
            n.power != null ? h('span', null, h('span', { html: icon('power') }), String(n.power)) : null,
            nn.player ? h('span', { class: 'pick-player', text: nn.player }) : null)));
    });
    const onKey = e => {
      if (e.key === 'Escape') { sfx('click'); finish(null); return; }
      const k = parseInt(e.key, 10);
      if (k >= 1 && k <= items.length) { e.preventDefault(); items[k - 1].click(); }
    };
    document.addEventListener('keydown', onKey);
    el.append(h('div', { class: 'pick-panel glass' },
      h('h2', { class: 'ss-h2', text: title || 'Pick a nation' }),
      items.length ? h('div', { class: 'pick-list' }, items) : h('p', { class: 'ss-muted', text: 'No nation can be picked right now.' }),
      h('button', { class: 'ss-btn ss-btn-ghost', type: 'button', onclick: () => { sfx('click'); finish(null); } }, 'Cancel')));
    // 'click' (not pointerdown) so the lifting finger can't land on whatever opens next.
    el.addEventListener('click', e => { if (e.target === el) { sfx('click'); finish(null); } });
    softFocus(items[0], 60);
  });
}

// ---------- pass device curtain ----------

function passDevice(nation) {
  return new Promise(resolve => {
    const nn = nationNames(nation || {});
    const who = nn.player || nn.nationName;
    const el = openModal('curtain', `Pass to ${who}`);
    el.style.setProperty('--c', nn.color);
    let done = false;
    const finish = () => {
      if (done) return;
      done = true;
      document.removeEventListener('keydown', onKey);
      sfx('go');
      leave(el, 380);
      resolve();
    };
    const onKey = e => { if (e.key === 'Enter' || e.key === ' ' || e.key === 'Escape') { e.preventDefault(); finish(); } };
    const ready = h('button', { class: 'ss-btn ss-btn-primary ss-btn-xl', type: 'button', onclick: finish }, 'Ready');
    el.append(h('div', { class: 'curtain-inner' },
      h('div', { class: 'curtain-emblem', html: emblem(nation?.id) }),
      h('p', { class: 'curtain-kicker', text: 'Pass the device to' }),
      h('h2', { class: 'curtain-name', text: who }),
      nn.player ? h('p', { class: 'curtain-nation', text: nn.nationName }) : null,
      h('p', { class: 'ss-muted', text: 'Everyone else, look away.' }),
      ready));
    document.addEventListener('keydown', onKey);
    sfx('whoosh');
    softFocus(ready, 80);
  });
}

// ---------- world event (d100) ----------

function showEvent({ roll, event, lines } = {}) {
  return new Promise(resolve => {
    const target = Math.max(1, Math.min(100, Math.round(Number(roll) || 1)));
    const el = openModal('event', 'World event');
    const num = h('span', { class: 'd100-num', text: '00' });
    const die = h('div', { class: 'd100', 'aria-hidden': 'true' },
      h('svg', { class: 'd100-shape', viewBox: '0 0 100 100', html: '<path d="M50 4l40 23v46L50 96 10 73V27z" /><path d="M50 4v30M10 27l40 7 40-7M50 34l-26 52M50 34l26 52M24 86h52" />' }),
      num);
    const card = h('div', { class: 'event-card glass' });
    const hint = h('p', { class: 'tap-hint', text: 'Tap to continue' });
    el.append(h('div', { class: 'event-wrap' },
      h('p', { class: 'event-kicker', text: 'World event roll' }),
      die, card, hint));

    let landed = false, done = false;
    const land = () => {
      if (landed) return;
      landed = true;
      num.textContent = String(target).padStart(2, '0');
      die.classList.add('is-landed');
      sfx('dice');
      setTimeout(() => sfx('event'), 120);
      card.append(
        h('h2', { class: 'event-name', text: event?.name || 'World event' }),
        event?.text ? h('p', { class: 'event-text', text: event.text }) : null,
        Array.isArray(lines) && lines.length ? h('ul', { class: 'event-lines' }, lines.map(l => h('li', { text: String(l) }))) : null);
      card.classList.add('is-in');
      hint.classList.add('is-in');
    };
    const finish = () => {
      if (done) return;
      if (!landed) { land(); return; }
      done = true;
      document.removeEventListener('keydown', onKey);
      sfx('click');
      leave(el, 280);
      resolve();
    };
    const onKey = e => { if (e.key === 'Enter' || e.key === ' ' || e.key === 'Escape') { e.preventDefault(); finish(); } };
    el.addEventListener('click', finish);
    document.addEventListener('keydown', onKey);

    if (reduceMotion()) { land(); return; }
    // Spin: numbers flicker, slowing down, then land.
    let elapsed = 0, i = 0;
    const spin = () => {
      if (landed) return;
      if (elapsed > 1100) { land(); return; }
      num.textContent = String(1 + ((Math.random() * 100) | 0)).padStart(2, '0');
      if (i % 2 === 0) sfx('tick');
      const d = 40 + i * i * 0.9;
      elapsed += d; i++;
      setTimeout(spin, d);
    };
    spin();
  });
}

// ---------- duel intro ----------

function showDuelIntro({ attacker = {}, defender = {}, title = '', kindName = '' } = {}) {
  return new Promise(resolve => {
    const el = openModal('duel', title || 'Duel');
    const side = (p, cls) => {
      const nn = nationNames(p);
      const isNation = !!nationById[p.id];
      return h('div', { class: 'duel-side ' + cls, style: { '--c': p.color || nn.color } },
        h('div', { class: 'duel-side-inner' },
          isNation ? h('div', { class: 'duel-emblem', html: emblem(p.id) }) : h('div', { class: 'duel-emblem', html: icon('region', 'big') }),
          h('div', { class: 'duel-name', text: p.short || p.name || nn.short }),
          p.short && p.name && p.name !== p.short ? h('div', { class: 'duel-sub', text: p.name }) : null));
    };
    const mg = MINIGAMES.find(m => m.name === kindName || m.id === kindName);
    el.append(
      side(attacker, 'atk'),
      side(defender, 'def'),
      h('div', { class: 'duel-vs', text: 'VS' }),
      h('div', { class: 'duel-foot' },
        title ? h('h2', { class: 'duel-title', text: title }) : null,
        kindName ? h('p', { class: 'duel-kind', text: mg ? mg.name : kindName }) : null));
    sfx('whoosh');
    setTimeout(() => sfx('hit'), 380);
    let done = false;
    const onKey = e => { if (e.key === 'Enter' || e.key === ' ' || e.key === 'Escape') { e.preventDefault(); finish(); } };
    const finish = () => {
      if (done) return;
      done = true;
      clearTimeout(timer);
      document.removeEventListener('keydown', onKey);
      leave(el, 260);
      resolve();
    };
    const timer = setTimeout(finish, 1600);
    el.addEventListener('click', finish);
    document.addEventListener('keydown', onKey);
  });
}

// ---------- result banner ----------

function showResult({ title = '', text = '', flash = 'neutral' } = {}) {
  return new Promise(resolve => {
    const kind = flash === 'win' || flash === 'lose' ? flash : 'neutral';
    const el = openModal('result result-' + kind, title || 'Result');
    el.append(h('div', { class: 'result-band' },
      h('h2', { class: 'result-title', text: title }),
      text ? h('p', { class: 'result-text', text }) : null));
    sfx(kind === 'win' ? 'win' : kind === 'lose' ? 'lose' : 'good');
    let done = false;
    const onKey = e => { if (e.key === 'Enter' || e.key === ' ' || e.key === 'Escape') { e.preventDefault(); finish(); } };
    const finish = () => {
      if (done) return;
      done = true;
      clearTimeout(timer);
      document.removeEventListener('keydown', onKey);
      leave(el, 260);
      resolve();
    };
    const timer = setTimeout(finish, 1700);
    el.addEventListener('click', finish);
    document.addEventListener('keydown', onKey);
  });
}

// ---------- toasts ----------

let toastBox = null;
function toast(text, color) {
  if (!toastBox || !toastBox.isConnected) {
    toastBox = h('div', { class: 'toasts', 'aria-live': 'polite' });
    rootUI().append(toastBox);
  }
  const t = h('div', { class: 'toast glass', style: color ? { '--c': color } : null }, h('span', { text: String(text) }));
  toastBox.append(t);
  while (toastBox.childElementCount > 4) toastBox.firstElementChild.remove();
  setTimeout(() => leave(t, 300), 3200);
}

// ---------- income chips ----------

function showIncome(list = []) {
  if (!Array.isArray(list) || !list.length) return;
  let any = false;
  list.forEach((it, i) => {
    const id = it.nationId ?? it.id;
    const amt = Number(it.amount) || 0;
    if (!amt) return;
    const row = hudBoard && hudEl && !hudEl.classList.contains('is-hidden') ? [...hudBoard.children].find(r => r.dataset.nid === String(id)) : null;
    const chip = h('span', { class: 'income-chip' + (amt < 0 ? ' neg' : ''), style: { animationDelay: (i * 90) + 'ms' }, text: (amt > 0 ? '+' : '') + amt });
    if (row) {
      const r = row.getBoundingClientRect();
      chip.style.left = Math.round(r.right - 40) + 'px';
      chip.style.top = Math.round(r.top + 2) + 'px';
    } else {
      chip.classList.add('floating');
      chip.style.left = (14 + i * 20) + '%';
    }
    rootUI().append(chip);
    any = true;
    setTimeout(() => chip.remove(), 1700 + i * 90);
  });
  if (any) sfx('coin');
}

// ---------- region card ----------

let regionEl = null;
function showRegionCard({ name, biome, ownerName, ownerColor, isCapital, tier, neighbours } = {}) {
  if (regionEl) regionEl.remove();
  const nb = (neighbours || []).map(n => (typeof n === 'string' ? n : n && n.name)).filter(Boolean);
  const biomeLabel = isCapital ? 'Capital city' : biome ? biome.charAt(0).toUpperCase() + biome.slice(1) : 'Land';
  const close = h('button', { class: 'region-close', type: 'button', 'aria-label': 'Close', html: icon('close') });
  regionEl = h('aside', { class: 'region-card glass', style: { '--c': ownerColor || '#9aa4b2' }, 'aria-label': `${name} details` },
    h('header', { class: 'region-head' },
      h('span', { class: 'region-ico', html: icon(isCapital ? 'capital' : 'region') }),
      h('div', null,
        h('h3', { class: 'region-name', text: name || 'Region' }),
        h('p', { class: 'region-biome', text: biomeLabel })),
      close),
    h('dl', { class: 'region-facts' },
      h('div', null, h('dt', { text: 'Held by' }), h('dd', null, h('span', { class: 'dot' }), ownerName || 'Neutral locals')),
      isCapital && tier ? h('div', null, h('dt', { text: 'City tier' }), h('dd', { text: `${tier} of 5` })) : null,
      nb.length ? h('div', null, h('dt', { text: 'Borders' }), h('dd', { class: 'region-nb', text: nb.join(', ') })) : null));
  close.addEventListener('click', () => { sfx('click'); hideRegionCard(); });
  rootUI().append(regionEl);
}
function hideRegionCard() {
  if (regionEl) { const el = regionEl; regionEl = null; leave(el, 200); }
}

// ---------- game over ----------

function showGameOver({ winner, reason, ranking = [], onRestart } = {}) {
  closeSheet();
  hideRegionCard();
  toggleMenu(false);
  const el = openModal('gameover', 'Game over');
  const rank = ranking.slice(0, 4);
  let champ = rank[0] || {};
  if (winner && typeof winner === 'object') champ = winner;
  else if (typeof winner === 'string') {
    const found = rank.find(r => r.id === winner || r.nationId === winner || r.name === winner || r.short === winner);
    if (found) champ = found;
  }
  const champName = champ.name || champ.short || 'Nobody';
  const reasonText = reason === 'takeover'
    ? `${champName} took every rival capital. Total takeover.`
    : 'The year is 2066. The most powerful nation rules the world.';

  const podOrder = [1, 0, 2].filter(i => rank[i]);
  const podium = h('div', { class: 'podium' }, podOrder.map(i => {
    const r = rank[i];
    return h('div', { class: 'pod pod-' + (i + 1), style: { '--c': r.color || '#9aa4b2' } },
      h('div', { class: 'pod-who' },
        h('span', { class: 'pod-name', text: r.short || r.name }),
        h('span', { class: 'pod-power', text: `${r.power ?? 0} power` })),
      h('div', { class: 'pod-block' }, h('span', { class: 'pod-place', text: String(i + 1) })));
  }));
  const table = h('ol', { class: 'go-table' }, rank.map((r, i) =>
    h('li', { style: { '--c': r.color || '#9aa4b2' } },
      h('span', { class: 'go-place', text: String(i + 1) }),
      h('span', { class: 'go-name', text: r.name || r.short }),
      h('span', { class: 'go-stats' },
        h('span', { title: 'Regions' }, h('span', { html: icon('region') }), String(r.regions ?? 0)),
        h('span', { title: 'City tier' }, `T${r.tier ?? 1}`),
        h('b', { title: 'Power' }, String(r.power ?? 0))))));

  const confetti = h('div', { class: 'confetti', 'aria-hidden': 'true' });
  if (!reduceMotion()) {
    const cols = rank.map(r => r.color).filter(Boolean).concat(['#ffd36a', '#ffffff']);
    for (let i = 0; i < 36; i++) {
      confetti.append(h('i', { style: { left: (Math.random() * 100).toFixed(1) + '%', background: cols[i % cols.length], animationDelay: (Math.random() * 1.6).toFixed(2) + 's', animationDuration: (2.6 + Math.random() * 2).toFixed(2) + 's', '--r': ((Math.random() * 720) - 360).toFixed(0) + 'deg', '--x': ((Math.random() * 120) - 60).toFixed(0) + 'px' } }));
    }
  }

  let done = false;
  const restart = h('button', { class: 'ss-btn ss-btn-primary ss-btn-lg', type: 'button' }, h('span', { html: icon('restart') }), h('span', { text: 'Play again' }));
  restart.addEventListener('click', () => {
    if (done) return;
    done = true;
    sfx('go');
    leave(el, 380);
    if (typeof onRestart === 'function') onRestart();
  });
  el.style.setProperty('--c', champ.color || '#ffd36a');
  el.append(confetti, h('div', { class: 'go-panel glass' },
    h('p', { class: 'go-kicker', text: reason === 'takeover' ? 'Total takeover' : 'Final standings, 2066' }),
    h('h2', { class: 'go-winner', text: champName }),
    h('p', { class: 'go-reason', text: reasonText }),
    podium, table, restart));
  sfx('win');
  softFocus(restart, 120);
}

// ---------- export ----------

export const ui = {
  showLoading,
  hideLoading,
  showTitle,
  showSetup,
  hud,
  setHandlers,
  chooseMove,
  prompt,
  pickNation,
  passDevice,
  showEvent,
  showDuelIntro,
  showResult,
  toast,
  showIncome,
  showRegionCard,
  hideRegionCard,
  showGameOver,
  // extras (not in the contract): close the move sheet from outside, draw an emblem as SVG markup
  closeSheet,
  emblem,
};
