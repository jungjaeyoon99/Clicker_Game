#!/usr/bin/env node
/* ============================================================================
   Clicker_Game — scripts/verify_balance.js
   Balance simulator for the 24h+ play-time target (#14205).

   Simulates a realistic greedy player on the FINAL catalog (js/catalog.js):
     · sustained active tapping (configurable clicks/sec)
     · buys the best payback-efficiency purchase (regular items, ×mult items,
       epics, Stardust generators, Resonance / Hyperdrive / Star Forge)
     · prestiges whenever the cumulative-lifetime requirement is met
   and prints time-to-milestone (1K → 1Dc), every era start, epic, Stardust
   unlock, prestige, and the endgame clear time (Hadal Engine + The Big Bang).

   Usage: node scripts/verify_balance.js [--clicks 2.5] [--max-hours 80] [--json]
   ========================================================================== */
'use strict';
const path = require('path');
const ROOT = path.join(__dirname, '..');
require(path.join(ROOT, 'js/big.js'));
require(path.join(ROOT, 'js/catalog.js'));
require(path.join(ROOT, 'js/math.js'));
const M = global.ClickerMath;

function argNum(flag, dflt) {
  const i = process.argv.indexOf(flag);
  if (i > 0 && process.argv[i + 1]) return Number(process.argv[i + 1]);
  return dflt;
}
const CLICKS = argNum('--clicks', 2.5);
const MAX_H = argNum('--max-hours', 80);
const TRACE = process.argv.includes('--trace');
const TF = Number(process.env.TRACE_FROM || -1), TT = Number(process.env.TRACE_TO || -1);

const GEN_GROWTH = 1.15;
const PRESTIGE_REQ = (p) => global.ClickerCatalog.prestigeReq(p);

