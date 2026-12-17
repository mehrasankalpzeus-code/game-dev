// Vault Night: rules engine. Pure state + actions, no DOM.
// Every function that changes the game takes the state object and mutates it,
// and returns a small "result" object the UI can animate or narrate.
// Randomness only comes from rng(state) so a saved state replays the same way.
(function (root) {
  const VN = (root.VN = root.VN || {});

  // ---------- constants ----------
  const FAMILIES = {
    velvet: { id: 'velvet', name: 'Velvet Hands', suit: '♥', color: '#e0567a',
      perk: 'Silver tongue', perkText: 'Your side of a pact costs you nothing.' },
    rust: { id: 'rust', name: 'Rust Saints', suit: '♦', color: '#e09a3a',
      perk: 'Iron hull', perkText: 'A Ram only costs you 1 speed, not 3.' },
    choir: { id: 'choir', name: 'Quiet Choir', suit: '♠', color: '#4fc3c0',
      perk: 'Loaded die', perkText: 'Your first nudge on each event roll is free.' },
    lantern: { id: 'lantern', name: 'Lantern Street', suit: '♣', color: '#9bd06a',
      perk: 'Deep pockets', perkText: 'Your first 3 bags never slow you down.' },
  };
  const FAMILY_ORDER = ['velvet', 'rust', 'choir', 'lantern'];

  const POWERUPS = {
    boost: { id: 'boost', name: 'Boost', text: '+4 speed this race.' },
    ram: { id: 'ram', name: 'Ram', text: 'A rival loses 3 speed. Finish ahead of them and steal a bag.' },
    smoke: { id: 'smoke', name: 'Smoke', text: 'Take the Lit route without raising the Alarm.' },
  };
  const POWERUP_IDS = ['boost', 'ram', 'smoke'];
  const MAX_POWERUPS = 2;

  const HOLDINGS = {
    relative: { id: 'relative', name: 'Blood', lostText: 'If they are still missing at dawn, you lose 3 from your score.' },
    safehouse: { id: 'safehouse', name: 'Safehouse', lostText: 'Without it you race 1 slower every leg.' },
    business: { id: 'business', name: 'Business', lostText: 'Without it you earn no chip each leg.' },
  };
  const HOLDING_IDS = ['relative', 'safehouse', 'business'];

  const RELATIVES = {
    velvet: 'their sister Mara', rust: 'old Father Tull', choir: 'the twins', lantern: 'their nephew Ade',
  };

  const LEGS = 5;
  const BREAK_AFTER_LEG = 2;
  const ALARM_WAKE = 5;
  const ALARM_LOCKDOWN = 10;
  const STACKS_TO_DOWN = 3;
  const PAGES_TOTAL = 5;
  const PAGES_TO_OWN = 3;
  const RAT_FOR_SELLOUT = 3;

  const REASONS = [
    'Their daughter\u2019s name is written in the Ledger. Venn promised to tear that page out.',
    'Venn holds the deed to their mother\u2019s house, and the eviction is signed for dawn.',
    'They owe the House a debt that chips will never cover.',
    'The Croupier promised to erase their brother\u2019s file from every page.',
  ];

  // d100 event bands. lo..hi inclusive.
  const EVENTS = [
    { id: 'drill', lo: 1, hi: 15, name: 'Lockdown drill', text: 'Sirens test the vault doors. The Alarm rises by 2.' },
    { id: 'tax', lo: 16, hi: 30, name: 'Venn\u2019s tax', text: 'The richest family pays the House 2 chips.' },
    { id: 'cut', lo: 31, hi: 45, name: 'Power cut', text: 'The lights fail. Next race, the Lit route raises no Alarm.' },
    { id: 'flood', lo: 46, hi: 60, name: 'Coin flood', text: 'A slot bank jams open. Every family gains 2 chips.' },
    { id: 'shuffle', lo: 61, hi: 75, name: 'Shuffle', text: 'The first and last finisher swap their power-ups.' },
    { id: 'double', lo: 76, hi: 90, name: 'Double or nothing', text: 'Venn takes pity. The last finisher gets a free Boost.' },
    { id: 'keycard', lo: 91, hi: 100, name: 'Stolen keycard', text: 'One family finds a shortcut: +5 speed next race.' },
  ];

  const BREAK_CARDS = {
    bust: { id: 'bust', name: 'The Bust', text: 'Nobody trusts anybody, and it shows. Guards sweep the floor: every family drops a bag, and the Croupier hunts harder.', path: 'long' },
    taking: { id: 'taking', name: 'The Taking', text: 'The Croupier\u2019s men take someone from the richest family. They will not come home unless that family wins them back.', path: 'long' },
    offer: { id: 'offer', name: 'Venn\u2019s Offer', text: 'The families are getting along. Venn sends champagne and 2 chips to every table, and one guest takes a quiet phone call.', path: 'clean' },
  };

  // ---------- rng ----------
  function rng(state) {
    // mulberry32, state.rngState is a uint32
    let t = (state.rngState = (state.rngState + 0x6d2b79f5) >>> 0);
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  }
  function roll(state, sides) { return 1 + Math.floor(rng(state) * sides); }
  function pick(state, arr) { return arr[Math.floor(rng(state) * arr.length)]; }
  function shuffle(state, arr) {
    const a = arr.slice();
    for (let i = a.length - 1; i > 0; i--) { const j = Math.floor(rng(state) * (i + 1)); [a[i], a[j]] = [a[j], a[i]]; }
    return a;
  }

  // ---------- helpers ----------
  function player(state, id) { return state.players.find((p) => p.id === id); }
  function fam(p) { return FAMILIES[p.fam]; }
  function log(state, text, kind) { state.log.push({ leg: state.leg, text, kind: kind || 'info' }); }
  function clamp(v, lo, hi) { return Math.max(lo, Math.min(hi, v)); }
  function trustZone(state) { return state.trust <= 2 ? 'cold' : state.trust >= 7 ? 'cozy' : 'uneasy'; }
  function croupierActive(state) { return state.croupier.awake && !state.croupier.down; }
  function lostHoldings(p) { return HOLDING_IDS.filter((h) => !p.holdings[h]); }
  function heldHoldings(p) { return HOLDING_IDS.filter((h) => p.holdings[h]); }

  function take(p) { return p.bags + Math.floor(p.chips / 3); }
  function score(p) { return p.pages * 4 + take(p) - (p.holdings.relative ? 0 : 3); }
  function leader(state) {
    // highest score; ties go to most pages, then earliest seat
    return state.players.slice().sort((a, b) => score(b) - score(a) || b.pages - a.pages || a.seat - b.seat)[0];
  }
  function standings(state) {
    return state.players.slice().sort((a, b) => score(b) - score(a) || b.pages - a.pages || a.seat - b.seat);
  }

  function addAlarm(state, n, why) {
    if (!n) return;
    const before = state.alarm;
    state.alarm = clamp(state.alarm + n, 0, ALARM_LOCKDOWN);
    if (state.alarm !== before && why) log(state, `${why} Alarm ${before} \u2192 ${state.alarm}.`, 'alarm');
  }
  function addTrust(state, n, why) {
    if (!n) return;
    const before = state.trust;
    state.trust = clamp(state.trust + n, 0, 10);
    if (state.trust !== before && why) log(state, `${why} Trust ${before} \u2192 ${state.trust}.`, 'trust');
  }
  function givePowerup(state, p, id) {
    if (p.powerups.length >= MAX_POWERUPS) return false;
    p.powerups.push(id || pick(state, POWERUP_IDS));
    return true;
  }
  function knockStack(state, why) {
    if (!croupierActive(state)) return null;
    state.croupier.stacks += 1;
    log(state, `${why} The Croupier loses a chip stack (${state.croupier.stacks} of ${STACKS_TO_DOWN}).`, 'croupier');
    if (state.croupier.stacks >= STACKS_TO_DOWN) return powerDown(state);
    return { knocked: true };
  }
  function powerDown(state) {
    state.croupier.down = true;
    const before = state.alarm;
    state.alarm = Math.max(0, state.alarm - 3);
    const helpers = state.players.filter((p) => p.pactsWhileAwake > 0);
    helpers.forEach((p) => { p.bags += 2; });
    log(state, `The Croupier powers down. Alarm ${before} \u2192 ${state.alarm}.` +
      (helpers.length ? ` Families who made pacts while it hunted take 2 bags each: ${helpers.map((p) => fam(p).name).join(', ')}.` : ''), 'croupier');
    return { knocked: true, down: true, helpers: helpers.map((p) => p.id) };
  }
  function wake(state, why) {
    if (state.croupier.awake) return false;
    state.croupier.awake = true;
    log(state, why || 'The Croupier opens its eye. It will hunt whoever leads.', 'croupier');
    return true;
  }

  // ---------- create ----------
  // seats: [{fam:'velvet', human:true, name?:string}] in seat order (2 to 4 seats)
  function create(opts) {
    const seats = opts.seats;
    const state = {
      v: 1,
      rngState: (opts.seed >>> 0) || ((Date.now() ^ 0x9e3779b9) >>> 0),
      phase: 'toast', // toast -> turn -> race -> event -> (break) -> turn ... -> dawn
      leg: 1,
      turn: 0, // index into state.order for the private turn phase
      order: [],
      players: seats.map((s, i) => ({
        id: s.fam, seat: i, fam: s.fam, human: !!s.human, name: s.name || FAMILIES[s.fam].name,
        role: 'crew', reason: null, rat: 0, selloutCalled: false,
        chips: 4, bags: 0, pages: 0, powerups: [],
        holdings: { relative: true, safehouse: true, business: true },
        tableUsed: false, choice: null, pactBonus: 0, pactWith: null, pactsWhileAwake: 0,
        keycard: 0, betrayed: [], wins: 0, place: null, lastRace: null,
      })),
      alarm: 0, trust: 5,
      croupier: { awake: false, down: false, stacks: 0, wins: 0 },
      pagesLeft: PAGES_TOTAL,
      powerCut: false,
      storyPath: null, breakCard: null,
      lastRace: null, lastEvent: null, pendingEvent: null,
      log: [], ending: null,
    };
    const inside = pick(state, state.players);
    inside.role = 'inside';
    inside.reason = pick(state, REASONS);
    // everyone starts with one random power-up
    state.players.forEach((p) => givePowerup(state, p));
    state.order = state.players.map((p) => p.id);
    log(state, 'The doors of the Gilded Hollow close behind you. Silas Venn raises a glass.', 'story');
    return state;
  }

  // ---------- chapter 0: the toast ----------
  // results: {winner: id|null, early: [ids]} from the reaction game
  function resolveToast(state, results) {
    const out = { winner: results.winner || null, early: results.early || [], prize: null };
    (results.early || []).forEach((id) => {
      const p = player(state, id);
      if (p) { p.chips = Math.max(0, p.chips - 1); log(state, `${fam(p).name} drank before the toast and pays Venn 1 chip.`, 'info'); }
    });
    if (results.winner) {
      const p = player(state, results.winner);
      p.chips += 2;
      const got = givePowerup(state, p);
      out.prize = got ? p.powerups[p.powerups.length - 1] : null;
      log(state, `${fam(p).name} wins the toast: +2 chips${got ? ' and a ' + POWERUPS[out.prize].name : ''}.`, 'win');
    }
    state.phase = 'turn';
    startLeg(state, true);
    return out;
  }

  function startLeg(state, first) {
    state.turn = 0;
    // turn order: last place goes first (catch-up), seat order on leg 1
    state.order = first ? state.players.map((p) => p.id) : standings(state).reverse().map((p) => p.id);
    state.players.forEach((p) => { p.tableUsed = false; p.choice = null; });
    if (!first) {
      state.players.forEach((p) => { if (p.holdings.business) p.chips += 1; });
      log(state, `Leg ${state.leg} of ${LEGS}. Families with a Business collect 1 chip.`, 'leg');
    } else {
      log(state, `Leg 1 of ${LEGS}. The run begins.`, 'leg');
    }
  }

  function currentPlayer(state) { return state.phase === 'turn' ? player(state, state.order[state.turn]) : null; }

  // ---------- casino tables (once per turn, optional) ----------
  function canUseTable(state, pid) { const p = player(state, pid); return state.phase === 'turn' && p && !p.tableUsed; }

  // Blackjack vs the Croupier. outcome: 'win'|'blackjack'|'lose'|'bust'|'push'
  function applyBlackjack(state, pid, bet, outcome) {
    const p = player(state, pid);
    bet = clamp(bet | 0, 1, 3);
    p.tableUsed = true;
    const res = { outcome, chipsDelta: 0, knocked: null };
    if (outcome === 'blackjack') res.chipsDelta = Math.ceil(bet * 1.5);
    else if (outcome === 'win') res.chipsDelta = bet;
    else if (outcome === 'lose' || outcome === 'bust') res.chipsDelta = -Math.min(bet, p.chips);
    p.chips += res.chipsDelta;
    if (outcome === 'bust') addAlarm(state, 1, `${fam(p).name} busts loudly at blackjack.`);
    if (outcome === 'win' || outcome === 'blackjack') {
      log(state, `${fam(p).name} beats the Croupier at blackjack (+${res.chipsDelta}).`, 'win');
      if (croupierActive(state)) {
        state.croupier.wins += 1;
        if (state.croupier.wins % 2 === 0) res.knocked = knockStack(state, 'Two blackjack wins against it.');
      }
    } else if (outcome === 'lose') log(state, `${fam(p).name} loses ${-res.chipsDelta} at blackjack.`, 'info');
    else if (outcome === 'push') log(state, `${fam(p).name} pushes at blackjack.`, 'info');
    return res;
  }

  // High Table duel. stake: {kind:'chips', n:1..3} | {kind:'bag'} | {kind:'page'}
  // aCard/bCard: 2..14 (14 = ace). Challenger is a, target is b.
  function highTableStakeOptions(state, aId, bId) {
    const a = player(state, aId), b = player(state, bId);
    const opts = [];
    const maxChips = Math.min(3, a.chips, b.chips);
    for (let n = 1; n <= maxChips; n++) opts.push({ kind: 'chips', n });
    if (a.bags > 0 && b.bags > 0) opts.push({ kind: 'bag' });
    if (a.pages > 0 && b.pages > 0) opts.push({ kind: 'page' });
    return opts;
  }
  function applyHighTable(state, aId, bId, stake, aCard, bCard) {
    const a = player(state, aId), b = player(state, bId);
    a.tableUsed = true;
    const field = stake.kind === 'chips' ? 'chips' : stake.kind === 'bag' ? 'bags' : 'pages';
    const n = stake.kind === 'chips' ? stake.n : 1;
    const label = stake.kind === 'chips' ? `${n} chip${n > 1 ? 's' : ''}` : stake.kind === 'bag' ? 'a bag' : 'a Ledger page';
    let winner = null;
    if (aCard > bCard) winner = a; else if (bCard > aCard) winner = b;
    const res = { winner: winner ? winner.id : null, label };
    if (!winner) {
      a[field] -= n; b[field] -= n;
      if (field === 'pages') state.pagesLeft += 2; // pages go back on Venn's table
      log(state, `${fam(a).name} and ${fam(b).name} tie at the High Table. ` + (field === 'pages' ? 'Both pages go back on Venn\u2019s table, up for grabs in a later leg.' : `The House keeps both stakes (${label} each).`), 'info');
    } else {
      const loser = winner === a ? b : a;
      loser[field] -= n; winner[field] += n;
      log(state, `${fam(a).name} challenges ${fam(b).name} at the High Table. ${fam(winner).name} takes ${label}.`, winner === a ? 'win' : 'info');
    }
    addTrust(state, -1, 'Friends fleecing friends.');
    return res;
  }

  // Desperation Wheel. stake: holding id or 'bags' (2 bags). bet: 'red'|'black'. pocket 0..12, 0 = green
  function wheelStakeOptions(state, pid) {
    const p = player(state, pid);
    const o = heldHoldings(p).map((h) => ({ kind: 'holding', id: h }));
    if (p.bags >= 2) o.push({ kind: 'bags' });
    return o;
  }
  function pocketColor(n) { return n === 0 ? 'green' : n % 2 === 1 ? 'red' : 'black'; }
  function applyWheel(state, pid, stake, bet, pocket) {
    const p = player(state, pid);
    p.tableUsed = true;
    const color = pocketColor(pocket);
    const won = color === bet;
    const res = { won, pocket, color, restored: null, lost: null, chipsDelta: 0 };
    if (won) {
      p.chips += 6; res.chipsDelta = 6;
      const lost = lostHoldings(p);
      if (lost.length) { res.restored = lost[0]; p.holdings[lost[0]] = true; }
      else { p.bags += 2; }
      log(state, `The Wheel lands ${color} ${pocket}. ${fam(p).name} wins 6 chips` + (res.restored ? ` and gets their ${HOLDINGS[res.restored].name} back.` : ' and 2 bags.'), 'win');
    } else {
      if (stake.kind === 'holding') { p.holdings[stake.id] = false; res.lost = stake.id; }
      else { p.bags = Math.max(0, p.bags - 2); res.lost = 'bags'; }
      log(state, `The Wheel lands ${color} ${pocket}. ${fam(p).name} loses ${stake.kind === 'holding' ? 'their ' + HOLDINGS[stake.id].name : '2 bags'}.`, 'loss');
    }
    return res;
  }

  // Back Room pact. give: 'chips'|'bag'|'powerup'. Returns cost check helpers too.
  function pactGiveOptions(state, pid) {
    const p = player(state, pid);
    if (p.fam === 'velvet') return ['free'];
    const o = [];
    if (p.chips >= 2) o.push('chips');
    if (p.bags >= 1) o.push('bag');
    if (p.powerups.length) o.push('powerup');
    return o;
  }
  function payGive(p, give) {
    if (give === 'free') return;
    if (give === 'chips') p.chips -= 2;
    else if (give === 'bag') p.bags -= 1;
    else if (give === 'powerup') p.powerups.pop();
  }
  const GIVE_LABEL = { chips: '2 chips', bag: 'a bag', powerup: 'a power-up', free: 'nothing (Silver tongue)' };
  function applyPact(state, aId, bId, aGive, bGive, accepted) {
    const a = player(state, aId), b = player(state, bId);
    a.tableUsed = true;
    if (!accepted) { log(state, `${fam(b).name} turns down a pact with ${fam(a).name}.`, 'info'); return { accepted: false }; }
    payGive(a, aGive); payGive(b, bGive);
    a.pactBonus += 2; b.pactBonus += 2;
    a.pactWith = b.id; b.pactWith = a.id;
    const awake = croupierActive(state);
    if (awake) { a.pactsWhileAwake++; b.pactsWhileAwake++; }
    log(state, `${fam(a).name} (gives ${GIVE_LABEL[aGive]}) and ${fam(b).name} (gives ${GIVE_LABEL[bGive]}) shake on a pact: +2 speed each next race.`, 'pact');
    addTrust(state, 1, 'A pact is made.');
    const res = { accepted: true, knocked: null, rat: false };
    if (awake) res.knocked = knockStack(state, 'Two families working together.');
    if (state.trust >= 7) {
      const inside = state.players.find((p) => p.role === 'inside');
      inside.rat += 1; res.rat = true; // secret: never logged publicly
    }
    return res;
  }

  // Inside Man only: tip off the House. Secret. +1 rat, +1 Alarm (logged without a name).
  // Tips can earn at most MAX_TIPS rat chips; the rest must come from the families getting cozy.
  const MAX_TIPS = 1;
  function canTipOff(state, pid) { const p = player(state, pid); return !!p && p.role === 'inside' && (p.tips || 0) < MAX_TIPS && !p.tableUsed && state.phase === 'turn'; }
  function applyTipOff(state, pid) {
    const p = player(state, pid);
    if (!canTipOff(state, pid)) return null;
    p.tableUsed = true;
    p.tips = (p.tips || 0) + 1;
    p.rat += 1;
    // the Alarm rise is held until the race starts, so the turn order can't give the caller away
    state.pendingTip = (state.pendingTip || 0) + 1;
    return { rat: p.rat };
  }

  // ---------- choosing a route ----------
  // choice: {route:'lit'|'dark', power: null|'boost'|'ram'|'smoke', target: id|null, sellout: bool}
  function lockChoice(state, pid, choice) {
    const p = player(state, pid);
    const c = { route: choice.route === 'lit' ? 'lit' : 'dark', power: null, target: null, sellout: false };
    if (choice.power && p.powerups.includes(choice.power)) {
      c.power = choice.power;
      if (c.power === 'ram') {
        const t = player(state, choice.target);
        if (!t || t.id === p.id) c.power = null; else c.target = t.id;
      }
      if (c.power === 'smoke') c.route = 'lit';
    }
    if (choice.sellout && canSellout(state, pid)) c.sellout = true;
    p.choice = c;
    state.turn += 1;
    if (state.turn >= state.order.length) state.phase = 'race';
    return c;
  }
  function canSellout(state, pid) {
    const p = player(state, pid);
    return p.role === 'inside' && state.leg === LEGS && p.rat >= RAT_FOR_SELLOUT && !p.selloutCalled;
  }

  function slowFromBags(p) { const b = p.fam === 'lantern' ? Math.max(0, p.bags - 3) : p.bags; return Math.floor(b / 3); }

  // ---------- race ----------
  function runRace(state) {
    if (state.phase !== 'race') throw new Error('not race phase');
    const rows = state.players.map((p) => {
      const c = p.choice || { route: 'dark', power: null };
      const die = roll(state, 6);
      const parts = [];
      let speed = (c.route === 'lit' ? 7 : 4) + die;
      parts.push(`${c.route === 'lit' ? 'Lit 7' : 'Dark 4'} + die ${die}`);
      if (p.pactBonus) { speed += p.pactBonus; parts.push(`pact +${p.pactBonus}`); }
      if (p.keycard) { speed += p.keycard; parts.push(`keycard +${p.keycard}`); }
      const slow = slowFromBags(p);
      if (slow) { speed -= slow; parts.push(`bags \u2212${slow}`); }
      if (!p.holdings.safehouse) { speed -= 1; parts.push('no safehouse \u22121'); }
      if (c.power === 'boost') { speed += 4; parts.push('Boost +4'); }
      return { id: p.id, route: c.route, power: c.power, target: c.target, die, speed, parts, tiebreak: rng(state), rammedBy: [] };
    });
    // rams
    rows.forEach((r) => {
      if (r.power === 'ram' && r.target) {
        const t = rows.find((x) => x.id === r.target);
        const hit = player(state, t.id).fam === 'rust' ? 1 : 3;
        t.speed -= hit; t.parts.push(`rammed \u2212${hit}`); t.rammedBy.push(r.id);
      }
    });
    rows.forEach((r) => { r.speed = Math.max(1, r.speed); });
    rows.sort((a, b) => b.speed - a.speed || a.tiebreak - b.tiebreak);
    rows.forEach((r, i) => { r.place = i + 1; });

    const events = [];
    if (state.pendingTip) { addAlarm(state, state.pendingTip, 'Somewhere a phone rings in the security office.'); state.pendingTip = 0; }
    // alarm from lit routes (smoke and power cut excepted)
    let litAlarm = 0;
    rows.forEach((r) => { if (r.route === 'lit' && r.power !== 'smoke' && !state.powerCut) litAlarm++; });
    const litRise = Math.ceil(litAlarm / 2); // every two lit runners raise the Alarm by 1
    if (litRise) addAlarm(state, litRise, `${litAlarm} famil${litAlarm > 1 ? 'ies' : 'y'} ran the Lit route.`);
    state.powerCut = false;

    // spend power-ups
    rows.forEach((r) => {
      const p = player(state, r.id);
      if (r.power) { const i = p.powerups.indexOf(r.power); if (i >= 0) p.powerups.splice(i, 1); }
    });

    // payouts
    rows.forEach((r) => {
      const p = player(state, r.id);
      p.place = r.place;
      const got = [];
      if (r.route === 'lit') { p.bags += 1; got.push('1 bag grabbed on the Lit route'); }
      if (r.place === 1) {
        p.wins += 1;
        if (state.pagesLeft > 0) { state.pagesLeft--; p.pages += 1; got.push('a Ledger page'); }
        else { p.bags += 3; got.push('3 bags'); }
        if (state.storyPath === 'long') {
          const lost = lostHoldings(p);
          if (lost.length) { p.holdings[lost[0]] = true; got.push(`rescues their ${HOLDINGS[lost[0]].name}`); }
        }
      } else if (r.place === 2) { p.bags += 2; got.push('2 bags'); }
      else if (r.place === 3) { p.bags += 1; got.push('1 bag'); }
      else { if (givePowerup(state, p)) got.push(`a ${POWERUPS[p.powerups[p.powerups.length - 1]].name}`); }
      r.got = got;
    });
    // ram steals and betrayals
    rows.forEach((r) => {
      if (r.power === 'ram' && r.target) {
        const a = player(state, r.id), t = player(state, r.target);
        const tr = rows.find((x) => x.id === t.id);
        if (r.place < tr.place && t.bags > 0) { t.bags -= 1; a.bags += 1; r.got.push(`stole a bag from ${fam(t).name}`); }
        if (a.pactWith === t.id) {
          a.betrayed.push(t.id);
          addTrust(state, -2, `${fam(a).name} rammed their own pact partner.`);
          events.push({ kind: 'betrayal', by: a.id, of: t.id });
        } else addTrust(state, -1, `${fam(a).name} rams ${fam(t).name}.`);
      }
    });
    // pact bonus is used up, keycards too
    // a pact lasts one race: bonus, keycard and partner all clear here
    state.players.forEach((p) => { p.pactBonus = 0; p.keycard = 0; p.pactWith = null; p.lastRace = rows.find((r) => r.id === p.id); });

    const winner = player(state, rows[0].id);
    log(state, `${fam(winner).name} wins leg ${state.leg}.`, 'win');

    // croupier hunt
    let hunt = null;
    if (croupierActive(state)) hunt = croupierHunt(state);

    // cold trust: extra alarm. clean run: greed
    if (trustZone(state) === 'cold') addAlarm(state, 1, 'Cold trust: families snitch on each other.');
    if (state.storyPath === 'clean') addTrust(state, -1, 'Greed creeps in on the Clean Run.');

    // wake on alarm
    let woke = false;
    if (!state.croupier.awake && state.alarm >= ALARM_WAKE) woke = wake(state, 'The Alarm hits 5. The Croupier opens its eye. It will hunt whoever leads.');

    state.lastRace = { leg: state.leg, rows, hunt, woke, events };
    // lockdown check
    if (state.alarm >= ALARM_LOCKDOWN && !state.croupier.down) {
      state.phase = 'dawn';
      finish(state, 'lockdown');
      return state.lastRace;
    }
    state.phase = 'event';
    state.pendingEvent = { roll: roll(state, 100), nudges: [] };
    return state.lastRace;
  }

  function croupierHunt(state) {
    const lead = leader(state);
    const n = trustZone(state) === 'cold' || state.breakCard === 'bust' ? 3 : 2;
    const res = { target: lead.id, bags: 0, holding: null };
    if (lead.bags >= n) { lead.bags -= n; res.bags = n; }
    else {
      res.bags = lead.bags; lead.bags = 0;
      const held = heldHoldings(lead).filter((h) => h !== 'relative');
      const h = held.length ? held[0] : (lead.holdings.relative ? 'relative' : null);
      if (h) { lead.holdings[h] = false; res.holding = h; }
    }
    log(state, `The Croupier hunts the leader, ${fam(lead).name}: ` +
      [res.bags ? `\u2212${res.bags} bag${res.bags > 1 ? 's' : ''}` : null, res.holding ? `takes their ${HOLDINGS[res.holding].name}` : null].filter(Boolean).join(', ') +
      (res.bags || res.holding ? '.' : ', but finds nothing to take.'), 'croupier');
    return res;
  }

  // ---------- event with nudges ----------
  function nudgeCost(state, pid) {
    const p = player(state, pid);
    const used = state.pendingEvent.nudges.filter((n) => n.id === pid).length;
    return p.fam === 'choir' && used === 0 ? 0 : 1;
  }
  function canNudge(state, pid) {
    const p = player(state, pid);
    const ev = state.pendingEvent;
    if (!ev || !p) return false;
    const used = ev.nudges.filter((n) => n.id === pid).length;
    if (used >= (p.fam === 'choir' ? 2 : 1)) return false;
    return p.chips >= nudgeCost(state, pid);
  }
  function nudge(state, pid, dir) {
    if (!canNudge(state, pid)) return null;
    const p = player(state, pid);
    const cost = nudgeCost(state, pid);
    p.chips -= cost;
    const ev = state.pendingEvent;
    ev.roll = clamp(ev.roll + (dir > 0 ? 10 : -10), 1, 100);
    ev.nudges.push({ id: pid, dir: dir > 0 ? 1 : -1, paid: cost > 0 });
    return ev.roll;
  }
  function eventFor(n) { return EVENTS.find((e) => n >= e.lo && n <= e.hi); }

  function resolveEvent(state) {
    const ev = state.pendingEvent;
    const e = eventFor(ev.roll);
    const rows = state.lastRace ? state.lastRace.rows : [];
    const first = rows.length ? player(state, rows[0].id) : null;
    const last = rows.length ? player(state, rows[rows.length - 1].id) : null;
    const res = { id: e.id, name: e.name, text: e.text, roll: ev.roll, detail: '' };
    if (e.id === 'drill') addAlarm(state, 2, 'Lockdown drill.');
    else if (e.id === 'tax') { const l = leader(state); const n = Math.min(2, l.chips); l.chips -= n; res.detail = `${fam(l).name} pays ${n}.`; }
    else if (e.id === 'cut') state.powerCut = true;
    else if (e.id === 'flood') state.players.forEach((p) => { p.chips += 2; });
    else if (e.id === 'shuffle' && first && last) { const t = first.powerups; first.powerups = last.powerups; last.powerups = t; res.detail = `${fam(first).name} and ${fam(last).name} swap.`; }
    else if (e.id === 'double' && last) { const ok = givePowerup(state, last, 'boost'); res.detail = ok ? `${fam(last).name} gets a Boost.` : `${fam(last).name}\u2019s pockets are already full.`; }
    else if (e.id === 'keycard') { const p = pick(state, state.players); p.keycard = 5; res.detail = `${fam(p).name} finds it.`; }
    log(state, `Event ${ev.roll}: ${e.name}. ${res.detail || e.text}`, 'event');
    state.lastEvent = res;
    state.pendingEvent = null;
    // trust zone side effect
    if (state.alarm >= ALARM_LOCKDOWN && !state.croupier.down) { state.phase = 'dawn'; finish(state, 'lockdown'); return res; }
    if (state.leg === BREAK_AFTER_LEG && !state.breakCard) state.phase = 'break';
    else advanceLeg(state);
    return res;
  }

  // ---------- the break ----------
  function drawBreak(state) {
    const z = trustZone(state);
    const id = z === 'cold' ? 'bust' : z === 'cozy' ? 'offer' : 'taking';
    const card = BREAK_CARDS[id];
    state.breakCard = id;
    state.storyPath = card.path;
    const res = { id, name: card.name, text: card.text, path: card.path, woke: false, victim: null };
    if (id === 'bust') state.players.forEach((p) => { if (p.bags) p.bags -= 1; });
    if (id === 'taking') {
      const l = leader(state);
      if (l.holdings.relative) { l.holdings.relative = false; res.victim = l.id; }
      else { const h = heldHoldings(l)[0]; if (h) { l.holdings[h] = false; res.victim = l.id; } }
    }
    if (id === 'offer') {
      state.players.forEach((p) => { p.chips += 2; });
      state.players.find((p) => p.role === 'inside').rat += 1;
    }
    res.woke = wake(state, 'The Croupier rises from the table. From now on it hunts whoever leads.');
    log(state, `The Break: ${card.name}. The night splits onto the ${card.path === 'long' ? 'Long Night' : 'Clean Run'}.`, 'story');
    return res;
  }
  function continueAfterBreak(state) { advanceLeg(state); }

  function advanceLeg(state) {
    if (state.leg >= LEGS) { state.phase = 'dawn'; finish(state, 'dawn'); return; }
    state.leg += 1;
    state.phase = 'turn';
    startLeg(state, false);
  }

  // ---------- dawn ----------
  const TWISTS = [
    'The Ledger was a decoy. The real one burned in Venn\u2019s fireplace at midnight.',
    'Silas Venn was never the owner. The Croupier runs the Gilded Hollow, and Venn is a voice it borrows.',
    'Venn\u2019s champagne was the House\u2019s first bet. Every family drank to its own debt.',
  ];
  function finish(state, why) {
    const inside = state.players.find((p) => p.role === 'inside');
    const out = { why, sellout: null, winner: null, owner: false, houseWins: false, lines: [], twist: '', standings: [] };
    // sellout
    const called = inside && inside.choice && inside.choice.sellout;
    if (why === 'dawn' && called) {
      inside.selloutCalled = true;
      const took = [];
      // one Ledger page from whoever holds the most
      const rich = state.players.filter((p) => p !== inside && p.pages > 0).sort((a, b) => b.pages - a.pages || a.seat - b.seat)[0];
      if (rich) { rich.pages -= 1; inside.pages += 1; took.push(`a Ledger page from ${fam(rich).name}`); }
      else { state.players.forEach((p) => { if (p !== inside && p.bags > 0) { p.bags -= 1; inside.bags += 1; } }); took.push('a bag from every family'); }
      out.sellout = { by: inside.id, took };
    }
    if (why === 'lockdown') {
      out.houseWins = true;
      state.players.forEach((p) => { p.bags = Math.floor(p.bags / 2); });
    }
    const st = standings(state);
    out.standings = st.map((p) => ({ id: p.id, score: score(p), pages: p.pages, take: take(p) }));
    if (!out.houseWins) {
      const owner = st.find((p) => p.pages >= PAGES_TO_OWN);
      if (owner) { out.winner = owner.id; out.owner = true; }
      else out.winner = st[0].id;
    }
    // family survival lines
    state.players.forEach((p) => {
      const f = fam(p);
      let line;
      if (!p.holdings.relative) line = `${cap(RELATIVES[p.fam])} doesn\u2019t come home.`;
      else if (lostHoldings(p).length >= 2) line = 'Everyone made it home, but there is not much home left.';
      else if (p.pages >= 1) line = `They walk out holding ${p.pages} page${p.pages > 1 ? 's' : ''} of the Ledger.`;
      else line = 'They walk out into the rain with what they could carry.';
      out.lines.push({ id: p.id, text: line, family: f.name });
    });
    // twist: betrayal of a helper beats the generic twists
    let twist = null;
    state.players.forEach((p) => {
      p.betrayed.forEach((tid) => {
        const t = player(state, tid);
        if (!twist && t.role === 'crew') twist = `${fam(p).name} rammed ${fam(t).name} on the last stretch. ${fam(t).name} had been keeping the Croupier off them all night.`;
        if (!twist && t.role === 'inside') twist = `${fam(p).name} rammed ${fam(t).name} and never knew they had hit the Inside Man.`;
      });
    });
    out.twist = twist || pick(state, TWISTS);
    out.inside = inside ? { id: inside.id, reason: inside.reason, rat: inside.rat } : null;
    state.ending = out;
    state.phase = 'dawn';
    log(state, why === 'lockdown' ? 'The Alarm hits 10. Steel shutters fall. The House wins.' : 'Dawn breaks over Marrowport.', 'story');
    return out;
  }
  function cap(s) { return s.charAt(0).toUpperCase() + s.slice(1); }

  // ---------- bots ----------
  // Simple, readable heuristics. Bots never see hidden info they should not have.
  const Bot = {
    // returns null or {kind:'blackjack'|'high'|'wheel'|'pact'|'tip', ...}
    table(state, pid) {
      const p = player(state, pid);
      const others = state.players.filter((o) => o.id !== pid);
      if (canTipOff(state, pid) && state.alarm < 6 && rng(state) < 0.5) return { kind: 'tip' };
      const lost = lostHoldings(p).length;
      if (lost > 0 && rng(state) < 0.45) {
        const opts = wheelStakeOptions(state, pid);
        if (opts.length) return { kind: 'wheel', stake: opts.find((o) => o.kind === 'bags') || opts[opts.length - 1], bet: rng(state) < 0.5 ? 'red' : 'black' };
      }
      const r = rng(state);
      if (r < 0.3 && pactGiveOptions(state, pid).length) {
        const partner = pick(state, others.filter((o) => o.id !== p.pactWith || rng(state) < 0.3));
        if (partner) return { kind: 'pact', partner: partner.id, give: pactGiveOptions(state, pid)[0] };
      }
      if (r < 0.65 && p.chips >= 1) return { kind: 'blackjack', bet: Math.min(p.chips, 1 + Math.floor(rng(state) * 2)) };
      if (r < 0.8) {
        const target = standings(state).find((o) => o.id !== pid);
        const opts = highTableStakeOptions(state, pid, target.id);
        if (opts.length) return { kind: 'high', target: target.id, stake: opts[0] };
      }
      return null;
    },
    acceptPact(state, pid, fromId) {
      const p = player(state, pid);
      const gives = pactGiveOptions(state, pid);
      if (!gives.length) return null;
      const from = player(state, fromId);
      if (p.betrayed.includes(fromId) || from.betrayed.includes(pid)) return null;
      const want = croupierActive(state) || state.leg >= 3 || rng(state) < 0.6;
      return want ? gives[0] : null;
    },
    hitBlackjack(total, dealerUp) {
      if (total <= 11) return true;
      if (total >= 17) return false;
      if (total === 12) return dealerUp < 4 || dealerUp > 6;
      return dealerUp >= 7;
    },
    choose(state, pid) {
      const p = player(state, pid);
      const st = standings(state);
      const behind = st.findIndex((o) => o.id === pid) >= 2;
      const dangerous = state.alarm + 2 >= ALARM_LOCKDOWN && !state.croupier.down;
      let route = 'lit';
      if (dangerous || (state.alarm >= 7 && !behind && rng(state) < 0.7)) route = 'dark';
      else if (rng(state) < 0.2) route = 'dark';
      let power = null, target = null;
      if (p.powerups.length && (behind || state.leg >= 4 || rng(state) < 0.4)) {
        power = p.powerups[0];
        if (power === 'ram') { const lead = st.find((o) => o.id !== pid); target = lead.id; if (p.pactWith === target && rng(state) < 0.7) { power = null; target = null; } }
        if (power === 'smoke') route = 'lit';
      }
      return { route, power, target, sellout: canSellout(state, pid) };
    },
    nudge(state, pid) {
      // returns -1, 0, +1. Bots dislike drills and taxes when leading; like floods and doubles when behind.
      const ev = state.pendingEvent; if (!ev) return 0;
      const p = player(state, pid);
      if (p.chips < 2 && nudgeCost(state, pid) > 0) return 0;
      const cur = eventFor(ev.roll).id;
      const lead = leader(state).id === pid;
      const bad = { drill: true, tax: lead, shuffle: p.place === 1 };
      if (!bad[cur]) return 0;
      const up = eventFor(clamp(ev.roll + 10, 1, 100)).id, down = eventFor(clamp(ev.roll - 10, 1, 100)).id;
      if (!bad[up] && up !== cur) return 1;
      if (!bad[down] && down !== cur) return -1;
      return 0;
    },
  };

  VN.Engine = {
    FAMILIES, FAMILY_ORDER, POWERUPS, POWERUP_IDS, HOLDINGS, HOLDING_IDS, RELATIVES, EVENTS, BREAK_CARDS,
    LEGS, BREAK_AFTER_LEG, ALARM_WAKE, ALARM_LOCKDOWN, STACKS_TO_DOWN, PAGES_TOTAL, PAGES_TO_OWN, RAT_FOR_SELLOUT, MAX_POWERUPS,
    GIVE_LABEL,
    rng, roll, pick, shuffle,
    create, resolveToast, currentPlayer, player, fam, take, score, standings, leader, trustZone, croupierActive,
    lostHoldings, heldHoldings, slowFromBags,
    canUseTable, applyBlackjack, highTableStakeOptions, applyHighTable, wheelStakeOptions, pocketColor, applyWheel,
    pactGiveOptions, applyPact, canTipOff, applyTipOff, MAX_TIPS,
    lockChoice, canSellout, runRace,
    nudgeCost, canNudge, nudge, eventFor, resolveEvent,
    drawBreak, continueAfterBreak, finish,
    Bot,
  };
  if (typeof module !== 'undefined' && module.exports) module.exports = VN.Engine;
})(typeof window !== 'undefined' ? window : globalThis);
