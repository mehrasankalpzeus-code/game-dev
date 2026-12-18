// SUPERSTATE bot brains. Pure JS, no DOM. chooseMove always returns a legal move.
import { ADJ, ERAS, nationById } from './data.js';

// Personality multipliers per move type.
const PERSONA = {
  japan:   { build: 0.95, expand: 1.0, strike: 1.3, pact: 0.8, special: 1.3, commons: 0 },
  china:   { build: 1.3, expand: 1.25, strike: 0.95, pact: 1.1, special: 0.85, commons: 0 },
  england: { build: 0.9, expand: 1.3, strike: 1.0, pact: 1.0, special: 1.3, commons: 0 },
  usa:     { build: 1.0, expand: 1.0, strike: 1.0, pact: 1.0, special: 1.25, commons: 1.0 },
};

function freeNeighbours(game, rid) {
  let c = 0;
  for (const n of ADJ[rid]) if (game.owner[n] === null) c++;
  return c;
}

// Best neutral region to grab: opens more free land, borders more of ours.
function bestLand(game, nid, targets, rng) {
  let best = null, bs = -Infinity;
  for (const t of targets) {
    let rivals = 0;
    for (const n of ADJ[t]) { const o = game.owner[n]; if (o && o !== nid) rivals++; }
    // grab contested land before rivals do, prefer land that opens more free land
    const s = freeNeighbours(game, t) * 1.2 + game.bordersCount(nid, t) * 0.6 + rivals * 1.0 + ADJ[t].size * 0.2 + rng() * 0.8;
    if (s > bs) { bs = s; best = t; }
  }
  return best;
}

