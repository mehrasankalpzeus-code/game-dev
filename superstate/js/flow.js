// SUPERSTATE turn flow: the era loop, human and bot turns, duels, pacts, pass-and-play and
// keeping the 3D board in step with the rules engine. No DOM and no three.js here: main.js
// passes in the ui, audio, world, camera helpers and mini game host, so tools/flow-test.mjs
// can drive whole games in Node with fakes.
//
// createFlow(deps) -> { runGame(seats, { seed }), tap(regionId|null), syncWorld(), game, humans }
// deps:
//   ui, audio                       the real objects from ui.js / audio.js (or fakes)
//   getWorld()                      -> world from world.js (null until loaded)
//   playMinigame(kind, opts)        -> Promise<score>   (minigames.js)
//   botScore(kind, skill, rng)      -> score            (minigames.js)
//   chooseMove(game, nid, rng)      -> move             (ai.js, optional: defaults to the real one)
//   cam: { flyTo(target, zoom, ms) -> Promise, fitRegions(ids, ms?, maxZoom?) -> Promise,
//          regionPos(id) -> {x, z}, overview, zoom, minZoom }   (getters)
//   host: { open() -> root element, close(root) }   mounts / removes the mini game layer
//   sleep(ms) -> Promise, reduceMotion (bool), log(event), onRestart(), onGameStart()

import { NATIONS, REGIONS, ADJ, ERAS, MINIGAMES, nationById, regionById } from './data.js';
import { Game, mulberry32 } from './game.js';
import { chooseMove as realChooseMove } from './ai.js';

const clamp = (v, a, b) => Math.max(a, Math.min(b, v));
const shortOf = (id) => nationById[id]?.short || id;
const rname = (id) => regionById[id]?.name || id;

const MOVE_VERB = {
  build: 'builds up', expand: 'expands', strike: 'strikes', pact: 'offers a pact',
  special: 'uses its special', commons: 'grows the Commons', pass: 'saves up',
};

