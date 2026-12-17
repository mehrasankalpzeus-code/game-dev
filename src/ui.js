// Vault Night: the main interface. Title, seats, pass-the-device curtains, private turns,
// the Back Room, bot beats, race and event screens, the Break, the dawn reveal, and the HUD.
// It changes game state only through VN.Engine functions.
(function (root) {
  const VN = (root.VN = root.VN || {});
  const CANCEL = { cancel: true };
  const SVGNS = 'http://www.w3.org/2000/svg';
  const FAM_VAR = { velvet: 'var(--velvet)', rust: 'var(--rust)', choir: 'var(--choir)', lantern: 'var(--lantern)' };
  const KEYS = ['q', 'p', 'z', 'm'];

  let doc = null;
  let S = null;            // engine state
  let app = null, hud = null, stage = null, layer = null;
  let gen = 0;             // flow generation; bumping it cancels a running flow
  let lastSeats = null;    // seat setup to reuse on Play again
  let revealedFor = null;  // the human who already passed a curtain for their next screen
  let hudRefs = null;
  let eyeCount = 0;
  let overlayOpen = null;

  const K = () => VN.Engine;
  const FAST = () => !!root.__vnFast;

  // ---------- sound (never throws, works with VN.Sfx missing) ----------
  const Sfx = {
    play(n, o) { try { if (VN.Sfx && VN.Sfx.play) VN.Sfx.play(n, o); } catch (e) { /* silent */ } },
    unlock() { try { if (VN.Sfx && VN.Sfx.unlock) VN.Sfx.unlock(); } catch (e) { /* silent */ } },
    muted() { try { return !!(VN.Sfx && VN.Sfx.isMuted && VN.Sfx.isMuted()); } catch (e) { return false; } },
    setMuted(b) { try { if (VN.Sfx && VN.Sfx.setMuted) VN.Sfx.setMuted(b); } catch (e) { /* silent */ } },
    amb(on) { try { if (VN.Sfx && VN.Sfx.ambience) VN.Sfx.ambience(on); } catch (e) { /* silent */ } },
  };
  const sfxProxy = {
    play: (n, o) => Sfx.play(n, o), unlock: () => Sfx.unlock(), setMuted: (b) => Sfx.setMuted(b),
    isMuted: () => Sfx.muted(), ambience: (on) => Sfx.amb(on),
    get names() { return (VN.Sfx && VN.Sfx.names) || []; },
  };

  function reduced() {
    if (FAST()) return true;
    try { return !!(root.matchMedia && root.matchMedia('(prefers-reduced-motion: reduce)').matches); } catch (e) { return false; }
  }
  function wait(ms) { return new Promise((r) => setTimeout(r, FAST() ? 0 : reduced() ? Math.min(ms, 350) : ms)); }
  function alive(g) { if (g !== gen) throw CANCEL; }

  // ---------- tiny DOM kit ----------
  function add(n, kids) {
    if (kids == null || kids === false) return;
    if (Array.isArray(kids)) { kids.forEach((k) => add(n, k)); return; }
    n.appendChild(typeof kids === 'string' || typeof kids === 'number' ? doc.createTextNode(String(kids)) : kids);
  }
  function el(tag, a, kids) {
    const n = doc.createElement(tag);
    if (a) {
      for (const k in a) {
        const v = a[k];
        if (v == null || v === false) continue;
        if (k === 'class') n.className = v;
        else if (k === 'text') n.textContent = v;
        else if (k.slice(0, 2) === 'on' && typeof v === 'function') n.addEventListener(k.slice(2), v);
        else n.setAttribute(k, v === true ? '' : v);
      }
    }
    add(n, kids);
    return n;
  }
  function sv(tag, a, kids) {
    const n = doc.createElementNS(SVGNS, tag);
    if (a) for (const k in a) if (a[k] != null) n.setAttribute(k, a[k]);
    add(n, kids);
    return n;
  }
  function btn(label, fn, cls, attrs) {
    const b = el('button', Object.assign({ type: 'button', class: 'vn-btn' + (cls ? ' ' + cls : '') }, attrs || {}), label);
    b.addEventListener('click', (e) => { if (b.disabled) return; Sfx.play('click'); fn(e); });
    return b;
  }
  const plural = (n, one, many) => `${n} ${n === 1 ? one : (many || one + 's')}`;

  // ---------- people ----------
  const P = (id) => K().player(S, id);
  const famOf = (p) => K().FAMILIES[p.fam];
  const fname = (p) => famOf(p).name;
  const who = (p) => (p.name && p.name !== fname(p) ? p.name : fname(p));
  const humans = () => S.players.filter((p) => p.human);
  const needCurtain = () => humans().length >= 2;
  function token(p, size) {
    const f = typeof p === 'string' ? K().FAMILIES[p] : famOf(p);
    return el('span', { class: 'vn-token' + (size ? ' vn-token--' + size : ''), style: '--fc:' + FAM_VAR[f.id], 'aria-hidden': 'true' }, f.suit);
  }
  function famLabel(p) {
    return el('span', { class: 'vn-famlabel' }, [token(p, 'sm'), el('span', {}, fname(p))]);
  }
  const holdName = (h) => K().HOLDINGS[h].name;
  // Small drawn marks for the three holdings: a drop of blood, a house, a briefcase.
  const HOLD_PATHS = {
    relative: 'M8 2.2C8 2.2 3.6 7.4 3.6 10.2a4.4 4.4 0 0 0 8.8 0C12.4 7.4 8 2.2 8 2.2Z',
    safehouse: 'M2.4 7.6 8 2.8l5.6 4.8v5.8a.6.6 0 0 1-.6.6H9.6V10H6.4v4H3a.6.6 0 0 1-.6-.6Z',
    business: 'M6 4.4V3.6c0-.5.4-.8.8-.8h2.4c.4 0 .8.3.8.8v.8h2.6c.5 0 .9.4.9.9v6.9c0 .5-.4.9-.9.9H3.4a.9.9 0 0 1-.9-.9V5.3c0-.5.4-.9.9-.9Zm1.2 0h1.6v-.6H7.2Z',
  };
  function holdIcon(h) {
    return sv('svg', { class: 'vn-pip-svg', viewBox: '0 0 16 16', 'aria-hidden': 'true', focusable: 'false' }, [
      sv('path', { d: HOLD_PATHS[h] }),
      sv('line', { class: 'vn-pip-slash', x1: '2', y1: '14', x2: '14', y2: '2' }),
    ]);
  }
  function relativeOf(p) { return K().RELATIVES[p.fam].replace(/^your /, 'their '); }

  // ---------- hidden-info helpers ----------
  // The Inside Man's call raises the Alarm during the private turns. Until the race starts we hide that rise
  // and the log line, so its position in the turn order cannot give the caller away.
  const isTipLine = (l) => /phone rings in the security office/.test(l.text);
  function lastLegIdx() { for (let i = S.log.length - 1; i >= 0; i--) if (S.log[i].kind === 'leg') return i; return -1; }
  function hiddenTipAlarm() {
    // The engine now holds the call's Alarm rise until the race, so nothing is hidden here any more.
    return 0;
    // eslint-disable-next-line no-unreachable
    if (!S || S.phase !== 'turn') return 0;
    let d = 0;
    for (let i = lastLegIdx() + 1; i < S.log.length; i++) {
      const l = S.log[i];
      if (!isTipLine(l)) continue;
      const m = l.text.match(/Alarm (\d+) \u2192 (\d+)/);
      if (m) d += (+m[2]) - (+m[1]);
    }
    return d;
  }
  function shownAlarm() { return Math.max(0, S.alarm - hiddenTipAlarm()); }
  const ALARM_RE = /Alarm (\d+) \u2192 (\d+)/;
  function scrub(text, k) { return k ? text.replace(ALARM_RE, (m, a, b) => `Alarm ${Math.max(0, a - k)} \u2192 ${Math.max(0, b - k)}`) : text; }
  // Public log: tip-off lines are held back while the turn phase runs, then shown just before the race
  // lines with their Alarm numbers recomputed, and every Alarm figure in between is shifted to match.
  function publicLog() {
    const out = [];
    let held = [], pend = 0, real = 0;
    const cut = S.phase === 'turn' ? lastLegIdx() : Infinity;
    const flush = () => {
      let base = real - pend;
      held.forEach((h) => { out.push(Object.assign({}, h.l, { text: h.l.text.replace(ALARM_RE, `Alarm ${base} \u2192 ${base + h.d}`) })); base += h.d; });
      held = []; pend = 0;
    };
    S.log.forEach((l, i) => {
      const m = l.text.match(ALARM_RE);
      if (isTipLine(l)) {
        const d = m ? (+m[2]) - (+m[1]) : 0;
        if (m) real = +m[2];
        held.push({ l, d, hide: i > cut }); pend += d;
        return;
      }
      if (held.length && (/ran the Lit route\./.test(l.text) || /wins leg \d/.test(l.text))) flush();
      if (m) real = +m[2];
      out.push(pend ? Object.assign({}, l, { text: scrub(l.text, pend) }) : l);
    });
    if (held.length && !held.some((h) => h.hide)) flush();
    return out;
  }

  // ---------- the Croupier's eye ----------
  function makeEye(cls) {
    const id = 'vn-eye-' + (++eyeCount);
    const almond = 'M8 60 C 52 6 148 6 192 60 C 148 114 52 114 8 60 Z';
    const fibers = [];
    for (let i = 0; i < 44; i++) {
      const a = (i / 44) * Math.PI * 2, r1 = 13 + (i % 3) * 2, r2 = 33 - (i % 2) * 3;
      fibers.push(sv('line', { x1: (100 + Math.cos(a) * r1).toFixed(2), y1: (60 + Math.sin(a) * r1).toFixed(2), x2: (100 + Math.cos(a) * r2).toFixed(2), y2: (60 + Math.sin(a) * r2).toFixed(2) }));
    }
    const lashes = [];
    const bez = (t, p0, p1, p2, p3) => (1 - t) ** 3 * p0 + 3 * (1 - t) ** 2 * t * p1 + 3 * (1 - t) * t * t * p2 + t ** 3 * p3;
    for (let t = 0.2; t <= 0.81; t += 0.1) {
      const x = bez(t, 14, 56, 144, 186), y = bez(t, 58, 86, 86, 58);
      const dx = (x - 100) * 0.09;
      lashes.push(sv('line', { x1: x.toFixed(1), y1: y.toFixed(1), x2: (x + dx).toFixed(1), y2: (y + 9).toFixed(1) }));
    }
    const clipPath = sv('path', { d: almond });
    const outline = sv('path', { d: almond, class: 'vn-eye-lid', 'vector-effect': 'non-scaling-stroke' });
    const pupil = sv('ellipse', { cx: 100, cy: 60, rx: 4, ry: 27, class: 'vn-eye-pupil' });
    const svg = sv('svg', { viewBox: '0 0 200 120', class: 'vn-eye' + (cls ? ' ' + cls : ''), role: 'img', 'aria-label': 'The Croupier\u2019s eye, closed', focusable: 'false' }, [
      sv('defs', {}, [
        sv('radialGradient', { id: id + '-g', cx: '50%', cy: '50%', r: '50%' }, [
          sv('stop', { offset: '0%', class: 'vn-eye-s0' }), sv('stop', { offset: '58%', class: 'vn-eye-s1' }), sv('stop', { offset: '100%', class: 'vn-eye-s2' }),
        ]),
        sv('clipPath', { id: id + '-c' }, [clipPath]),
      ]),
      sv('g', { 'clip-path': `url(#${id}-c)` }, [
        sv('rect', { x: 0, y: 0, width: 200, height: 120, class: 'vn-eye-white' }),
        sv('g', { class: 'vn-eye-iris' }, [
          sv('circle', { cx: 100, cy: 60, r: 36, fill: `url(#${id}-g)`, class: 'vn-eye-irisfill' }),
          sv('g', { class: 'vn-eye-fibers' }, fibers),
          sv('circle', { cx: 100, cy: 60, r: 36, class: 'vn-eye-limbus' }),
          pupil,
          sv('circle', { cx: 87, cy: 45, r: 4, class: 'vn-eye-glint' }),
        ]),
      ]),
      outline,
      sv('g', { class: 'vn-eye-closed' }, [sv('path', { d: 'M14 58 C 56 86 144 86 186 58' }), ...lashes]),
    ]);
    let cur = 0, target = 0, raf = 0;
    function apply(v) {
      const s = Math.max(0.001, v);
      const m = `matrix(1 0 0 ${s.toFixed(3)} 0 ${(60 * (1 - s)).toFixed(3)})`;
      clipPath.setAttribute('transform', m);
      outline.setAttribute('transform', m);
      svg.setAttribute('data-open', v < 0.04 ? '0' : '1');
    }
    function tween() {
      const raf2 = root.requestAnimationFrame;
      if (!raf2 || reduced()) { cur = target; apply(cur); return; }
      if (raf) return;
      const step = () => {
        const d = target - cur;
        if (Math.abs(d) < 0.01) { cur = target; apply(cur); raf = 0; return; }
        cur += d * 0.12;
        apply(cur);
        raf = raf2(step);
      };
      raf = raf2(step);
    }
    apply(0);
    return {
      root: svg,
      set(state, open, label, now) {
        svg.setAttribute('data-state', state);
        pupil.setAttribute('rx', state === 'awake' ? 6 : state === 'down' ? 9 : 3.5);
        if (label) svg.setAttribute('aria-label', 'The Croupier\u2019s eye: ' + label);
        target = open;
        if (now) { cur = open; apply(open); } else tween();
      },
    };
  }
  function eyeInfo() {
    const E = K(), c = S.croupier, a = shownAlarm();
    if (c.down) return { state: 'down', open: 0.4, label: 'Powered down', sub: 'Its chip stacks are gone. It cannot hunt any more.' };
    if (c.awake) return { state: 'awake', open: 1, label: 'Awake', sub: 'After every race it takes bags or a holding from the leader.' };
    if (a <= 2) return { state: 'closed', open: 0, label: 'Closed', sub: `It wakes when the Alarm reaches ${E.ALARM_WAKE}, or at the Break.` };
    if (a < E.ALARM_WAKE) return { state: 'watching', open: a === 3 ? 0.22 : 0.42, label: 'Watching', sub: `${E.ALARM_WAKE - a} more Alarm and it wakes.` };
    return { state: 'watching', open: 0.66, label: 'About to wake', sub: 'It opens fully after the next race.' };
  }

  // ---------- shell ----------
  function buildShell(rootEl) {
    doc = rootEl.ownerDocument || root.document;
    rootEl.textContent = '';
    app = el('div', { class: 'vn-app', 'data-mode': 'menu' });
    const shell = el('div', { class: 'vn-shell' });
    hud = el('aside', { class: 'vn-hud', 'aria-label': 'Table status' });
    stage = el('section', { class: 'vn-stage', 'aria-label': 'Game' });
    layer = el('div', { class: 'vn-layer' });
    add(shell, [hud, stage]);
    add(app, [shell, layer]);
    rootEl.appendChild(app);
    const unlock = () => { Sfx.unlock(); app.removeEventListener('pointerdown', unlock); app.removeEventListener('keydown', unlock); };
    app.addEventListener('pointerdown', unlock);
    app.addEventListener('keydown', unlock);
    app.addEventListener('keydown', (e) => { if (e.key === 'Escape' && overlayOpen) overlayOpen(); });
  }

  function screen(name, nodes, opts) {
    opts = opts || {};
    stage.textContent = '';
    stage.setAttribute('data-screen', name);
    app.setAttribute('data-screen', name);
    const wrap = el('div', { class: 'vn-screen vn-screen--' + name }, nodes);
    stage.appendChild(wrap);
    if (opts.hud !== false) renderHud();
    if (!opts.quiet) Sfx.play('whoosh', { volume: 0.4 });
    const hd = wrap.querySelector('.vn-focus');
    if (hd) { hd.setAttribute('tabindex', '-1'); try { hd.focus({ preventScroll: true }); } catch (e) { /* ignore */ } }
    try { app.scrollTop = 0; } catch (e) { /* ignore */ }
    return wrap;
  }
  function heading(text, cls) { return el('h2', { class: 'vn-h2 vn-focus' + (cls ? ' ' + cls : '') }, text); }

  function showError(e) {
    app.setAttribute('data-mode', 'menu');
    screen('error', [
      el('div', { class: 'vn-panel vn-narrow' }, [
        heading('Something went wrong at the table'),
        el('p', { class: 'vn-lede' }, 'The game hit an error and stopped. You can start a new table.'),
        el('pre', { class: 'vn-errtext' }, String((e && e.message) || e)),
        el('div', { class: 'vn-actions' }, [btn('Back to the title', () => showTitle(), 'vn-btn--primary')]),
      ]),
    ]);
  }

  // ---------- HUD ----------
  function buildHud() {
    const E = K();
    hud.textContent = '';
    const eye = makeEye('vn-eye--hud');
    const r = { eye };
    r.legN = el('span', { class: 'vn-leg-n' });
    r.pagesN = el('span', { class: 'vn-pages-n' });
    r.mute = btn('Mute', () => { Sfx.setMuted(!Sfx.muted()); Sfx.amb(!Sfx.muted()); syncMute(); }, 'vn-btn--tool');
    const bar = el('div', { class: 'vn-hud-bar' }, [
      el('p', { class: 'vn-leg' }, [el('span', { class: 'vn-leg-word' }, 'Leg'), r.legN, el('span', { class: 'vn-leg-of' }, 'of ' + E.LEGS)]),
      el('div', { class: 'vn-tools' }, [btn('How to play', () => openRules(), 'vn-btn--tool'), btn('Log', () => openLog(), 'vn-btn--tool'), r.mute]),
    ]);
    r.eyeState = el('p', { class: 'vn-eye-state' });
    r.eyeSub = el('p', { class: 'vn-eye-sub' });
    r.stacks = el('div', { class: 'vn-stacks' });
    r.alarmCells = [];
    const cells = el('div', { class: 'vn-cells', role: 'presentation' });
    for (let i = 1; i <= E.ALARM_LOCKDOWN; i++) {
      const c = el('span', { class: 'vn-cell' + (i === E.ALARM_WAKE ? ' vn-cell--wake' : '') + (i === E.ALARM_LOCKDOWN ? ' vn-cell--lock' : '') });
      r.alarmCells.push(c); cells.appendChild(c);
    }
    r.alarmVal = el('span', { class: 'vn-meter-val' });
    r.alarm = el('div', { class: 'vn-meter vn-meter--alarm', role: 'meter', 'aria-valuemin': '0', 'aria-valuemax': String(E.ALARM_LOCKDOWN), 'aria-label': 'Alarm' }, [
      el('div', { class: 'vn-meter-head' }, [el('span', { class: 'vn-meter-name' }, 'Alarm'), r.alarmVal]),
      cells,
      el('div', { class: 'vn-ticks' }, [el('span', { class: 'vn-tick vn-tick--wake' }, `Wakes at ${E.ALARM_WAKE}`), el('span', { class: 'vn-tick vn-tick--lock' }, `Lockdown at ${E.ALARM_LOCKDOWN}`)]),
    ]);
    r.trustVal = el('span', { class: 'vn-meter-val' });
    r.trustZone = el('span', { class: 'vn-zone' });
    r.trustMark = el('span', { class: 'vn-trust-mark' });
    r.trustText = el('p', { class: 'vn-meter-note' });
    r.trust = el('div', { class: 'vn-meter vn-meter--trust', role: 'meter', 'aria-valuemin': '0', 'aria-valuemax': '10', 'aria-label': 'Trust' }, [
      el('div', { class: 'vn-meter-head' }, [el('span', { class: 'vn-meter-name' }, 'Trust'), r.trustZone, r.trustVal]),
      el('div', { class: 'vn-trust-track' }, [el('span', { class: 'vn-zoneband vn-zoneband--cold' }), el('span', { class: 'vn-zoneband vn-zoneband--uneasy' }), el('span', { class: 'vn-zoneband vn-zoneband--cozy' }), r.trustMark]),
      r.trustText,
    ]);
    r.pages = el('div', { class: 'vn-pagemarks', 'aria-hidden': 'true' });
    r.fams = el('ul', { class: 'vn-fams', 'aria-label': 'Families' });
    add(hud, [
      bar,
      el('div', { class: 'vn-watch' }, [
        el('div', { class: 'vn-eyewrap' }, eye.root),
        el('div', { class: 'vn-watch-body' }, [el('div', { class: 'vn-eye-text' }, [r.eyeState, r.eyeSub, r.stacks]), r.alarm, r.trust]),
      ]),
      el('div', { class: 'vn-ledger' }, [el('span', { class: 'vn-ledger-name' }, 'Ledger pages on Venn\u2019s table'), r.pages, r.pagesN]),
      r.fams,
    ]);
    hudRefs = r;
    syncMute();
    renderHud(true);
  }
  function syncMute() {
    if (!hudRefs) return;
    const m = Sfx.muted();
    hudRefs.mute.textContent = m ? 'Unmute' : 'Mute';
    hudRefs.mute.setAttribute('aria-pressed', m ? 'true' : 'false');
  }
  function bump(node, val) {
    const prev = node.getAttribute('data-v');
    node.setAttribute('data-v', String(val));
    if (prev != null && prev !== String(val) && !reduced()) {
      node.classList.remove('vn-bump'); void node.offsetWidth; node.classList.add('vn-bump');
    }
  }
  function renderHud(now) {
    if (!hudRefs || !S) return;
    const E = K(), r = hudRefs;
    r.legN.textContent = String(S.leg);
    const info = eyeInfo();
    r.eye.set(info.state, info.open, info.label, now);
    r.eyeState.textContent = info.label;
    r.eyeSub.textContent = info.sub;
    r.stacks.textContent = '';
    if (S.croupier.awake || S.croupier.down) {
      const marks = el('span', { class: 'vn-stackmarks', 'aria-hidden': 'true' });
      for (let i = 0; i < E.STACKS_TO_DOWN; i++) marks.appendChild(el('span', { class: 'vn-stackmark' + (i < S.croupier.stacks ? ' vn-stackmark--gone' : '') }));
      add(r.stacks, [marks, el('span', {}, `Chip stacks knocked ${Math.min(S.croupier.stacks, E.STACKS_TO_DOWN)} of ${E.STACKS_TO_DOWN}`)]);
    }
    const a = shownAlarm();
    if (r.lastAlarm != null && a > r.lastAlarm) Sfx.play('alarm');
    r.lastAlarm = a;
    r.alarmVal.textContent = String(a);
    bump(r.alarmVal, a);
    r.alarm.setAttribute('aria-valuenow', String(a));
    r.alarm.setAttribute('aria-valuetext', `${a} of ${E.ALARM_LOCKDOWN}`);
    r.alarmCells.forEach((c, i) => c.classList.toggle('vn-cell--on', i < a));
    r.alarm.setAttribute('data-level', a >= 8 ? 'high' : a >= E.ALARM_WAKE ? 'mid' : 'low');
    const z = E.trustZone(S);
    r.trustVal.textContent = String(S.trust);
    bump(r.trustVal, S.trust);
    r.trustZone.textContent = { cold: 'Cold', uneasy: 'Uneasy', cozy: 'Cozy' }[z];
    r.trust.setAttribute('data-zone', z);
    r.trust.setAttribute('aria-valuenow', String(S.trust));
    r.trust.setAttribute('aria-valuetext', `${S.trust} of 10, ${z}`);
    r.trustMark.style.left = (S.trust * 10) + '%';
    r.trustText.textContent = {
      cold: 'Cold: every race adds 1 Alarm, and the Croupier takes 3 instead of 2.',
      uneasy: 'Uneasy: no side effects. Cold at 2 or less, cozy at 7 or more.',
      cozy: 'Cozy: every pact feeds the Inside Man a rat chip.',
    }[z];
    r.pages.textContent = '';
    for (let i = 0; i < E.PAGES_TOTAL; i++) r.pages.appendChild(el('span', { class: 'vn-pagemark' + (i < S.pagesLeft ? '' : ' vn-pagemark--gone') }));
    r.pagesN.textContent = `${S.pagesLeft} left`;
    // families
    r.fams.textContent = '';
    const lead = E.leader(S);
    const cur = S.phase === 'turn' ? E.currentPlayer(S) : null;
    const showLead = S.players.some((o) => E.score(o) !== E.score(lead));
    S.players.forEach((p) => {
      const pips = E.HOLDING_IDS.map((h) => el('span', { class: 'vn-pip vn-pip--' + h + (p.holdings[h] ? '' : ' vn-pip--lost'), title: holdName(h) + (p.holdings[h] ? '' : ' (lost)') }, holdIcon(h)));
      const stat = (cls, n, word) => el('span', { class: 'vn-stat' }, [el('span', { class: 'vn-ic vn-ic--' + cls, 'aria-hidden': 'true' }), el('span', { class: 'vn-stat-n' }, String(n)), el('span', { class: 'vn-sr' }, ' ' + word)]);
      const lost = E.lostHoldings(p).map(holdName);
      const li = el('li', {
        class: 'vn-fam', style: '--fc:' + FAM_VAR[p.fam],
        'data-current': cur && cur.id === p.id ? 'true' : null, 'data-leader': showLead && lead.id === p.id ? 'true' : null,
        'aria-label': `${fname(p)}${p.human ? '' : ', bot'}: ${plural(p.chips, 'chip')}, ${plural(p.bags, 'bag')}, ${plural(p.pages, 'page')}, ${plural(p.powerups.length, 'power-up')}${lost.length ? ', lost ' + lost.join(' and ') : ''}. Score ${E.score(p)}.`,
      }, [
        token(p),
        el('div', { class: 'vn-fam-main' }, [
          el('p', { class: 'vn-fam-name' }, [el('span', {}, fname(p)), !p.human ? el('span', { class: 'vn-fam-tag' }, 'bot') : null, showLead && lead.id === p.id ? el('span', { class: 'vn-fam-tag vn-fam-tag--lead' }, 'leads') : null]),
          el('p', { class: 'vn-fam-stats', 'aria-hidden': 'true' }, [stat('chip', p.chips, 'chips'), stat('bag', p.bags, 'bags'), stat('page', p.pages, 'pages'), stat('pow', p.powerups.length, 'power-ups'), el('span', { class: 'vn-pips' }, pips)]),
        ]),
        el('div', { class: 'vn-fam-side', 'aria-hidden': 'true' }, [el('span', { class: 'vn-score' }, String(E.score(p)))]),
      ]);
      r.fams.appendChild(li);
    });
  }

  // ---------- overlays ----------
  function openOverlay(title, body, cls) {
    closeOverlay();
    const prev = doc.activeElement;
    const close = btn('Close', () => closeOverlay(), 'vn-btn--quiet');
    const panel = el('div', { class: 'vn-sheet ' + (cls || ''), role: 'dialog', 'aria-modal': 'true', 'aria-label': title }, [
      el('div', { class: 'vn-sheet-head' }, [el('h2', { class: 'vn-h2 vn-focus', tabindex: '-1' }, title), close]),
      el('div', { class: 'vn-sheet-body' }, body),
    ]);
    const ov = el('div', { class: 'vn-overlay', onclick: (e) => { if (e.target === ov) closeOverlay(); } }, panel);
    layer.appendChild(ov);
    overlayOpen = () => closeOverlay();
    ov._prev = prev;
    try { panel.querySelector('.vn-focus').focus(); } catch (e) { /* ignore */ }
    return panel;
  }
  function closeOverlay() {
    const ov = layer && layer.querySelector('.vn-overlay');
    overlayOpen = null;
    if (!ov) return;
    const prev = ov._prev;
    ov.remove();
    try { if (prev && prev.focus) prev.focus(); } catch (e) { /* ignore */ }
  }

  function openRules() {
    const E = K();
    const sec = (title, lines) => el('section', { class: 'vn-rule' }, [el('h3', { class: 'vn-h3' }, title), el('ul', { class: 'vn-rule-list' }, lines.map((t) => el('li', {}, t)))]);
    openOverlay('How to play', [
      el('p', { class: 'vn-lede' }, 'Up to four crime families race through one night at the Gilded Hollow. Five legs, about fifteen minutes.'),
      sec('Win', [
        `Hold ${E.PAGES_TO_OWN} of the ${E.PAGES_TOTAL} Ledger pages at dawn and you own Marrowport.`,
        'If nobody does, the best score takes the night: 4 per page, 1 per bag, 1 per 3 chips, minus 3 if your Blood never comes home.',
        `If the Alarm reaches ${E.ALARM_LOCKDOWN}, the vault locks and the House wins.`,
      ]),
      sec('A leg', [
        'Each family takes a private turn: visit one table if you like, then pick a route and lock in.',
        'Lit route: 7 + d6 speed and you grab a bag, but every two families on it raise the Alarm by 1.',
        'Dark route: 4 + d6 speed, and quiet.',
        'The race pays out: first takes a Ledger page, second 2 bags, third 1 bag, last a power-up. Every 3 bags you carry slow you by 1.',
        'Then the House rolls a d100 event. Anyone can pay a chip to nudge it 10 up or down.',
      ]),
      sec('Tables', [
        'Blackjack against the Croupier: bet 1 to 3 chips. A bust raises the Alarm.',
        'High Table: one card each against a rival for chips, a bag or a page. Costs 1 Trust either way.',
        'Desperation Wheel: stake a holding or 2 bags on red or black. A win pays 6 chips and returns a lost holding.',
        'Back Room: a pact. You each give something up and both race +2 next race. Trust rises by 1.',
      ]),
      sec('Power-ups', Object.values(E.POWERUPS).map((p) => `${p.name}: ${p.text}`)),
      sec('The Croupier', [
        `It wakes when the Alarm reaches ${E.ALARM_WAKE}, or at the Break after leg ${E.BREAK_AFTER_LEG}. Awake, it takes bags or a holding from the leader after every race.`,
        `Knock ${E.STACKS_TO_DOWN} of its chip stacks to power it down: every 2 blackjack wins knock one, and so does every pact. Families who made pacts while it hunted take 2 bags when it falls.`,
      ]),
      sec('Trust', [
        'Cold (0 to 2): every race adds 1 Alarm and the Croupier takes more.',
        'Cozy (7 to 10): every pact feeds the Inside Man.',
        'At the Break, Trust picks the story: cold brings the Bust, uneasy the Taking, cozy Venn\u2019s Offer.',
      ]),
      sec('The Inside Man', [
        'One family secretly works for the House. They earn rat chips from pacts made while Trust is cozy, from Venn\u2019s Offer, and from one phone call.',
        `With ${E.RAT_FOR_SELLOUT} rat chips on the last leg they can call the Sellout and take a Ledger page at dawn. They can also simply win.`,
      ]),
      sec('Families', E.FAMILY_ORDER.map((f) => `${E.FAMILIES[f].name} ${E.FAMILIES[f].suit}: ${E.FAMILIES[f].perk}. ${E.FAMILIES[f].perkText}`)),
      sec('Passing the device', [
        'With two or more people, hand the device over when the screen asks. Only tap the button with your name on it.',
        'Everything secret stays behind those screens: roles, rat chips, the call and the Sellout.',
      ]),
    ], 'vn-sheet--rules');
  }

  function openLog() {
    if (!S) return;
    const lines = publicLog();
    const list = el('ol', { class: 'vn-log' });
    let leg = null;
    lines.forEach((l) => {
      if (l.leg !== leg) { leg = l.leg; list.appendChild(el('li', { class: 'vn-log-leg' }, `Leg ${leg}`)); }
      list.appendChild(el('li', { class: 'vn-log-line vn-log--' + (l.kind || 'info') }, l.text));
    });
    const quitRow = el('div', { class: 'vn-actions vn-log-foot' });
    const askQuit = () => {
      quitRow.textContent = '';
      add(quitRow, [el('p', { class: 'vn-note' }, 'End this game and go back to the title? This night is lost.'), btn('End the game', () => { closeOverlay(); showTitle(); }, 'vn-btn--danger'), btn('Keep playing', () => closeOverlay())]);
    };
    add(quitRow, btn('Leave this game', askQuit, 'vn-btn--quiet'));
    const panel = openOverlay('The night so far', [list, quitRow], 'vn-sheet--log');
    const body = panel.querySelector('.vn-sheet-body');
    try { body.scrollTop = body.scrollHeight; } catch (e) { /* ignore */ }
  }

  // ---------- title & setup ----------
  function showTitle() {
    gen++; S = null; revealedFor = null;
    closeOverlay(); layer.textContent = '';
    app.setAttribute('data-mode', 'menu');
    hud.textContent = ''; hudRefs = null;
    Sfx.amb(false);
    const eye = makeEye('vn-eye--title');
    eye.set('closed', 0, 'closed', true);
    const start = btn('Start a table', () => showSetup(), 'vn-btn--primary vn-btn--lg');
    start.addEventListener('mouseenter', () => eye.set('watching', 0.22));
    start.addEventListener('mouseleave', () => eye.set('closed', 0));
    start.addEventListener('focus', () => eye.set('watching', 0.22));
    start.addEventListener('blur', () => eye.set('closed', 0));
    screen('title', [
      el('div', { class: 'vn-title' }, [
        el('div', { class: 'vn-title-eye' }, eye.root),
        el('p', { class: 'vn-kicker' }, 'Marrowport, 3 a.m. The Gilded Hollow.'),
        el('div', { class: 'vn-marquee-frame' }, [
          el('h1', { class: 'vn-marquee vn-focus' }, 'Vault Night'),
          el('div', { class: 'vn-marquee-fams', 'aria-hidden': 'true' }, [el('span', { class: 'vn-marquee-rule' }), ...K().FAMILY_ORDER.map((f) => token(f, 'sm')), el('span', { class: 'vn-marquee-rule' })]),
        ]),
        el('p', { class: 'vn-premise' }, 'Four crime families race through one night to steal the Ledger that owns the city. One of you is working for the House.'),
        el('div', { class: 'vn-actions vn-actions--center' }, [start, btn('How to play', () => openRules(), 'vn-btn--lg')]),
        el('p', { class: 'vn-fine' }, 'Pass and play for 1 to 4 people, bots fill the rest. Play-money chips only.'),
      ]),
    ], { quiet: true });
  }

  function showSetup(prefill) {
    const E = K();
    gen++; S = null;
    app.setAttribute('data-mode', 'menu');
    hud.textContent = ''; hudRefs = null;
    const seats = (prefill || lastSeats || E.FAMILY_ORDER.map((f) => ({ fam: f, kind: 'human', name: '' }))).map((s) => Object.assign({}, s));
    const list = el('div', { class: 'vn-seats' });
    const note = el('p', { class: 'vn-note', 'aria-live': 'polite' });
    const startB = btn('Start the night', () => begin(), 'vn-btn--primary vn-btn--lg');
    function begin() {
      const active = seats.filter((s) => s.kind !== 'empty');
      if (active.length < 2) return;
      lastSeats = seats.map((s) => Object.assign({}, s));
      startGame(active);
    }
    function draw() {
      list.textContent = '';
      seats.forEach((s, i) => {
        const f = E.FAMILIES[s.fam];
        const seg = el('div', { class: 'vn-seg', role: 'group', 'aria-label': `${f.name} seat` }, ['human', 'bot', 'empty'].map((k) => {
          const b = btn({ human: 'Human', bot: 'Bot', empty: 'Empty' }[k], () => { s.kind = k; draw(); refocus(list, `seat-${i}-${k}`); }, 'vn-seg-btn', { 'aria-pressed': s.kind === k ? 'true' : 'false', 'data-key': `seat-${i}-${k}` });
          return b;
        }));
        const name = s.kind === 'human' ? el('input', { type: 'text', class: 'vn-input', maxlength: '14', placeholder: 'Name, optional', 'aria-label': `Name for ${f.name}`, value: s.name || '', autocomplete: 'off', spellcheck: 'false' }) : null;
        if (name) name.addEventListener('input', () => { s.name = name.value; });
        list.appendChild(el('div', { class: 'vn-seat', style: '--fc:' + FAM_VAR[s.fam], 'data-kind': s.kind }, [
          token(s.fam, 'md'),
          el('div', { class: 'vn-seat-main' }, [
            el('p', { class: 'vn-seat-name' }, f.name),
            el('p', { class: 'vn-seat-perk' }, `${f.perk}: ${f.perkText}`),
          ]),
          el('div', { class: 'vn-seat-ctl' }, [seg, name]),
        ]));
      });
      const act = seats.filter((s) => s.kind !== 'empty');
      const hu = act.filter((s) => s.kind === 'human').length;
      startB.disabled = act.length < 2;
      note.textContent = act.length < 2 ? 'Seat at least 2 families to play.'
        : hu >= 2 ? `${hu} people at the table. The device is passed between turns so every secret stays secret.`
          : hu === 1 ? 'One person against the bots. No passing needed.'
            : 'Bots only. Sit back and watch the night play out.';
    }
    draw();
    screen('setup', [
      el('div', { class: 'vn-panel vn-narrow' }, [
        heading('Seat the families'),
        el('p', { class: 'vn-lede' }, 'Choose who plays each family. Turns run private, races and events are played in the open.'),
        list, note,
        el('div', { class: 'vn-actions' }, [
          startB,
          btn('Play solo against 3 bots', () => { E.FAMILY_ORDER.forEach((f, i) => { seats[i].kind = i === 0 ? 'human' : 'bot'; }); draw(); begin(); }),
          btn('Back', () => showTitle(), 'vn-btn--quiet'),
        ]),
      ]),
    ]);
  }
  function refocus(container, key) {
    const n = container.querySelector(`[data-key="${key}"]`);
    if (n) try { n.focus(); } catch (e) { /* ignore */ }
  }

  function startGame(seatList) {
    const E = K();
    const seed = (root.__vnSeed >>> 0) || ((Date.now() ^ Math.floor(Math.random() * 0x7fffffff)) >>> 0);
    S = E.create({ seed, seats: seatList.map((s) => ({ fam: s.fam, human: s.kind === 'human', name: (s.name || '').trim() || undefined })) });
    Sfx.play('shuffle');
    Sfx.amb(!Sfx.muted());
    enterPlay();
  }
  function enterPlay() {
    revealedFor = null;
    app.setAttribute('data-mode', 'play');
    buildHud();
    runFlow();
  }

  // ---------- flow ----------
  async function runFlow() {
    const g = ++gen;
    try {
      for (;;) {
        alive(g);
        const ph = S.phase;
        if (ph === 'toast') await doToast(g);
        else if (ph === 'turn') await doTurn(g);
        else if (ph === 'race') await doRace(g);
        else if (ph === 'event') await doEvent(g);
        else if (ph === 'break') await doBreak(g);
        else if (ph === 'dawn') { await doDawn(g); return; }
        else throw new Error('Unknown phase ' + ph);
      }
    } catch (e) {
      if (e === CANCEL) return;
      VN.UI.lastError = e;
      try { console.error(e); } catch (x) { /* ignore */ }
      showError(e);
    }
  }

  // ----- curtains -----
  function curtain(p, lead, opts) {
    opts = opts || {};
    stage.textContent = '';
    stage.setAttribute('data-screen', 'curtain');
    app.setAttribute('data-screen', 'curtain');
    Sfx.play('whoosh', { volume: 0.5 });
    return new Promise((resolve) => {
      const go = btn(opts.button || `I\u2019m ${who(p)}`, () => { c.remove(); resolve(); }, 'vn-btn--primary vn-btn--lg');
      const c = el('div', { class: 'vn-curtain', role: 'dialog', 'aria-modal': 'true', 'aria-label': opts.title || `Hand the device to ${who(p)}`, style: p ? '--fc:' + FAM_VAR[p.fam] : null }, [
        el('div', { class: 'vn-curtain-inner' }, [
          lead ? el('p', { class: 'vn-curtain-lead' }, lead) : null,
          p ? token(p, 'xl') : null,
          el('p', { class: 'vn-curtain-pre' }, opts.pre || 'Hand the device to'),
          el('p', { class: 'vn-curtain-name vn-focus', tabindex: '-1' }, opts.name || who(p)),
          p && who(p) !== fname(p) ? el('p', { class: 'vn-curtain-fam' }, fname(p)) : null,
          el('p', { class: 'vn-curtain-hint' }, opts.hint || 'Everyone else, look away. Tap only when the device is in your hands.'),
          go,
        ]),
      ]);
      layer.appendChild(c);
      try { c.querySelector('.vn-focus').focus(); } catch (e) { /* ignore */ }
    });
  }
  async function afterLock(p, g) {
    if (!needCurtain()) return;
    const E = K();
    const next = S.phase === 'turn' ? E.currentPlayer(S) : null;
    if (next && next.human) {
      await curtain(next, `${fname(p)} is locked in.`);
      alive(g);
      revealedFor = next.id;
    } else if (!next) {
      await curtain(null, `${fname(p)} is locked in. Every family has chosen.`, { pre: 'Put the device where everyone can see it', name: 'The race', hint: 'The race and the event roll are played in the open.', button: 'Start the race', title: 'Everyone is locked in' });
      alive(g);
    }
  }

  // ----- the toast -----
  async function doToast(g) {
    const E = K();
    const host = el('div', { class: 'vn-host vn-host--toast' });
    const real = VN.Toast && typeof VN.Toast.play === 'function';
    screen('toast', [
      real ? el('p', { class: 'vn-scene vn-focus' }, 'The doors of the Gilded Hollow close behind you. Silas Venn raises a glass to the families.') : null,
      host,
    ]);
    let r = null;
    if (real) {
      try {
        r = await VN.Toast.play(host, {
          players: S.players.map((p, i) => ({ id: p.id, name: who(p), suit: famOf(p).suit, color: famOf(p).color, human: p.human, key: KEYS[i] })),
          rng: () => E.rng(S), sfx: sfxProxy, reducedMotion: reduced(),
        });
      } catch (e) { try { console.error(e); } catch (x) { /* ignore */ } r = null; }
    }
    alive(g);
    if (!r) { r = await fbToast(host); alive(g); }
    const n0 = S.log.length;
    E.resolveToast(S, { winner: r.winner || null, early: r.early || [] });
    const lines = S.log.slice(n0).filter((l) => l.kind !== 'leg').map((l) => l.text);
    renderHud();
    await ask((resolve) => screen('toast-result', [
      el('div', { class: 'vn-panel vn-narrow' }, [
        heading(r.winner ? `${fname(P(r.winner))} drinks first` : 'Nobody wins the toast'),
        el('ul', { class: 'vn-notices' }, (lines.length ? lines : ['Venn keeps the prize.']).map((t) => el('li', { class: 'vn-notice' }, t))),
        el('p', { class: 'vn-lede' }, `Five legs until dawn. Leg 1 starts with ${fname(P(S.order[0]))}.`),
        el('div', { class: 'vn-actions' }, [btn('Continue', resolve, 'vn-btn--primary')]),
      ]),
    ], { quiet: true }));
    alive(g);
  }
  function fbToast(host) {
    const E = K();
    return new Promise((resolve) => {
      host.textContent = '';
      add(host, [
        heading('The toast'),
        el('p', { class: 'vn-lede' }, 'Venn raises a glass. Tonight the first drink goes to whoever cuts the highest card.'),
        el('div', { class: 'vn-actions' }, [btn('Cut the deck', () => {
          const w = E.pick(S, S.players);
          Sfx.play('card');
          host.querySelector('.vn-actions').remove();
          add(host, el('p', { class: 'vn-notice' }, `${fname(w)} cuts the highest card.`));
          wait(900).then(() => resolve({ winner: w.id, early: [] }));
        }, 'vn-btn--primary')]),
      ]);
    });
  }
  function ask(fn) { return new Promise(fn); }

  // ----- turns -----
  async function doTurn(g) {
    const E = K();
    const p = E.currentPlayer(S);
    if (!p.human) { await botTurn(p, g); return; }
    if (needCurtain() && revealedFor !== p.id) {
      const lead = S.turn === 0 ? `Leg ${S.leg}. ${fname(p)} goes first.` : null;
      await curtain(p, lead);
      alive(g);
    }
    revealedFor = null;
    const draft = { route: null, power: null, target: null, sellout: false };
    let note = null;
    for (;;) {
      const act = await turnPanel(p, draft, note);
      alive(g);
      if (act.kind === 'lock') {
        E.lockChoice(S, p.id, { route: draft.route, power: draft.power, target: draft.target, sellout: draft.sellout });
        Sfx.play('chips');
        break;
      }
      note = await runTable(p, act.which, g);
      alive(g);
    }
    await afterLock(p, g);
  }

  function roleCard(p) {
    const E = K(), f = famOf(p);
    const ink = f.suit === '\u2660' || f.suit === '\u2663' ? ' vn-card-corner--ink' : '';
    const corner = (cls) => el('span', { class: 'vn-card-corner ' + cls + ink, 'aria-hidden': 'true' }, [el('span', {}, f.suit)]);
    if (p.role === 'inside') {
      const rat = el('span', { class: 'vn-ratmarks', 'aria-hidden': 'true' });
      for (let i = 0; i < E.RAT_FOR_SELLOUT; i++) rat.appendChild(el('span', { class: 'vn-ratmark' + (i < p.rat ? ' vn-ratmark--on' : '') }));
      return el('article', { class: 'vn-card vn-card--inside', 'aria-label': 'Your role: Inside Man' }, [
        corner('vn-card-corner--tl'), corner('vn-card-corner--br'),
        el('p', { class: 'vn-card-kind' }, 'Your role'),
        el('h3', { class: 'vn-card-title' }, 'Inside Man'),
        el('p', { class: 'vn-card-text' }, 'You work for the House. Nobody else knows.'),
        el('p', { class: 'vn-card-reason' }, [el('span', { class: 'vn-card-label' }, 'Your reason'), p.reason]),
        el('p', { class: 'vn-card-rat' }, [rat, el('span', {}, `Rat chips ${Math.min(p.rat, 99)} of ${E.RAT_FOR_SELLOUT}`)]),
        el('p', { class: 'vn-card-small' }, `You earn them from pacts made while Trust is cozy, from Venn\u2019s Offer, and from one call. With ${E.RAT_FOR_SELLOUT} on leg ${E.LEGS} you can call the Sellout. You can also just win.`),
      ]);
    }
    return el('article', { class: 'vn-card vn-card--crew', 'aria-label': 'Your role: Crew' }, [
      corner('vn-card-corner--tl'), corner('vn-card-corner--br'),
      el('p', { class: 'vn-card-kind' }, 'Your role'),
      el('h3', { class: 'vn-card-title' }, 'Crew'),
      el('p', { class: 'vn-card-text' }, 'You are here for the Ledger. One family at this table works for the House. Keep Trust warm enough to work together, and not so cozy that the Inside Man feeds on it.'),
    ]);
  }
  function myStats(p) {
    const E = K(), f = famOf(p);
    const slow = E.slowFromBags(p);
    const pw = p.powerups.length ? p.powerups.map((id) => el('li', { class: 'vn-mypow' }, [el('span', { class: 'vn-mypow-name' }, E.POWERUPS[id].name), el('span', {}, E.POWERUPS[id].text)])) : [el('li', { class: 'vn-mypow vn-mypow--none' }, 'No power-ups')];
    const lost = E.lostHoldings(p);
    return el('section', { class: 'vn-mine', 'aria-label': 'Your family' }, [
      el('div', { class: 'vn-mine-nums' }, [
        el('p', { class: 'vn-num' }, [el('span', { class: 'vn-num-n' }, String(p.chips)), el('span', { class: 'vn-num-w' }, p.chips === 1 ? 'chip' : 'chips')]),
        el('p', { class: 'vn-num' }, [el('span', { class: 'vn-num-n' }, String(p.bags)), el('span', { class: 'vn-num-w' }, p.bags === 1 ? 'bag' : 'bags')]),
        el('p', { class: 'vn-num' }, [el('span', { class: 'vn-num-n' }, String(p.pages)), el('span', { class: 'vn-num-w' }, p.pages === 1 ? 'page' : 'pages')]),
        el('p', { class: 'vn-num' }, [el('span', { class: 'vn-num-n' }, String(E.score(p))), el('span', { class: 'vn-num-w' }, 'score')]),
      ]),
      el('ul', { class: 'vn-mypows' }, pw),
      el('p', { class: 'vn-mine-line' }, [el('strong', {}, f.perk + '. '), f.perkText]),
      slow ? el('p', { class: 'vn-mine-line vn-warn' }, `Your bags slow you by ${slow} this race.`) : null,
      lost.length ? el('p', { class: 'vn-mine-line vn-warn' }, 'Lost: ' + lost.map((h) => `${holdName(h)} (${E.HOLDINGS[h].lostText.charAt(0).toLowerCase() + E.HOLDINGS[h].lostText.slice(1).replace(/\.$/, '')})`).join('; ') + '.') : null,
      p.pactBonus ? el('p', { class: 'vn-mine-line' }, `Your pact gives you +${p.pactBonus} speed this race.`) : null,
      p.keycard ? el('p', { class: 'vn-mine-line' }, `The stolen keycard gives you +${p.keycard} speed this race.`) : null,
    ]);
  }

  function mark(kind) {
    if (kind === 'call') {
      return el('span', { class: 'vn-mark', 'aria-hidden': 'true' }, sv('svg', { viewBox: '0 0 24 24', class: 'vn-mark-svg' }, [
        sv('circle', { cx: 6, cy: 18, r: 2 }), sv('path', { d: 'M6 11a7 7 0 0 1 7 7' }), sv('path', { d: 'M6 5a13 13 0 0 1 13 13' }),
      ]));
    }
    return el('span', { class: 'vn-mark', 'aria-hidden': 'true' }, { blackjack: '21', high: 'A', wheel: '0', pact: '&' }[kind]);
  }
  function option(kind, title, desc, why, onPick) {
    const b = el('button', { type: 'button', class: 'vn-option', 'data-key': 'opt-' + kind, disabled: why ? true : null }, [
      mark(kind),
      el('span', { class: 'vn-option-text' }, [
        el('span', { class: 'vn-option-title' }, title),
        el('span', { class: 'vn-option-desc' }, desc),
        why ? el('span', { class: 'vn-option-why' }, why) : null,
      ]),
    ]);
    b.addEventListener('click', () => { if (b.disabled) return; Sfx.play('click'); onPick(); });
    return b;
  }

  function rivalsForHigh(p) { const E = K(); return S.players.filter((o) => o.id !== p.id && E.highTableStakeOptions(S, p.id, o.id).length); }
  function partnersFor(p) { const E = K(); return S.players.filter((o) => o.id !== p.id && E.pactGiveOptions(S, o.id).length); }

  function turnPanel(p, draft, note) {
    const E = K();
    return new Promise((resolve) => {
      const used = p.tableUsed;
      const awake = E.croupierActive(S);
      const tables = el('div', { class: 'vn-options' });
      if (used) {
        add(tables, el('p', { class: 'vn-used' }, 'You have used your table for this turn.'));
      } else {
        const pick = (which) => () => resolve({ kind: 'table', which });
        add(tables, [
          option('blackjack', 'Blackjack against the Croupier',
            `Bet 1 to 3 chips. A win pays even money, 21 on two cards pays 3 to 2. A bust raises the Alarm by 1.${awake ? ' Every 2 wins knock one of its chip stacks.' : ''}`,
            p.chips < 1 ? 'You need at least 1 chip to bet.' : null, pick('blackjack')),
          option('high', 'High Table',
            'One card each against a rival, for chips, a bag or a Ledger page. Costs 1 Trust either way. A tie sends both stakes to the House.',
            rivalsForHigh(p).length ? null : 'Nobody can match a stake with you right now.', pick('high')),
          option('wheel', 'Desperation Wheel',
            'Stake a holding or 2 bags on red or black. Win 6 chips and your first lost holding back (or 2 bags). Lose and the stake is gone.',
            E.wheelStakeOptions(S, p.id).length ? null : 'You have nothing left to stake.', pick('wheel')),
          option('pact', 'Back Room',
            `Offer a pact. You each give something up and both race +2 next race. Trust rises by 1.${awake ? ' While the Croupier hunts, a pact also knocks one of its chip stacks.' : ''}`,
            !E.pactGiveOptions(S, p.id).length ? 'You have nothing to give.' : !partnersFor(p).length ? 'Nobody else has anything to give.' : null, pick('pact')),
          p.role === 'inside' ? option('call', 'Make a call',
            'Tip off the House. You get a rat chip and the Alarm rises by 1 when the race starts. Nobody sees who called. Once a night.',
            E.canTipOff(S, p.id) ? null : 'You have made your one call tonight.', pick('call')) : null,
        ]);
      }
      const routeBox = el('div', { class: 'vn-routebox' });
      const lockRow = el('div', { class: 'vn-lockrow' });
      function drawRoute(focusKey) {
        routeBox.textContent = ''; lockRow.textContent = '';
        add(routeBox, routeSection(p, draft, (k) => drawRoute(k)));
        const ok = draft.route && (draft.power !== 'ram' || draft.target);
        const lock = btn('Lock in', () => resolve({ kind: 'lock' }), 'vn-btn--primary vn-btn--lg', { disabled: ok ? null : true, 'data-key': 'lock' });
        add(lockRow, [el('p', { class: 'vn-summary', 'aria-live': 'polite' }, summaryText(p, draft)), lock]);
        if (focusKey) refocus(routeBox, focusKey);
      }
      drawRoute();
      const solo = !needCurtain();
      screen('turn', [
        el('header', { class: 'vn-turnhead', style: '--fc:' + FAM_VAR[p.fam] }, [
          token(p, 'lg'),
          el('div', {}, [
            el('h2', { class: 'vn-h2 vn-focus' }, who(p) === fname(p) ? `${fname(p)}, your turn` : `${who(p)}, your turn`),
            el('p', { class: 'vn-sub' }, solo ? `Leg ${S.leg} of ${E.LEGS}. Visit one table if you like, then pick a route and lock in.` : `Leg ${S.leg} of ${E.LEGS}. ${who(p) === fname(p) ? '' : fname(p) + '. '}Keep the screen to yourself.`),
          ]),
        ]),
        el('div', { class: 'vn-turngrid' }, [
          el('div', { class: 'vn-turn-side' }, [roleCard(p), myStats(p)]),
          el('div', { class: 'vn-turn-main' }, [
            note ? el('p', { class: 'vn-result', role: 'status' }, note) : null,
            el('section', { class: 'vn-step', 'aria-labelledby': 'vn-step-1' }, [
              el('h3', { class: 'vn-step-h', id: 'vn-step-1' }, [el('span', { class: 'vn-step-n' }, '1'), el('span', {}, 'Visit a table'), el('span', { class: 'vn-step-opt' }, 'optional, once')]),
              tables,
            ]),
            el('section', { class: 'vn-step', 'aria-labelledby': 'vn-step-2' }, [
              el('h3', { class: 'vn-step-h', id: 'vn-step-2' }, [el('span', { class: 'vn-step-n' }, '2'), el('span', {}, 'Choose your route')]),
              routeBox,
            ]),
            lockRow,
          ]),
        ]),
      ]);
    });
  }

  function speedRange(p, draft) {
    const E = K();
    const base = draft.route === 'lit' || draft.power === 'smoke' ? 7 : 4;
    const m = p.pactBonus + p.keycard - E.slowFromBags(p) - (p.holdings.safehouse ? 0 : 1) + (draft.power === 'boost' ? 4 : 0);
    return [Math.max(1, base + 1 + m), Math.max(1, base + 6 + m)];
  }
  function summaryText(p, draft) {
    const E = K();
    if (!draft.route) return 'Pick a route to lock in.';
    if (draft.power === 'ram' && !draft.target) return 'Pick who to ram.';
    const [lo, hi] = speedRange(p, draft);
    const lit = draft.route === 'lit';
    const quiet = draft.power === 'smoke' || S.powerCut;
    const parts = [`${lit ? 'Lit' : 'Dark'} route${draft.power ? ' with ' + E.POWERUPS[draft.power].name : ''}.`, `Speed ${lo} to ${hi}.`];
    if (lit) parts.push(quiet ? 'Grabs 1 bag, quietly.' : 'Grabs 1 bag and raises the Alarm.');
    if (draft.power === 'ram') parts.push(`Rams ${fname(P(draft.target))}.`);
    if (draft.sellout) parts.push('Calls the Sellout.');
    return parts.join(' ');
  }
  function routeSection(p, draft, redraw) {
    const E = K();
    const mods = [];
    if (p.pactBonus) mods.push(`pact +${p.pactBonus}`);
    if (p.keycard) mods.push(`keycard +${p.keycard}`);
    if (E.slowFromBags(p)) mods.push(`bags \u2212${E.slowFromBags(p)}`);
    if (!p.holdings.safehouse) mods.push('no safehouse \u22121');
    const modText = mods.length ? ` Yours: ${mods.join(', ')}.` : '';
    const route = (id, title, desc) => {
      const pressed = draft.route === id;
      const locked = draft.power === 'smoke' && id === 'dark';
      return btn([el('span', { class: 'vn-route-title' }, title), el('span', { class: 'vn-route-desc' }, desc)], () => {
        draft.route = id; Sfx.play('chip');
        if (id === 'dark' && draft.power === 'smoke') draft.power = null;
        redraw('route-' + id);
      }, 'vn-route vn-route--' + id, { 'aria-pressed': pressed ? 'true' : 'false', 'data-key': 'route-' + id, disabled: locked ? true : null });
    };
    const litDesc = S.powerCut ? '7 + d6 speed. Grab 1 bag. The power is out, so no Alarm this race.' : '7 + d6 speed. Grab 1 bag. Raises the Alarm: 1 for every two families on it.';
    const out = [
      el('div', { class: 'vn-routes' }, [
        route('lit', 'Lit route', litDesc),
        route('dark', 'Dark route', '4 + d6 speed. Quiet. No bag on the way.'),
      ]),
      modText ? el('p', { class: 'vn-mods' }, 'Speed changes this race.' + modText) : null,
    ];
    // power-ups
    if (p.powerups.length) {
      const seen = {};
      const pows = [btn('No power-up', () => { draft.power = null; draft.target = null; redraw('pow-none'); }, 'vn-pow', { 'aria-pressed': draft.power ? 'false' : 'true', 'data-key': 'pow-none' })];
      p.powerups.forEach((id) => {
        if (seen[id]) return; seen[id] = true;
        const pw = E.POWERUPS[id];
        const desc = id === 'ram' ? 'A rival loses 3 speed (1 for Rust Saints). Finish ahead and steal a bag. Costs 1 Trust.' : id === 'smoke' ? 'Run the Lit route without raising the Alarm.' : pw.text;
        pows.push(btn([el('span', { class: 'vn-pow-name' }, `Use ${pw.name}`), el('span', { class: 'vn-pow-desc' }, desc)], () => {
          draft.power = id; Sfx.play('chip');
          if (id !== 'ram') draft.target = null;
          if (id === 'smoke') draft.route = 'lit';
          redraw('pow-' + id);
        }, 'vn-pow', { 'aria-pressed': draft.power === id ? 'true' : 'false', 'data-key': 'pow-' + id }));
      });
      out.push(el('div', { class: 'vn-subchoice' }, [el('p', { class: 'vn-subchoice-h' }, 'Power-up'), el('div', { class: 'vn-pows' }, pows)]));
    }
    if (draft.power === 'ram') {
      const targets = S.players.filter((o) => o.id !== p.id).map((o) => {
        const hit = o.fam === 'rust' ? 1 : 3;
        const partner = p.pactWith === o.id;
        return btn([token(o, 'sm'), el('span', { class: 'vn-tgt-text' }, [el('span', {}, `Ram ${fname(o)}`), el('span', { class: 'vn-tgt-desc' }, `They lose ${hit} speed.${partner ? ' They are your pact partner: this is a betrayal and costs 2 Trust.' : ''}`)])], () => {
          draft.target = o.id; Sfx.play('chip'); redraw('tgt-' + o.id);
        }, 'vn-tgt', { 'aria-pressed': draft.target === o.id ? 'true' : 'false', 'data-key': 'tgt-' + o.id });
      });
      out.push(el('div', { class: 'vn-subchoice' }, [el('p', { class: 'vn-subchoice-h' }, 'Who do you ram?'), el('div', { class: 'vn-tgts' }, targets)]));
    }
    if (E.canSellout(S, p.id)) {
      out.push(el('div', { class: 'vn-subchoice vn-sellout' }, [
        el('p', { class: 'vn-subchoice-h' }, 'The Sellout'),
        btn([el('span', { class: 'vn-pow-name' }, draft.sellout ? 'Sellout called' : 'Call the Sellout'), el('span', { class: 'vn-pow-desc' }, 'At dawn you take a Ledger page from whoever holds the most, or a bag from every family if nobody has a page. Nobody learns it until dawn.')], () => {
          draft.sellout = !draft.sellout; Sfx.play(draft.sellout ? 'betray' : 'click'); redraw('sellout');
        }, 'vn-pow vn-pow--sellout', { 'aria-pressed': draft.sellout ? 'true' : 'false', 'data-key': 'sellout' }),
      ]));
    }
    return out;
  }

  // ----- tables -----
  async function runTable(p, which, g) {
    const E = K();
    if (which === 'call') {
      const r = E.applyTipOff(S, p.id);
      Sfx.play('heartbeat');
      return r ? `You made the call. Rat chips: ${r.rat} of ${E.RAT_FOR_SELLOUT}. The Alarm rises by 1, and nobody sees it until the race starts.` : null;
    }
    if (which === 'pact') return pactFlow(p, g);
    const fn = { blackjack: 'blackjack', high: 'highTable', wheel: 'wheel' }[which];
    const title = { blackjack: 'Blackjack against the Croupier', high: 'The High Table', wheel: 'The Desperation Wheel' }[which];
    const host = el('div', { class: 'vn-host vn-host--table' });
    screen('table', [
      // The table draws its own title on the felt, so the screen only needs to say whose seat this is.
      el('header', { class: 'vn-seatline', style: '--fc:' + FAM_VAR[p.fam] }, [token(p, 'sm'), el('h2', { class: 'vn-seatline-h vn-focus' }, [el('span', { class: 'vn-sr' }, title + '. '), `${fname(p)} at the table`])]),
      host,
    ]);
    let res = null;
    const T = VN.Tables;
    if (T && typeof T[fn] === 'function') {
      try {
        res = await T[fn](host, { state: S, pid: p.id, E, sfx: sfxProxy, reducedMotion: reduced(), isBot: false });
      } catch (e) {
        try { console.error(e); } catch (x) { /* ignore */ }
        alive(g);
        if (!p.tableUsed) res = await fbTable(which, host, p);
        else res = { summary: 'The table closed early, but your result stands.' };
      }
    } else res = await fbTable(which, host, p);
    alive(g);
    renderHud();
    if (!res) return null;
    return res.summary || 'Your table result is in the log.';
  }

  // Minimal built-in tables, used only if VN.Tables is missing or fails.
  function fbTable(which, host, p) {
    const E = K();
    return new Promise((resolve) => {
      const leave = () => btn('Leave the table', () => resolve(null), 'vn-btn--quiet');
      const done = (res, lines) => {
        host.textContent = '';
        add(host, [el('ul', { class: 'vn-notices' }, lines.map((t) => el('li', { class: 'vn-notice' }, t))), el('div', { class: 'vn-actions' }, [btn('Back to your turn', () => resolve(res), 'vn-btn--primary')])]);
      };
      host.textContent = '';
      if (which === 'blackjack') {
        const max = Math.min(3, p.chips);
        const bets = [];
        for (let n = 1; n <= max; n++) bets.push(btn(`Bet ${plural(n, 'chip')}`, () => {
          const hand = autoBlackjack();
          const r = E.applyBlackjack(S, p.id, n, hand.outcome);
          Sfx.play({ win: 'win', blackjack: 'win', lose: 'lose', bust: 'bust', push: 'push' }[hand.outcome]);
          const word = { win: 'You win', blackjack: 'Blackjack', lose: 'You lose', bust: 'You bust', push: 'Push' }[hand.outcome];
          const summary = `${word}: ${r.chipsDelta >= 0 ? '+' : '\u2212'}${Math.abs(r.chipsDelta)} chips.${hand.outcome === 'bust' ? ' The Alarm rises by 1.' : ''}`;
          done(Object.assign({}, r, { summary }), [`Your cards: ${hand.me.join(' ')} (${hand.mt}). The Croupier: ${hand.dl.join(' ')} (${hand.dt}).`, summary]);
        }, 'vn-btn--primary'));
        add(host, [el('p', { class: 'vn-lede' }, 'The cards play by the house book: hit below 17 against a strong card, stand on 17. A bust raises the Alarm by 1.'), el('div', { class: 'vn-actions' }, [...bets, leave()])]);
      } else if (which === 'high') {
        const pickRival = () => {
          host.textContent = '';
          add(host, [el('p', { class: 'vn-lede' }, 'Pick a rival. You each draw one card, high card takes the stake. It costs 1 Trust either way.'),
            el('div', { class: 'vn-actions' }, [...rivalsForHigh(p).map((o) => btn(`Challenge ${fname(o)}`, () => pickStake(o))), leave()])]);
        };
        const pickStake = (o) => {
          host.textContent = '';
          const opts = E.highTableStakeOptions(S, p.id, o.id);
          const lab = (s) => s.kind === 'chips' ? `Stake ${plural(s.n, 'chip')}` : s.kind === 'bag' ? 'Stake a bag' : 'Stake a Ledger page';
          add(host, [el('p', { class: 'vn-lede' }, `What do you and ${fname(o)} put on the table?`), el('div', { class: 'vn-actions' }, [...opts.map((s) => btn(lab(s), () => {
            const a = 2 + Math.floor(E.rng(S) * 13), b = 2 + Math.floor(E.rng(S) * 13);
            const r = E.applyHighTable(S, p.id, o.id, s, a, b);
            Sfx.play(r.winner === p.id ? 'win' : 'lose');
            const nm = (v) => ({ 11: 'J', 12: 'Q', 13: 'K', 14: 'A' }[v] || String(v));
            const summary = r.winner === p.id ? `You take ${r.label} from ${fname(o)}.` : r.winner ? `${fname(o)} takes ${r.label} from you.` : `A tie. The House keeps ${r.label} from each of you.`;
            done(Object.assign({}, r, { summary }), [`You draw ${nm(a)}. ${fname(o)} draws ${nm(b)}.`, summary, 'Trust drops by 1.']);
          })), leave()])]);
        };
        pickRival();
      } else {
        const opts = E.wheelStakeOptions(S, p.id);
        const lab = (s) => s.kind === 'bags' ? 'Stake 2 bags' : `Stake your ${holdName(s.id)}`;
        const pickColor = (s) => {
          host.textContent = '';
          add(host, [el('p', { class: 'vn-lede' }, '13 pockets: 0 is green, odd is red, even is black.'), el('div', { class: 'vn-actions' }, ['red', 'black'].map((c) => btn(`Bet ${c}`, () => {
            const pocket = Math.floor(E.rng(S) * 13);
            const r = E.applyWheel(S, p.id, s, c, pocket);
            Sfx.play(r.won ? 'win' : 'lose');
            const summary = r.won ? `The ball lands ${r.color} ${pocket}. You win 6 chips${r.restored ? ' and your ' + holdName(r.restored) + ' back' : ' and 2 bags'}.` : `The ball lands ${r.color} ${pocket}. You lose ${r.lost === 'bags' ? '2 bags' : 'your ' + holdName(r.lost)}.`;
            done(Object.assign({}, r, { summary }), [summary]);
          }, 'vn-btn--primary')).concat([leave()]))]);
        };
        add(host, [el('p', { class: 'vn-lede' }, 'Win: 6 chips and your first lost holding back, or 2 bags. Lose: the stake is gone.'), el('div', { class: 'vn-actions' }, [...opts.map((s) => btn(lab(s), () => pickColor(s))), leave()])]);
      }
    });
  }
  function autoBlackjack() {
    const E = K();
    const draw = () => 1 + Math.floor(E.rng(S) * 13);
    const val = (r) => (r > 10 ? 10 : r);
    const total = (h) => { let t = h.reduce((a, r) => a + val(r), 0); if (h.includes(1) && t + 10 <= 21) t += 10; return t; };
    const name = (r) => ({ 1: 'A', 11: 'J', 12: 'Q', 13: 'K' }[r] || String(r));
    const me = [draw(), draw()], dl = [draw(), draw()];
    let outcome;
    if (total(me) === 21) outcome = 'blackjack';
    else {
      while (E.Bot.hitBlackjack(total(me), dl[0] === 1 ? 11 : val(dl[0]))) { me.push(draw()); if (total(me) > 21) break; }
      if (total(me) > 21) outcome = 'bust';
      else {
        while (total(dl) < 17) dl.push(draw());
        outcome = total(dl) > 21 || total(me) > total(dl) ? 'win' : total(me) === total(dl) ? 'push' : 'lose';
      }
    }
    return { outcome, me: me.map(name), dl: dl.map(name), mt: total(me), dt: total(dl) };
  }

  // ----- the Back Room -----
  const GIVE_SHORT = { chips: '2 chips', bag: 'a bag', powerup: 'a power-up', free: 'nothing' };
  function giveLabel(p, g) { return g === 'powerup' && p.powerups.length ? `your ${K().POWERUPS[p.powerups[p.powerups.length - 1]].name}` : GIVE_SHORT[g]; }
  function pactSetup(a) {
    const E = K();
    return new Promise((resolve) => {
      const st = { partner: null, give: E.pactGiveOptions(S, a.id)[0] || null };
      const box = el('div', { class: 'vn-pactbox' });
      const draw = (fk) => {
        box.textContent = '';
        const partners = S.players.filter((o) => o.id !== a.id).map((o) => {
          const can = E.pactGiveOptions(S, o.id).length > 0;
          return btn([token(o, 'sm'), el('span', { class: 'vn-tgt-text' }, [el('span', {}, fname(o)), el('span', { class: 'vn-tgt-desc' }, can ? (o.human ? 'Decides in private.' : 'A bot. Decides at once.') : 'Has nothing to give.')])], () => { st.partner = o.id; Sfx.play('chip'); draw('partner-' + o.id); }, 'vn-tgt', { 'aria-pressed': st.partner === o.id ? 'true' : 'false', disabled: can ? null : true, 'data-key': 'partner-' + o.id });
        });
        const gives = E.pactGiveOptions(S, a.id).map((g) => btn(g === 'free' ? 'Give nothing (Silver tongue)' : `Give up ${giveLabel(a, g)}`, () => { st.give = g; Sfx.play('chip'); draw('give-' + g); }, 'vn-pow', { 'aria-pressed': st.give === g ? 'true' : 'false', 'data-key': 'give-' + g }));
        const awake = E.croupierActive(S);
        add(box, [
          el('div', { class: 'vn-subchoice' }, [el('p', { class: 'vn-subchoice-h' }, 'Who do you invite?'), el('div', { class: 'vn-tgts' }, partners)]),
          el('div', { class: 'vn-subchoice' }, [el('p', { class: 'vn-subchoice-h' }, 'What do you give up?'), el('div', { class: 'vn-pows vn-pows--row' }, gives)]),
          el('p', { class: 'vn-note' }, `If they shake, you both race +2 speed next race and Trust rises by 1.${awake ? ' It also knocks one of the Croupier\u2019s chip stacks.' : ''} If they refuse, your table visit is still spent.`),
          el('div', { class: 'vn-actions' }, [
            btn(st.partner ? `Offer the pact to ${fname(P(st.partner))}` : 'Offer the pact', () => resolve({ partner: st.partner, give: st.give }), 'vn-btn--primary', { disabled: st.partner && st.give ? null : true }),
            btn('Leave the table', () => resolve(null), 'vn-btn--quiet'),
          ]),
        ]);
        if (fk) refocus(box, fk);
      };
      draw();
      screen('pact', [
        el('header', { class: 'vn-turnhead vn-turnhead--small', style: '--fc:' + FAM_VAR[a.fam] }, [token(a, 'md'), el('div', {}, [el('h2', { class: 'vn-h2 vn-focus' }, 'The Back Room'), el('p', { class: 'vn-sub' }, 'A pact costs both families something. That is what makes it count.')])]),
        el('div', { class: 'vn-panel' }, box),
      ]);
    });
  }
  function pactOffer(b, a, aGive) {
    const E = K();
    return new Promise((resolve) => {
      const awake = E.croupierActive(S);
      const gives = E.pactGiveOptions(S, b.id);
      const accept = gives.map((g) => btn(g === 'free' ? 'Shake on it, free (Silver tongue)' : `Shake on it and give up ${giveLabel(b, g)}`, () => resolve(g), 'vn-btn--primary'));
      screen('pact-offer', [
        el('header', { class: 'vn-turnhead vn-turnhead--small', style: '--fc:' + FAM_VAR[a.fam] }, [token(a, 'md'), el('div', {}, [el('h2', { class: 'vn-h2 vn-focus' }, `${fname(a)} offers ${who(b) === fname(b) ? 'you' : who(b)} a pact`), el('p', { class: 'vn-sub' }, `For ${fname(b)}`)])]),
        el('div', { class: 'vn-panel vn-offer' }, [
          el('p', { class: 'vn-offer-line' }, [el('strong', {}, 'They give up '), aGive === 'free' ? 'nothing (their Silver tongue makes it free).' : `${GIVE_SHORT[aGive]}.`]),
          el('p', { class: 'vn-offer-line' }, [el('strong', {}, 'If you shake: '), `you both race +2 speed next race and Trust rises by 1.${awake ? ' It knocks one of the Croupier\u2019s chip stacks, and you share the reward when it falls.' : ''}`]),
          el('p', { class: 'vn-offer-line vn-muted' }, `You have ${plural(b.chips, 'chip')}, ${plural(b.bags, 'bag')} and ${plural(b.powerups.length, 'power-up')}.`),
          gives.length ? null : el('p', { class: 'vn-warn' }, 'You have nothing to give, so you can only refuse.'),
          el('div', { class: 'vn-actions vn-actions--stack' }, [...accept, btn('Refuse', () => resolve(null))]),
        ]),
      ]);
    });
  }
  async function pactFlow(a, g) {
    const E = K();
    const pick = await pactSetup(a);
    alive(g);
    if (!pick) return null;
    const b = P(pick.partner);
    let bGive = null;
    if (b.human) {
      if (needCurtain()) { await curtain(b, `${fname(a)} wants a word in the Back Room.`); alive(g); }
      bGive = await pactOffer(b, a, pick.give);
      alive(g);
    } else {
      screen('bot', [el('div', { class: 'vn-panel vn-narrow vn-botbeat', style: '--fc:' + FAM_VAR[b.fam] }, [token(b, 'lg'), heading(`${fname(b)} considers the offer`)])]);
      await wait(800); alive(g);
      bGive = E.Bot.acceptPact(S, b.id, a.id);
    }
    const res = E.applyPact(S, a.id, b.id, pick.give, bGive, !!bGive);
    Sfx.play(res.accepted ? 'pact' : 'lose');
    if (res.knocked && res.knocked.down) Sfx.play('power-down');
    if (b.human && needCurtain()) {
      await curtain(a, `${fname(b)} has answered.`, { pre: 'Hand the device back to' });
      alive(g);
    }
    renderHud();
    if (!res.accepted) return `${fname(b)} turned you down. Your table visit is spent.`;
    let t = `${fname(b)} shook on it${bGive === 'free' ? ' for free' : ', giving up ' + GIVE_SHORT[bGive]}. You both race +2 next race.`;
    if (res.knocked && res.knocked.down) t += ' The Croupier powers down.';
    else if (res.knocked) t += ` The Croupier loses a chip stack (${S.croupier.stacks} of ${E.STACKS_TO_DOWN}).`;
    return t;
  }

  // ----- bots -----
  async function botTurn(p, g) {
    const E = K();
    const lines = el('ul', { class: 'vn-notices' });
    const say = (t, cls) => { lines.appendChild(el('li', { class: 'vn-notice' + (cls ? ' ' + cls : '') }, t)); };
    screen('bot', [el('div', { class: 'vn-panel vn-narrow vn-botbeat', style: '--fc:' + FAM_VAR[p.fam] }, [
      token(p, 'lg'),
      heading(`${fname(p)}\u2019s turn`),
      el('p', { class: 'vn-sub' }, 'A bot plays this family.'),
      lines,
    ])], { quiet: true });
    await wait(450); alive(g);
    const t = E.Bot.table(S, p.id);
    const n0 = S.log.length;
    if (t && t.kind !== 'tip') {
      const intro = {
        blackjack: `${fname(p)} sits down at the blackjack table and bets ${plural(t.bet, 'chip')}.`,
        high: t.kind === 'high' ? `${fname(p)} challenges ${fname(P(t.target))} at the High Table.` : '',
        wheel: `${fname(p)} walks up to the Desperation Wheel and bets ${t.bet}.`,
        pact: t.kind === 'pact' ? `${fname(p)} invites ${fname(P(t.partner))} into the Back Room.` : '',
      }[t.kind];
      say(intro);
      Sfx.play(t.kind === 'wheel' ? 'spin' : t.kind === 'pact' ? 'clink' : 'card');
      await wait(900); alive(g);
      await botTable(p, t, g);
      alive(g);
      const hid = hiddenTipAlarm();
      const out = S.log.slice(n0).filter((l) => !isTipLine(l)).map((l) => scrub(l.text, hid));
      out.forEach((x) => say(x, 'vn-notice--result'));
      renderHud();
      await wait(1000); alive(g);
    } else {
      // A call looks exactly like a quiet turn from the outside.
      if (t && t.kind === 'tip') E.applyTipOff(S, p.id);
      say(`${fname(p)} keeps their chips close and watches the room.`);
      await wait(700); alive(g);
    }
    E.lockChoice(S, p.id, E.Bot.choose(S, p.id));
    Sfx.play('chips');
    say(`${fname(p)} locks in a route.`);
    renderHud();
    await wait(650); alive(g);
  }
  async function botTable(p, t, g) {
    const E = K();
    if (t.kind === 'blackjack') { const h = autoBlackjack(); E.applyBlackjack(S, p.id, t.bet, h.outcome); Sfx.play(h.outcome === 'bust' ? 'bust' : h.outcome === 'lose' ? 'lose' : 'win'); }
    else if (t.kind === 'high') { E.applyHighTable(S, p.id, t.target, t.stake, 2 + Math.floor(E.rng(S) * 13), 2 + Math.floor(E.rng(S) * 13)); Sfx.play('flip'); }
    else if (t.kind === 'wheel') { const r = E.applyWheel(S, p.id, t.stake, t.bet, Math.floor(E.rng(S) * 13)); Sfx.play('ball'); Sfx.play(r.won ? 'win' : 'lose'); }
    else if (t.kind === 'pact') {
      const b = P(t.partner);
      let bGive;
      if (b.human) {
        const back = stage.firstChild;
        if (needCurtain()) { await curtain(b, `${fname(p)} wants a word in the Back Room.`); alive(g); }
        bGive = await pactOffer(b, p, t.give);
        alive(g);
        if (needCurtain()) {
          await curtain(null, `${fname(b)} has answered.`, { pre: 'Put the device where everyone can see it', name: `${fname(p)}\u2019s turn`, hint: 'The bot finishes its turn in the open.', button: 'Show the table', title: 'Back to the table' });
          alive(g);
        }
        if (back) { stage.textContent = ''; stage.appendChild(back); stage.setAttribute('data-screen', 'bot'); app.setAttribute('data-screen', 'bot'); }
      } else bGive = E.Bot.acceptPact(S, b.id, p.id);
      const res = E.applyPact(S, p.id, b.id, t.give, bGive, !!bGive);
      Sfx.play(res.accepted ? 'pact' : 'lose');
    }
  }

  // ----- the race -----
  async function doRace(g) {
    const E = K();
    const prevPages = {};
    S.players.forEach((p) => { prevPages[p.id] = p.pages; });
    const prevStacks = S.croupier.stacks, prevDown = S.croupier.down;
    const alarmBefore = S.alarm;
    const lr = E.runRace(S);
    const host = el('div', { class: 'vn-host vn-host--race' });
    const after = el('div', { class: 'vn-after' });
    // The stage carries its own "Leg x of y" badge, so the heading names the place instead of repeating the count.
    screen('race', [el('h2', { class: 'vn-h2 vn-focus vn-race-h' }, [el('span', { class: 'vn-sr' }, `Leg ${lr.leg} of ${E.LEGS}. `), 'The run around the Gilded Hollow']), host, after], { hud: false, quiet: true });
    const racers = lr.rows.map((r) => {
      const p = P(r.id), f = famOf(p);
      return { id: r.id, name: fname(p), suit: f.suit, color: f.color, route: r.route, speed: r.speed, place: r.place, power: r.power, target: r.target, parts: r.parts.slice(), got: (r.got || []).slice() };
    });
    let played = false;
    if (VN.Race && typeof VN.Race.play === 'function') {
      try { await VN.Race.play(host, { leg: lr.leg, legs: E.LEGS, racers, reducedMotion: reduced(), sfx: sfxProxy }); played = true; }
      catch (e) { try { console.error(e); } catch (x) { /* ignore */ } }
    }
    alive(g);
    if (!played) fbRace(host, lr);
    renderHud();
    // Bring the results up once the field has crossed; on a laptop screen they sit below the street.
    const res = host.querySelector('.race-results') || host.firstElementChild;
    if (res && !FAST()) {
      await wait(500);
      alive(g);
      try {
        const r = res.getBoundingClientRect();
        if (r.bottom > (root.innerHeight || 0)) res.scrollIntoView({ block: 'start', behavior: reduced() ? 'auto' : 'smooth' });
      } catch (e) { /* ignore */ }
    }
    // callouts
    const notes = [];
    const lead = lr.rows[0];
    if (S.players.some((p) => p.pages > prevPages[p.id])) { notes.push({ t: `${fname(P(lead.id))} takes a Ledger page. ${plural(S.pagesLeft, 'page')} left on Venn\u2019s table.`, c: 'page' }); Sfx.play('page'); }
    if (S.alarm !== alarmBefore) notes.push({ t: `The Alarm is now ${S.alarm}.`, c: 'alarm' });
    lr.events.forEach((ev) => { if (ev.kind === 'betrayal') { notes.push({ t: `${fname(P(ev.by))} rammed their own pact partner, ${fname(P(ev.of))}. Trust drops by 2.`, c: 'betray' }); Sfx.play('betray'); } });
    if (lr.hunt) {
      const h = lr.hunt, tp = P(h.target);
      const what = [h.bags ? `takes ${plural(h.bags, 'bag')}` : null, h.holding ? `takes their ${holdName(h.holding)}${h.holding === 'relative' ? ' (' + relativeOf(tp) + ')' : ''}` : null].filter(Boolean).join(' and ');
      notes.push({ t: `The Croupier hunts the leader, ${fname(tp)}, and ${what || 'finds nothing to take'}.`, c: 'croupier' });
      Sfx.play('hunt');
    }
    if (lr.woke) { notes.push({ t: 'The Alarm reached 5. The Croupier opens its eye. From now on it hunts whoever leads.', c: 'croupier' }); Sfx.play('wake'); }
    if (!prevDown && S.croupier.down) { notes.push({ t: 'The Croupier powers down.', c: 'good' }); Sfx.play('power-down'); }
    else if (S.croupier.stacks !== prevStacks) notes.push({ t: `The Croupier loses a chip stack (${S.croupier.stacks} of ${E.STACKS_TO_DOWN}).`, c: 'good' });
    if (S.phase === 'dawn' && S.ending && S.ending.why === 'lockdown') { notes.push({ t: 'The Alarm hits 10. Steel shutters fall over the vault.', c: 'croupier' }); Sfx.play('alarm'); }
    add(after, [
      notes.length ? el('ul', { class: 'vn-notices vn-notices--race' }, notes.map((n) => el('li', { class: 'vn-notice vn-notice--' + n.c }, n.t))) : null,
    ]);
    await ask((resolve) => add(after, el('div', { class: 'vn-actions' }, [btn('Continue', resolve, 'vn-btn--primary vn-btn--lg')])));
    alive(g);
  }
  function fbRace(host, lr) {
    const E = K();
    host.textContent = '';
    add(host, el('ol', { class: 'vn-results' }, lr.rows.map((r) => {
      const p = P(r.id);
      return el('li', { class: 'vn-resrow', style: '--fc:' + FAM_VAR[p.fam] }, [
        el('span', { class: 'vn-resplace' }, String(r.place)),
        token(p, 'sm'),
        el('span', { class: 'vn-restext' }, [
          el('span', { class: 'vn-resname' }, `${fname(p)}, ${r.route === 'lit' ? 'Lit' : 'Dark'} route${r.power ? ', ' + E.POWERUPS[r.power].name : ''}`),
          el('span', { class: 'vn-resparts' }, `Speed ${r.speed}: ${r.parts.join(', ')}`),
          el('span', { class: 'vn-resgot' }, (r.got || []).length ? 'Gets ' + r.got.join(', ') + '.' : 'Gets nothing.'),
        ]),
      ]);
    })));
  }

  // ----- the event roll -----
  async function doEvent(g) {
    const E = K();
    const ev = S.pendingEvent;
    const bigN = el('p', { class: 'vn-roll', 'aria-live': 'polite' });
    const strip = el('div', { class: 'vn-bands', role: 'presentation' });
    const needle = el('span', { class: 'vn-needle', 'aria-hidden': 'true' });
    const cur = el('div', { class: 'vn-evcard' });
    const nudgeList = el('ul', { class: 'vn-nudges' });
    const hist = el('ul', { class: 'vn-notices' });
    const actions = el('div', { class: 'vn-actions' });
    E.EVENTS.forEach((b) => strip.appendChild(el('span', { class: 'vn-band', 'data-id': b.id, style: `flex-grow:${b.hi - b.lo + 1}` }, [el('span', { class: 'vn-band-name' }, b.name), el('span', { class: 'vn-band-range' }, `${b.lo}\u2013${b.hi}`)])));
    strip.appendChild(needle);
    let busy = true;
    function refresh() {
      const e = E.eventFor(ev.roll);
      bigN.textContent = String(ev.roll);
      bump(bigN, ev.roll);
      needle.style.left = `${ev.roll - 0.5}%`;
      strip.querySelectorAll('.vn-band').forEach((b) => b.classList.toggle('vn-band--on', b.getAttribute('data-id') === e.id));
      cur.textContent = '';
      add(cur, [el('p', { class: 'vn-evcard-name' }, e.name), el('p', { class: 'vn-evcard-text' }, e.text)]);
      nudgeList.textContent = '';
      S.players.forEach((p) => {
        const can = E.canNudge(S, p.id);
        const used = ev.nudges.filter((n) => n.id === p.id).length;
        const cost = can ? E.nudgeCost(S, p.id) : null;
        const costText = !can ? (used ? 'Nudged' : 'No chips to nudge') : cost === 0 ? 'Free' : '1 chip';
        const row = el('li', { class: 'vn-nudge', style: '--fc:' + FAM_VAR[p.fam] }, [
          token(p, 'sm'),
          el('span', { class: 'vn-nudge-name' }, [el('span', {}, fname(p)), el('span', { class: 'vn-nudge-cost' }, p.human ? costText : (used ? 'Nudged' : 'Bot'))]),
          p.human ? el('span', { class: 'vn-nudge-btns' }, [
            btn('\u221210', () => doNudge(p, -1), 'vn-btn--nudge', { disabled: can && !busy && ev.roll > 1 ? null : true, 'aria-label': `${fname(p)}: nudge the roll down 10${cost === 0 ? ', free' : ', costs 1 chip'}` }),
            btn('+10', () => doNudge(p, 1), 'vn-btn--nudge', { disabled: can && !busy && ev.roll < 100 ? null : true, 'aria-label': `${fname(p)}: nudge the roll up 10${cost === 0 ? ', free' : ', costs 1 chip'}` }),
          ]) : null,
        ]);
        nudgeList.appendChild(row);
      });
      actions.textContent = '';
      add(actions, btn('Let it ride', () => ride(), 'vn-btn--primary vn-btn--lg', { disabled: busy ? true : null }));
      renderHud();
    }
    function doNudge(p, d) {
      const fee = E.nudgeCost(S, p.id);
      if (E.nudge(S, p.id, d) == null) return;
      Sfx.play('nudge');
      hist.appendChild(el('li', { class: 'vn-notice' }, `${fname(p)} nudges it ${d > 0 ? 'up' : 'down'} 10${fee ? ' for a chip' : ' for free'}. Now ${ev.roll}.`));
      refresh();
    }
    let rideResolve;
    const rode = new Promise((r) => { rideResolve = r; });
    function ride() { if (!busy) { busy = true; rideResolve(); } }
    screen('event', [
      heading('The House rolls'),
      el('p', { class: 'vn-lede' }, 'After every race the House rolls a d100 for an event. Before it lands, any family can pay to nudge it 10 up or down. Bots decide first.'),
      el('div', { class: 'vn-evtop' }, [el('div', { class: 'vn-rollbox' }, [el('span', { class: 'vn-roll-cap' }, 'd100'), bigN]), cur]),
      el('div', { class: 'vn-bandwrap' }, strip),
      nudgeList, hist, actions,
    ]);
    Sfx.play('event', { volume: 0.6 });
    refresh();
    for (const p of S.players) {
      if (p.human) continue;
      const d = E.Bot.nudge(S, p.id);
      if (d) { await wait(650); alive(g); doNudge(p, d); }
    }
    busy = false;
    refresh();
    await rode;
    alive(g);
    const res = E.resolveEvent(S);
    Sfx.play('event');
    renderHud();
    const outcome = el('div', { class: 'vn-panel vn-evresult' }, [
      el('p', { class: 'vn-evresult-roll' }, `It lands on ${res.roll}`),
      el('h3', { class: 'vn-evresult-name vn-focus', tabindex: '-1' }, res.name),
      el('p', { class: 'vn-evresult-text' }, res.text),
      res.detail ? el('p', { class: 'vn-evresult-detail' }, res.detail) : null,
    ]);
    nudgeList.remove(); actions.textContent = '';
    actions.before(outcome);
    try { outcome.querySelector('.vn-focus').focus(); } catch (e) { /* ignore */ }
    await ask((resolve) => add(actions, btn('Continue', resolve, 'vn-btn--primary vn-btn--lg')));
    alive(g);
  }

  // ----- the Break -----
  async function doBreak(g) {
    const E = K();
    const cardSlot = el('div', { class: 'vn-breakcard', 'data-face': 'down' }, [el('div', { class: 'vn-breakcard-back', 'aria-hidden': 'true' }, [el('span', {}, '\u2665'), el('span', {}, '\u2666'), el('span', {}, '\u2660'), el('span', {}, '\u2663')])]);
    const after = el('div', { class: 'vn-after' });
    const z = E.trustZone(S);
    await ask((resolve) => screen('break', [
      heading('The Break'),
      el('p', { class: 'vn-lede' }, `Halfway through the night, something gives. Trust decides what: cold brings the Bust, uneasy brings the Taking, cozy brings Venn\u2019s Offer. Trust is ${S.trust}, ${z}.`),
      cardSlot, after,
      el('div', { class: 'vn-actions' }, [btn('Draw the Break card', (e) => { e.target.closest('.vn-actions').remove(); resolve(); }, 'vn-btn--primary vn-btn--lg')]),
    ]));
    alive(g);
    const heldBefore = {};
    S.players.forEach((p) => { heldBefore[p.id] = E.heldHoldings(p); });
    const r = E.drawBreak(S);
    Sfx.play('flip');
    cardSlot.setAttribute('data-face', 'up');
    cardSlot.textContent = '';
    add(cardSlot, el('div', { class: 'vn-breakcard-face' }, [
      el('p', { class: 'vn-breakcard-path' }, r.path === 'long' ? 'The Long Night' : 'The Clean Run'),
      el('h3', { class: 'vn-breakcard-name' }, r.name),
      el('p', { class: 'vn-breakcard-text' }, r.text),
    ]));
    renderHud();
    const notes = [];
    if (r.victim) { const v = P(r.victim); const gone = heldBefore[v.id].filter((h) => !v.holdings[h])[0];
      notes.push({ t: gone === 'relative' ? `They take ${relativeOf(v)} from ${fname(v)}. Win a leg to bring them home.` : `They take ${fname(v)}\u2019s ${holdName(gone || 'business')}. Win a leg to get it back.`, c: 'croupier' }); Sfx.play('hunt'); }
    notes.push({ t: r.path === 'long' ? 'On the Long Night, whoever wins a leg rescues one lost holding.' : 'On the Clean Run, greed creeps in: Trust drops by 1 after every race.', c: 'info' });
    if (r.woke) { notes.push({ t: 'The Croupier rises from the table. From now on it hunts whoever leads.', c: 'croupier' }); await wait(500); alive(g); Sfx.play('wake'); }
    add(after, el('ul', { class: 'vn-notices' }, notes.map((n) => el('li', { class: 'vn-notice vn-notice--' + n.c }, n.t))));
    await ask((resolve) => add(after, el('div', { class: 'vn-actions' }, [btn('Continue', resolve, 'vn-btn--primary vn-btn--lg')])));
    alive(g);
    E.continueAfterBreak(S);
  }

  // ----- dawn -----
  function crown(cls) {
    return sv('svg', { viewBox: '0 0 64 44', class: 'vn-crown' + (cls ? ' ' + cls : ''), 'aria-hidden': 'true', focusable: 'false' }, [
      sv('path', { d: 'M6 36 L4 10 L18 22 L32 4 L46 22 L60 10 L58 36 Z', class: 'vn-crown-body' }),
      sv('rect', { x: 6, y: 37, width: 52, height: 5, rx: 1.5, class: 'vn-crown-band' }),
      sv('circle', { cx: 32, cy: 4, r: 3, class: 'vn-crown-gem' }), sv('circle', { cx: 4, cy: 10, r: 2.4, class: 'vn-crown-gem' }), sv('circle', { cx: 60, cy: 10, r: 2.4, class: 'vn-crown-gem' }),
    ]);
  }
  function dawnSteps(e) {
    const E = K();
    const steps = [];
    const inside = e.inside ? P(e.inside.id) : null;
    if (inside) {
      const card = el('div', { class: 'vn-flip' }, [
        el('div', { class: 'vn-flip-inner' }, [
          el('div', { class: 'vn-flip-back', 'aria-hidden': 'true' }, [el('span', {}, '\u2660'), el('span', {}, '\u2665')]),
          el('div', { class: 'vn-flip-front vn-card vn-card--inside', style: '--fc:' + FAM_VAR[inside.fam] }, [
            el('p', { class: 'vn-card-kind' }, 'The Inside Man was'),
            el('h3', { class: 'vn-card-title' }, [token(inside, 'md'), el('span', {}, fname(inside))]),
            el('p', { class: 'vn-card-reason' }, [el('span', { class: 'vn-card-label' }, 'Their reason'), e.inside.reason]),
            el('p', { class: 'vn-card-small' }, `They finished the night with ${plural(e.inside.rat, 'rat chip')}.`),
          ]),
        ]),
      ]);
      steps.push({ node: el('section', { class: 'vn-dawn-step', 'aria-label': 'The Inside Man' }, card), sfx: 'reveal' });
    }
    if (e.sellout) {
      steps.push({ node: el('section', { class: 'vn-dawn-step vn-dawn-line vn-dawn-line--bad' }, [el('p', { class: 'vn-dawn-cap' }, 'The Sellout'), el('p', { class: 'vn-dawn-big' }, `${fname(P(e.sellout.by))} sold the table out and took ${e.sellout.took.join(', ')}.`)]), sfx: 'betray' });
    }
    steps.push({ node: el('section', { class: 'vn-dawn-step vn-dawn-line' }, [el('p', { class: 'vn-dawn-cap' }, 'One more thing'), el('p', { class: 'vn-dawn-big' }, e.twist)]), sfx: 'card' });
    // the winner
    let winNode;
    if (e.houseWins) {
      winNode = el('section', { class: 'vn-dawn-step vn-dawn-win vn-dawn-win--house' }, [
        el('p', { class: 'vn-dawn-cap' }, 'Marrowport'),
        el('p', { class: 'vn-dawn-headline' }, 'The House wins'),
        el('p', { class: 'vn-dawn-text' }, 'The Alarm hit 10 and the vault locked with everyone inside. Every family\u2019s bags were halved, and nobody owns the city tonight.'),
      ]);
    } else {
      const w = P(e.winner);
      winNode = el('section', { class: 'vn-dawn-step vn-dawn-win', style: '--fc:' + FAM_VAR[w.fam] }, [
        el('div', { class: 'vn-crownmark' }, [crown(), el('span', { class: 'vn-crownmark-name' }, 'Gilded Crown')]),
        el('p', { class: 'vn-dawn-headline' }, e.owner ? `${fname(w)} owns Marrowport` : `${fname(w)} takes the night`),
        el('p', { class: 'vn-dawn-text' }, (e.owner ? `${plural(w.pages, 'Ledger page')} in hand. The city\u2019s debts are theirs now.` : `Nobody held ${E.PAGES_TO_OWN} pages, so the best score takes it.`) + (who(w) !== fname(w) ? ` Well played, ${who(w)}.` : '') + (w.role === 'inside' ? ' The House\u2019s own spy walks out with the city.' : '')),
      ]);
    }
    steps.push({ node: winNode, sfx: e.houseWins ? 'lose' : 'crown' });
    // families and standings
    const rows = e.standings.map((s, i) => {
      const p = P(s.id);
      const line = e.lines.find((l) => l.id === s.id);
      return el('li', { class: 'vn-final', style: '--fc:' + FAM_VAR[p.fam], 'data-winner': !e.houseWins && e.winner === s.id ? 'true' : null }, [
        el('span', { class: 'vn-final-place' }, String(i + 1)),
        token(p, 'md'),
        el('div', { class: 'vn-final-main' }, [
          el('p', { class: 'vn-final-name' }, [el('span', {}, fname(p)), p.role === 'inside' ? el('span', { class: 'vn-fam-tag vn-fam-tag--inside' }, 'Inside Man') : null, !e.houseWins && e.winner === s.id ? el('span', { class: 'vn-badge' }, [crown('vn-crown--sm'), el('span', {}, 'Gilded Crown')]) : null]),
          el('p', { class: 'vn-final-line' }, line ? line.text : ''),
        ]),
        el('p', { class: 'vn-final-score' }, [el('span', { class: 'vn-final-n' }, String(s.score)), el('span', { class: 'vn-final-w' }, `${plural(s.pages, 'page')}, take ${s.take}`)]),
      ]);
    });
    steps.push({ node: el('section', { class: 'vn-dawn-step', 'aria-label': 'Final standings' }, [el('p', { class: 'vn-dawn-cap' }, 'Who walks out, and with what'), el('ol', { class: 'vn-finals' }, rows)]), sfx: 'chips' });
    return steps;
  }
  async function doDawn(g) {
    const E = K();
    const e = S.ending;
    renderHud();
    const list = el('div', { class: 'vn-dawn-steps' });
    const ctrl = el('div', { class: 'vn-actions' });
    screen('dawn', [
      el('h2', { class: 'vn-dawn-title vn-focus' }, e.houseWins ? 'Lockdown' : 'Dawn'),
      el('p', { class: 'vn-lede vn-dawn-lede' }, e.houseWins ? 'Steel shutters fall over the Gilded Hollow. Turn the cards one at a time.' : 'Grey light over Marrowport. The night is over. Turn the cards one at a time.'),
      list, ctrl,
    ]);
    Sfx.play('reveal', { volume: 0.6 });
    const steps = dawnSteps(e);
    let i = 0;
    function next() {
      const s = steps[i++];
      list.appendChild(s.node);
      Sfx.play(s.sfx);
      if (!reduced()) s.node.classList.add('vn-enter');
      try { s.node.scrollIntoView({ block: 'nearest', behavior: reduced() ? 'auto' : 'smooth' }); } catch (x) { /* ignore */ }
      drawCtrl();
    }
    function drawCtrl() {
      ctrl.textContent = '';
      if (i < steps.length) {
        add(ctrl, [btn('Turn the next card', next, 'vn-btn--primary vn-btn--lg', { 'data-key': 'next' }), btn('Show everything', () => { while (i < steps.length) { const s = steps[i++]; list.appendChild(s.node); } Sfx.play(steps[steps.length - 1].sfx); drawCtrl(); }, 'vn-btn--quiet')]);
        refocus(ctrl, 'next');
      } else {
        add(ctrl, [btn('Play again', () => showSetup(lastSeats), 'vn-btn--primary vn-btn--lg', { 'data-key': 'again' }), btn('Back to the title', () => showTitle(), 'vn-btn--quiet')]);
        refocus(ctrl, 'again');
      }
    }
    next();
    alive(g);
    void E;
  }

  // ---------- public API ----------
  function start(rootEl, state) {
    if (!rootEl) return;
    gen++;
    closeOverlay();
    buildShell(rootEl);
    if (state && state.players && state.phase) { S = state; enterPlay(); }
    else showTitle();
  }
  VN.UI = {
    start,
    getState: () => S,
    lastError: null,
    _debug: { publicLog: () => (S ? publicLog() : []), shownAlarm: () => (S ? shownAlarm() : 0) },
  };

  function boot() {
    const data = (root.claude && root.claude.hot && root.claude.hot.data) || {};
    VN.UI.start(document.getElementById('app'), data.state || null);
    root.claude?.hot?.snapshot?.(() => ({ state: VN.UI.getState() }));
  }
  if (typeof document !== 'undefined') { if (root.claude?.hot?.ready) root.claude.hot.ready(boot); else boot(); }
})(typeof window !== 'undefined' ? window : globalThis);
