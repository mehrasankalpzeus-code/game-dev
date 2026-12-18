// End-to-end turn-flow test for js/flow.js (the turn loop main.js runs), with no DOM.
// Fakes: ui (resolves at once, humans pick random legal moves and targets, sometimes cancel or
// mis-tap), world (records state), camera, mini game host and scores.
// Run from superstate/:  node --import ./tools/register.mjs tools/flow-test.mjs [gamesPerSetup=300]
import { createFlow } from '../js/flow.js';
import { NATIONS, REGIONS, ERAS, nationById } from '../js/data.js';
import { mulberry32 } from '../js/game.js';

const GAMES = +process.argv[2] || 300;
const ids = NATIONS.map(n => n.id);
const WIN_SOUNDS = new Set(['win', 'lose', 'good', 'bad']);

function fail(msg) { throw new Error(msg); }

async function playOne(humanIds, seed, { conqueror = false, rig = false } = {}) {
  const r = mulberry32(seed ^ 0x5151);
  const pick = (arr) => arr[Math.floor(r() * arr.length)];
  const events = [];
  const stats = { absorbs: 0, humanTurns: 0, passes: 0, minigames: 0, cancels: 0, misTaps: 0, chooseCalls: 0, results: 0, gameOver: 0 };
  let flow = null;
  let holder = null;
  let chooseThisTurn = 0;

  // ---------- fake world
  const W = {
    owner: {}, tier: {}, commons: {}, locked: new Set(), shield: new Set(), pacts: new Set(), lastHighlight: [],
    setOwner(rid, nid) { if (!REGIONS.find(x => x.id === rid)) fail('setOwner bad region ' + rid); this.owner[rid] = nid || null; },
    setCapital(nid, tier, opts) {
      if (!nationById[nid]) fail('setCapital bad nation ' + nid);
      if (!(tier >= 1 && tier <= 5)) fail('setCapital bad tier ' + tier);
      this.tier[nid] = tier; this.commons[nid] = opts?.commons || 0;
    },
    setShield(nid, on) { on ? this.shield.add(nid) : this.shield.delete(nid); },
    setLocked(rid, on) { on ? this.locked.add(rid) : this.locked.delete(rid); },
    setPact(a, b, on) { const k = [a, b].sort().join('|'); on ? this.pacts.add(k) : this.pacts.delete(k); },
    highlight(list) { if (!Array.isArray(list) || !list.length) fail('highlight with no targets'); this.lastHighlight = list.slice(); },
    clearHighlight() { this.lastHighlight = []; },
    fx(rid, kind) { if (!REGIONS.find(x => x.id === rid)) fail(`fx on bad region ${rid} (${kind})`); },
    center() { return { x: 0, y: 0, z: 0 }; },
  };
  for (const reg of REGIONS) W.owner[reg.id] = reg.capital || null;
  for (const n of NATIONS) { W.tier[n.id] = 1; W.commons[n.id] = 0; }

  function checkWorld(where, { locks = true } = {}) {
    const g = flow.game;
    for (const reg of REGIONS) {
      if ((g.owner[reg.id] || null) !== W.owner[reg.id]) fail(`${where}: world owner of ${reg.id} is ${W.owner[reg.id]}, game says ${g.owner[reg.id]}`);
    }
    for (const id of ids) {
      const n = g.nations[id];
      if (W.tier[id] !== n.tier) fail(`${where}: world tier ${id} ${W.tier[id]} vs ${n.tier}`);
      if (id === 'usa' && W.commons[id] !== n.commons) fail(`${where}: world commons ${W.commons[id]} vs ${n.commons}`);
      const sh = n.alive && n.shieldEras > 0;
      if (sh !== W.shield.has(id)) fail(`${where}: shield ${id} world ${W.shield.has(id)} game ${sh}`);
    }
    const locked = new Set(Object.keys(g.locked).filter(k => g.locked[k]));
    if (locks && (locked.size !== W.locked.size || [...locked].some(k => !W.locked.has(k)))) fail(`${where}: locks differ ${[...locked]} vs ${[...W.locked]}`);
    const pacts = new Set();
    for (const id of ids) { const p = g.nations[id].pact; if (p && g.nations[id].alive) pacts.add([id, p.with].sort().join('|')); }
    if (pacts.size !== W.pacts.size || [...pacts].some(k => !W.pacts.has(k))) fail(`${where}: pacts differ ${[...pacts]} vs ${[...W.pacts]}`);
  }

  const passAndPlay = () => humanIds.filter(id => flow.game.nations[id].alive).length > 1;
  const nidOfPlayer = (name) => humanIds.find(id => `P-${id}` === name);

  // ---------- fake ui
  const ui = {
    hud: { show() {}, hide() {}, update(v) { if (!v || !Array.isArray(v.nations) || v.nations.length !== 4) fail('bad hud view'); } },
    async chooseMove(view, legal) {
      stats.chooseCalls++;
      if (++chooseThisTurn > 300) fail('human stuck re-choosing a move');
      const nid = view.activeNationId;
      const n = flow.game.nations[nid];
      if (!n || !n.human || !n.alive) fail('chooseMove for a non-human or dead nation ' + nid);
      if (passAndPlay() && holder !== nid) fail(`chooseMove for ${nid} but device is with ${holder}`);
      const ok = Object.keys(legal).filter(k => legal[k] && legal[k].ok);
      if (!ok.includes('pass')) fail('pass not legal');
      for (const k of ok) {
        const lm = legal[k];
        const needs = ['expand', 'strike', 'pact'].includes(k) || (k === 'special' && nationById[nid].special.id !== 'shield');
        if (needs && !lm.targets.length) fail(`legal ${k} with no targets for ${nid}`);
      }
      events.push('choose');
      if (conqueror) for (const k of ['strike', 'expand', 'special', 'build']) if (ok.includes(k) && r() < 0.85) return { type: k };
      return { type: pick(ok) };
    },
    prompt(text, { onCancel } = {}) {
      let closed = false;
      const targets = W.lastHighlight.slice();
      if (!targets.length) fail('prompt with nothing highlighted');
      const act = async () => {
        await null;
        if (closed) return;
        const x = r();
        if (x < 0.12) { stats.cancels++; closed = true; onCancel && onCancel(); return; }
        if (x < 0.3) {
          stats.misTaps++;
          const wrong = REGIONS.map(q => q.id).filter(q => !targets.includes(q));
          flow.tap(pick(wrong)); flow.tap(null);
          await null;
          if (closed) fail('a wrong tap closed the pick');
        }
        const caps = targets.filter(t => REGIONS.find(q => q.id === t).capital);
        flow.tap(conqueror && caps.length ? caps[0] : pick(targets));
        if (!closed) fail('tapping a glowing target did not close the pick');
      };
      act().catch(e => { events.push('ERR ' + e.message); });
      return () => { closed = true; };
    },
    async pickNation(title, nations) {
      if (!Array.isArray(nations) || !nations.length) fail('pickNation with no nations: ' + title);
      if (r() < 0.2) { stats.cancels++; return null; }
      return pick(nations).id;
    },
    async passDevice(nv) {
      if (!nv || !nationById[nv.id]) fail('passDevice bad nation');
      if (!flow.game.nations[nv.id].human) fail('passDevice to a bot ' + nv.id);
      stats.passes++;
      holder = nv.id;
      events.push('pass');
    },
    async showEvent(ev) { if (!ev || !ev.event) fail('showEvent bad'); checkWorld('before event', { locks: false }); /* the roll may have just locked a region */ events.push('event'); },
    async showDuelIntro(o) { if (!o.attacker?.id || !o.defender?.id) fail('duel intro sides'); events.push('intro'); },
    async showResult(o) {
      if (!o || typeof o.title !== 'string') fail('showResult bad');
      const prev = events[events.length - 1];
      if (prev && prev.startsWith('sfx:') && WIN_SOUNDS.has(prev.slice(4))) fail(`double sound: ${prev} right before showResult "${o.title}"`);
      if (/^\d{4}$/.test(o.title)) checkWorld('era card');
      stats.results++;
      events.push('result');
    },
    toast(t) { if (typeof t !== 'string' || !t) fail('empty toast'); },
    showIncome(list) { if (!Array.isArray(list)) fail('income not array'); },
    showRegionCard() {}, hideRegionCard() {},
    showGameOver(o) {
      stats.gameOver++;
      if (!nationById[o.winner]) fail('game over with no winner');
      if (!['time', 'takeover'].includes(o.reason)) fail('bad reason');
      if (o.ranking.length !== 4) fail('ranking length');
      checkWorld('game over');
      events.push('gameover');
    },
  };
  const audio = { sfx(n) { events.push('sfx:' + n); }, music() {} };

  flow = createFlow({
    ui, audio,
    getWorld: () => W,
    playMinigame: async (kind, opts) => {
      stats.minigames++;
      if (!opts.root) fail('no root');
      if (!['hack', 'rally', 'cargo', 'code'].includes(kind)) fail('bad kind ' + kind);
      const nid = nidOfPlayer(opts.player.name);
      if (!nid) fail('mini game for a non-human: ' + opts.player.name);
      if (passAndPlay() && holder !== nid) fail(`${nid} plays a mini game but device is with ${holder}`);
      events.push('minigame');
      return conqueror ? 100 : Math.floor(r() * 101);
    },
    botScore: (kind, skill, rr) => (conqueror ? 0 : Math.round(30 + skill * 45 + (rr() - 0.5) * 30)),
    cam: { flyTo: process.env.FLOW_TEST_BREAK === 'flight' ? () => new Promise(() => {}) : async () => {}, fitRegions: async () => {}, regionPos: () => ({ x: 0, z: 0 }), overview: 1, zoom: 1, minZoom: 0.3 },
    host: { open: () => ({}), close() {} },
    sleep: async () => { events.push('sleep'); },
    reduceMotion: true,
    log: (ev) => { if (ev.type === 'result' && / is absorbed/.test(ev.text || '')) stats.absorbs++; },
  });

  const seats = ids.map(id => ({ nationId: id, human: humanIds.includes(id), name: humanIds.includes(id) ? `P-${id}` : `${id} bot` }));
  // reset the per-turn move-sheet counter at the start of each human turn
  const g0 = Date.now();
  let timer;
  const stuck = new Promise((_, rej) => { timer = setTimeout(() => rej(new Error('STUCK: game never finished')), 5000); });
  const hud = ui.hud.update;
  let rigged = false;
  ui.hud.update = (v) => {
    // Takeover path: in 'rigged' games two bots are absorbed before era 1, so one more
    // capital ends the game early through the alive === 1 branch.
    if (rig && !rigged && flow.game) {
      rigged = true;
      const g = flow.game, me = humanIds[0];
      for (const bot of ids.filter(id => !humanIds.includes(id)).slice(0, 2)) {
        for (const rid of g.regionsOf(bot)) g.owner[rid] = me;
        g._absorb(bot, me);
      }
      flow.syncWorld({ animate: false });
    }
    hud(v);
    if (v.activeNationId && flow.game.nations[v.activeNationId].human) chooseThisTurn = 0;
  };
  let over;
  try {
    over = await Promise.race([flow.runGame(seats, { seed }), stuck]);
  } finally { clearTimeout(timer); }
  const errs = events.filter(e => e.startsWith('ERR'));
  if (errs.length) fail(errs[0]);
  if (!over || !over.over) fail('runGame returned but game not over');
  if (stats.gameOver !== 1) fail('showGameOver called ' + stats.gameOver + ' times');
  const g = flow.game;
  if (over.reason === 'time' && g.era !== ERAS) fail('time win before the last era: era ' + g.era);
  if (over.reason === 'takeover' && g.alive().length !== 1) fail('takeover with several alive');
  stats.reason = over.reason;
  stats.era = g.era;
  stats.ms = Date.now() - g0;
  return stats;
}

