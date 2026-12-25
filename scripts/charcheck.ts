// What kind of life does each strategy lead? Not only how much it makes, but how evenly.
//   npx tsx scripts/charcheck.ts [days] [seed...]
// For each setting: three ships (launched on day 5, measured from day 65 on — a new ship is still finding its feet
// before that: shipbook.ts, SCORE.young) on each sea. Prints what a ship makes in a day and how far the ships of one
// setting lie apart, then the character of its voyages: how many, what one makes, how widely they scatter, the
// share that lose money, the tenth-best and tenth-worst of a hundred, the best and worst of a ship's life, and
// what the sea did to it (raids, what was taken, storms, coin the purse had to lend, ships lost).
// "profit" is what the voyages made (goods bought and sold): wages, repairs, coin taken by pirates and a lost hull
// are not in it — "purse/day" is what reached the player's purse less what the purse lent, and is the figure to hold
// a claim that two settings "make the same" against. The ± is how far the average might be off, from how the seas
// differ (ships of one sea share its luck). The dial sweeps (`bold`) keep 'steady's switches; `boldopen` turns the
// one that goes around dangerous waters off.
// The owner's word (2026-12-16): the side that takes the risk should make a little more. If the dials or the
// figures behind them (src/sim/nerve.ts, NERVE) are touched, run `pair` on forty seas and `mixed` on eighteen and see
// that 'daring' brings the purse a little more than 'steady' (5–15%; not the same, and not far more) while its
// voyages still lose money oftener, it is raided oftener and it loses more ships. Never trust the seas a figure was
// tuned on: a gain found on sixteen has vanished on forty fresh ones before.
//   SETS=presets (default) | pair | dials | bold | boldopen | bold3 | greed | greed3 | near | nearlow | ends | mixed     which settings to try
//   LEAD=0                                            measure from the day of launching (a new ship's first weeks;
//                                                     give the days to run as well, e.g. LEAD=0 … 45). Default 60
//   NERVE='{"trust":[0.4,1,2]}'                        other figures for nerve.ts, to see what each does
//   WARY='{"chase":1}'                                a careful captain chases a harbour's bounty as everyone does (nerve.ts)
//   PAR=4                                             seas run side by side
import './tune';
import { spawn } from 'node:child_process';
import { DIALS, setDial, setRule, setStrategy } from '../src/sim/fleet';
import { NERVE, WARY } from '../src/sim/nerve';
import { logbookOf } from '../src/sim/logbook';
import { shipTallyBetween, toPurse } from '../src/sim/shipbook';
import { advance } from '../src/sim/sim';
import { REGULAR } from '../src/sim/regular';
import { ROAM, roamCalls, roamGain } from '../src/sim/roam';
import { HOME, homeCalls, homeGain } from '../src/sim/home';
import { FEAST } from '../src/sim/feast';
import { ORDER } from '../src/sim/orders';
import { createWorld } from '../src/sim/world';
import type { OwnPreset, Ship, World } from '../src/sim/types';
import { grantShip } from './grant';

