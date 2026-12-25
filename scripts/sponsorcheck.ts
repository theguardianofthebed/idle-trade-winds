// What does patronage bring the player's fleet, what does it cost, and does it tip the sea?
//   npx tsx scripts/sponsorcheck.ts [days] [seed...]        N=4 … ships in the fleet (default 4)
// Runs the same world several times with the same fleet: once with no gifts, then keeping a given step
// at the harbour the fleet uses most, at its three busiest harbours, and at every harbour.
// The gold of every gift is put into the purse just before it is given (as grant.ts does for hulls), so the
// purse is spent on nothing and the fleets can be compared: what a fleet earned is what its purse and its ships
// hold at the end.
//   gain     what the fleet earned beyond the fleet that gave nothing, per day
//   upkeep   the gold given per day once the step is reached (the first gifts, which reach it, are shown apart)
//   back     gain ÷ upkeep: 1 = keeping the step pays for itself, below 1 = it is partly a gift
//   books    what the harbours' own books say the patronage came to (dues not asked, cheaper repairs, the patron's
//            price), per day. Exact, and free of the luck of the run; "gain" also holds what cannot be booked (the
//            fleet turning to the harbours it has befriended) and a good deal of chance (a ship lost, a storm)
// Run it whenever PATRON (src/sim/patron.ts) is changed. One world is noisy: read the mean over the seeds.
//   EDGE=0.02,0.04 try other patron's prices (steps 2 and 3)   GIFT=300 FADE=120 … other figures
import './tune';
import { MARKET_PORTS, OWN_FACTION, PORT, openPorts } from '../src/sim/data';
import { ownShips, purse, sponsor } from '../src/sim/fleet';
import { PATRON, giftSize, patronGain, patronGiven, patronStep } from '../src/sim/patron';
import { REGULAR } from '../src/sim/regular';
import { advance } from '../src/sim/sim';
import { createWorld, netWorth } from '../src/sim/world';
import { grantShip } from './grant';
import type { Ship, World } from '../src/sim/types';

// (REGULAR_OFF=1: the sea without the regular's price — src/sim/regular.ts — to see what the gifts are worth beside it)
if (process.env.REGULAR_OFF) REGULAR.edge = 0;
if (process.env.EDGE) { const [a, b] = process.env.EDGE.split(',').map(Number); PATRON.edge = [0, 0, a, b]; }
if (process.env.GIFT) PATRON.gift = Number(process.env.GIFT);
if (process.env.FADE) PATRON.fadeDays = Number(process.env.FADE);
const days = Number(process.argv[2] ?? 300);
const seeds = process.argv.slice(3).map(Number).filter((n) => Number.isFinite(n));
if (!seeds.length) seeds.push(5, 7, 11);
const nShips = Number(process.env.N ?? 4);
const HOMES = ['auremar', 'tidewick', 'corran', 'saffron', 'mistral'].slice(0, nShips);
/** the first gifts (those that reach the step) are counted apart from the upkeep for this many days */
const SETTLE = 20;

function sea(w: World) {
  const ms = w.ships.filter((s) => s.alive && s.kind === 'merchant' && !s.own);
  const worth = ms.map((s) => netWorth(w, s)).sort((a, b) => a - b);
  const last = w.stats.days.slice(-100);
  const avg = (f: (x: (typeof last)[0]) => number) => last.reduce((a, x) => a + f(x), 0) / Math.max(1, last.length);
  return {
    merchants: ms.length,
    medianWorth: Math.round(worth[worth.length >> 1] ?? 0),
    trades: +avg((x) => x.trades).toFixed(1),
    raids: +avg((x) => x.raids).toFixed(2),
    pop: Math.round(MARKET_PORTS.reduce((a, p) => a + w.ports[p.id].pop, 0)),
    works: +(MARKET_PORTS.reduce((a, p) => a + w.ports[p.id].works, 0) / MARKET_PORTS.length).toFixed(2),
    feasts: w.chronicle.filter((e) => e.type === 'ev.festival').length,
  };
}

interface Run { w: World; held: number; first: number; upkeep: number; books: number; visits: Record<string, number>; lost: number; late: Record<string, number> }

/** keep `step` at the harbours `pick` names (asked once, on day 5, with the visits of the fleet that gave nothing) */
function run(seed: number, step: number, where: (w: World) => string[]): Run {
  const w = createWorld(seed);
  advance(w, 24 * 5);
  const mine: Ship[] = HOMES.map((h) => grantShip(w, h, 'steady', 'trader')!);
  const ports = step ? where(w) : [];
  let first = 0;
  let upkeep = 0;
  const visits: Record<string, number> = {};
  const late: Record<string, number> = {}; // gold given to each harbour after the first gifts
  const docked: Record<string, string | null> = {};
  for (let h = 5 * 24; h < days * 24; h += 6) {
    if (h % 24 === 0) {
      for (const id of ports) {
        const port = w.ports[id];
        if (!port || port.vacant) continue;
        for (let n = 0; n < 8 && patronStep(port, OWN_FACTION) < step; n++) {
          const gold = giftSize(port);
          w.factions[OWN_FACTION].treasury += gold;
          if (!sponsor(w, id)) { w.factions[OWN_FACTION].treasury -= gold; break; }
          if (h < (5 + SETTLE) * 24) first += gold;
          else { upkeep += gold; late[id] = (late[id] ?? 0) + gold; }
        }
      }
    }
    advance(w, 6);
    for (const s of mine) {
      const at = s.alive && s.state === 'docked' ? s.portId : null;
      if (at && docked[s.id] !== at) visits[at] = (visits[at] ?? 0) + 1;
      docked[s.id] = at;
    }
  }
  const held = purse(w) + ownShips(w).reduce((a, s) => a + netWorth(w, s), 0);
  const books = Object.values(w.ports).reduce((a, p) => a + patronGain(p, OWN_FACTION), 0);
  return { w, held, first, upkeep, books, visits, lost: mine.filter((s) => !s.alive).length, late };
}