const SETUPS = [
  { name: '4 bots', humans: [] },
  { name: '1 human + 3 bots', humans: 'one' },
  { name: '2 humans + 2 bots', humans: 'two' },
  { name: '4 humans', humans: ids },
  { name: '1 conquering human + 3 weak bots', humans: 'one', conqueror: true },
  { name: '2 conquering humans + 2 weak bots', humans: 'two', conqueror: true },
  { name: '1 conquering human, 2 rivals pre-absorbed (total takeover end)', humans: 'one', conqueror: true, rig: true },
];

let totalGames = 0, totalFail = 0;
for (const setup of SETUPS) {
  const agg = { absorbs: 0, games: 0, done: 0, takeover: 0, minigames: 0, passes: 0, cancels: 0, misTaps: 0, chooseCalls: 0 };
  const fails = [];
  for (let i = 0; i < GAMES; i++) {
    const seed = 7 + i * 104729;
    let humans = setup.humans;
    if (humans === 'one') humans = [ids[i % 4]];
    if (humans === 'two') humans = [ids[i % 4], ids[(i + 1 + (i >> 2) % 3) % 4]];
    agg.games++;
    try {
      const s = await playOne(humans, seed, { conqueror: !!setup.conqueror, rig: !!setup.rig });
      agg.done++;
      if (s.reason === 'takeover') agg.takeover++;
      agg.absorbs += s.absorbs; agg.minigames += s.minigames; agg.passes += s.passes; agg.cancels += s.cancels; agg.misTaps += s.misTaps; agg.chooseCalls += s.chooseCalls;
    } catch (err) {
      fails.push(`seed ${seed} humans [${humans}]: ${err.message}`);
    }
  }
  totalGames += agg.games; totalFail += fails.length;
  console.log(`${setup.name}: ${agg.done}/${agg.games} finished, ${agg.takeover} total takeovers, ${agg.absorbs} capitals absorbed, ${agg.minigames} human mini games, ${agg.passes} device passes, ${agg.chooseCalls} move sheets, ${agg.cancels} cancels, ${agg.misTaps} mis-taps`);
  for (const f of fails.slice(0, 5)) console.log('  FAIL ' + f);
  if (fails.length > 5) console.log(`  ... and ${fails.length - 5} more`);
}
console.log(totalFail ? `FAILED: ${totalFail} of ${totalGames} games` : `OK: all ${totalGames} games finished with no errors`);
process.exit(totalFail ? 1 : 0);
