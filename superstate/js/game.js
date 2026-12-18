// SUPERSTATE rules engine. Pure JS: no DOM, no three.js.
// Contract: superstate/CONTRACTS.md ("js/game.js and js/ai.js").
//
// Era flow for main.js:
//   game.beginEra()                       -> income lines
//   for (nid of game.turnOrder()) {       // skip nid if !game.nations[nid].alive (it may be absorbed mid-era)
//     move = human ? <ui pick> : chooseMove(game, nid, rng)
//     duel = game.needsDuel(nid, move)    // null or duel spec (cached: calling twice returns the same duel)
//     scores = duel ? <play / botScore> : null
//     result = game.resolve(nid, move, scores)
//   }
//   game.rollEvent(); game.endEra(); if (game.isOver().over) ...
//
// Rules decided here (documented for main.js / ui.js):
// - Capital strike: a capital can be struck only when its nation holds no other regions,
//   OR the attacker borders it from 2+ of its own regions (a siege, SIEGE). Attacker needs a score
//   strictly higher than defenderScore + capitalBonus (6 x defender tier).
// - Taking a capital absorbs the nation: all its regions and credits go to the attacker; it is out.
// - Shield (Great Firewall): shieldEras = 1, covers the rest of this era and all of next era.
//   Blocks strikes only (not Ghost Hack).
// - Pact: both pay 3. Bots accept only if it helps them (see acceptsPact); a human target is
//   applied directly (legalMoves lists them whenever they can pay). Pact gives +2 income for the
//   next 3 eras and no strikes or hacks between partners until it ends.
// - Expand costs nothing; a failed expand gives nothing. A failed strike gives the defender +1.
// - Rogue AI locks a neutral region for the NEXT era (events roll after all moves).

import { NATIONS, REGIONS, ADJ, EVENTS, MINIGAMES, ERAS, START_YEAR, YEARS_PER_ERA, nationById, regionById } from './data.js';