// (to try other figures: NERVE='{"trust":[0.4,1,2],"margin":[1,1,0.5]}')
if (process.env.NERVE) {
  const tried = JSON.parse(process.env.NERVE) as Record<string, readonly number[]>;
  // (a figure nerve.ts no longer has would be taken without a word and change nothing: a rule "measured" that is not there)
  for (const k of Object.keys(tried)) if (!(k in NERVE)) throw new Error(`NERVE has no figure '${k}' (it has: ${Object.keys(NERVE).join(', ')})`);
  Object.assign(NERVE as Record<string, readonly number[]>, tried);
}
// (to try other figures for the regular's price: REGULAR='{"edge":0}' is the sea without it, '{"edge":0.03,"calls":3}' …)
if (process.env.REGULAR) {
  const tried = JSON.parse(process.env.REGULAR) as Record<string, number>;
  for (const k of Object.keys(tried)) if (!(k in REGULAR)) throw new Error(`REGULAR has no figure '${k}' (it has: ${Object.keys(REGULAR).join(', ')})`);
  Object.assign(REGULAR, tried);
}
// (to try the sea without harbours' orders: ORDER='{"atOnce":0}' — or other figures for them: orders.ts)
// (…and for the welcome of a harbour long unvisited: ROAM='{"edge":0}' is the sea without it, '{"edge":0.02,"days":20}' …)
if (process.env.ROAM) {
  const tried = JSON.parse(process.env.ROAM) as Record<string, number>;
  for (const k of Object.keys(tried)) if (!(k in ROAM)) throw new Error(`ROAM has no figure '${k}' (it has: ${Object.keys(ROAM).join(', ')})`);
  Object.assign(ROAM, tried);
}
// (…and for the home harbour's price for its own ship and the pull of home: HOMESHIP='{"edge":0,"pull":0}' is the sea without them — home.ts)
if (process.env.HOMESHIP) {
  const tried = JSON.parse(process.env.HOMESHIP) as Record<string, number>;
  for (const k of Object.keys(tried)) if (!(k in HOME)) throw new Error(`HOME has no figure '${k}' (it has: ${Object.keys(HOME).join(', ')})`);
  Object.assign(HOME, tried);
}
if (process.env.ORDER) {
  const tried = JSON.parse(process.env.ORDER) as Record<string, number>;
  for (const k of Object.keys(tried)) if (!(k in ORDER)) throw new Error(`ORDER has no figure '${k}' (it has: ${Object.keys(ORDER).join(', ')})`);
  Object.assign(ORDER, tried);
}
// (festivals cried ahead and the orders for their tables — feast.ts: FEAST='{"share":0}' = no such orders, FEAST='{"ahead":0}' = as before 2026-12-22)
if (process.env.FEAST) {
  const tried = JSON.parse(process.env.FEAST) as Record<string, number>;
  for (const k of Object.keys(tried)) if (!(k in FEAST)) throw new Error(`FEAST has no figure '${k}' (it has: ${Object.keys(FEAST).join(', ')})`);
  Object.assign(FEAST, tried);
}
// (a careful captain and a harbour's bounty: WARY='{"chase":1}' is the sea in which he loads for it as everyone does)
if (process.env.WARY) {
  const tried = JSON.parse(process.env.WARY) as Record<string, number>;
  for (const k of Object.keys(tried)) if (!(k in WARY)) throw new Error(`WARY has no figure '${k}' (it has: ${Object.keys(WARY).join(', ')})`);
  Object.assign(WARY, tried);
}
const HOMES = ['auremar', 'tidewick', 'corran'];
const LEAD = Number(process.env.LEAD || 60);
if (!Number.isFinite(LEAD) || LEAD < 0) throw new Error(`LEAD must be a number of days (got '${process.env.LEAD}')`);