function simulate(opts) {
  opts = opts || {};
  const clicks = opts.clicks !== undefined ? opts.clicks : CLICKS;
  const maxH = opts.maxHours !== undefined ? opts.maxHours : MAX_H;
  const dt = 1;
  const milestones = {};
  const log = [];
  const state = {
    owned: {}, epics: {}, prestiges: 0, upgrades: { resonance: 0, hyperdrive: 0, tap: 0, lens: 0, forge: 0 },
    stardustOwned: {}, themes: { equipped: 'default', owned: { default: true } }, tasks: {}, score: 0, lifetimeScore: 0,
    personalManualMult: 1, personalAutoMult: 1, personalGlobalMult: 1, feverTimeRemaining: 0
  };
  let stardust = 0, lifetimeStardust = 0;
  let t = 0, done = false, finishT = null;
  let lastPrestige = 0, prestigeCount = 0;
  const marks = [
    ['1K', 1e3], ['10K', 1e4], ['100K', 1e5], ['1M', 1e6], ['10M', 1e7], ['100M (1h benchmark target)', 1e8],
    ['1B', 1e9], ['1T', 1e12], ['1Qa', 1e15], ['1Qi', 1e18], ['1Sx', 1e21], ['1Sp', 1e24], ['1Oc', 1e27], ['1No', 1e30]
  ];
  const erasSeen = {}, epicsSeen = {};
  let cur = null;
  const econ = {}; // default economy
  const ctx = { economy: econ, custom: [], customTasks: null, now: 0 };

  function derive() { return M.computeDerived(state, ctx); }
  function totalCPS(d) { return d.autoCPS + d.manualCPS * clicks; }

  function tryBuyScore(d) {
    // best-efficiency affordable purchase (regular items, ×mult items, epics, Star Forge)
    const total = totalCPS(d);
    const autoFactor = d.itemMult * d.epicMult * d.themeMult * d.taskMult * d.prestigeMult * d.resonance * d.gAuto;
    const manualFactor = d.itemMult * d.epicMult * d.themeMult * d.taskMult * d.prestigeMult * d.resonance * d.gMan;
    const perCps = autoFactor + manualFactor * clicks;
    let best = null; // {kind, id, cost, payback, n}
    for (const it of global.CATALOG) {
      const n = state.owned[it.id] || 0;
      if (n >= it.maxOwned) continue;
      const era = global.ERA_MAP[it.era];
      if (state.lifetimeScore < era.unlockAt) continue;
      const cs = M.costOf(it, n, null);
      // batch up to 25 units at once when affordable (keeps the sim fast)
      let batch = 0; let cost = 0;
      const bs = global.Big.B;
      if (it.mult > 0) {
        batch = 1;
        cost = global.Big.toNumber(global.Big.mul(bs(cs.cost), global.Big.pow(bs(cs.scale), n)));
      } else {
        const aff = Math.min(it.maxOwned - n, M.maxBuy(it, n, state.score, null));
        if (aff <= 0) continue;
        batch = Math.min(aff, 25);
        cost = M.batchCost(it, n, batch, null);
      }
      if (cost > state.score) continue;
      let gain;
      if (it.mult > 0) gain = total * (it.mult - 1);
      else gain = it.cps * perCps * batch;
      if (gain <= 0) continue;
      const payback = cost / gain;
      if (!best || payback < best.payback) best = { kind: 'item', id: it.id, n: batch, cost: cost, gain: gain, payback: payback };
    }
    for (const e of global.EPICS) {
      if (state.epics[e.id]) continue;
      if (e.cost > state.score) continue;
      const gain = total * (e.mult - 1);
      const payback = e.cost / gain;
      if (!best || payback < best.payback) best = { kind: 'epic', id: e.id, n: 1, cost: e.cost, gain: gain, payback: payback };
    }
    // Star Forge (score → stardust rate +5%/lvl), only after Stardust unlock
    if (state.lifetimeScore >= global.STARDUST_UNLOCK) {
      const up = global.ClickerCatalog.UP_MAP.forge, lvl = state.upgrades.forge;
      if (lvl < up.max) {
        const cost = global.ClickerCatalog.upgradeCost(up, lvl);
        const rateNow = d.stardustRate || 0;
        const deltaRate = rateNow * (0.05 / global.ClickerCatalog.forgeMult(lvl));
        const scorePerStardust = (total / Math.max(rateNow, 1e-12));
        const gain = deltaRate * scorePerStardust;
        if (cost <= state.score && gain > 0) {
          const payback = cost / gain;
          if (!best || payback < best.payback) best = { kind: 'forge', id: 'forge', n: 1, cost: cost, gain: gain, payback: payback };
        }
      }
    }
    if (!best) return false;
    if (best.cost < 1e-9) best.cost = 1;
    if (TF >= 0 && t >= TF && t <= TT) console.log('  [buy ' + t.toFixed(0) + 's] ' + best.kind + ':' + best.id + ' n=' + best.n + ' cost=' + best.cost.toExponential(2) + ' payback=' + best.payback.toFixed(0) + 's score=' + state.score.toExponential(2) + ' life=' + state.lifetimeScore.toExponential(2));
    state.score -= best.cost;
    if (best.kind === 'item') state.owned[best.id] = (state.owned[best.id] || 0) + best.n;
    else if (best.kind === 'epic') { state.epics[best.id] = t; if (!epicsSeen[best.id]) { epicsSeen[best.id] = t; log.push({ t, kind: 'epic', id: best.id, h: t / 3600 }); } }
    else if (best.kind === 'forge') state.upgrades.forge += 1;
    return true;
  }

  function trySpendStardust(d) {
    // evaluate stardust-market purchases (generators, resonance, hyperdrive) by score-equivalent efficiency
    const total = totalCPS(d);
    const sRate = d.stardustRate || 0;
    const scorePerStardust = total / Math.max(sRate, 1e-9);
    let best = null;
    for (const g of global.STARDUST_GENS) {
      const n = state.stardustOwned[g.id] || 0;
      const cost = g.cost * Math.pow(GEN_GROWTH, n);
      if (cost > stardust) continue;
      const gainRate = g.rate * d.hyperdrive * d.forgeBonus;
      const gain = gainRate * scorePerStardust; // score-equivalent per second
      const payback = cost / Math.max(gain, 1e-30);
      if (!best || payback < best.payback) best = { kind: 'gen', id: g.id, cost, payback };
    }
    for (const uid of ['resonance', 'hyperdrive']) {
      const up = global.ClickerCatalog.UP_MAP[uid], lvl = state.upgrades[uid];
      if (lvl >= up.max) continue;
      const cost = global.ClickerCatalog.upgradeCost(up, lvl);
      if (cost > stardust) continue;
      let gain;
      if (uid === 'resonance') {
        const rNew = global.ClickerCatalog.resonanceMult(lvl + 1), rOld = global.ClickerCatalog.resonanceMult(lvl);
        gain = total * (rNew / rOld - 1);
      } else {
        const hNew = global.ClickerCatalog.hyperdriveMult(lvl + 1), hOld = global.ClickerCatalog.hyperdriveMult(lvl);
        gain = sRate * (hNew / hOld - 1) * scorePerStardust;
      }
      if (gain <= 0) continue;
      const payback = cost / gain;
      if (!best || payback < best.payback) best = { kind: 'up', id: uid, cost, payback };
    }
    if (!best) return false;
    stardust -= best.cost;
    if (best.kind === 'gen') state.stardustOwned[best.id] = (state.stardustOwned[best.id] || 0) + 1;
    else state.upgrades[best.id] += 1;
    return true;
  }

  function checkMilestones() {
    for (const [name, v] of marks) {
      if (!milestones[name] && state.lifetimeScore >= v) { milestones[name] = t; log.push({ t, kind: 'goal', id: name, h: t / 3600 }); }
    }
    for (const e of global.ERAS) {
      if (!erasSeen[e.id] && e.unlockAt > 0 && state.lifetimeScore >= e.unlockAt) {
        erasSeen[e.id] = t; log.push({ t, kind: 'era', id: e.id, h: t / 3600 });
      }
    }
    if (!milestones['__stardust'] && state.lifetimeScore >= global.STARDUST_UNLOCK) { milestones['__stardust'] = t; log.push({ t, kind: 'unlock', id: 'Stardust Universe', h: t / 3600 }); }
    if (!milestones['__deepsea'] && state.lifetimeScore >= global.ERA_MAP.deepsea.unlockAt) { milestones['__deepsea'] = t; log.push({ t, kind: 'era', id: 'deepsea', h: t / 3600 }); }
  }

  const maxSteps = Math.round(maxH * 3600 / dt);
  let step = 0;
  for (step = 0; step < maxSteps; step++) {
    t = step * dt;
    ctx.now = t * 1000;
    let d = derive();
    let guard = 0;
    // buy loop (score market)
    while (guard++ < 60 && tryBuyScore(d)) { d = derive(); }
    // stardust market
    if (state.lifetimeScore >= global.STARDUST_UNLOCK) {
      guard = 0;
      while (guard++ < 80 && trySpendStardust(d)) { d = derive(); }
    }
    // income
    const income = (d.autoCPS + d.manualCPS * clicks) * dt;
    state.score += income; state.lifetimeScore += income;
    if (state.lifetimeScore >= global.STARDUST_UNLOCK) { const s = d.stardustRate * dt; stardust += s; lifetimeStardust += s; }
    checkMilestones();
    if (TRACE && step % 600 === 599) {
      const dd = derive();
      const mults = [];
      for (const it of global.CATALOG) if (it.mult && state.owned[it.id]) mults.push(it.id);
      console.log('  [trace ' + (t / 60).toFixed(0) + 'm] life=' + state.lifetimeScore.toExponential(2) + ' cps=' + totalCPS(dd).toExponential(2) + ' auto=' + dd.autoCPS.toExponential(2) + ' manual=' + dd.manualCPS.toExponential(2) + ' itemMult=' + dd.itemMult.toExponential(2) + ' epicMult=' + dd.epicMult + ' theme=' + dd.themeMult + ' prestige=' + dd.prestigeMult + ' res=' + dd.resonance.toFixed(2) + ' mults=' + mults.join(',') + ' prestiges=' + state.prestiges + ' sd=' + stardust.toFixed(0) + ' gen=' + JSON.stringify(state.stardustOwned));
    }

    // prestige: cumulative lifetime requirement, at most once per 5 minutes
    const req = PRESTIGE_REQ(state.prestiges);
    if (state.lifetimeScore >= req && (t - lastPrestige) > 300) {
      lastPrestige = t; prestigeCount += 1;
      const before = state.prestiges;
      state.prestiges += 1;
      state.owned = {}; state.stardustOwned = {}; state.score = 0;
      // small stardust grant per prestige once the universe is open
      if (state.lifetimeScore >= global.STARDUST_UNLOCK) { const g = 25 * state.prestiges; stardust += g; lifetimeStardust += g; }
      log.push({ t, kind: 'prestige', id: 'prestige#' + state.prestiges, h: t / 3600 });
    }
    // endgame clear: Hadal Engine owned + The Big Bang epic
    if (!done && (state.owned['hadal-engine'] || 0) >= 1 && state.epics['big-bang']) {
      done = true; finishT = t; break;
    }
  }
  const final = derive();
  return { clicks, milestones, log, done, finishT, finishH: finishT !== null ? finishT / 3600 : null, finalLifetime: state.lifetimeScore,
    owned: state.owned, epics: state.epics, prestiges: state.prestiges, upgrades: state.upgrades, stardustOwned: state.stardustOwned, stardust,
    cps: totalCPS(final), autoCPS: final.autoCPS, manualCPS: final.manualCPS, steps: step };
}