export function mulberry32(seed) {
  let a = (seed >>> 0) || 1;
  return function () {
    a = (a + 0x6D2B79F5) >>> 0;
    let t = a;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

export const COSTS = { buildPerTier: 4, strike: 3, pact: 3, special: 5, commons: 4, passGain: 2 };
export const PACT_ERAS = 3;
// A capital can be struck when its nation has no other regions, or from SIEGE+ bordering regions.
export const SIEGE = 2;
// Locals' pre-rolled defence: base + era*perEra + rng*spread, capped at 80.
export const LOCALS = { base: 34, perEra: 5, spread: 24 };
export const PACT_INCOME = 2;
export const MAX_TIER = 5;
export const START_CREDITS = 6;

const short = (nid) => (nid === 'locals' ? 'The locals' : (nationById[nid] ? nationById[nid].short : nid));
const rname = (rid) => (regionById[rid] ? regionById[rid].name : rid);

export class Game {
  constructor({ seats = [], seed = Date.now() } = {}) {
    this.seed = seed >>> 0;
    this.rng = mulberry32(this.seed);
    this.era = 1;
    this.year = START_YEAR;
    this.done = false;
    this.log = [];
    this.owner = {};
    this.locked = {};          // regionId -> last era number it stays locked (truthy)
    this.buildDiscount = 0;    // active this era
    this._pendingDiscount = 0; // applies next era
    this._lastKind = null;
    this._duelCache = null;
    this._shieldCast = {};     // nid -> era the shield was cast
    this.history = [];         // [{ era, nid, move, ok }]
    for (const r of REGIONS) this.owner[r.id] = null;
    const seatBy = Object.fromEntries(seats.map(s => [s.nationId, s]));
    this.nations = {};
    for (const n of NATIONS) {
      const s = seatBy[n.id] || {};
      this.nations[n.id] = {
        id: n.id, human: !!s.human, name: s.name || n.short, alive: true,
        credits: START_CREDITS, tier: 1, commons: 0, pact: null, shieldEras: 0,
        incomeBonus: 0, absorbedBy: null,
      };
      this.owner[n.capital] = n.id;
      for (const r of n.start) this.owner[r] = n.id;
    }
    this.ids = NATIONS.map(n => n.id);
  }

  // ---------- queries ----------
  alive() { return this.ids.filter(id => this.nations[id].alive); }
  regionsOf(nid) { return REGIONS.filter(r => this.owner[r.id] === nid).map(r => r.id); }
  capitalOf(nid) { return nationById[nid].capital; }
  isLocked(rid) { return !!this.locked[rid]; }
  isShielded(nid) { return this.nations[nid].shieldEras > 0; }
  inPactWith(a, b) { const p = this.nations[a].pact; return !!(p && p.with === b); }

  power(nid) {
    const n = this.nations[nid];
    if (!n || !n.alive) return 0;
    return this.regionsOf(nid).length * 2 + n.tier * 3 + Math.floor(n.credits / 5);
  }

  ranking() {
    return this.ids.slice().sort((a, b) => {
      const d = this.power(b) - this.power(a);
      if (d) return d;
      return this.nations[b].credits - this.nations[a].credits;
    });
  }

  leader() { return this.ranking().filter(id => this.nations[id].alive)[0]; }

  // Lowest power first; ties by credits, then by a seeded coin flip re-rolled each era.
  turnOrder() {
    if (!this._tie || this._tie.era !== this.era) {
      this._tie = { era: this.era, key: Object.fromEntries(this.ids.map(id => [id, this.rng()])) };
    }
    const k = this._tie.key;
    return this.alive().sort((a, b) => {
      const d = this.power(a) - this.power(b);
      if (d) return d;
      const c = this.nations[a].credits - this.nations[b].credits;
      if (c) return c;
      return k[a] - k[b];
    });
  }

  buildCost(nid) {
    return Math.max(1, COSTS.buildPerTier * this.nations[nid].tier - this.buildDiscount);
  }

  // neutral, unlocked regions bordering any region of nid
  borderNeutrals(nid) {
    const out = new Set();
    for (const rid of this.regionsOf(nid)) {
      for (const n of ADJ[rid]) if (this.owner[n] === null && !this.isLocked(n)) out.add(n);
    }
    return [...out];
  }

  bordersCount(nid, rid) {
    let c = 0;
    for (const n of ADJ[rid]) if (this.owner[n] === nid) c++;
    return c;
  }

  income(nid) {
    const n = this.nations[nid];
    const parts = [{ label: 'base', amount: 3 }, { label: 'regions', amount: this.regionsOf(nid).length }, { label: 'tier', amount: n.tier }];
    if (n.incomeBonus) parts.push({ label: 'fusion', amount: n.incomeBonus });
    if (n.pact) parts.push({ label: 'pact', amount: PACT_INCOME });
    if (nid === 'usa') {
      if (n.commons >= 3) parts.push({ label: 'commons', amount: 4 });
      else if (n.commons >= 1) parts.push({ label: 'growing pains', amount: -1 });
    }
    return { amount: parts.reduce((s, p) => s + p.amount, 0), parts };
  }

  // ---------- legal moves ----------
  acceptsPact(target, from) {
    const t = this.nations[target];
    if (!t || !t.alive || t.pact || t.credits < COSTS.pact) return false;
    if (t.human) return true; // human targets are applied directly (main.js may ask first)
    const lead = this.leader();
    if (from === lead) return false;                         // never help the leader
    if (this.power(from) > this.power(target) + 8) return false; // too strong a partner
    if (target === lead && this.bordersNation(from, target) === 0) return false;
    return true;
  }

  bordersNation(a, b) {
    let c = 0;
    for (const rid of this.regionsOf(a)) for (const n of ADJ[rid]) if (this.owner[n] === b) c++;
    return c;
  }

  strikeTargets(nid) {
    const out = new Set();
    for (const rid of this.regionsOf(nid)) {
      for (const t of ADJ[rid]) {
        const o = this.owner[t];
        if (!o || o === nid || !this.nations[o].alive) continue;
        if (this.isShielded(o) || this.inPactWith(nid, o)) continue;
        if (t === this.capitalOf(o)) {
          const others = this.regionsOf(o).length - 1;
          if (others > 0 && this.bordersCount(nid, t) < SIEGE) continue;
        }
        out.add(t);
      }
    }
    return [...out];
  }

  legalMoves(nid) {
    const n = this.nations[nid];
    const no = (reason, cost = 0) => ({ ok: false, cost, reason, targets: [] });
    if (!n || !n.alive || this.done) {
      const r = { build: no('Out'), expand: no('Out'), strike: no('Out'), pact: no('Out'), special: no('Out'), pass: no('Out') };
      if (nid === 'usa') r.commons = no('Out');
      return r;
    }
    const c = n.credits;
    const res = {};

    const bc = this.buildCost(nid);
    res.build = n.tier >= MAX_TIER ? no('Max tier', bc)
      : c < bc ? no(`Need ${bc} credits`, bc)
      : { ok: true, cost: bc, reason: '', targets: [] };

    const ex = this.borderNeutrals(nid);
    res.expand = ex.length ? { ok: true, cost: 0, reason: '', targets: ex } : no('No free land next to you');

    const st = this.strikeTargets(nid);
    res.strike = c < COSTS.strike ? no(`Need ${COSTS.strike} credits`, COSTS.strike)
      : st.length ? { ok: true, cost: COSTS.strike, reason: '', targets: st }
      : no('No rival land you can hit', COSTS.strike);

    const pt = n.pact ? [] : this.alive().filter(o => o !== nid && this.acceptsPact(o, nid));
    res.pact = n.pact ? no('Already in a pact', COSTS.pact)
      : c < COSTS.pact ? no(`Need ${COSTS.pact} credits`, COSTS.pact)
      : pt.length ? { ok: true, cost: COSTS.pact, reason: '', targets: pt }
      : no('Nobody will sign', COSTS.pact);

    const sp = nationById[nid].special.id;
    let spTargets = [], spReason = '';
    if (sp === 'hack') {
      spTargets = this.alive().filter(o => o !== nid && !this.inPactWith(nid, o) && this.nations[o].credits > 0);
      if (!spTargets.length) spReason = 'No rival to rob';
    } else if (sp === 'shield') {
      if (n.shieldEras > 0) spReason = 'Firewall already up';
    } else if (sp === 'airship') {
      spTargets = REGIONS.filter(r => this.owner[r.id] === null && !this.isLocked(r.id)).map(r => r.id);
      if (!spTargets.length) spReason = 'No free land left';
    } else if (sp === 'buyout') {
      spTargets = ex;
      if (!spTargets.length) spReason = 'No free land next to you';
    }
    res.special = c < COSTS.special ? no(`Need ${COSTS.special} credits`, COSTS.special)
      : spReason ? no(spReason, COSTS.special)
      : { ok: true, cost: COSTS.special, reason: '', targets: spTargets };

    if (nid === 'usa') {
      res.commons = n.commons >= 3 ? no('Commons fully grown', COSTS.commons)
        : c < COSTS.commons ? no(`Need ${COSTS.commons} credits`, COSTS.commons)
        : { ok: true, cost: COSTS.commons, reason: '', targets: [] };
    }

    res.pass = { ok: true, cost: 0, reason: '', targets: [] };
    return res;
  }

  isLegal(nid, move) {
    if (!move || !move.type) return false;
    const lm = this.legalMoves(nid)[move.type];
    if (!lm || !lm.ok) return false;
    const needsTarget = ['expand', 'strike', 'pact'].includes(move.type)
      || (move.type === 'special' && nationById[nid].special.id !== 'shield');
    if (needsTarget) return lm.targets.includes(move.target);
    return true;
  }

  // ---------- duels ----------
  pickKind() {
    const pool = MINIGAMES.map(m => m.id).filter(k => k !== this._lastKind);
    const k = pool[Math.floor(this.rng() * pool.length)];
    this._lastKind = k;
    return k;
  }

  needsDuel(nid, move) {
    if (!move || (move.type !== 'expand' && move.type !== 'strike')) return null;
    if (!this.isLegal(nid, move)) return null;
    const key = `${this.era}|${nid}|${move.type}|${move.target}`;
    if (this._duelCache && this._duelCache.key === key) return this._duelCache.duel;
    let duel;
    if (move.type === 'expand') {
      const ds = Math.min(80, Math.round(LOCALS.base + this.era * LOCALS.perEra + this.rng() * LOCALS.spread));
      duel = { kind: this.pickKind(), attacker: nid, defender: 'locals', defenderScore: ds, capitalBonus: 0, region: move.target };
    } else {
      const def = this.owner[move.target];
      const isCap = move.target === this.capitalOf(def);
      duel = { kind: this.pickKind(), attacker: nid, defender: def, defenderScore: null,
        capitalBonus: isCap ? 6 * this.nations[def].tier : 0, region: move.target };
    }
    this._duelCache = { key, duel };
    return duel;
  }

  // ---------- resolve ----------
  _pay(nid, amt) { const n = this.nations[nid]; n.credits = Math.max(0, n.credits - amt); }
  _gain(nid, amt) { this.nations[nid].credits += amt; }
  _note(s) { this.log.push(`${this.year}: ${s}`); }

  resolve(nid, move, duel) {
    const me = short(nid);
    const out = (ok, title, text, extra = {}) => {
      const r = { ok, title, text, changes: [], absorbed: null, flash: ok ? 'win' : 'lose', ...extra };
      this._note(text);
      this.history.push({ era: this.era, nid, type: move && move.type, ok });
      return r;
    };
    if (!this.isLegal(nid, move)) {
      const r = { ok: false, illegal: true, title: 'Not allowed', text: `${me} can't do that right now.`, changes: [], absorbed: null, flash: 'neutral' };
      return r;
    }
    const n = this.nations[nid];
    const t = move.target;

    switch (move.type) {
      case 'build': {
        const cost = this.buildCost(nid);
        this._pay(nid, cost);
        n.tier += 1;
        return out(true, 'City grows', `${me} builds up to tier ${n.tier}!`);
      }
      case 'pass': {
        this._gain(nid, COSTS.passGain);
        return out(true, 'Saving up', `${me} lies low and banks ${COSTS.passGain} credits.`, { flash: 'neutral' });
      }
      case 'commons': {
        this._pay(nid, COSTS.commons);
        n.commons += 1;
        const txt = n.commons >= 3 ? `The Commons takes Apex City! Best income on Earth.`
          : `${me} grows the Commons (${n.commons}/3). Growing pains: -1 income.`;
        return out(true, 'The Commons rises', txt, { flash: 'neutral' });
      }
      case 'pact': {
        this._pay(nid, COSTS.pact);
        this._pay(t, COSTS.pact);
        n.pact = { with: t, eras: PACT_ERAS };
        this.nations[t].pact = { with: nid, eras: PACT_ERAS };
        return out(true, 'Pact signed', `${me} and ${short(t)} sign a pact! Each gives up ${COSTS.pact}.`, { flash: 'neutral' });
      }
      case 'special': {
        this._pay(nid, COSTS.special);
        const sp = nationById[nid].special;
        if (sp.id === 'hack') {
          const amt = Math.min(6, this.nations[t].credits);
          this._pay(t, amt);
          this._gain(nid, amt);
          return out(true, sp.name, `Ghost Hack! ${me} steals ${amt} from ${short(t)}.`);
        }
        if (sp.id === 'shield') {
          n.shieldEras = 1;
          this._shieldCast[nid] = this.era;
          return out(true, sp.name, `${me} raises the Great Firewall. No strikes until next era ends.`);
        }
        const r = { ok: true, title: sp.name, text: '', changes: [{ region: t, from: null, to: nid }], absorbed: null, flash: 'win' };
        this.owner[t] = nid;
        r.text = sp.id === 'airship' ? `Airships land! ${me} claims ${rname(t)}.` : `Hostile Buyout! ${me} buys ${rname(t)}.`;
        this._note(r.text);
        this.history.push({ era: this.era, nid, type: 'special', ok: true });
        return r;
      }
      case 'expand': {
        const d = this.needsDuel(nid, move);
        const a = duel ? +duel.attackerScore : 0;
        const ds = duel && duel.defenderScore != null ? +duel.defenderScore : d.defenderScore;
        this._duelCache = null;
        if (a > ds) {
          this.owner[t] = nid;
          const r = out(true, 'Land claimed', `${me} claims ${rname(t)}!`);
          r.changes.push({ region: t, from: null, to: nid });
          return r;
        }
        return out(false, 'Pushed back', `The locals of ${rname(t)} send ${me} packing.`);
      }
      case 'strike': {
        const d = this.needsDuel(nid, move);
        this._duelCache = null;
        this._pay(nid, COSTS.strike);
        const def = this.owner[t];
        const a = duel ? +duel.attackerScore : 0;
        const ds = (duel ? +duel.defenderScore : 0) + d.capitalBonus;
        const isCap = t === this.capitalOf(def);
        if (a > ds) {
          if (isCap) {
            const r = out(true, 'Total takeover', `${me} storms ${rname(t)}! ${short(def)} is absorbed.`);
            for (const rid of this.regionsOf(def)) {
              this.owner[rid] = nid;
              r.changes.push({ region: rid, from: def, to: nid });
            }
            this._absorb(def, nid);
            r.absorbed = def;
            return r;
          }
          this.owner[t] = nid;
          const r = out(true, 'Strike lands', `${me} seizes ${rname(t)} from ${short(def)}!`);
          r.changes.push({ region: t, from: def, to: nid });
          return r;
        }
        this._gain(def, 1);
        return out(false, 'Strike fails', `${short(def)} holds ${rname(t)}! ${me} retreats.`);
      }
    }
    return { ok: false, illegal: true, title: 'Not allowed', text: 'Unknown move.', changes: [], absorbed: null, flash: 'neutral' };
  }

  _absorb(def, by) {
    const d = this.nations[def];
    this.nations[by].credits += d.credits;
    d.credits = 0;
    d.alive = false;
    d.absorbedBy = by;
    if (d.pact) {
      const p = this.nations[d.pact.with];
      if (p && p.pact && p.pact.with === def) p.pact = null;
      d.pact = null;
    }
    d.shieldEras = 0;
  }

  // ---------- era steps ----------
  beginEra() {
    this.buildDiscount = this._pendingDiscount;
    this._pendingDiscount = 0;
    const out = [];
    for (const nid of this.alive()) {
      const inc = this.income(nid);
      const amount = Math.max(0, inc.amount);
      this.nations[nid].credits += amount;
      const extras = inc.parts.filter(p => ['fusion', 'pact', 'commons', 'growing pains'].includes(p.label))
        .map(p => `${p.amount > 0 ? '+' : ''}${p.amount} ${p.label}`);
      out.push({ nationId: nid, amount, parts: inc.parts,
        text: `${short(nid)} +${amount}${extras.length ? ' (' + extras.join(', ') + ')' : ''}` });
    }
    // pact countdown: each pact pays for PACT_ERAS eras, then ends at endEra
    for (const nid of this.alive()) {
      const p = this.nations[nid].pact;
      if (p) p.eras -= 1;
    }
    if (this.buildDiscount) this._note(`Construction Boom: builds cost ${this.buildDiscount} less this era.`);
    return out;
  }

  rollEvent() {
    const roll = 1 + Math.floor(this.rng() * 100);
    const ev = EVENTS.find(e => roll >= e.min && roll <= e.max) || EVENTS[EVENTS.length - 1];
    const fx = ev.effect || {};
    const lines = [];
    const alive = this.alive();
    const byCredits = alive.slice().sort((a, b) => this.nations[a].credits - this.nations[b].credits);
    if (fx.allCredits) {
      for (const nid of alive) {
        if (fx.allCredits < 0) this._pay(nid, -fx.allCredits); else this._gain(nid, fx.allCredits);
      }
      lines.push(fx.allCredits < 0 ? `Every nation loses ${-fx.allCredits} credits.` : `Every nation gains ${fx.allCredits} credits.`);
    }
    if (fx.storm && alive.length) {
      const poor = byCredits[0], rich = byCredits[byCredits.length - 1];
      const lost = Math.min(2, this.nations[poor].credits);
      this._pay(poor, 2);
      lines.push(`The storm smashes ${short(poor)}: -${lost}.`);
      if (rich !== poor) {
        const aid = Math.min(2, this.nations[rich].credits);
        this._pay(rich, aid);
        this._gain(poor, aid);
        lines.push(`${short(rich)} sends ${aid} in aid.`);
      }
    }
    if (fx.pactBonus) {
      const inPact = alive.filter(nid => this.nations[nid].pact);
      for (const nid of inPact) this._gain(nid, fx.pactBonus);
      lines.push(inPact.length ? `${inPact.map(short).join(' and ')} cash in +${fx.pactBonus} each.` : 'No pacts, no profit.');
    }
    if (fx.rogue) {
      const free = REGIONS.filter(r => this.owner[r.id] === null && !this.isLocked(r.id))
        .sort((a, b) => ADJ[b.id].size - ADJ[a.id].size || (a.id < b.id ? -1 : 1));
      if (free.length) {
        this.locked[free[0].id] = this.era + 1;
        lines.push(`A rogue AI seizes ${free[0].name}. Nobody can claim it next era.`);
      } else lines.push('The rogue AI finds no free land and goes back to sleep.');
    }
    if (fx.buildDiscount) {
      this._pendingDiscount = fx.buildDiscount;
      lines.push(`Builds cost ${fx.buildDiscount} less next era.`);
    }
    if (fx.leaderCredits) {
      const lead = this.leader();
      if (lead) {
        const lost = Math.min(-fx.leaderCredits, this.nations[lead].credits);
        this._pay(lead, -fx.leaderCredits);
        lines.push(`Riots in ${short(lead)}: -${lost}.`);
      }
    }
    if (fx.lastCredits) {
      const last = this.ranking().filter(id => this.nations[id].alive).pop();
      if (last) { this._gain(last, fx.lastCredits); lines.push(`${short(last)} rallies: +${fx.lastCredits}.`); }
    }
    if (fx.incomeAll) {
      for (const nid of alive) this.nations[nid].incomeBonus += fx.incomeAll;
      lines.push(`Every nation earns +${fx.incomeAll} income for good.`);
    }
    if (fx.randomCredits && alive.length) {
      const lucky = alive[Math.floor(this.rng() * alive.length)];
      this._gain(lucky, fx.randomCredits);
      lines.push(`${short(lucky)} finds ${fx.randomCredits} credits in an old wallet!`);
    }
    if (!lines.length) lines.push('Nothing happens. Enjoy it.');
    this._note(`${ev.name}: ${lines.join(' ')}`);
    this.lastEvent = { roll, event: ev, lines };
    return { roll, event: ev, lines };
  }

  endEra() {
    for (const nid of this.ids) {
      const n = this.nations[nid];
      if (n.pact && n.pact.eras <= 0) {
        this._note(`The ${short(nid)}-${short(n.pact.with)} pact ends.`);
        n.pact = null;
      }
      if (n.shieldEras > 0 && this._shieldCast[nid] !== this.era) n.shieldEras -= 1;
    }
    for (const rid of Object.keys(this.locked)) if (this.locked[rid] <= this.era) delete this.locked[rid];
    this._duelCache = null;
    if (this.era >= ERAS || this.alive().length <= 1) {
      this.done = true;
      this.year = START_YEAR + this.era * YEARS_PER_ERA;
    } else {
      this.era += 1;
      this.year = START_YEAR + (this.era - 1) * YEARS_PER_ERA;
    }
    return { era: this.era, year: this.year, over: this.isOver() };
  }

  isOver() {
    const alive = this.alive();
    if (alive.length === 1) return { over: true, reason: 'takeover', winner: alive[0] };
    if (this.done) return { over: true, reason: 'time', winner: this.ranking()[0] };
    return { over: false, reason: null, winner: null };
  }

  // Snapshot for the bug catcher / debugging.
  snapshot() {
    return JSON.parse(JSON.stringify({ era: this.era, year: this.year, nations: this.nations, owner: this.owner, locked: this.locked, log: this.log.slice(-20) }));
  }
}
