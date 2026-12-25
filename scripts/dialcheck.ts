// What does each dial and switch of the player's ships actually change?
//   npx tsx scripts/dialcheck.ts [days] [seed...]
// For each dial: three ships with that dial at 0, then at 100 (the other dials at 50, switches as 'steady').
// For each switch: three ships with it on, then off. Prints trips, profit, attacks, how many trips ended at
// home or carried mostly food, and the longest stay in harbour.
import './tune';
import { DIALS, RULE_IDS, setDial, setRule } from '../src/sim/fleet';
import { grantShip } from './grant';
import { advance } from '../src/sim/sim';
import { createWorld } from '../src/sim/world';
import type { Ship, World } from '../src/sim/types';

const days = Number(process.argv[2] ?? 300);
const seeds = process.argv.slice(3).map(Number).filter((n) => Number.isFinite(n));
if (!seeds.length) seeds.push(5, 7, 11);

function run(seed: number, tune: (w: World, s: Ship) => void) {
  const w = createWorld(seed);
  advance(w, 24 * 5);
  const mine = ['auremar', 'tidewick', 'corran'].map((home) => {
    const s = grantShip(w, home, 'steady')!;
    for (const d of DIALS) setDial(w, s.id, d, 0.5);
    tune(w, s);
    return s;
  });
  let idle = 0;
  let home = 0;
  let food = 0;
  const moved: Record<string, number> = {};
  const trips: Record<string, number> = {};
  for (let h = 5 * 24; h < days * 24; h += 3) {
    advance(w, 3);
    for (const s of mine) {
      if (!s.alive) continue;
      if (s.state !== 'docked') moved[s.id] = w.t;
      idle = Math.max(idle, (w.t - (moved[s.id] ?? 24 * 5)) / 24);
      if (s.stats.trips !== (trips[s.id] ?? 0)) {
        trips[s.id] = s.stats.trips;
        const last = s.merchant!.ledger[0];
        if (last?.to === s.homePortId) home++;
        if (last?.good === 'grain' || last?.good === 'fish') food++;
      }
    }
  }
  const sum = (f: (s: Ship) => number) => mine.reduce((a, s) => a + f(s), 0);
  return { trips: sum((s) => s.stats.trips), profit: sum((s) => s.stats.profit), attacked: sum((s) => s.stats.attacked), lost: mine.filter((s) => !s.alive).length, idle, home, food };
}

function line(name: string, tune: (w: World, s: Ship) => void) {
  const rs = seeds.map((seed) => run(seed, tune));
  const n = rs.length * 3;
  const avg = (f: (r: (typeof rs)[0]) => number) => rs.reduce((a, r) => a + f(r), 0) / n;
  console.log(`${name.padEnd(22)} trips/ship ${avg((r) => r.trips).toFixed(0).padStart(4)}  profit/ship ${avg((r) => r.profit).toFixed(0).padStart(6)}  profit/trip ${(avg((r) => r.profit) / Math.max(1, avg((r) => r.trips))).toFixed(0).padStart(4)}  attacked/ship ${avg((r) => r.attacked).toFixed(1).padStart(5)}  home ${(100 * avg((r) => r.home) / Math.max(1, avg((r) => r.trips))).toFixed(0).padStart(2)}%  food ${(100 * avg((r) => r.food) / Math.max(1, avg((r) => r.trips))).toFixed(0).padStart(2)}%  lost ${rs.reduce((a, r) => a + r.lost, 0)}/${n}  longest stay ${Math.max(...rs.map((r) => r.idle)).toFixed(1)}d`);
}

console.log(`${days} days, seeds ${seeds.join(', ')} (three ships each)`);
line('all dials 50', () => {});
for (const d of DIALS) {
  line(`${d} 0`, (w, s) => setDial(w, s.id, d, 0));
  line(`${d} 100`, (w, s) => setDial(w, s.id, d, 1));
}
for (const r of RULE_IDS) {
  line(`${r} on`, (w, s) => setRule(w, s.id, r, true));
  line(`${r} off`, (w, s) => setRule(w, s.id, r, false));
}