/** set a ship up; `i` is its place among the three, `seed` the sea (for fleets of several settings) */
type Tune = (w: World, s: Ship, i?: number, seed?: number) => string | void;
const preset = (p: OwnPreset): Tune => (w, s) => { setStrategy(w, s.id, p); };
const mid: Tune = (w, s) => { setStrategy(w, s.id, 'steady'); for (const d of DIALS) setDial(w, s.id, d, 0.5); };
const SETS: Record<string, [string, Tune][]> = {
  // the two ends side by side: what the careful end is spared and what the bold end is paid for its risk
  pair: [['steady', preset('steady')], ['daring', preset('daring')]],
  daring: [['daring', preset('daring')]],
  steady: [['steady', preset('steady')]],
  presets: [['steady', preset('steady')], ['daring', preset('daring')], ['pathfinder', preset('pathfinder')], ['provider', preset('provider')]],
  dials: [['all dials 50', mid], ...DIALS.flatMap((d): [string, Tune][] => [
    [`${d} 0`, (w, s) => { mid(w, s); setDial(w, s.id, d, 0); }],
    [`${d} 100`, (w, s) => { mid(w, s); setDial(w, s.id, d, 1); }],
  ])],
  bold: [0, 0.25, 0.5, 0.75, 1].map((v): [string, Tune] => [`bold ${v * 100}`, (w, s) => { mid(w, s); setDial(w, s.id, 'bold', v); }]),
  // …and with the switch that goes around dangerous waters off, as three of the four ready-made settings sail
  boldopen: [0, 0.25, 0.5, 0.75, 1].map((v): [string, Tune] => [`bold ${v * 100}, no shun`, (w, s) => { mid(w, s); setRule(w, s.id, 'shunDanger', false); setDial(w, s.id, 'bold', v); }]),
  bold3: [0, 0.5, 1].map((v): [string, Tune] => [`bold ${v * 100}`, (w, s) => { mid(w, s); setDial(w, s.id, 'bold', v); }]),
  greed3: [0, 0.5, 1].map((v): [string, Tune] => [`greed ${v * 100}`, (w, s) => { mid(w, s); setDial(w, s.id, 'greed', v); }]),
  greed: [0, 0.25, 0.5, 0.75, 1].map((v): [string, Tune] => [`greed ${v * 100}`, (w, s) => { mid(w, s); setDial(w, s.id, 'greed', v); }]),
  // the regular's price (src/sim/regular.ts) beside the ready-made settings: is 'near and often' a safe road to nearly
  // what 'daring' makes? `near` with REGULAR='{"edge":…}' before it; `nearlow` is only the settings the price touches
  near: [
    ['steady', preset('steady')], ['daring', preset('daring')], ['provider', preset('provider')],
    ...[0.1, 0.5, 1].map((v): [string, Tune] => [`greed ${v * 100}`, (w, s) => { mid(w, s); setDial(w, s.id, 'greed', v); }]),
    ['steady, greed 10', (w, s) => { setStrategy(w, s.id, 'steady'); setDial(w, s.id, 'greed', 0.1); }],
  ],
  // the welcome of a harbour long unvisited (src/sim/roam.ts) beside the ready-made settings: does the high end of
  // the 'wander' dial make what its low end makes, and is 'steady' turned to roam a safe road to what 'daring' makes?
  roam: [
    ['steady', preset('steady')], ['daring', preset('daring')], ['pathfinder', preset('pathfinder')],
    ...[0, 0.5, 1].map((v): [string, Tune] => [`wander ${v * 100}`, (w, s) => { mid(w, s); setDial(w, s.id, 'wander', v); }]),
    ['steady, wander 100', (w, s) => { setStrategy(w, s.id, 'steady'); setDial(w, s.id, 'wander', 1); }],
    ['steady,g10,w100', (w, s) => { setStrategy(w, s.id, 'steady'); setDial(w, s.id, 'greed', 0.1); setDial(w, s.id, 'wander', 1); }],
  ],
  roamlow: [
    ['pathfinder', preset('pathfinder')],
    ['wander 100', (w, s) => { mid(w, s); setDial(w, s.id, 'wander', 1); }],
    ['steady, wander 100', (w, s) => { setStrategy(w, s.id, 'steady'); setDial(w, s.id, 'wander', 1); }],
    ['steady,g10,w100', (w, s) => { setStrategy(w, s.id, 'steady'); setDial(w, s.id, 'greed', 0.1); setDial(w, s.id, 'wander', 1); }],
  ],
  // the home harbour's own ship (src/sim/home.ts) beside the ready-made settings: does the high end of the 'honor'
  // dial make what its low end makes, and is 'steady' turned to hold to home a safe road to what 'daring' makes —
  // alone, or with the regular's price and the long-absent sail's on top?
  honor: [
    ['steady', preset('steady')], ['daring', preset('daring')], ['provider', preset('provider')],
    ...[0, 0.5, 1].map((v): [string, Tune] => [`honor ${v * 100}`, (w, s) => { mid(w, s); setDial(w, s.id, 'honor', v); }]),
    ['steady, honor 100', (w, s) => { setStrategy(w, s.id, 'steady'); setDial(w, s.id, 'honor', 1); }],
    ['steady,g10,h100', (w, s) => { setStrategy(w, s.id, 'steady'); setDial(w, s.id, 'greed', 0.1); setDial(w, s.id, 'honor', 1); }],
    ['steady,g10,w100,h100', (w, s) => { setStrategy(w, s.id, 'steady'); setDial(w, s.id, 'greed', 0.1); setDial(w, s.id, 'wander', 1); setDial(w, s.id, 'honor', 1); }],
  ],
  // (only the three the figures are tuned on)
  honor3: [
    ['provider', preset('provider')],
    ['honor 100', (w, s) => { mid(w, s); setDial(w, s.id, 'honor', 1); }],
    ['steady, honor 100', (w, s) => { setStrategy(w, s.id, 'steady'); setDial(w, s.id, 'honor', 1); }],
  ],
  honorlow: [
    ['provider', preset('provider')],
    ['honor 100', (w, s) => { mid(w, s); setDial(w, s.id, 'honor', 1); }],
    ['steady, honor 100', (w, s) => { setStrategy(w, s.id, 'steady'); setDial(w, s.id, 'honor', 1); }],
    ['steady,g10,h100', (w, s) => { setStrategy(w, s.id, 'steady'); setDial(w, s.id, 'greed', 0.1); setDial(w, s.id, 'honor', 1); }],
    ['steady,g10,w100,h100', (w, s) => { setStrategy(w, s.id, 'steady'); setDial(w, s.id, 'greed', 0.1); setDial(w, s.id, 'wander', 1); setDial(w, s.id, 'honor', 1); }],
  ],
  nearlow: [
    ['provider', preset('provider')],
    ['greed 10', (w, s) => { mid(w, s); setDial(w, s.id, 'greed', 0.1); }],
    ['steady, greed 10', (w, s) => { setStrategy(w, s.id, 'steady'); setDial(w, s.id, 'greed', 0.1); }],
  ],
  // one of each on the same sea (which ship gets which setting turns with the seed): does a setting fare differently
  // among ships of another kind than among its own? Reported by setting.
  mixed: [['mixed', (w, s, i = 0, seed = 0) => { const p = (['steady', 'daring', 'provider'] as const)[(i + seed) % 3]; setStrategy(w, s.id, p); return p; }]],
  // the two ends of the sea's temper with the switches left alike, to see what the dials alone do
  ends: [
    ['steady', preset('steady')],
    ['steady, no shun', (w, s) => { setStrategy(w, s.id, 'steady'); setRule(w, s.id, 'shunDanger', false); }],
    ['daring', preset('daring')],
    ['daring, waits', (w, s) => { setStrategy(w, s.id, 'daring'); setRule(w, s.id, 'waitStorm', true); }],
  ],
};

