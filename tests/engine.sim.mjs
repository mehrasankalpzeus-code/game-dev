// Plays many bot-only matches straight through the engine and checks invariants.
import { createRequire } from 'module';
const require = createRequire(import.meta.url);
const E = require('../src/engine.js');

function cardVal(state){ return 2 + Math.floor(E.rng(state)*13); }
function botBlackjack(state, pid, bet){
  const draw=()=>{const r=1+Math.floor(E.rng(state)*13); return r>10?10:r;};
  const total=(h)=>{let t=h.reduce((a,b)=>a+b,0); if(h.includes(1)&&t+10<=21) t+=10; return t;};
  const me=[draw(),draw()], dl=[draw(),draw()];
  if (total(me)===21) return 'blackjack';
  while(E.Bot.hitBlackjack(total(me), dl[0]===1?11:dl[0])) { me.push(draw()); if(total(me)>21) return 'bust'; }
  while(total(dl)<17) dl.push(draw());
  if (total(dl)>21||total(me)>total(dl)) return 'win';
  return total(me)===total(dl)?'push':'lose';
}
function playOne(seed){
  const s = E.create({seed, seats: E.FAMILY_ORDER.map(f=>({fam:f,human:false}))});
  E.resolveToast(s,{winner: E.pick(s, s.players).id, early: []});
  let guard=0;
  while(s.phase!=='dawn' && guard++<500){
    if(s.phase==='turn'){
      const p=E.currentPlayer(s);
      const t=E.Bot.table(s,p.id);
      if(t){
        if(t.kind==='blackjack') E.applyBlackjack(s,p.id,t.bet,botBlackjack(s,p.id,t.bet));
        else if(t.kind==='high') E.applyHighTable(s,p.id,t.target,t.stake,cardVal(s),cardVal(s));
        else if(t.kind==='wheel') E.applyWheel(s,p.id,t.stake,t.bet,Math.floor(E.rng(s)*13));
        else if(t.kind==='pact'){ const g=E.Bot.acceptPact(s,t.partner,p.id); E.applyPact(s,p.id,t.partner,t.give,g,!!g); }
        else if(t.kind==='tip') E.applyTipOff(s,p.id);
      }
      E.lockChoice(s,p.id,E.Bot.choose(s,p.id));
    } else if(s.phase==='race') E.runRace(s);
    else if(s.phase==='event'){ s.players.forEach(p=>{const d=E.Bot.nudge(s,p.id); if(d) E.nudge(s,p.id,d);}); E.resolveEvent(s); }
    else if(s.phase==='break'){ E.drawBreak(s); E.continueAfterBreak(s); }
    else throw new Error('bad phase '+s.phase);
    for(const p of s.players){ for(const k of ['chips','bags','pages']) if(p[k]<0||!Number.isFinite(p[k])) throw new Error(`seed ${seed} ${p.id} ${k}=${p[k]}`); if(p.powerups.length>2) throw new Error('too many powerups'); }
    const pages=s.players.reduce((a,p)=>a+p.pages,0)+s.pagesLeft;
    if(pages!==5) throw new Error(`seed ${seed} pages ${pages}`);
  }
  if(s.phase!=='dawn') throw new Error('stuck '+seed);
  return s;
}
const N=+process.argv[2]||2000; const stats={why:{},winner:{},owner:0,house:0,inside:0,sellout:0,legs:0,path:{},woke:0,down:0};
for(let i=1;i<=N;i++){ const s=playOne(i*7919); const e=s.ending;
  stats.why[e.why]=(stats.why[e.why]||0)+1; if(e.houseWins) stats.house++; if(e.owner) stats.owner++;
  if(e.winner){ stats.winner[e.winner]=(stats.winner[e.winner]||0)+1; if(E.player(s,e.winner).role==='inside') stats.inside++; }
  if(e.sellout) { stats.sellout++; if(e.winner===e.sellout.by) stats.selloutWin=(stats.selloutWin||0)+1; } else if(e.winner && E.player(s,e.winner).role==="inside") stats.insideNoSell=(stats.insideNoSell||0)+1; stats.legs+=s.leg; stats.path[s.storyPath]=(stats.path[s.storyPath]||0)+1;
  if(s.croupier.awake) stats.woke++; if(s.croupier.down) stats.down++; }
stats.legs=(stats.legs/N).toFixed(2); console.log(JSON.stringify(stats,null,1));