const POLICIES: { name: string; step: number; pick: (busiest: string[], w: World) => string[] }[] = [
  { name: 'busiest harbour, first patron', step: 3, pick: (b) => b.slice(0, 1) },
  { name: 'three busiest, first patron', step: 3, pick: (b) => b.slice(0, 3) },
  { name: 'three busiest, great patron', step: 2, pick: (b) => b.slice(0, 3) },
  { name: 'every harbour, patron', step: 1, pick: (_b, w) => openPorts(w).filter((p) => p.kind !== 'haven').map((p) => p.id) },
  { name: 'every harbour, first patron', step: 3, pick: (_b, w) => Object.keys(w.ports).filter((id) => !PORT[id].hidden && PORT[id].kind !== 'haven') },
];

console.log(`${days} days, ${nShips} ships (steady traders); gift ${PATRON.gift} × (rank + 1), steps at ${PATRON.steps.join(' / ')} gifts, fades 1/${PATRON.fadeDays} a day, patron's price ${PATRON.edge.slice(2).map((e) => (e * 100).toFixed(1) + '%').join(' / ')}`);
const mean: Record<string, { gain: number; upkeep: number; first: number; books: number }> = {};
/** per harbour, with every harbour kept at the first seat: [rank, upkeep a day, booked gain a day, runs] */
const perPort: Record<string, [number, number, number, number]> = {};
for (const seed of seeds) {
  const base = run(seed, 0, () => []);
  const busiest = Object.entries(base.visits).filter(([id]) => PORT[id].kind !== 'haven').sort((a, b) => b[1] - a[1]).map(([id]) => id);
  const span = days - 5;
  console.log(`seed ${seed}: gave nothing — the fleet holds ${Math.round(base.held)} (${(base.held / span).toFixed(0)}/day), lost ${base.lost}; busiest ${busiest.slice(0, 4).map((id) => `${id} ${base.visits[id]}`).join(', ')}`);
  console.log(`          sea ${JSON.stringify(sea(base.w))}`);
  for (const p of POLICIES) {
    const r = run(seed, p.step, (w) => p.pick(busiest, w));
    const gain = (r.held - base.held) / span;
    const upkeep = r.upkeep / (span - SETTLE);
    const m = (mean[p.name] ||= { gain: 0, upkeep: 0, first: 0, books: 0 });
    m.books += r.books / span / seeds.length;
    m.gain += gain / seeds.length;
    m.upkeep += upkeep / seeds.length;
    m.first += r.first / seeds.length;
    const at = p.pick(busiest, r.w).slice(0, 3).map((id) => `${id} ${r.visits[id] ?? 0}`).join(', ');
    console.log(`   ${p.name.padEnd(30)} gain ${gain.toFixed(0).padStart(4)}/day (books ${(r.books / span).toFixed(0).padStart(3)})  upkeep ${upkeep.toFixed(0).padStart(4)}/day  back ${(gain / Math.max(1, upkeep)).toFixed(2)} (books ${(r.books / span / Math.max(1, upkeep)).toFixed(2)})  first gifts ${String(Math.round(r.first)).padStart(6)}  lost ${r.lost}  visits there ${at}`);
    console.log(`          sea ${JSON.stringify(sea(r.w))}`);
    if (p.name === 'every harbour, first patron') {
      for (const port of Object.values(r.w.ports)) {
        if (!patronGiven(port, OWN_FACTION)) continue;
        const row = (perPort[port.id] ||= [0, 0, 0, 0]);
        row[0] += port.rank;
        row[1] += (r.late[port.id] ?? 0) / (span - SETTLE);
        row[2] += patronGain(port, OWN_FACTION) / span;
        row[3]++;
      }
    }
  }
}
console.log('mean over the seeds:');
for (const p of POLICIES) {
  const m = mean[p.name];
  console.log(`   ${p.name.padEnd(30)} gain ${m.gain.toFixed(0).padStart(4)}/day (books ${m.books.toFixed(0).padStart(3)})  upkeep ${m.upkeep.toFixed(0).padStart(4)}/day  back ${(m.gain / Math.max(1, m.upkeep)).toFixed(2)} (books ${(m.books / Math.max(1, m.upkeep)).toFixed(2)})  first gifts ${Math.round(m.first)}`);
}
console.log('harbour by harbour, every one kept at the first seat (mean over the seeds; books only):');
for (const [id, [rank, up, got, n]] of Object.entries(perPort).sort((a, b) => b[1][2] / b[1][3] - a[1][2] / a[1][3])) {
  console.log(`   ${id.padEnd(12)} rank ${(rank / n).toFixed(1)}  upkeep ${(up / n).toFixed(0).padStart(3)}/day  books ${(got / n).toFixed(1).padStart(5)}/day  back ${(got / Math.max(0.01, up)).toFixed(2)}`);
}
