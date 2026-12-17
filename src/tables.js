// Vault Night: casino tables. Blackjack against the Croupier, the High Table duel, the Desperation Wheel.
// Each table renders into a host, runs its own interaction, applies the outcome through the engine and
// resolves with the engine result plus a short summary. "Leave the table" before staking resolves null.
(function (root) {
  const VN = (root.VN = root.VN || {});

  // ---------- small DOM helpers ----------
  const SVGNS = 'http://www.w3.org/2000/svg';
  let uid = 0;
  function doc() { return root.document; }
  function setProps(e, props) {
    if (!props) return;
    for (const k in props) {
      const v = props[k];
      if (v == null || v === false) continue;
      if (k === 'class') e.setAttribute('class', v);
      else if (k === 'text') e.textContent = v;
      else if (k.slice(0, 2) === 'on' && typeof v === 'function') e.addEventListener(k.slice(2), v);
      else e.setAttribute(k, v === true ? '' : String(v));
    }
  }
  function addKids(e, kids) {
    if (kids == null) return;
    (Array.isArray(kids) ? kids : [kids]).forEach((c) => {
      if (c == null || c === false) return;
      e.appendChild(typeof c === 'string' || typeof c === 'number' ? doc().createTextNode(String(c)) : c);
    });
  }
  function h(tag, props, kids) { const e = doc().createElement(tag); setProps(e, props); addKids(e, kids); return e; }
  function s(tag, props, kids) { const e = doc().createElementNS(SVGNS, tag); setProps(e, props); addKids(e, kids); return e; }
  function clear(e) { while (e.firstChild) e.removeChild(e.firstChild); }

  function sfx(ctx, name, opts) { try { if (ctx.sfx && typeof ctx.sfx.play === 'function') ctx.sfx.play(name, opts); } catch (e) { /* sound is optional */ } }
  function later(fn, ms) { return (root.setTimeout || setTimeout)(fn, ms); }
  function wait(ctx, ms) { return new Promise((r) => later(r, ctx.reducedMotion ? Math.min(ms, 90) : ms)); }
  function beat(ctx, ms) { return ctx.reducedMotion ? Math.min(ms, 300) : ms; }
  function plural(n, one, many) { return `${n} ${n === 1 ? one : many || one + 's'}`; }

  // rAF tween with its own clock (frame timestamps), falling back to timers. Reduced motion jumps to the end.
  function tween(ctx, dur, onFrame) {
    return new Promise((resolve) => {
      if (ctx.reducedMotion || !(dur > 0)) { onFrame(1); resolve(); return; }
      const raf = typeof root.requestAnimationFrame === 'function'
        ? (f) => root.requestAnimationFrame(f)
        : (f) => later(() => f(Date.now()), 16);
      let t0 = null;
      const step = (ts) => {
        const now = typeof ts === 'number' ? ts : Date.now();
        if (t0 === null) t0 = now;
        const t = Math.min(1, (now - t0) / dur);
        try { onFrame(t); } catch (e) { resolve(); return; }
        if (t < 1) raf(step); else resolve();
      };
      raf(step);
    });
  }
  const easeOutCubic = (t) => 1 - Math.pow(1 - t, 3);
  const easeOutQuart = (t) => 1 - Math.pow(1 - t, 4);
  const easeInOut = (t) => (t < 0.5 ? 2 * t * t : 1 - Math.pow(-2 * t + 2, 2) / 2);

  // Resolve reduced motion once: the caller's flag, else the OS setting.
  function norm(ctx) {
    let rm = ctx.reducedMotion;
    if (rm == null) { try { rm = !!(root.matchMedia && root.matchMedia('(prefers-reduced-motion: reduce)').matches); } catch (e) { rm = false; } }
    return Object.assign({}, ctx, { reducedMotion: !!rm });
  }

  // ---------- cards ----------
  const SUITS = ['\u2660', '\u2665', '\u2666', '\u2663']; // spade heart diamond club
  const SUIT_NAME = { '\u2660': 'spades', '\u2665': 'hearts', '\u2666': 'diamonds', '\u2663': 'clubs' };
  function rankLabel(r) { return r <= 10 ? String(r) : { 11: 'J', 12: 'Q', 13: 'K', 14: 'A' }[r]; }
  function rankName(r) { return r <= 10 ? String(r) : { 11: 'Jack', 12: 'Queen', 13: 'King', 14: 'Ace' }[r]; }
  function cardName(c) { return `${rankName(c.r)} of ${SUIT_NAME[c.s]}`; }
  function isRed(suit) { return suit === '\u2665' || suit === '\u2666'; }
  function freshDeck() { const d = []; SUITS.forEach((su) => { for (let r = 2; r <= 14; r++) d.push({ r, s: su }); }); return d; }

  function cardEl(card, faceUp) {
    const red = isRed(card.s);
    const face = h('div', { class: 'tb-card-face' }, [
      h('span', { class: 'tb-card-idx', 'aria-hidden': 'true' }, [h('b', { text: rankLabel(card.r) }), h('i', { text: card.s })]),
      card.r >= 11 && card.r <= 13
        ? h('span', { class: 'tb-card-court', 'aria-hidden': 'true' }, [h('b', { text: rankLabel(card.r) }), h('i', { text: card.s })])
        : h('span', { class: 'tb-card-pip' + (card.r === 14 ? ' tb-card-ace' : ''), 'aria-hidden': 'true', text: card.s }),
      h('span', { class: 'tb-card-idx tb-card-idx-b', 'aria-hidden': 'true' }, [h('b', { text: rankLabel(card.r) }), h('i', { text: card.s })]),
    ]);
    const el = h('div', {
      class: 'tb-card tb-dealt ' + (red ? 'tb-card-red' : 'tb-card-black') + (faceUp ? '' : ' tb-down'),
      role: 'img', 'aria-label': faceUp ? cardName(card) : 'Face-down card',
    }, h('div', { class: 'tb-card-inner' }, [face, h('div', { class: 'tb-card-back', 'aria-hidden': 'true' })]));
    el.tbCard = card;
    return el;
  }
  async function flipUp(ctx, el) {
    if (!el.classList.contains('tb-down')) return;
    el.classList.remove('tb-down');
    el.setAttribute('aria-label', cardName(el.tbCard));
    sfx(ctx, 'flip');
    await wait(ctx, 420);
  }

  // ---------- chips ----------
  const CHIP_TONES = ['tb-chip-brass', 'tb-chip-ox', 'tb-chip-ivory'];
  function chip(i, extra) { return h('span', { class: `tb-chip ${CHIP_TONES[i % 3]}${extra ? ' ' + extra : ''}`, style: `--i:${i}`, 'aria-hidden': 'true' }); }
  function setStack(stackEl, n) {
    const have = stackEl.querySelectorAll('.tb-chip').length;
    const show = Math.min(n, 12);
    for (let i = have; i < show; i++) stackEl.appendChild(chip(i, 'tb-chip-drop'));
    for (let i = have - 1; i >= show; i--) stackEl.removeChild(stackEl.querySelectorAll('.tb-chip')[i]);
    stackEl.style.setProperty('--n', String(show));
  }

  // ---------- icons ----------
  function icon(kind) {
    if (kind === 'chip') return h('span', { class: 'tb-chip tb-chip-brass tb-chip-mini', 'aria-hidden': 'true' });
    if (kind === 'bag') {
      return s('svg', { class: 'tb-ico', viewBox: '0 0 20 20', 'aria-hidden': 'true', focusable: 'false' }, [
        s('path', { d: 'M7 4.5h6l-1.6 2.6c3.4 1.3 5.6 4.3 5.6 7.4 0 2.4-2.3 3.5-7 3.5s-7-1.1-7-3.5c0-3.1 2.2-6.1 5.6-7.4z', fill: 'currentColor' }),
        s('path', { d: 'M7.6 7.2h4.8', class: 'tb-ico-cut', 'stroke-width': '1.4', 'stroke-linecap': 'round' }),
      ]);
    }
    if (kind === 'page') {
      return s('svg', { class: 'tb-ico', viewBox: '0 0 20 20', 'aria-hidden': 'true', focusable: 'false' }, [
        s('path', { d: 'M5 2.5h7l3.5 3.5v11.5H5z', fill: 'currentColor' }),
        s('path', { d: 'M12 2.5V6h3.5', fill: 'none', class: 'tb-ico-cut', 'stroke-width': '1.2' }),
        s('path', { d: 'M7.5 9.5h5.5M7.5 12h5.5M7.5 14.5h3.5', class: 'tb-ico-cut', 'stroke-width': '1.1', 'stroke-linecap': 'round' }),
      ]);
    }
    return null;
  }
  function token(E, p) {
    return h('span', { class: 'tb-token', style: `--tb-fam: var(--${p.fam})`, 'aria-hidden': 'true', text: E.FAMILIES[p.fam].suit });
  }

  // ---------- purse: a player's live chips, bags, pages (and holdings) ----------
  function purse(ctx, pid, opt) {
    const { E, state } = ctx;
    const wrap = h('div', { class: 'tb-purse' + (opt && opt.rival ? ' tb-purse-rival' : ''), role: 'group' });
    let prev = null;
    function stat(kind, n, label, key) {
      const changed = prev && prev[key] !== n;
      return h('span', { class: 'tb-stat' + (changed ? (n > prev[key] ? ' tb-bump-up' : ' tb-bump-down') : '') }, [
        icon(kind), h('b', { text: String(n) }), h('span', { class: 'tb-stat-l', text: label }),
      ]);
    }
    function render() {
      const p = E.player(state, pid);
      const now = { chips: p.chips, bags: p.bags, pages: p.pages };
      clear(wrap);
      const name = opt && opt.you ? `${E.FAMILIES[p.fam].name}, you` : E.FAMILIES[p.fam].name;
      wrap.setAttribute('aria-label', `${E.FAMILIES[p.fam].name}: ${plural(p.chips, 'chip')}, ${plural(p.bags, 'bag')}, ${plural(p.pages, 'Ledger page')}`);
      wrap.appendChild(h('span', { class: 'tb-purse-who' }, [token(E, p), h('span', { class: 'tb-purse-name', text: name })]));
      wrap.appendChild(h('span', { class: 'tb-purse-stats' }, [
        stat('chip', p.chips, p.chips === 1 ? 'chip' : 'chips', 'chips'),
        stat('bag', p.bags, p.bags === 1 ? 'bag' : 'bags', 'bags'),
        stat('page', p.pages, p.pages === 1 ? 'page' : 'pages', 'pages'),
      ]));
      if (opt && opt.holdings) {
        wrap.appendChild(h('span', { class: 'tb-holdings', role: 'list', 'aria-label': 'Holdings' }, E.HOLDING_IDS.map((id) => {
          const held = p.holdings[id];
          return h('span', { class: 'tb-holding' + (held ? '' : ' tb-holding-lost'), role: 'listitem' },
            [E.HOLDINGS[id].name, h('span', { class: 'tb-sr', text: held ? ' (held)' : ' (lost)' })]);
        })));
      }
      prev = now;
    }
    render();
    return { el: wrap, update: render };
  }

  // ---------- table frame ----------
  function frame(host, ctx, opt) {
    clear(host);
    const rootEl = h('section', { class: `tb-root tb-${opt.kind}` + (ctx.reducedMotion ? ' tb-reduced' : ''), 'aria-label': opt.title });
    const print = opt.print ? feltPrint(opt.print) : null;
    const head = h('header', { class: 'tb-head' }, [
      h('p', { class: 'tb-kicker', text: opt.kicker }),
      h('h2', { class: 'tb-title', text: opt.title }),
      h('p', { class: 'tb-rule', text: opt.rule }),
    ]);
    const purses = h('div', { class: 'tb-purses' });
    const stage = h('div', { class: 'tb-stage' });
    const stakes = h('div', { class: 'tb-stakes', 'aria-live': 'polite' });
    const verdict = h('div', { class: 'tb-verdict-slot', 'aria-live': 'assertive' });
    const actions = h('div', { class: 'tb-actions' });
    const live = h('p', { class: 'tb-sr', 'aria-live': 'polite' });
    const felt = h('div', { class: 'tb-felt' }, [print, head, purses, stage, stakes, verdict, actions, live]);
    rootEl.appendChild(felt);
    host.appendChild(rootEl);

    let keyMap = null;
    let asks = 0;
    const onKey = (ev) => {
      if (!keyMap || ev.ctrlKey || ev.metaKey || ev.altKey) return;
      const k = (ev.key || '').toLowerCase();
      const b = keyMap[k];
      if (b && !b.disabled) { ev.preventDefault(); b.click(); }
    };
    rootEl.addEventListener('keydown', onKey);

    const F = {
      root: rootEl, stage, stakes, actions, purses,
      say(text) { live.textContent = text; },
      setStakes(parts) { clear(stakes); addKids(stakes, (Array.isArray(parts) ? parts : [parts]).map((t) => (typeof t === 'string' ? h('p', { text: t }) : t))); },
      // Shows buttons; resolves with the act of the one pressed (or botAct after a beat for bots).
      ask(list, botAct, botDelay) {
        clear(actions);
        actions.classList.remove('tb-actions-spent');
        asks += 1;
        const firstAsk = asks === 1;
        keyMap = {};
        let first = null;
        const p = new Promise((resolve) => {
          let done = false;
          const fire = (act) => { if (done) return; done = true; keyMap = null; actions.querySelectorAll('button').forEach((b) => { b.disabled = true; }); actions.classList.add('tb-actions-spent'); resolve(act); };
          list.forEach((it) => {
            const b = h('button', { type: 'button', class: `tb-btn tb-btn-${it.kind || 'quiet'}`, 'data-act': it.act, 'aria-keyshortcuts': it.key ? it.key.toUpperCase() : null },
              [it.label, it.key ? h('kbd', { class: 'tb-kbd', 'aria-hidden': 'true', text: it.key.toUpperCase() }) : null]);
            if (it.disabled) b.disabled = true;
            b.addEventListener('click', () => { sfx(ctx, 'click'); fire(it.act); });
            if (it.key) keyMap[it.key] = b;
            if (!first && (it.kind === 'primary' || it.kind === 'danger') && !it.disabled) first = b;
            actions.appendChild(b);
            if (it.ref) it.ref(b);
          });
          if (ctx.isBot && botAct) later(() => fire(typeof botAct === 'function' ? botAct() : botAct), beat(ctx, botDelay || 750));
        });
        const focusEl = first || actions.querySelector('button:not([disabled])');
        if (focusEl && !ctx.isBot) { try { focusEl.focus({ preventScroll: true }); } catch (e) { /* ignore */ } }
        // Keep the next decision on screen: on short screens a verdict can push its button below the fold.
        // The first question is left alone so the player reads the table from the top.
        if (!firstAsk && !ctx.isBot) later(() => {
          try {
            const r = actions.getBoundingClientRect();
            const vh = root.innerHeight || 0;
            if (vh && r.height && r.bottom > vh - 8) actions.scrollIntoView({ block: 'end', behavior: ctx.reducedMotion ? 'auto' : 'smooth' });
          } catch (e) { /* ignore */ }
        }, ctx.reducedMotion ? 0 : 260);
        return p;
      },
      showVerdict(tone, word, lines) {
        // The verdict replaces the running commentary and the spent buttons, so nothing stale sits beside it.
        clear(stakes);
        clear(actions);
        clear(verdict);
        verdict.appendChild(h('div', { class: `tb-verdict tb-verdict-${tone}` }, [
          h('p', { class: 'tb-verdict-word', text: word }),
          ...lines.filter(Boolean).map((l) => h('p', { class: 'tb-verdict-line', text: l })),
        ]));
      },
      lock() { rootEl.classList.add('tb-locked'); },
      async leaveOnly(msg) {
        F.setStakes(msg);
        await F.ask([{ act: 'leave', label: 'Leave the table', kind: 'primary' }], 'leave', 900);
        return F.close(null);
      },
      async done(result, botDelay) {
        await F.ask([{ act: 'done', label: 'Back to your turn', kind: 'primary' }], 'done', botDelay || 1600);
        return F.close(result);
      },
      close(result) {
        rootEl.removeEventListener('keydown', onKey);
        rootEl.classList.add('tb-closed');
        clear(actions);
        return result;
      },
    };
    return F;
  }

  // Curved table print, like the gold lettering on real felt.
  function feltPrint(text) {
    const id = 'tb-arc-' + (++uid);
    return s('svg', { class: 'tb-print', viewBox: '0 0 600 90', 'aria-hidden': 'true', focusable: 'false', preserveAspectRatio: 'xMidYMid meet' }, [
      s('defs', null, s('path', { id, d: 'M40 80 Q300 -6 560 80' })),
      s('text', { class: 'tb-print-text', 'text-anchor': 'middle' }, s('textPath', { href: '#' + id, startOffset: '50%', text })),
    ]);
  }

  function opt(act, label, sub, props) {
    return h('button', Object.assign({ type: 'button', class: 'tb-opt', 'data-act': act, 'aria-pressed': 'false' }, props || {}),
      [h('span', { class: 'tb-opt-l', text: label }), sub ? h('span', { class: 'tb-opt-s', text: sub }) : null]);
  }
  function pressOnly(group, btn) { group.querySelectorAll('[aria-pressed]').forEach((b) => b.setAttribute('aria-pressed', b === btn ? 'true' : 'false')); }

  // =====================================================================================
  // Blackjack against the Croupier
  // =====================================================================================
  function bjTotal(hand) {
    let t = 0, aces = 0;
    hand.forEach((c) => { if (c.r === 14) { aces++; t += 11; } else t += Math.min(c.r, 10); });
    while (t > 21 && aces) { t -= 10; aces--; }
    return { t, soft: aces > 0 && t <= 21 };
  }
  function cardValue(c) { return c.r === 14 ? 11 : Math.min(c.r, 10); }

  async function blackjack(host, ctx) {
    ctx = norm(ctx);
    const { state, pid, E } = ctx;
    const p = E.player(state, pid);
    const F = frame(host, ctx, {
      kind: 'bj', kicker: 'Table one, against the Croupier', title: 'Blackjack',
      rule: 'Get closer to 21 than the dealer without going over. Face cards count 10, aces count 1 or 11. The dealer draws until 17.',
      print: 'Blackjack pays three to two \u00b7 Dealer stands on 17',
    });
    const myPurse = purse(ctx, pid, { you: true });
    F.purses.appendChild(myPurse.el);

    if (!E.canUseTable(state, pid)) return F.leaveOnly('You have already played a table this turn.');
    if (p.chips < 1) return F.leaveOnly('You need at least 1 chip to sit down. Win some on the street first.');

    // --- layout ---
    const dealerHand = h('div', { class: 'tb-hand', role: 'list', 'aria-label': 'The Croupier\u2019s cards' });
    const playerHand = h('div', { class: 'tb-hand', role: 'list', 'aria-label': 'Your cards' });
    const dealerTotal = h('span', { class: 'tb-total', hidden: true });
    const playerTotal = h('span', { class: 'tb-total', hidden: true });
    const stack = h('div', { class: 'tb-stack', style: '--n:0' });
    const spot = h('div', { class: 'tb-betspot' }, [h('span', { class: 'tb-betspot-ring', 'aria-hidden': 'true' }), stack]);
    const betLabel = h('p', { class: 'tb-betspot-l' });
    const croupier = croupierPanel(ctx);
    const picker = h('div', { class: 'tb-picker', role: 'group', 'aria-label': 'Choose your bet' });
    F.stage.appendChild(h('div', { class: 'tb-bj' }, [
      h('div', { class: 'tb-seat tb-seat-dealer' }, [h('p', { class: 'tb-seat-l' }, ['The Croupier', dealerTotal]), dealerHand]),
      h('div', { class: 'tb-mid' }, [h('div', { class: 'tb-bet' }, [spot, betLabel]), croupier.el]),
      picker,
      h('div', { class: 'tb-seat tb-seat-you' }, [playerHand, h('p', { class: 'tb-seat-l' }, ['You', playerTotal])]),
    ]));

    // --- bet ---
    const maxBet = Math.min(3, p.chips);
    let bet = ctx.isBot ? Math.min(maxBet, 2) : 1;
    const pickBtns = [];
    for (let n = 1; n <= 3; n++) {
      const b = h('button', { type: 'button', class: 'tb-chipbtn', 'data-act': 'bet-' + n, 'aria-pressed': String(n === bet), 'aria-label': `Bet ${plural(n, 'chip')}` }, [
        h('span', { class: `tb-chip ${CHIP_TONES[n - 1]} tb-chip-big`, 'aria-hidden': 'true' }, h('span', { class: 'tb-chip-n', text: String(n) })),
        h('span', { class: 'tb-chipbtn-l', text: n > p.chips ? `you have ${p.chips}` : plural(n, 'chip') }),
      ]);
      if (n > p.chips) b.disabled = true;
      b.addEventListener('click', () => { bet = n; pressOnly(picker, b); sfx(ctx, 'chip', { pitch: n }); showBet(); });
      pickBtns.push(b); picker.appendChild(b);
    }
    function showBet() {
      setStack(stack, bet);
      betLabel.textContent = `Your bet: ${plural(bet, 'chip')}`;
      const bj = Math.ceil(bet * 1.5);
      const alarmNow = state.alarm;
      const lines = [
        h('p', null, [h('b', { text: `You put up ${plural(bet, 'chip')}.` }),
          ` Win: you gain ${bet}. A natural 21 on your first two cards: you gain ${bj}. Lose or bust: you lose ${bet}. A tie gives your chips back.`]),
        h('p', { class: 'tb-warn' }, `A bust is loud: it raises the Alarm by 1, from ${alarmNow} to ${Math.min(E.ALARM_LOCKDOWN, alarmNow + 1)} of ${E.ALARM_LOCKDOWN}.`),
        h('p', null, croupierLine(ctx)),
      ];
      F.setStakes(lines);
    }
    showBet();

    const go = await F.ask([
      { act: 'deal', label: 'Deal the cards', kind: 'primary' },
      { act: 'leave', label: 'Leave the table' },
    ], 'deal', 900);
    if (go === 'leave') return F.close(null);
    picker.remove();
    F.lock();
    F.setStakes(h('p', null, [h('b', { text: `${plural(bet, 'chip')} on the felt.` }), ' Hit to draw a card, stand to hold.']));
    sfx(ctx, 'shuffle');
    await wait(ctx, 380);

    // --- deal ---
    const deck = E.shuffle(state, freshDeck());
    let di = 0;
    const me = [], dl = [];
    const deal = async (hand, row, faceUp) => {
      const c = deck[di++];
      hand.push(c);
      const el = cardEl(c, faceUp);
      el.setAttribute('role', 'listitem');
      row.appendChild(el);
      row.style.setProperty('--count', String(hand.length));
      sfx(ctx, 'card');
      await wait(ctx, 320);
      return el;
    };
    const showTotals = (revealDealer) => {
      const pt = bjTotal(me);
      playerTotal.hidden = false;
      playerTotal.textContent = pt.soft && pt.t < 21 ? `${pt.t - 10} or ${pt.t}` : String(pt.t);
      playerTotal.className = 'tb-total' + (pt.t > 21 ? ' tb-total-bust' : pt.t === 21 ? ' tb-total-21' : '');
      dealerTotal.hidden = false;
      const dt = revealDealer ? bjTotal(dl).t : cardValue(dl[0]);
      dealerTotal.textContent = revealDealer ? String(dt) : `shows ${dt}`;
      dealerTotal.className = 'tb-total' + (revealDealer && dt > 21 ? ' tb-total-bust' : '');
    };
    await deal(me, playerHand, true);
    await deal(dl, dealerHand, true);
    await deal(me, playerHand, true);
    const hole = await deal(dl, dealerHand, false);
    showTotals(false);
    F.say(`You hold ${cardName(me[0])} and ${cardName(me[1])}, ${bjTotal(me).t}. The dealer shows ${cardName(dl[0])}.`);

    let outcome = null;
    const pNat = bjTotal(me).t === 21;
    const dNat = bjTotal(dl).t === 21;
    if (pNat) {
      await wait(ctx, 300);
      await flipUp(ctx, hole); showTotals(true);
      outcome = dNat ? 'push' : 'blackjack';
    } else if (dNat) {
      F.setStakes('The Croupier checks the hole card.');
      await wait(ctx, 500);
      await flipUp(ctx, hole); showTotals(true);
      outcome = 'lose';
    } else {
      // --- player's turn ---
      for (;;) {
        const pt = bjTotal(me).t;
        if (pt >= 21) break;
        const act = await F.ask([
          { act: 'hit', label: 'Hit', kind: 'primary', key: 'h' },
          { act: 'stand', label: 'Stand', kind: 'quiet', key: 's' },
        ], () => (E.Bot.hitBlackjack(bjTotal(me).t, cardValue(dl[0])) ? 'hit' : 'stand'), 700);
        if (act === 'stand') break;
        await deal(me, playerHand, true);
        showTotals(false);
        F.say(`You draw ${cardName(me[me.length - 1])}. ${bjTotal(me).t}.`);
      }
      clear(F.actions);
      if (bjTotal(me).t > 21) {
        outcome = 'bust';
        await wait(ctx, 250);
        await flipUp(ctx, hole); showTotals(true);
      } else {
        await flipUp(ctx, hole); showTotals(true);
        while (bjTotal(dl).t < 17) { await deal(dl, dealerHand, true); showTotals(true); }
        const a = bjTotal(me).t, b = bjTotal(dl).t;
        outcome = b > 21 || a > b ? 'win' : a === b ? 'push' : 'lose';
      }
    }

    // --- settle ---
    const alarmBefore = state.alarm;
    const res = E.applyBlackjack(state, pid, bet, outcome);
    const a = bjTotal(me).t, b = bjTotal(dl).t;
    const d = res.chipsDelta;
    const won = outcome === 'win' || outcome === 'blackjack';
    spot.classList.add(won ? 'tb-bet-won' : outcome === 'push' ? 'tb-bet-push' : 'tb-bet-lost');
    if (won) { setStack(stack, Math.min(12, bet + d)); sfx(ctx, 'chips'); }
    await wait(ctx, 160);
    sfx(ctx, outcome === 'blackjack' || outcome === 'win' ? 'win' : outcome === 'bust' ? 'bust' : outcome === 'push' ? 'push' : 'lose');
    if (outcome === 'bust') later(() => sfx(ctx, 'alarm'), beat(ctx, 380));
    myPurse.update();
    croupier.update();

    let word, detail, tone;
    if (outcome === 'blackjack') { word = 'Blackjack'; tone = 'win'; detail = `A natural 21. You win ${plural(d, 'chip')}.`; }
    else if (outcome === 'win') { word = 'You win'; tone = 'win'; detail = b > 21 ? `The dealer busts with ${b}. You win ${plural(d, 'chip')}.` : `Your ${a} beats the dealer\u2019s ${b}. You win ${plural(d, 'chip')}.`; }
    else if (outcome === 'push') { word = 'Push'; tone = 'push'; detail = pNat ? 'You both hit a natural 21. Your chips come back.' : `You both have ${a}. Your chips come back.`; }
    else if (outcome === 'bust') { word = 'Bust'; tone = 'lose'; detail = `You went over with ${a}. You lose ${plural(-d, 'chip')}.`; }
    else { word = 'The House wins'; tone = 'lose'; detail = dNat ? `The dealer has a natural 21. You lose ${plural(-d, 'chip')}.` : `The dealer\u2019s ${b} beats your ${a}. You lose ${plural(-d, 'chip')}.`; }
    const extra = [];
    if (outcome === 'bust') extra.push(`The noise carries. The Alarm rises from ${alarmBefore} to ${state.alarm}.`);
    if (res.knocked && res.knocked.down) extra.push(`Two wins against it. The Croupier powers down, and the Alarm falls to ${state.alarm}.`);
    else if (res.knocked) extra.push(`Two wins against it. The Croupier loses a chip stack, ${state.croupier.stacks} of ${E.STACKS_TO_DOWN}.`);
    else if (won && E.croupierActive(state)) extra.push('One more table win against the Croupier knocks one of its chip stacks.');
    F.showVerdict(tone, word, [detail, ...extra]);
    if (res.knocked) later(() => sfx(ctx, res.knocked.down ? 'power-down' : 'hunt'), beat(ctx, 520));

    let summary;
    if (outcome === 'blackjack') summary = `Blackjack. You won ${plural(d, 'chip')} from the Croupier.`;
    else if (outcome === 'win') summary = `You beat the Croupier and won ${plural(d, 'chip')}.`;
    else if (outcome === 'push') summary = 'A push at blackjack. Your chips came back.';
    else if (outcome === 'bust') summary = `You busted at blackjack and lost ${plural(-d, 'chip')}. The Alarm is at ${state.alarm}.`;
    else summary = `The Croupier beat you at blackjack. You lost ${plural(-d, 'chip')}.`;
    if (res.knocked && res.knocked.down) summary += ' The Croupier powered down.';
    else if (res.knocked) summary += ` The Croupier lost a chip stack (${state.croupier.stacks} of ${E.STACKS_TO_DOWN}).`;
    return F.done({ outcome: res.outcome, chipsDelta: res.chipsDelta, knocked: res.knocked, summary });
  }

  function croupierLine(ctx) {
    const { state, E } = ctx;
    const c = state.croupier;
    if (c.down) return 'The Croupier is powered down. Wins here only pay chips now.';
    if (!E.croupierActive(state)) return 'The Croupier is still asleep. Once it wakes, every 2 table wins against it knock one of its chip stacks.';
    const next = c.wins % 2 === 1 ? 'Your next win knocks a stack.' : 'Two more wins knock a stack.';
    return `The Croupier is awake. Every 2 table wins against it knock one of its ${E.STACKS_TO_DOWN} chip stacks. ${next} Knocked so far: ${c.stacks} of ${E.STACKS_TO_DOWN}.`;
  }
  function croupierPanel(ctx) {
    const { state, E } = ctx;
    const el = h('div', { class: 'tb-croupier', role: 'group' });
    function render() {
      clear(el);
      const c = state.croupier;
      const mode = c.down ? 'down' : E.croupierActive(state) ? 'awake' : 'asleep';
      el.className = 'tb-croupier tb-croupier-' + mode;
      el.setAttribute('aria-label', `The Croupier is ${mode === 'down' ? 'powered down' : mode}. Chip stacks knocked: ${c.stacks} of ${E.STACKS_TO_DOWN}.`);
      const pips = [];
      for (let i = 0; i < E.STACKS_TO_DOWN; i++) pips.push(h('span', { class: 'tb-pip' + (i < c.stacks ? ' tb-pip-off' : ''), 'aria-hidden': 'true' }));
      el.appendChild(h('span', { class: 'tb-croupier-l', 'aria-hidden': 'true', text: mode === 'down' ? 'Croupier down' : mode === 'awake' ? 'Croupier awake' : 'Croupier asleep' }));
      el.appendChild(h('span', { class: 'tb-pips', 'aria-hidden': 'true' }, pips));
      if (mode === 'awake') el.appendChild(h('span', { class: 'tb-croupier-s', 'aria-hidden': 'true', text: `wins ${c.wins % 2} of 2` }));
    }
    render();
    return { el, update: render };
  }

  // =====================================================================================
  // High Table: family against family, one card each, swap once
  // =====================================================================================
  const STAKE_KEYS = [
    { key: 'c1', kind: 'chips', n: 1, label: '1 chip' },
    { key: 'c2', kind: 'chips', n: 2, label: '2 chips' },
    { key: 'c3', kind: 'chips', n: 3, label: '3 chips' },
    { key: 'bag', kind: 'bag', label: 'A bag' },
    { key: 'page', kind: 'page', label: 'A Ledger page' },
  ];
  function stakeReason(a, b, sk) {
    if (sk.kind === 'chips') {
      if (a.chips < sk.n) return `you have ${a.chips}`;
      if (b.chips < sk.n) return `they have ${b.chips}`;
      return null;
    }
    const f = sk.kind === 'bag' ? 'bags' : 'pages';
    const what = sk.kind === 'bag' ? 'bags' : 'pages';
    if (a[f] < 1 && b[f] < 1) return `neither of you has ${what}`;
    if (a[f] < 1) return `you have no ${what}`;
    if (b[f] < 1) return `they have no ${what}`;
    return null;
  }
  function stakeWords(st) { return st.kind === 'chips' ? plural(st.n, 'chip') : st.kind === 'bag' ? 'a bag' : 'a Ledger page'; }

  async function highTable(host, ctx) {
    ctx = norm(ctx);
    const { state, pid, E } = ctx;
    const me = E.player(state, pid);
    const F = frame(host, ctx, {
      kind: 'ht', kicker: 'Table two, family against family', title: 'High Table',
      rule: 'You and a rival put up the same stake. Each of you draws one card. You may swap yours once. The high card takes both stakes.',
      print: 'High card takes all \u00b7 Ties feed the House',
    });
    const myPurse = purse(ctx, pid, { you: true });
    F.purses.appendChild(myPurse.el);
    let rivalPurse = null;

    if (!E.canUseTable(state, pid)) return F.leaveOnly('You have already played a table this turn.');
    const rivals = state.players.filter((o) => o.id !== pid);
    const playable = rivals.filter((o) => E.highTableStakeOptions(state, pid, o.id).length);
    if (!playable.length) {
      return F.leaveOnly(rivals.length
        ? 'Nobody can match a stake with you right now. A duel needs you both to hold chips, a bag or a Ledger page.'
        : 'There is nobody to challenge.');
    }

    let rival = null, stake = null;
    const rivalRow = h('div', { class: 'tb-opts tb-rivals', role: 'group', 'aria-label': 'Choose a rival' });
    const stakeRow = h('div', { class: 'tb-opts tb-stakes-row', role: 'group', 'aria-label': 'Choose the stake' });
    const setup = h('div', { class: 'tb-setup' }, [
      h('p', { class: 'tb-step', text: 'Pick a rival' }), rivalRow,
      h('p', { class: 'tb-step', text: 'Pick the stake' }), stakeRow,
    ]);
    F.stage.appendChild(setup);

    rivals.forEach((o) => {
      const can = E.highTableStakeOptions(state, pid, o.id).length > 0;
      const b = h('button', { type: 'button', class: 'tb-opt tb-opt-rival', 'data-act': 'rival-' + o.id, 'aria-pressed': 'false', style: `--tb-fam: var(--${o.fam})` }, [
        token(E, o),
        h('span', { class: 'tb-opt-l', text: E.FAMILIES[o.fam].name }),
        h('span', { class: 'tb-opt-s', text: can ? `${plural(o.chips, 'chip')}, ${plural(o.bags, 'bag')}, ${plural(o.pages, 'page')}` : 'cannot match any stake' }),
      ]);
      if (!can) b.disabled = true;
      b.addEventListener('click', () => { pressOnly(rivalRow, b); sfx(ctx, 'click'); chooseRival(o); });
      rivalRow.appendChild(b);
    });

    function chooseRival(o) {
      rival = o;
      const options = E.highTableStakeOptions(state, pid, o.id);
      clear(stakeRow);
      stake = null;
      STAKE_KEYS.forEach((sk) => {
        const match = options.find((x) => x.kind === sk.kind && (sk.kind !== 'chips' || x.n === sk.n));
        const why = match ? null : stakeReason(me, o, sk);
        const b = opt('stake-' + sk.key, sk.label, why || 'you each stake this', null);
        if (!match) { b.disabled = true; b.classList.add('tb-opt-off'); }
        b.addEventListener('click', () => { stake = match; pressOnly(stakeRow, b); sfx(ctx, 'chip'); showStakes(); });
        stakeRow.appendChild(b);
        if (match && !stake) { stake = match; b.setAttribute('aria-pressed', 'true'); }
      });
      if (rivalPurse) rivalPurse.el.remove();
      rivalPurse = purse(ctx, o.id, { rival: true });
      F.purses.appendChild(rivalPurse.el);
      showStakes();
    }
    function showStakes() {
      if (!rival || !stake) { F.setStakes('Pick a rival and a stake.'); return; }
      const rn = E.FAMILIES[rival.fam].name;
      const tie = stake.kind === 'page' ? 'A tie puts both pages back on Venn\u2019s table.' : 'A tie sends both stakes to the House.';
      F.setStakes([
        h('p', null, [h('b', { text: `You and ${rn} each put up ${stakeWords(stake)}.` }), ` High card takes both. ${tie}`]),
        h('p', { class: 'tb-warn' }, `Friends fleecing friends: Trust drops by 1 either way, from ${state.trust} to ${Math.max(0, state.trust - 1)}.`),
      ]);
    }
    // default: the first rival who can play
    const defBtn = rivalRow.querySelector(`[data-act="rival-${playable[0].id}"]`);
    pressOnly(rivalRow, defBtn);
    chooseRival(playable[0]);
    if (ctx.isBot) {
      const st = E.standings(state).find((o) => o.id !== pid && E.highTableStakeOptions(state, pid, o.id).length);
      if (st) { pressOnly(rivalRow, rivalRow.querySelector(`[data-act="rival-${st.id}"]`)); chooseRival(st); }
    }

    const go = await F.ask([
      { act: 'draw', label: 'Draw your card', kind: 'primary' },
      { act: 'leave', label: 'Leave the table' },
    ], 'draw', 900);
    if (go === 'leave') return F.close(null);
    F.lock();
    setup.remove();
    const rn = E.FAMILIES[rival.fam].name;

    // --- the duel ---
    const mySlot = h('div', { class: 'tb-duel-slot' });
    const theirSlot = h('div', { class: 'tb-duel-slot' });
    const pot = h('div', { class: 'tb-pot' });
    F.stage.appendChild(h('div', { class: 'tb-duel' }, [
      h('div', { class: 'tb-duel-side' }, [h('p', { class: 'tb-seat-l' }, [token(E, me), ' You']), mySlot]),
      h('div', { class: 'tb-duel-mid' }, [h('span', { class: 'tb-vs', text: 'vs' }), pot]),
      h('div', { class: 'tb-duel-side' }, [h('p', { class: 'tb-seat-l' }, [token(E, rival), ' ' + rn]), theirSlot]),
    ]));
    // stakes into the pot
    pot.appendChild(potStake(stake));
    sfx(ctx, stake.kind === 'chips' ? 'chips' : 'chip');
    sfx(ctx, 'shuffle');
    await wait(ctx, 380);

    const deck = E.shuffle(state, freshDeck());
    let di = 0;
    let mine = deck[di++];
    const theirs = deck[di++];
    let myEl = cardEl(mine, true);
    mySlot.appendChild(myEl); sfx(ctx, 'card');
    await wait(ctx, 300);
    const theirEl = cardEl(theirs, false);
    theirSlot.appendChild(theirEl); sfx(ctx, 'card');
    await wait(ctx, 320);
    F.say(`You drew ${cardName(mine)}.`);

    const odds = (r) => `Your ${rankName(r)} is higher than ${r - 2} of the 13 ranks and lower than ${14 - r}.`;
    F.setStakes([
      h('p', null, [h('b', { text: odds(mine.r) }), ' Ranks run 2 to 10, then Jack, Queen, King, Ace.']),
      h('p', null, 'Hold keeps this card. Swap throws it away for the next card off the deck, and you must keep that one.'),
    ]);
    const choice = await F.ask([
      { act: 'hold', label: 'Hold', kind: 'primary', key: 'h' },
      { act: 'swap', label: 'Swap once', kind: 'quiet', key: 's' },
    ], () => (mine.r >= 8 ? 'hold' : 'swap'), 900);
    if (choice === 'swap') {
      myEl.classList.add('tb-discard');
      sfx(ctx, 'card', { pitch: -3 });
      await wait(ctx, 300);
      myEl.remove();
      mine = deck[di++];
      myEl = cardEl(mine, true);
      mySlot.appendChild(myEl); sfx(ctx, 'card');
      await wait(ctx, 340);
      F.say(`You swap and draw ${cardName(mine)}.`);
    }
    F.setStakes(h('p', null, [h('b', { text: `Your card: ${cardName(mine)}.` }), ` Now ${rn} turns theirs.`]));
    sfx(ctx, 'heartbeat');
    await wait(ctx, 650);
    await flipUp(ctx, theirEl);

    const trustBefore = state.trust;
    const res = E.applyHighTable(state, pid, rival.id, stake, mine.r, theirs.r);
    const label = res.label;
    myPurse.update(); rivalPurse.update();
    let word, tone, detail, summary;
    if (res.winner === pid) {
      word = 'You take it'; tone = 'win'; myEl.classList.add('tb-card-win');
      detail = `Your ${rankName(mine.r)} beats their ${rankName(theirs.r)}. You take ${label} from ${rn}.`;
      summary = `You beat ${rn} at the High Table and took ${label}.`;
      pot.classList.add('tb-pot-mine'); sfx(ctx, stake.kind === 'page' ? 'page' : 'win');
    } else if (res.winner) {
      word = `${rn} take it`; tone = 'lose'; theirEl.classList.add('tb-card-win');
      detail = `Their ${rankName(theirs.r)} beats your ${rankName(mine.r)}. You lose ${label}.`;
      summary = `${rn} beat you at the High Table and took ${label}.`;
      pot.classList.add('tb-pot-theirs'); sfx(ctx, 'lose');
    } else {
      word = 'A tie'; tone = 'push';
      detail = stake.kind === 'page'
        ? `Both ${rankName(mine.r)}s. You each lose a page, and both go back on Venn\u2019s table.`
        : `Both ${rankName(mine.r)}s. The House keeps both stakes: you each lose ${label}.`;
      summary = `You tied ${rn} at the High Table. The House kept ${label} from each of you.`;
      pot.classList.add('tb-pot-house'); sfx(ctx, 'push');
    }
    F.showVerdict(tone, word, [detail, `Trust drops from ${trustBefore} to ${state.trust}.`]);
    return F.done({ winner: res.winner, label: res.label, summary });
  }
  function potStake(stake) {
    if (stake.kind === 'chips') {
      const st = h('div', { class: 'tb-stack tb-stack-sm' });
      setStack(st, stake.n * 2);
      return h('div', { class: 'tb-pot-in' }, [st, h('span', { class: 'tb-pot-l', text: `${stake.n * 2} chips in` })]);
    }
    return h('div', { class: 'tb-pot-in' }, [
      h('span', { class: 'tb-pot-icons' }, [icon(stake.kind === 'bag' ? 'bag' : 'page'), icon(stake.kind === 'bag' ? 'bag' : 'page')]),
      h('span', { class: 'tb-pot-l', text: stake.kind === 'bag' ? '2 bags in' : '2 pages in' }),
    ]);
  }

  // =====================================================================================
  // Desperation Wheel: 13 pockets, 0 green, odd red, even black
  // =====================================================================================
  const WHEEL_ORDER = [0, 7, 2, 11, 4, 9, 6, 1, 10, 3, 12, 5, 8]; // alternating colors around the wheel
  const WC = 160, R_RIM = 156, R_TRACK_O = 146, R_TRACK_I = 122, R_PK_O = 120, R_PK_I = 82, R_NUM = 108, R_BALL_TRACK = 134, R_BALL_REST = 92;
  const SLICE = 360 / WHEEL_ORDER.length;
  function polar(r, deg) { const a = (deg * Math.PI) / 180; return [WC + r * Math.sin(a), WC - r * Math.cos(a)]; }
  function fx(n) { return Math.round(n * 100) / 100; }
  function wedge(r1, r2, a1, a2) {
    const [x1, y1] = polar(r2, a1), [x2, y2] = polar(r2, a2), [x3, y3] = polar(r1, a2), [x4, y4] = polar(r1, a1);
    return `M${fx(x1)} ${fx(y1)}A${r2} ${r2} 0 0 1 ${fx(x2)} ${fx(y2)}L${fx(x3)} ${fx(y3)}A${r1} ${r1} 0 0 0 ${fx(x4)} ${fx(y4)}Z`;
  }
  function buildWheel(E) {
    const gid = 'tb-wg-' + (++uid);
    const rotor = s('g', { class: 'tb-rotor', transform: `rotate(0 ${WC} ${WC})` });
    const pockets = {};
    WHEEL_ORDER.forEach((n, i) => {
      const a = i * SLICE;
      const col = E.pocketColor(n);
      const g = s('g', { class: `tb-pk tb-pk-${col}` });
      g.appendChild(s('path', { class: 'tb-pk-fill', d: wedge(R_PK_I, R_PK_O, a - SLICE / 2, a + SLICE / 2) }));
      const [tx, ty] = polar(R_NUM, a);
      g.appendChild(s('text', { class: 'tb-pk-num', x: fx(tx), y: fx(ty), 'text-anchor': 'middle', 'dominant-baseline': 'central', transform: `rotate(${fx(a)} ${fx(tx)} ${fx(ty)})`, text: String(n) }));
      pockets[n] = g;
      rotor.appendChild(g);
    });
    // frets between pockets
    WHEEL_ORDER.forEach((n, i) => {
      const a = i * SLICE + SLICE / 2;
      const [x1, y1] = polar(R_PK_I, a), [x2, y2] = polar(R_PK_O, a);
      rotor.appendChild(s('line', { class: 'tb-fret', x1: fx(x1), y1: fx(y1), x2: fx(x2), y2: fx(y2) }));
    });
    // cone and turret
    rotor.appendChild(s('circle', { class: 'tb-cone', cx: WC, cy: WC, r: R_PK_I, fill: `url(#${gid}c)` }));
    for (let i = 0; i < 4; i++) {
      const [x1, y1] = polar(18, i * 90 + 45), [x2, y2] = polar(R_PK_I - 10, i * 90 + 45);
      rotor.appendChild(s('line', { class: 'tb-spoke', x1: fx(x1), y1: fx(y1), x2: fx(x2), y2: fx(y2) }));
      rotor.appendChild(s('circle', { class: 'tb-spoke-end', cx: fx(x2), cy: fx(y2), r: 4 }));
    }
    rotor.appendChild(s('circle', { class: 'tb-turret', cx: WC, cy: WC, r: 18 }));
    rotor.appendChild(s('circle', { class: 'tb-turret-cap', cx: WC, cy: WC, r: 7 }));

    const deflectors = [];
    for (let i = 0; i < 8; i++) {
      const [x, y] = polar((R_TRACK_O + R_TRACK_I) / 2, i * 45 + 22.5);
      deflectors.push(s('rect', { class: 'tb-deflector', x: fx(x - 3), y: fx(y - 3), width: 6, height: 6, transform: `rotate(${i * 45 + 67.5} ${fx(x)} ${fx(y)})` }));
    }
    const defs = s('defs', null, [
      s('radialGradient', { id: gid + 'r', cx: '50%', cy: '40%', r: '62%' }, [
        s('stop', { offset: '0%', class: 'tb-stop-hi' }), s('stop', { offset: '78%', class: 'tb-stop-mid' }), s('stop', { offset: '100%', class: 'tb-stop-lo' }),
      ]),
      s('radialGradient', { id: gid + 'c', cx: '45%', cy: '38%', r: '70%' }, [
        s('stop', { offset: '0%', class: 'tb-stop-felt-hi' }), s('stop', { offset: '100%', class: 'tb-stop-felt-lo' }),
      ]),
    ]);
    const [bx, by] = polar(R_BALL_TRACK, 0);
    const ball = s('circle', { class: 'tb-ball', cx: fx(bx), cy: fx(by), r: 6.2 });
    const ballShine = s('circle', { class: 'tb-ball-shine', cx: fx(bx - 1.8), cy: fx(by - 1.8), r: 2 });
    const svg = s('svg', { class: 'tb-wheel-svg', viewBox: '0 0 320 320', role: 'img', 'aria-label': 'The Desperation Wheel, waiting', focusable: 'false' }, [
      defs,
      s('circle', { class: 'tb-rim', cx: WC, cy: WC, r: R_RIM, fill: `url(#${gid}r)` }),
      s('circle', { class: 'tb-rim-line', cx: WC, cy: WC, r: R_TRACK_O + 1 }),
      s('circle', { class: 'tb-track', cx: WC, cy: WC, r: (R_TRACK_O + R_TRACK_I) / 2, 'stroke-width': R_TRACK_O - R_TRACK_I }),
      ...deflectors,
      rotor,
      s('circle', { class: 'tb-rim-line', cx: WC, cy: WC, r: R_PK_O + 1 }),
      ball, ballShine,
    ]);
    let rot = 0;
    function placeBall(r, deg) {
      const [x, y] = polar(r, deg);
      ball.setAttribute('cx', fx(x)); ball.setAttribute('cy', fx(y));
      ballShine.setAttribute('cx', fx(x - 1.8)); ballShine.setAttribute('cy', fx(y - 1.8));
    }
    function setRot(deg) { rot = deg; rotor.setAttribute('transform', `rotate(${fx(deg)} ${WC} ${WC})`); }
    return { svg, pockets, placeBall, setRot, getRot: () => rot };
  }

  async function spinWheel(ctx, W, pocket) {
    const idx = WHEEL_ORDER.indexOf(pocket);
    const pocketAngle = idx * SLICE;
    const start = W.getRot();
    const final = start + 720 + idx * 11 + 40; // deterministic flourish, no extra randomness
    const RELATIVE = 360 * 3 + 200; // ball laps the rotor this far, counter-clockwise
    const DROP_START = 0.55, SETTLE = 0.84;
    let lastSlot = null, lastTick = -1, dropped = false;
    sfx(ctx, 'spin');
    await tween(ctx, 3300, (t) => {
      const wheel = start + (final - start) * easeOutCubic(t);
      const u = Math.min(1, t / SETTLE);
      const rel = pocketAngle + RELATIVE * (1 - easeOutQuart(u));
      let r = R_BALL_TRACK;
      if (t >= SETTLE) r = R_BALL_REST;
      else if (t > DROP_START) {
        const v = (t - DROP_START) / (SETTLE - DROP_START);
        r = R_BALL_TRACK + (R_BALL_REST - R_BALL_TRACK) * easeInOut(v) + Math.sin(v * Math.PI * 3) * (1 - v) * 7;
        if (!dropped) { dropped = true; sfx(ctx, 'ball'); }
      }
      W.setRot(wheel);
      W.placeBall(r, wheel + rel);
      // tick each time the ball crosses a fret, throttled by elapsed fraction
      const slot = Math.floor((rel + SLICE / 2) / SLICE);
      if (lastSlot !== null && slot !== lastSlot && t - lastTick > 0.022 && t < SETTLE + 0.04) { lastTick = t; sfx(ctx, 'tick', { volume: 0.5 }); }
      lastSlot = slot;
    });
    W.setRot(final);
    W.placeBall(R_BALL_REST, final + pocketAngle);
  }

  async function wheel(host, ctx) {
    ctx = norm(ctx);
    const { state, pid, E } = ctx;
    const p = E.player(state, pid);
    const F = frame(host, ctx, {
      kind: 'wh', kicker: 'Table three, for the desperate', title: 'Desperation Wheel',
      rule: 'Stake something you cannot afford to lose and call red or black. Thirteen pockets: six red, six black, and a green zero that belongs to the House.',
    });
    const myPurse = purse(ctx, pid, { you: true, holdings: true });
    F.purses.appendChild(myPurse.el);
    if (!E.canUseTable(state, pid)) return F.leaveOnly('You have already played a table this turn.');
    const options = E.wheelStakeOptions(state, pid);
    if (!options.length) return F.leaveOnly('The Wheel only takes a Holding or 2 bags, and you have neither left to stake.');

    const W = buildWheel(E);
    const readout = h('p', { class: 'tb-readout', 'aria-hidden': 'true' });
    F.stage.appendChild(h('div', { class: 'tb-wheel' }, [h('div', { class: 'tb-wheel-bowl' }, W.svg), readout]));

    let stake = null, bet = null;
    const stakeRow = h('div', { class: 'tb-opts', role: 'group', 'aria-label': 'Choose your stake' });
    const betRow = h('div', { class: 'tb-opts tb-colors', role: 'group', 'aria-label': 'Choose a color' });
    const setup = h('div', { class: 'tb-setup' }, [
      h('p', { class: 'tb-step', text: 'Pick your stake' }), stakeRow,
      h('p', { class: 'tb-step', text: 'Call a color' }), betRow,
    ]);
    F.stage.appendChild(setup);
    const stakeName = (o) => (o.kind === 'bags' ? '2 bags' : o.id === 'relative' ? `Blood: ${E.RELATIVES[p.fam]}` : E.HOLDINGS[o.id].name);
    options.forEach((o) => {
      const key = o.kind === 'bags' ? 'bags' : o.id;
      const sub = o.kind === 'bags' ? `you have ${p.bags}` : E.HOLDINGS[o.id].lostText;
      const b = opt('stake-' + key, stakeName(o), sub);
      b.addEventListener('click', () => { stake = o; pressOnly(stakeRow, b); sfx(ctx, 'chip'); refresh(); });
      stakeRow.appendChild(b);
    });
    let spinBtn = null;
    ['red', 'black'].forEach((c) => {
      const b = h('button', { type: 'button', class: `tb-opt tb-color tb-color-${c}`, 'data-act': 'bet-' + c, 'aria-pressed': 'false' }, [
        h('span', { class: 'tb-swatch', 'aria-hidden': 'true' }),
        h('span', { class: 'tb-opt-l', text: c === 'red' ? 'Red' : 'Black' }),
        h('span', { class: 'tb-opt-s', text: c === 'red' ? 'odd pockets, 6 of 13' : 'even pockets, 6 of 13' }),
      ]);
      b.addEventListener('click', () => { bet = c; pressOnly(betRow, b); sfx(ctx, 'click'); refresh(); });
      betRow.appendChild(b);
    });
    function refresh() {
      if (spinBtn) spinBtn.disabled = !(stake && bet);
      if (!stake || !bet) { F.setStakes(stake ? 'Now call red or black.' : 'Choose what to stake, then call a color. Nothing is at risk until you spin.'); return; }
      const lost = E.lostHoldings(p);
      const prize = !lost.length ? 'and 2 bags' : lost[0] === 'relative' ? `and bring ${E.RELATIVES[p.fam]} home` : `and get your ${E.HOLDINGS[lost[0]].name} back`;
      const what = stake.kind === 'bags' ? '2 bags' : `your ${E.HOLDINGS[stake.id].name}`;
      const other = bet === 'red' ? 'black' : 'red';
      F.setStakes([
        h('p', null, [h('b', { text: `You stake ${what} on ${bet}.` }), ` If the ball lands ${bet}, you win 6 chips ${prize}.`]),
        h('p', { class: 'tb-warn' }, `If it lands ${other} or on the green 0, ${what} ${stake.kind === 'bags' ? 'are' : 'is'} gone.` +
          (stake.kind === 'holding' ? ` ${E.HOLDINGS[stake.id].lostText}` : '')),
      ]);
    }
    if (ctx.isBot) {
      const pickO = options.find((o) => o.kind === 'bags') || options[options.length - 1];
      const key = pickO.kind === 'bags' ? 'bags' : pickO.id;
      stake = pickO; pressOnly(stakeRow, stakeRow.querySelector(`[data-act="stake-${key}"]`));
      bet = E.rng(state) < 0.5 ? 'red' : 'black'; pressOnly(betRow, betRow.querySelector(`[data-act="bet-${bet}"]`));
    }
    const asked = F.ask([
      { act: 'spin', label: 'Spin the Wheel', kind: 'danger', disabled: !(stake && bet), ref: (b) => { spinBtn = b; } },
      { act: 'leave', label: 'Leave the table' },
    ], 'spin', 1000);
    refresh();
    const go = await asked;
    if (go === 'leave') return F.close(null);
    F.lock();
    setup.remove();
    const what = stake.kind === 'bags' ? '2 bags' : `your ${E.HOLDINGS[stake.id].name}`;
    F.setStakes(h('p', null, [h('b', { text: `${what.charAt(0).toUpperCase() + what.slice(1)} on ${bet}.` }), ' The ball is in play.']));
    W.svg.setAttribute('aria-label', 'The Desperation Wheel, spinning');

    const pocket = Math.floor(E.rng(state) * 13);
    await spinWheel(ctx, W, pocket);
    const color = E.pocketColor(pocket);
    W.pockets[pocket].classList.add('tb-pk-hit');
    W.svg.setAttribute('aria-label', `The ball settles on ${color} ${pocket}`);
    readout.className = `tb-readout tb-readout-${color}`;
    readout.textContent = `${color.charAt(0).toUpperCase() + color.slice(1)} ${pocket}`;
    await wait(ctx, 380);

    const res = E.applyWheel(state, pid, stake, bet, pocket);
    myPurse.update();
    const where = `${color.charAt(0).toUpperCase() + color.slice(1)} ${pocket}`;
    let summary;
    if (res.won) {
      sfx(ctx, 'win'); later(() => sfx(ctx, 'chips'), beat(ctx, 300));
      const back = res.restored ? (res.restored === 'relative' ? `you bring ${E.RELATIVES[p.fam]} home` : `your ${E.HOLDINGS[res.restored].name} is yours again`) : 'you take 2 bags';
      F.showVerdict('win', where, [`You called it. You win 6 chips, and ${back}.`]);
      summary = `The Wheel landed ${color} ${pocket}. You won 6 chips` + (res.restored ? ` and got your ${E.HOLDINGS[res.restored].name} back.` : ' and 2 bags.');
    } else {
      sfx(ctx, 'lose');
      const lostLine = res.lost === 'bags' ? 'You lose 2 bags.' : `You lose your ${E.HOLDINGS[res.lost].name}. ${E.HOLDINGS[res.lost].lostText}`;
      F.showVerdict('lose', where, [color === 'green' ? `The green zero. The House takes it. ${lostLine}` : lostLine]);
      summary = `The Wheel landed ${color} ${pocket}. You lost ${res.lost === 'bags' ? '2 bags' : 'your ' + E.HOLDINGS[res.lost].name}.`;
    }
    return F.done({ won: res.won, pocket: res.pocket, color: res.color, restored: res.restored, lost: res.lost, chipsDelta: res.chipsDelta, summary }, 2000);
  }

  VN.Tables = {
    blackjack, highTable, wheel,
    // exposed for tests and the UI's own previews; not part of the gameplay contract
    _bjTotal: bjTotal, _wheelOrder: WHEEL_ORDER.slice(),
  };
})(typeof window !== 'undefined' ? window : globalThis);