interface ShipLife {
  days: number;
  voyages: number[];
  /** voyages a harbour's order paid a bounty on, and what the bounties came to; voyages that came too late for one,
   *  and what those made */
  paid: number;
  bounty: number;
  late: number[];
  /** what the cargoes cost, on average */
  stake: number;
  profitADay: number;
  purseADay: number;
  raids: number;
  robbed: number;
  storms: number;
  bail: number;
  /** welcomes as a sail long unseen (roam.ts) and what they came to, over the ship's whole life */
  roamN: number;
  roamGold: number;
  /** homecomings as the home harbour's own ship (home.ts) and what they came to, over the ship's whole life; and
   *  of the voyages measured, how many ended in the home harbour */
  homeN: number;
  homeGold: number;
  homeward: number;
  lifeDays: number;
  lost: boolean;
  /** how a lost ship ended (sunk in a storm or a raid, or its crew gone ashore in debt) */
  fate?: string;
  /** the ship's own coin and hull at the end (what it holds beyond what reached the purse) */
  gold: number;
  /** the setting it sailed under, where the ships of one sea differ */
  label?: string;
  /** the sea it sailed (ships of one sea share its luck: the ± is reckoned over seas, not ships) */
  seed: number;
  /** lost before the measuring began: left out of every figure, and counted apart */
  early?: boolean;
}

