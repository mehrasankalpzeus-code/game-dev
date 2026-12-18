// All-bot balance sim. Run from superstate/: node tools/sim.mjs [games=500]
import { Game, mulberry32, LOCALS } from '../js/game.js';
import { chooseMove } from '../js/ai.js';
import { NATIONS, nationById } from '../js/data.js';

const GAMES = +process.argv[2] || 500;
const ids = NATIONS.map(n => n.id);
const botScore = (kind, skill, rng) => Math.max(0, Math.min(100, 50 + (skill - 0.5) * 60 + rng() * 30));

const wins = Object.fromEntries(ids.map(i => [i, 0]));
const moveFreq = {}, moveOk = {};
let takeovers = 0, absorbs = 0, totalRegions = 0, totalTier = 0, totalEras = 0, survivors = 0;
const finalRegions = Object.fromEntries(ids.map(i => [i, 0]));
const finalTier = Object.fromEntries(ids.map(i => [i, 0]));
const kinds = {};
const byNation = Object.fromEntries(ids.map(i => [i, {}]));
const finalPower = Object.fromEntries(ids.map(i => [i, 0]));
let errors = 0;
const absorbPairs = {};

function check(cond, msg) { if (!cond) throw new Error(msg); }

for (let g = 0; g < GAMES; g++) {
  const seed = 1000 + g * 7919;
  const rng = mulberry32(seed ^ 0xabc);
  try {
    const game = new Game({ seats: ids.map(id => ({ nationId: id, human: false, name: nationById[id].short })), seed });
    let guard = 0;
    let lastKind = null;
    while (!game.isOver().over) {
      check(++guard <= 20, 'game did not end');
      const inc = game.beginEra();
      check(Array.isArray(inc) && inc.every(i => i.amount >= 0), 'bad income');
      for (const nid of game.turnOrder()) {
        if (!game.nations[nid].alive) continue;
        if (game.isOver().over) break;
        const move = chooseMove(game, nid, rng);
        check(game.isLegal(nid, move), `illegal move ${JSON.stringify(move)} by ${nid} era ${game.era}`);
        moveFreq[move.type] = (moveFreq[move.type] || 0) + 1;
        byNation[nid][move.type] = (byNation[nid][move.type] || 0) + 1;
        const duel = game.needsDuel(nid, move);
        let scores = null;
        if (duel) {
          const again = game.needsDuel(nid, move);
          check(again === duel, 'duel not cached');
          check(duel.kind !== lastKind, 'same mini game twice in a row');
          lastKind = duel.kind;
          kinds[duel.kind] = (kinds[duel.kind] || 0) + 1;
          const a = botScore(duel.kind, nationById[nid].skill[duel.kind], rng);
          const d = duel.defender === 'locals' ? duel.defenderScore
            : botScore(duel.kind, nationById[duel.defender].skill[duel.kind], rng);
          scores = { attackerScore: a, defenderScore: d };
        }
        const r = game.resolve(nid, move, scores);
        check(!r.illegal, 'resolve said illegal');
        check(typeof r.text === 'string' && r.text.length > 0, 'no text');
        if (r.ok) moveOk[move.type] = (moveOk[move.type] || 0) + 1;
        if (r.absorbed) { absorbs++; absorbPairs[nid + '>' + r.absorbed] = (absorbPairs[nid + '>' + r.absorbed] || 0) + 1; }
        for (const id of ids) check(game.nations[id].credits >= 0, `negative credits ${id}`);
      }
      if (!game.isOver().over) {
        const ev = game.rollEvent();
        check(ev.lines.length > 0, 'event without lines');
        for (const id of ids) check(game.nations[id].credits >= 0, `negative credits after event ${id}`);
      }
      game.endEra();
      for (const id of ids) check(game.nations[id].credits >= 0, `negative credits ${id}`);
    }
    const res = game.isOver();
    wins[res.winner]++;
    if (res.reason === 'takeover') takeovers++;
    totalEras += game.era;
    for (const id of ids) {
      finalPower[id] += game.power(id);
      if (!game.nations[id].alive) continue;
      survivors++;
      const rc = game.regionsOf(id).length;
      totalRegions += rc; totalTier += game.nations[id].tier;
      finalRegions[id] += rc; finalTier[id] += game.nations[id].tier;
    }
    if (g === 0) console.log('Sample log (game 1):\n  ' + game.log.slice(0, 14).join('\n  ') + '\n');
  } catch (e) {
    errors++;
    if (errors <= 3) console.error(`game ${g} seed ${seed}:`, e.stack);
  }
}

const pct = x => (100 * x / GAMES).toFixed(1) + '%';
console.log(`Games: ${GAMES}, errors: ${errors}`);
console.log('Win rate:', ids.map(i => `${i} ${pct(wins[i])}`).join(' | '));
console.log(`Takeover games: ${pct(takeovers)}, nations absorbed: ${absorbs} (${(absorbs / GAMES).toFixed(2)}/game)`, JSON.stringify(absorbPairs));
console.log(`Avg final regions per surviving nation: ${(totalRegions / survivors).toFixed(2)}, avg tier: ${(totalTier / survivors).toFixed(2)}`);
console.log('Avg final regions/tier by nation:', ids.map(i => `${i} ${(finalRegions[i] / GAMES).toFixed(1)}/${(finalTier[i] / GAMES).toFixed(1)}`).join(' | '));
const totalMoves = Object.values(moveFreq).reduce((a, b) => a + b, 0);
console.log('Move frequency:', Object.entries(moveFreq).sort((a, b) => b[1] - a[1])
  .map(([k, v]) => `${k} ${(100 * v / totalMoves).toFixed(1)}% (won ${(100 * (moveOk[k] || 0) / v).toFixed(0)}%)`).join(' | '));
console.log('Avg final power:', ids.map(i => `${i} ${(finalPower[i] / GAMES).toFixed(1)}`).join(' | '));
if (process.env.VERBOSE) for (const i of ids) console.log('  ' + i + ' moves/game:', Object.entries(byNation[i]).map(([k, v]) => `${k} ${(v / GAMES).toFixed(2)}`).join(' '));
console.log('Locals:', JSON.stringify(LOCALS));
console.log('Mini games:', JSON.stringify(kinds));
if (errors) process.exit(1);