export function chooseMove(game, nid, rng = Math.random) {
  const lm = game.legalMoves(nid);
  const me = game.nations[nid];
  if (!me || !me.alive) return { type: 'pass' };
  const era = game.era;
  const late = era >= ERAS - 2;
  const p = PERSONA[nid] || PERSONA.usa;
  const lead = game.leader();
  const myPow = game.power(nid);
  const leadPow = game.power(lead);
  const cands = [];
  // Rivals that could strike our capital right now (siege or last stand).
  const cap = game.capitalOf(nid);
  const capThreats = game.alive().filter(o => o !== nid && game.nations[o].credits >= 3 && game.strikeTargets(o).includes(cap));
  const add = (score, move) => { if (score > 0) cands.push({ score: score * (0.8 + rng() * 0.4), move }); };

  // Build: strongest mid game, keeps value late.
  if (lm.build.ok) {
    let s = era <= 2 ? 4.5 : era <= 6 ? 8.5 : 6.5;
    if (me.tier <= 1 && era >= 3) s += 2;
    if (game.buildDiscount) s += 2;
    s -= Math.max(0, lm.build.cost - 8) * 0.3;  // pricey high tiers are worth less than land
    add(s * p.build, { type: 'build' });
  }

  // Expand: big early, tapering off.
  if (lm.expand.ok) {
    const s = era <= 3 ? 10 : era <= 5 ? 7 : 4.5;
    add(s * p.expand, { type: 'expand', target: bestLand(game, nid, lm.expand.targets, rng) });
  }

  // Strike: mostly late, aimed at the leader.
  if (lm.strike.ok) {
    let best = null, bs = -Infinity;
    for (const t of lm.strike.targets) {
      const o = game.owner[t];
      const isCap = t === game.capitalOf(o);
      let s = rng();
      if (o === lead) s += 3;
      if (o !== null && game.nations[o].human) s += 0.3; // humans are fair game
      if (isCap) s += game.nations[o].tier <= 1 ? 3 : game.nations[o].tier === 2 ? 0.5 : -2.5;
      s += game.bordersCount(nid, t) * 0.4;
      if (s > bs) { bs = s; best = t; }
    }
    let s = era <= 2 ? 1.5 : era <= 4 ? 4 : late ? 8 : 6;
    const owner = game.owner[best];
    if (owner === lead && lead !== nid) s += 2;
    if (lm.expand.ok && era <= 4) s -= 2;
    if (me.credits < 6) s -= 1;
    add(s * p.strike, { type: 'strike', target: best });
  }

  // Pact: gang up against a runaway leader, or buy peace with a dangerous neighbour.
  // A pact is net +3 credits each (pay 3, earn +2 for 3 eras), so it is rarely a bad deal.
  if (lm.pact.ok && era >= 2 && era <= ERAS - 2) {
    const partners = lm.pact.targets.filter(t => t !== lead || lead === nid);
    if (partners.length) {
      const threat = t => game.bordersNation(t, nid) + (game.strikeTargets(t).some(r => game.owner[r] === nid) ? 2 : 0);
      const partner = partners.slice().sort((a, b) => threat(b) - threat(a))[0];
      let s = 0;
      if (lead !== nid && leadPow >= myPow + 2 && rng() < 0.7) s = 8 + Math.min(4, (leadPow - myPow) / 3);
      else if (threat(partner) >= 3 && rng() < 0.5) s = 7;
      if (capThreats.length) {
        const t = capThreats.find(o => partners.includes(o));
        if (t) { add(10 * p.pact, { type: 'pact', target: t }); }
      }
      add(s * p.pact, { type: 'pact', target: partner });
    }
  }

  // Special move.
  if (lm.special.ok) {
    const sp = nationById[nid].special.id;
    if (sp === 'hack') {
      const t = lm.special.targets.slice().sort((a, b) => game.nations[b].credits - game.nations[a].credits
        || (b === lead) - (a === lead))[0];
      const loot = Math.min(6, game.nations[t].credits);
      // Hack nets +1 for us but -6 for them: best against the leader or a rich neighbour.
      let s = loot >= 6 ? 4 : loot * 0.5;
      if (t === lead && lead !== nid) s += 2.5;
      if (game.nations[t].credits >= game.buildCost(t)) s += 1; // deny their next build
      add(s * p.special, { type: 'special', target: t });
    } else if (sp === 'shield') {
      // threat = rivals that could strike us right now
      const threats = game.alive().filter(o => o !== nid && !game.inPactWith(nid, o)
        && game.nations[o].credits >= 3 && game.strikeTargets(o).some(t => game.owner[t] === nid)).length;
      let s = threats ? (era >= 3 ? 6.5 : 3.5) + threats * 1.2 + (lead === nid ? 1.5 : 0) : 0.3;
      if (capThreats.length && me.tier <= 1) s = 13; // weak capital under siege: firewall up
      add(s * p.special, { type: 'special' });
    } else if (sp === 'airship') {
      const s = lm.expand.ok ? (era <= 5 ? 7.5 : 5) : 9;
      add(s * p.special, { type: 'special', target: bestLand(game, nid, lm.special.targets, rng) });
    } else if (sp === 'buyout') {
      const s = era <= 5 ? 8 : 5.5;
      add(s * p.special, { type: 'special', target: bestLand(game, nid, lm.special.targets, rng) });
    }
  }

  // Commons (Apex): pays best when finished early.
  if (lm.commons && lm.commons.ok) {
    let s = 0;
    if (me.commons > 0 && era <= 6) s = 11;           // finish what you started
    else if (me.commons === 0 && era >= 2 && era <= 3) s = rng() < 0.45 ? 11 : 2;
    add(s * p.commons, { type: 'commons' });
  }

  // Pass: fallback, better when a build is just out of reach.
  let ps = 1;
  if (!lm.build.ok && me.tier < 5 && me.credits + 2 >= game.buildCost(nid) - 4) ps += 2;
  add(ps, { type: 'pass' });

  cands.sort((a, b) => b.score - a.score);
  for (const c of cands) if (game.isLegal(nid, c.move)) return c.move;
  return { type: 'pass' };
}