function life(seed: number, days: number, tune: Tune): ShipLife[] {
  const w = createWorld(seed);
  advance(w, 24 * 5);
  const labels: (string | void)[] = [];
  const mine = HOMES.map((home, i) => { const s = grantShip(w, home, 'steady')!; labels[i] = tune(w, s, i, seed); return s; });
  advance(w, 24 * LEAD);
  const from = mine.map((s) => ({ t: w.t, tally: { ...s.own!.tally }, alive: s.alive }));
  const seen = mine.map((s) => s.own!.tally.voyages);
  const sums = mine.map((s) => s.own!.tally.profit);
  const voyages: number[][] = mine.map(() => []);
  const endT = mine.map(() => w.t);
  const spent = mine.map(() => 0);
  const stakes: number[][] = mine.map(() => []);
  const paid = mine.map(() => 0);
  const bounty = mine.map(() => 0);
  const late: number[][] = mine.map(() => []);
  const homeward = mine.map(() => 0);
  for (let h = (5 + LEAD) * 24; h < days * 24; h += 2) {
    advance(w, 2);
    mine.forEach((s, i) => {
      if (!from[i].alive) return;
      const tl = s.own!.tally;
      spent[i] = Math.max(spent[i], s.merchant?.trip?.spent ?? 0);
      if (tl.voyages !== seen[i]) {
        stakes[i].push(spent[i]);
        spent[i] = 0;
        // (two voyages cannot end within two hours: the difference of the sums is the one voyage's profit)
        voyages[i].push(tl.profit - sums[i]);
        // (the voyage just ended is the first line of the ship's logbook: it is kept newest first. Until 2026-12-24
        //  this read the last line — the oldest of the twenty-four kept — so a bounty or a late arrival was paired
        //  with another voyage's profit: the counts came out nearly right, what a late voyage made did not)
        const line = logbookOf(s)[0];
        if (line?.bounty) { paid[i]++; bounty[i] += line.bounty; }
        if (line?.late) late[i].push(tl.profit - sums[i]);
        if (line?.to === s.homePortId) homeward[i]++;
        seen[i] = tl.voyages;
        sums[i] = tl.profit;
      }
      if (s.alive) endT[i] = w.t;
    });
  }
  return mine.map((s, i): ShipLife => {
    if (!from[i].alive) return { days: 0, voyages: [], paid: 0, bounty: 0, late: [], stake: 0, profitADay: 0, purseADay: 0, raids: 0, robbed: 0, storms: 0, bail: 0, roamN: 0, roamGold: 0, homeN: 0, homeGold: 0, homeward: 0, lifeDays: 0, lost: true, fate: w.graveyard.find((g) => g.id === s.id)?.fate ?? '?', gold: 0, label: labels[i] || undefined, seed, early: true };
    const d = Math.max(1, (endT[i] - from[i].t) / 24);
    const t = shipTallyBetween(from[i].tally, s.own!.tally);
    return { days: d, voyages: voyages[i], paid: paid[i], bounty: bounty[i], late: late[i], stake: mean(stakes[i]), profitADay: t.profit / d, purseADay: toPurse(t) / d, raids: t.raids, robbed: t.robbed, storms: t.storms, bail: t.bail, roamN: roamCalls(s), roamGold: roamGain(s), homeN: homeCalls(s), homeGold: homeGain(s), homeward: homeward[i], lifeDays: Math.max(1, (endT[i] - s.bornT) / 24), lost: !s.alive, fate: s.alive ? undefined : w.graveyard.find((g) => g.id === s.id)?.fate ?? '?', gold: s.alive ? s.gold : 0, label: labels[i] || undefined, seed };
  });
}

