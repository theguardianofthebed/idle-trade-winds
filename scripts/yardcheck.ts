// Is any design of the player's ships simply the better ship?
//   npx tsx scripts/yardcheck.ts [days] [seed...]
// For each design: three ships of it (homes: Auremar, Tidewick, Corran; strategy 'steady', then 'daring'),
// the same world otherwise. Prints trips, what the ships earned and kept, attacks, storm damage and losses.
// A design passes when it is best at something and worst at something, and none earns far more than the rest.
import './tune';
import { HULL_PRICE, purse, setRule } from '../src/sim/fleet';
import { grantShip } from './grant';
import { advance } from '../src/sim/sim';
import { createWorld, netWorth } from '../src/sim/world';
import { DESIGNS, DESIGN_IDS, buildBars, buildVerdict } from '../src/sim/yard';
import type { DesignId, OwnPreset, Ship } from '../src/sim/types';

// ONLY=runner,stout limits the run to those designs; STRATEGY=steady to one strategy; REFIT=0 switches 'enlarge the ship' off.
// to try other figures without editing yard.ts: YARD='{"runner":{"hold":52,"speed":14.5}}' npx tsx scripts/yardcheck.ts
if (process.env.YARD) for (const [id, v] of Object.entries(JSON.parse(process.env.YARD) as Record<string, object>)) Object.assign(DESIGNS[id as DesignId], v);
const strategies = (process.env.STRATEGY ? process.env.STRATEGY.split(',') : ['steady', 'daring']) as OwnPreset[];

const days = Number(process.argv[2] ?? 250);
const seeds = process.argv.slice(3).map(Number).filter((n) => Number.isFinite(n));
if (!seeds.length) seeds.push(5, 7, 11);

function run(seed: number, design: DesignId, strategy: OwnPreset) {
  const w = createWorld(seed);
  advance(w, 24 * 5);
  let spent = 0;
  const mine = ['auremar', 'tidewick', 'corran'].map((home) => {
    // (what the design costs as a first hull: the fourth and fifth ship of a fleet cost far more, whatever the design)
    spent += HULL_PRICE.first * DESIGNS[design].price;
    const s = grantShip(w, home, strategy, design)!; // exactly what the hull costs: the purse starts empty either way
    if (process.env.REFIT === '0') setRule(w, s.id, 'refit', false);
    return s;
  });
  let idle = 0;
  let storm = 0;
  const moved: Record<string, number> = {};
  const hurt: Record<string, number> = {};
  for (let h = 5 * 24; h < days * 24; h += 3) {
    advance(w, 3);
    for (const s of mine) {
      if (!s.alive) continue;
      if (s.state !== 'docked') moved[s.id] = w.t;
      idle = Math.max(idle, (w.t - (moved[s.id] ?? 24 * 5)) / 24);
      if (s.stormHurt > (hurt[s.id] ?? 0)) storm += s.stormHurt - (hurt[s.id] ?? 0);
      hurt[s.id] = s.stormHurt;
    }
  }
  const sum = (f: (s: Ship) => number) => mine.reduce((a, s) => a + f(s), 0);
  // what the three ships are worth at the end: the purse they filled and what the ones still afloat hold
  const kept = purse(w) + sum((s) => (s.alive ? netWorth(w, s) - 600 : -600));
  return { trips: sum((s) => s.stats.trips), profit: sum((s) => s.stats.profit), kept, attacked: sum((s) => s.stats.attacked), lostCargo: sum((s) => s.stats.lost), lost: mine.filter((s) => !s.alive).length, idle, storm, spent, cap: sum((s) => s.capacity) / 3 };
}

console.log(`${days} days, seeds ${seeds.join(', ')} (three ships of each design per world; per-ship averages)`);
for (const strategy of strategies) {
  console.log(`--- strategy: ${strategy}`);
  for (const d of DESIGN_IDS.filter((x) => !process.env.ONLY || process.env.ONLY.split(',').includes(x))) {
    const rs = seeds.map((seed) => run(seed, d, strategy));
    const n = rs.length * 3;
    const avg = (f: (r: (typeof rs)[0]) => number) => rs.reduce((a, r) => a + f(r), 0) / n;
    console.log(`${d.padEnd(7)} trips ${avg((r) => r.trips).toFixed(0).padStart(4)}  trade profit ${avg((r) => r.profit).toFixed(0).padStart(6)}  kept ${avg((r) => r.kept).toFixed(0).padStart(6)}  after hull price ${avg((r) => r.kept - r.spent).toFixed(0).padStart(6)}  attacked ${avg((r) => r.attacked).toFixed(1).padStart(4)}  cargo lost ${avg((r) => r.lostCargo).toFixed(0).padStart(5)}  storm damage ${avg((r) => r.storm).toFixed(0).padStart(4)}  ships lost ${rs.reduce((a, r) => a + r.lost, 0)}/${n}  hold at end ${(rs.reduce((a, r) => a + r.cap, 0) / rs.length).toFixed(0).padStart(4)}  longest stay ${Math.max(...rs.map((r) => r.idle)).toFixed(1)}d`);
  }
}
console.log('--- what the bars say (the designs themselves)');
for (const d of DESIGN_IDS) {
  const b = buildBars({ capacity: DESIGNS[d].hold, baseSpeed: DESIGNS[d].speed, sturdy: DESIGNS[d].sturdy });
  console.log(`${d.padEnd(7)} hold ${b.hold.toFixed(2)} speed ${b.speed.toFixed(2)} sturdy ${b.sturdy.toFixed(2)}  ${buildVerdict(b)}`);
}