export function createFlow(deps) {
  const { ui, audio, cam, host } = deps;
  const playMinigame = deps.playMinigame;
  const botScore = deps.botScore;
  const botChooseMove = deps.chooseMove || realChooseMove;
  const sleep = deps.sleep || ((ms) => new Promise(r => setTimeout(r, ms)));
  const reduceMotion = !!deps.reduceMotion;
  const log = (ev) => { try { deps.log && deps.log(ev); } catch { /* ignore */ } };
  const W = () => deps.getWorld();

  let game = null;
  let rng = mulberry32(1);
  let humans = [];
  let holder = null; // pass-and-play: nation whose player holds the device right now
  let tapHandler = null;

  // ---------------------------------------------------------------- views
  function nationView(id) {
    const n = game.nations[id], d = nationById[id];
    return {
      id, short: d.short, name: d.name, color: d.color,
      playerName: n.human ? n.name : '', human: n.human, alive: n.alive,
      credits: n.credits, regions: game.regionsOf(id).length, tier: n.tier,
      power: game.power(id), pact: !!n.pact, shield: n.shieldEras > 0, commons: n.commons,
    };
  }
  function gameView(activeId = null) {
    return { year: game.year, era: game.era, eras: ERAS, activeNationId: activeId, nations: game.ids.map(nationView) };
  }
  function refreshHud(activeId = null) { if (game) ui.hud.update(gameView(activeId)); }

  // ---------------------------------------------------------------- world sync
  const shown = { owner: {}, tier: {}, commons: {}, locked: new Set(), shield: new Set(), pacts: new Set() };
  function syncWorld({ animate = true } = {}) {
    const world = W();
    if (!world || !game) return;
    for (const r of REGIONS) {
      const o = game.owner[r.id] || null;
      if (shown.owner[r.id] !== o) {
        world.setOwner(r.id, o, animate);
        shown.owner[r.id] = o;
      }
    }
    for (const id of game.ids) {
      const n = game.nations[id];
      const c = id === 'usa' ? n.commons : 0;
      if (shown.tier[id] !== n.tier || shown.commons[id] !== c) {
        world.setCapital(id, n.tier, id === 'usa' ? { commons: c } : {});
        shown.tier[id] = n.tier; shown.commons[id] = c;
      }
      const sh = n.alive && n.shieldEras > 0;
      if (sh !== shown.shield.has(id)) { world.setShield(id, sh); sh ? shown.shield.add(id) : shown.shield.delete(id); }
    }
    const lockedNow = new Set(Object.keys(game.locked || {}).filter(k => game.locked[k]));
    for (const id of lockedNow) if (!shown.locked.has(id)) world.setLocked(id, true);
    for (const id of shown.locked) if (!lockedNow.has(id)) world.setLocked(id, false);
    shown.locked = lockedNow;
    const pactsNow = new Set();
    for (const id of game.ids) {
      const p = game.nations[id].pact;
      if (p && game.nations[id].alive && game.nations[p.with]?.alive) pactsNow.add([id, p.with].sort().join('|'));
    }
    for (const k of pactsNow) if (!shown.pacts.has(k)) { const [a, b] = k.split('|'); world.setPact(a, b, true); }
    for (const k of shown.pacts) if (!pactsNow.has(k)) { const [a, b] = k.split('|'); world.setPact(a, b, false); }
    shown.pacts = pactsNow;
  }
  // Mirror what the world draws right after createWorld: capitals owned, tier-1 cities.
  // (Play again reloads the page, so a game always starts on a fresh world.)
  function resetShown() {
    shown.owner = {}; shown.tier = {}; shown.commons = {};
    for (const r of REGIONS) shown.owner[r.id] = r.capital || null;
    for (const n of NATIONS) { shown.tier[n.id] = 1; shown.commons[n.id] = 0; }
    shown.locked = new Set(); shown.shield = new Set(); shown.pacts = new Set();
  }

  // ---------------------------------------------------------------- taps / region picking
  function tap(id) { if (tapHandler) tapHandler(id); }

  function pickRegion(targets, color, text) {
    return new Promise(resolve => {
      const world = W();
      const set = new Set(targets);
      world.highlight(targets, color);
      let closePrompt = null, settled = false;
      const done = (v) => {
        if (settled) return;
        settled = true;
        tapHandler = idleTap;
        world.clearHighlight();
        if (closePrompt) closePrompt();
        resolve(v);
      };
      tapHandler = (id) => {
        if (id && set.has(id)) { audio.sfx('select'); done(id); }
        else if (id) { audio.sfx('error'); ui.toast(`${rname(id)} isn't a target. Tap a glowing region.`); }
      };
      closePrompt = ui.prompt(text, { cancelLabel: 'Back', onCancel: () => done(null) });
      if (settled && closePrompt) closePrompt();
    });
  }

  // When nobody is choosing, a tap shows a region card.
  function idleTap(id) {
    if (!id) { ui.hideRegionCard(); return; }
    const r = regionById[id];
    if (!r) return;
    const owner = game ? game.owner[id] : (r.capital || null);
    const capNation = r.capital || null;
    audio.sfx('click');
    ui.showRegionCard({
      name: r.name,
      biome: r.biome,
      ownerName: owner ? nationById[owner].name : (game && game.locked[id] ? 'Rogue AI (locked)' : null),
      ownerColor: owner ? nationById[owner].color : null,
      isCapital: !!capNation,
      tier: capNation && game ? game.nations[capNation].tier : (capNation ? 1 : null),
      neighbours: [...(ADJ[id] || [])].map(rname),
    });
  }
  tapHandler = idleTap;

  // ---------------------------------------------------------------- pass and play
  // Only matters while two or more human players are still in the game.
  const passAndPlay = () => !!game && humans.filter(id => game.nations[id].alive).length > 1;
  async function passTo(nid) {
    if (!passAndPlay()) return;
    await ui.passDevice(nationView(nid));
    holder = nid;
  }
  async function ensureHolder(nid) {
    if (passAndPlay() && holder !== nid) await passTo(nid);
  }

  // ---------------------------------------------------------------- duels
  function sideOf(id, regionName) {
    if (id === 'locals') return { id: 'locals', short: 'Locals', name: regionName, color: '#9aa4b2' };
    const v = nationView(id);
    return { id, short: v.short, name: v.playerName || v.name, color: v.color };
  }
  function kindName(kind) { return MINIGAMES.find(m => m.id === kind)?.name || kind; }

  async function playFor(nid, kind, opponentId) {
    const me = game.nations[nid];
    const root = host.open();
    ui.hud.hide();
    const opp = opponentId === 'locals' ? { name: 'Locals', color: '#9aa4b2' }
      : opponentId ? { name: shortOf(opponentId), color: nationById[opponentId].color } : null;
    log({ type: 'minigame', kind, nid });
    let score = 50;
    try {
      score = await playMinigame(kind, {
        root,
        player: { name: me.human ? me.name : shortOf(nid), color: nationById[nid].color },
        opponent: opp,
        sfx: (n) => audio.sfx(n),
        seed: (rng() * 1e9) >>> 0,
      });
    } catch (err) {
      console.error(err);
    }
    host.close(root);
    ui.hud.show();
    score = Number.isFinite(+score) ? clamp(Math.round(+score), 0, 100) : 50;
    log({ type: 'minigame-score', kind, nid, score });
    return score;
  }

  const skillOf = (nid, kind) => nationById[nid].skill?.[kind] ?? 0.5;

  async function runDuel(nid, move, duel) {
    const def = duel.defender;
    const atkHuman = game.nations[nid].human;
    const defHuman = def !== 'locals' && game.nations[def].human;
    const reg = rname(duel.region || move.target);
    const isStrike = move.type === 'strike';
    if (!atkHuman && !defHuman) {
      const a = botScore(duel.kind, skillOf(nid, duel.kind), rng);
      const d = def === 'locals' ? duel.defenderScore : botScore(duel.kind, skillOf(def, duel.kind), rng);
      return { attackerScore: a, defenderScore: d, quiet: true };
    }
    await ui.showDuelIntro({
      attacker: sideOf(nid), defender: sideOf(def, reg),
      title: isStrike ? `Strike on ${reg}` : `Claim ${reg}`, kindName: kindName(duel.kind),
    });
    let a, d;
    if (atkHuman) {
      await ensureHolder(nid);
      a = await playFor(nid, duel.kind, def);
    } else a = botScore(duel.kind, skillOf(nid, duel.kind), rng);
    if (def === 'locals') d = duel.defenderScore;
    else if (defHuman) {
      if (passAndPlay()) await ensureHolder(def);
      else ui.toast(`Defend ${reg}!`, nationById[def].color);
      d = await playFor(def, duel.kind, nid);
    } else d = botScore(duel.kind, skillOf(def, duel.kind), rng);
    return { attackerScore: a, defenderScore: d, quiet: false };
  }

  // ---------------------------------------------------------------- moves
  // Ask a human whether they accept a pact. Returns true/false.
  async function askPact(target, from) {
    await ensureHolder(target);
    const pick = await ui.pickNation(`${shortOf(from)} offers a pact. Both pay 3, then +2 income each for 3 eras. Tap them to accept.`, [nationView(from)]);
    return pick === from;
  }

  // Human chooses a move (with targets). Returns a full move, or null to re-open the sheet.
  async function humanMove(nid) {
    const legal = game.legalMoves(nid);
    const choice = await ui.chooseMove(gameView(nid), legal);
    const type = choice && choice.type;
    if (!type) return null;
    const lm = legal[type];
    if (!lm || !lm.ok) return null;
    const sp = nationById[nid].special;
    const color = nationById[nid].color;
    const needsRegion = type === 'expand' || type === 'strike'
      || (type === 'special' && (sp.id === 'airship' || sp.id === 'buyout'));
    const needsNation = type === 'pact' || (type === 'special' && sp.id === 'hack');
    if ((needsRegion || needsNation) && !(lm.targets && lm.targets.length)) {
      ui.toast('Nothing to target right now.');
      return null;
    }
    if (type === 'expand') {
      await cam.fitRegions([...lm.targets, ...game.regionsOf(nid)]);
      const t = await pickRegion(lm.targets, color, 'Tap a glowing region to claim it');
      return t ? { type, target: t } : null;
    }
    if (type === 'strike') {
      await cam.fitRegions(lm.targets.concat(game.regionsOf(nid)));
      const t = await pickRegion(lm.targets, '#ff4d5e', 'Tap a rival region to strike');
      return t ? { type, target: t } : null;
    }
    if (type === 'special' && (sp.id === 'airship' || sp.id === 'buyout')) {
      if (sp.id === 'buyout') await cam.fitRegions(lm.targets.concat(game.regionsOf(nid)));
      else await cam.flyTo({ x: 0, z: 1 }, cam.overview, 700);
      const t = await pickRegion(lm.targets, color, sp.id === 'airship' ? 'Tap any free region for your airships' : 'Tap a free neighbour to buy it');
      return t ? { type, target: t } : null;
    }
    if (type === 'special' && sp.id === 'hack') {
      const t = await ui.pickNation('Who do you hack? You steal up to 6 credits.', lm.targets.map(nationView));
      return t ? { type, target: t } : null;
    }
    if (type === 'pact') {
      const t = await ui.pickNation('Sign a pact with whom? Both pay 3.', lm.targets.map(nationView));
      return t ? { type, target: t } : null;
    }
    return { type };
  }

  // Visual + sound feedback for a resolved move.
  async function showOutcome(nid, move, res, { quiet, cinematic }) {
    const world = W();
    syncWorld({ animate: true });
    const capId = nationById[nid].capital;
    let focus = null;
    if (res.absorbed) {
      focus = nationById[res.absorbed].capital;
      world.fx(focus, 'absorb');
    } else if (res.changes && res.changes.length) {
      focus = res.changes[0].region;
      world.fx(focus, move.type === 'strike' ? 'strike' : 'claim');
    } else if (move.type === 'build' || move.type === 'commons') {
      focus = capId; world.fx(capId, 'build');
    } else if (move.type === 'strike' && move.target) {
      focus = move.target; world.fx(focus, 'strike');
    } else if (move.type === 'special' && nationById[nid].special.id === 'shield') {
      focus = capId; world.fx(capId, 'shield');
    } else if (move.type === 'special' && move.target && nationById[move.target]) {
      focus = nationById[move.target].capital; world.fx(focus, 'strike');
    } else if (move.type === 'pact' && move.target) {
      focus = capId; world.fx(capId, 'shield'); world.fx(nationById[move.target].capital, 'shield');
    }
    if (cinematic && focus && move.type !== 'pass') {
      const p = cam.regionPos(focus);
      await cam.flyTo({ x: p.x, z: p.z + 2 }, clamp(Math.max(cam.zoom, 1.25), cam.minZoom, 2), 650);
    }
    refreshHud(nid);
    if (res.absorbed) {
      // ui.showResult plays its own win / lose / neutral sound
      const flash = game.nations[res.absorbed].human ? 'lose' : game.nations[nid].human ? 'win' : 'neutral';
      await ui.showResult({ title: 'Total takeover', text: res.text, flash });
    } else if (!quiet) {
      await ui.showResult({ title: res.title, text: res.text, flash: res.flash });
    } else {
      ui.toast(res.text, nationById[nid].color);
      audio.sfx(res.flash === 'win' ? 'good' : res.flash === 'lose' ? 'bad' : 'click');
      await sleep(move.type === 'pass' ? 350 : 900);
    }
  }

  async function takeTurn(nid) {
    const me = game.nations[nid];
    if (!me.alive || game.done) return;
    refreshHud(nid);
    audio.music(nationById[nid].style);
    let move = null;
    if (me.human) {
      await passTo(nid);
      const cp = cam.regionPos(nationById[nid].capital);
      const z = clamp(cam.overview * 1.6, cam.minZoom, 1.5);
      const lift = typeof cam.sheetLift === 'function' ? cam.sheetLift(z) : 4;
      await cam.flyTo({ x: cp.x, z: cp.z + lift }, z, 800);
      for (;;) {
        move = await humanMove(nid);
        if (!move) continue;
        if (move.type === 'pact' && game.nations[move.target]?.human) {
          const yes = await askPact(move.target, nid);
          await ensureHolder(nid);
          if (!yes) { ui.toast(`${shortOf(move.target)} says no to the pact.`); continue; }
        }
        if (game.isLegal(nid, move)) break;
        ui.toast('That move is not possible right now.');
      }
    } else {
      await sleep(reduceMotion ? 150 : 420);
      move = botChooseMove(game, nid, rng);
      if (!game.isLegal(nid, move)) move = { type: 'pass' };
      if (move.type === 'pact' && game.nations[move.target]?.human) {
        const yes = await askPact(move.target, nid);
        if (!yes) { ui.toast(`${shortOf(move.target)} turns down ${shortOf(nid)}'s pact.`); move = { type: 'pass' }; }
      }
    }
    log({ type: 'move', nid, move, era: game.era, verb: MOVE_VERB[move.type] });

    const duel = game.needsDuel(nid, move);
    let scores = null, quiet = !me.human;
    if (duel) {
      const world = W();
      if (!me.human) {
        const p = cam.regionPos(duel.region);
        world.highlight([duel.region], move.type === 'strike' ? '#ff4d5e' : nationById[nid].color);
        await cam.flyTo({ x: p.x, z: p.z + 2 }, clamp(Math.max(cam.zoom, 1.2), cam.minZoom, 1.8), 600);
      }
      try {
        scores = await runDuel(nid, move, duel);
      } finally {
        world.clearHighlight();
      }
      quiet = scores.quiet;
      if (!scores.quiet) {
        const def = duel.defender === 'locals' ? 'Locals' : shortOf(duel.defender);
        const bonus = duel.capitalBonus ? ` (+${duel.capitalBonus} capital walls)` : '';
        ui.toast(`${shortOf(nid)} ${scores.attackerScore} vs ${def} ${scores.defenderScore}${bonus}`);
      }
    }
    const res = game.resolve(nid, move, scores ? { attackerScore: scores.attackerScore, defenderScore: scores.defenderScore } : undefined);
    log({ type: 'result', nid, ok: res.ok, text: res.text });
    if (res.illegal) { ui.toast(res.text); return; }
    // Bots only get a full banner when they hit a human or take over a nation.
    const hitHuman = !me.human && move.target && game.nations[move.target]?.human;
    const hitHumanRegion = !me.human && duel && duel.defender !== 'locals' && game.nations[duel.defender]?.human;
    await showOutcome(nid, move, res, { quiet: quiet && !hitHuman && !hitHumanRegion, cinematic: !me.human && move.type !== 'pass' });
  }

  // ---------------------------------------------------------------- main loop
  async function runGame(seats, { seed } = {}) {
    deps.onGameStart && deps.onGameStart();
    const s = seed != null ? seed >>> 0 : (Date.now() ^ (Math.random() * 1e9)) >>> 0;
    game = new Game({ seats, seed: s });
    rng = mulberry32((game.seed ^ 0x9e3779b9) >>> 0);
    humans = seats.filter(x => x.human).map(x => x.nationId);
    holder = null;
    tapHandler = idleTap;
    resetShown();
    syncWorld({ animate: false });
    ui.hud.show();
    refreshHud();
    await cam.flyTo({ x: 0, z: 1 }, cam.overview, 1100);
    log({ type: 'start', seats });

    while (!game.isOver().over) {
      await eraCard();
      const inc = game.beginEra();
      refreshHud();
      ui.showIncome(inc);
      await sleep(700);
      for (const nid of game.turnOrder()) {
        if (!game.nations[nid].alive) continue;
        await takeTurn(nid);
        if (game.isOver().over) break;
      }
      if (game.isOver().over) break;
      refreshHud();
      await cam.flyTo({ x: 0, z: 1 }, cam.overview, 700);
      const ev = game.rollEvent();
      log({ type: 'event', roll: ev.roll, name: ev.event.name });
      await ui.showEvent(ev);
      syncWorld({ animate: true });
      const world = W();
      if (ev.event.effect?.rogue) {
        for (const id of Object.keys(game.locked)) world.fx(id, 'event');
      } else {
        const lead = game.leader();
        if (lead) world.fx(nationById[lead].capital, 'event');
      }
      refreshHud();
      game.endEra();
      syncWorld({ animate: true });
      refreshHud();
    }
    await gameOver();
    return game.isOver();
  }

  async function eraCard() {
    audio.music(null);
    await ui.showResult({ title: String(game.year), text: `Era ${game.era} of ${ERAS}. ${eraLine(game.era)}`, flash: 'neutral' });
  }
  function eraLine(era) {
    return ['The race begins.', 'Borders start to matter.', 'Cities reach for the sky.', 'Halfway to 2066.',
      'Alliances start to crack.', 'The giants circle.', 'Two eras left.', 'Final era. Make it count.'][era - 1] || '';
  }

  async function gameOver() {
    const over = game.isOver();
    syncWorld({ animate: true });
    refreshHud();
    const ranking = game.ranking().map(nationView).map(v => ({ ...v, name: v.playerName ? `${v.short} (${v.playerName})` : v.name }));
    audio.music(nationById[over.winner]?.style || null);
    const p = cam.regionPos(nationById[over.winner].capital);
    await cam.flyTo({ x: p.x, z: p.z + 2 }, clamp(cam.overview * 3, cam.minZoom, 2.4), 1400);
    W().fx(nationById[over.winner].capital, 'absorb');
    log({ type: 'gameover', over });
    ui.showGameOver({
      winner: over.winner, reason: over.reason, ranking,
      onRestart: () => deps.onRestart && deps.onRestart(),
    });
  }

  return {
    runGame,
    tap,
    syncWorld,
    nationView,
    get game() { return game; },
    get humans() { return humans; },
    get shown() { return shown; },
  };
}