const mean = (xs: number[]) => (xs.length ? xs.reduce((a, b) => a + b, 0) / xs.length : 0);
const sd = (xs: number[]) => { const m = mean(xs); return xs.length > 1 ? Math.sqrt(xs.reduce((a, x) => a + (x - m) ** 2, 0) / (xs.length - 1)) : 0; };
const at = (sorted: number[], q: number) => (sorted.length ? sorted[Math.min(sorted.length - 1, Math.max(0, Math.round(q * (sorted.length - 1))))] : 0);
const n0 = (x: number, w = 5) => x.toFixed(0).padStart(w);

/** how the lost ships ended: " (raid 2, storm 1)" */
function fates(lives: ShipLife[]): string {
  const by: Record<string, number> = {};
  for (const l of lives) if (l.fate) by[l.fate] = (by[l.fate] ?? 0) + 1;
  const parts = Object.entries(by).map(([k, n]) => `${k} ${n}`);
  return parts.length ? ` (${parts.join(', ')})` : '';
}

function report(name: string, everyone: ShipLife[]) {
  // (a ship lost before the measuring began says nothing of a day's profit, but it was lost all the same)
  const early = everyone.filter((l) => l.early);
  const lives = everyone.filter((l) => !l.early);
  const all = lives.flatMap((l) => l.voyages).sort((a, b) => a - b);
  const perDay = lives.map((l) => l.profitADay);
  // the ships of one sea share its luck: how far the average might be off is told by how the seas differ
  const seas = [...new Set(lives.map((l) => l.seed))].map((seed) => mean(lives.filter((l) => l.seed === seed).map((l) => l.profitADay)));
  const off = sd(seas) / Math.sqrt(Math.max(1, seas.length));
  // (how far the purse figure might be off, likewise from how the seas differ)
  const purses = [...new Set(lives.map((l) => l.seed))].map((seed) => mean(lives.filter((l) => l.seed === seed).map((l) => l.purseADay)));
  const purseOff = sd(purses) / Math.sqrt(Math.max(1, purses.length));
  const days = lives.reduce((a, l) => a + l.days, 0);
  console.log(
    `${name.padEnd(16)} ships ${String(lives.length).padStart(2)}  profit/day ${n0(mean(perDay), 4)} ±${n0(off, 2)} (ships apart ${n0(sd(perDay), 3)})  purse/day ${n0(mean(lives.map((l) => l.purseADay)), 4)} ±${n0(purseOff, 2)}` +
    `  | voyages/100d ${n0((100 * all.length) / days, 3)}  stake ${n0(mean(lives.map((l) => l.stake)), 4)}  each ${n0(mean(all), 4)}  scatter ${n0(sd(all), 4)}  losing ${n0((100 * all.filter((v) => v < 0).length) / Math.max(1, all.length), 2)}%` +
    `  p10 ${n0(at(all, 0.1), 5)}  p90 ${n0(at(all, 0.9), 5)}  best ${n0(mean(lives.map((l) => Math.max(0, ...l.voyages))), 5)}  worst ${n0(mean(lives.map((l) => Math.min(0, ...l.voyages))), 6)}` +
    `  | raids/100d ${((100 * lives.reduce((a, l) => a + l.raids, 0)) / days).toFixed(1).padStart(4)}  robbed/100d ${n0((100 * lives.reduce((a, l) => a + l.robbed, 0)) / days, 4)}  storms/100d ${((100 * lives.reduce((a, l) => a + l.storms, 0)) / days).toFixed(1).padStart(4)}  bail/100d ${n0((100 * lives.reduce((a, l) => a + l.bail, 0)) / days, 4)}  lost ${lives.filter((l) => l.lost).length}${fates(lives)}${early.length ? `, and ${early.length} before day ${5 + LEAD}${fates(early)}` : ''}`,
  );
  // (harbours' orders: how often a ship was paid a bounty, what it came to, how often it came too late and what a late voyage made)
  const lateAll = lives.flatMap((l) => l.late);
  const paidN = lives.reduce((a, l) => a + l.paid, 0);
  console.log(
    `${''.padEnd(16)} orders: paid/100d ${((100 * paidN) / days).toFixed(2)}  bounty/day ${(lives.reduce((a, l) => a + l.bounty, 0) / days).toFixed(1)}  late/100d ${((100 * lateAll.length) / days).toFixed(2)} (${lateAll.length} voyages: each ${n0(mean(lateAll), 4)}, losing ${lateAll.filter((v) => v < 0).length}, worst ${n0(Math.min(0, ...lateAll), 5)})  | long-away welcomes/100d ${((100 * lives.reduce((a, l) => a + l.roamN, 0)) / Math.max(1, lives.reduce((a, l) => a + l.lifeDays, 0))).toFixed(1)}  welcome gold/day ${(lives.reduce((a, l) => a + l.roamGold, 0) / Math.max(1, lives.reduce((a, l) => a + l.lifeDays, 0))).toFixed(1)}` +
    `  | homeward voyages ${n0((100 * lives.reduce((a, l) => a + l.homeward, 0)) / Math.max(1, all.length), 2)}%  homecomings/100d ${((100 * lives.reduce((a, l) => a + l.homeN, 0)) / Math.max(1, lives.reduce((a, l) => a + l.lifeDays, 0))).toFixed(1)}  home gold/day ${(lives.reduce((a, l) => a + l.homeGold, 0) / Math.max(1, lives.reduce((a, l) => a + l.lifeDays, 0))).toFixed(1)}`,
  );
}