function fmtH(t) {
  if (t === undefined || t === null) return '—';
  const h = t / 3600;
  if (h < 1) return (t / 60).toFixed(1) + ' min';
  return h.toFixed(2) + ' h';
}

function report(r) {
  console.log('══════════════════════════════════════════════════════════════════════════════');
  console.log(' Clicker_Game balance simulation — ' + r.clicks + ' clicks/s sustained active play, greedy buys, periodic prestiges');
  console.log('══════════════════════════════════════════════════════════════════════════════');
  const keys = ['1K', '10K', '100K', '1M', '10M', '100M (1h benchmark target)', '1B', '1T', '1Qa', '1Qi', '1Sx', '1Sp', '1Oc', '1No'];
  console.log(' Score milestones:');
  keys.forEach((k) => { console.log('   ' + k.padEnd(30) + fmtH(r.milestones[k])); });
  console.log('\n Timeline (eras / epics / unlocks / prestiges):');
  r.log.forEach((e) => {
    if (e.kind === 'goal') return;
    console.log('   ' + fmtH(e.t).padStart(10) + '  ' + e.kind.padEnd(8) + '  ' + e.id);
  });
  console.log('\n Final state after ' + fmtH(r.steps) + ': lifetime=' + r.finalLifetime.toExponential(3) + ' cps=' + r.cps.toExponential(3) +
    ' prestiges=' + r.prestiges + ' epics=' + Object.keys(r.epics).length + '/9 upgrades=' + JSON.stringify(r.upgrades));
  console.log(r.done ? (' ✔ ENDGAME CLEARED at ' + r.finishH.toFixed(2) + ' h (' + fmtH(r.finishT) + ')') : ' ✘ endgame NOT cleared within ' + (r.steps / 3600) + ' h');
  console.log('');
}

if (require.main === module) {
const main = simulate({ clicks: CLICKS, maxHours: MAX_H });
report(main);
const casual = simulate({ clicks: 1.2, maxHours: Math.max(MAX_H, 48) });
console.log('— casual profile (1.2 clicks/s): endgame ' + (casual.done ? ('cleared at ' + casual.finishH.toFixed(2) + ' h') : 'not cleared in ' + (casual.steps / 3600) + ' h') +
  ' · 100M at ' + fmtH(casual.milestones['100M (1h benchmark target)']) + ' · 1M at ' + fmtH(casual.milestones['1M']));

if (process.argv.includes('--json') && main) {
  console.log(JSON.stringify({ active: { clicks: CLICKS, done: main.done, finishH: main.finishH, milestones: main.milestones, log: main.log, prestiges: main.prestiges, upgrades: main.upgrades },
    casual: { clicks: 1.2, done: casual.done, finishH: casual.finishH, milestones: casual.milestones, prestiges: casual.prestiges } }, null, 2));
}
}
module.exports = { simulate, report };