const sets = SETS[process.env.SETS ?? 'presets'] ?? SETS.presets;
if (process.argv[2] === '--one') {
  // (a child: one sea, every setting; the lives go back as a line of JSON)
  const [, , , d, seed] = process.argv;
  process.stdout.write(JSON.stringify(sets.map(([, tune]) => life(Number(seed), Number(d), tune))) + '\n');
} else {
  const days = Number(process.argv[2] ?? 310);
  const seeds = process.argv.slice(3).map(Number).filter((n) => Number.isFinite(n));
  if (!seeds.length) seeds.push(5, 7, 11, 13, 17, 23);
  const par = Math.max(1, Number(process.env.PAR ?? 4));
  const out: ShipLife[][][] = [];
  const queue = [...seeds];
  const worker = async () => {
    for (let seed = queue.shift(); seed !== undefined; seed = queue.shift()) {
      const text = await new Promise<string>((resolve, reject) => {
        const child = spawn(process.execPath, [...process.execArgv, process.argv[1], '--one', String(days), String(seed)], { env: process.env, stdio: ['ignore', 'pipe', 'inherit'] });
        let buf = '';
        child.stdout.on('data', (c) => { buf += c; });
        child.on('close', (code) => (code === 0 ? resolve(buf) : reject(new Error(`seed ${seed}: exit ${code}`))));
      });
      out.push(JSON.parse(text));
    }
  };
  await Promise.all(Array.from({ length: par }, worker));
  console.log(`${days} days (measured from day ${5 + LEAD}), seeds ${seeds.join(', ')} — three ships each`);
  sets.forEach(([name], k) => {
    const lives = out.flatMap((perSeed) => perSeed[k]);
    const labels = [...new Set(lives.map((l) => l.label).filter(Boolean))] as string[];
    if (labels.length) for (const label of labels) report(`${label} (${name})`, lives.filter((l) => l.label === label));
    else report(name, lives);
  });
}
