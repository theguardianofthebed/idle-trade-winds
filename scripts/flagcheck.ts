// What does a house's flag give the player's ships, what does it cost them, and does it tip the sea?
//   npx tsx scripts/flagcheck.ts [days] [seed...]        SHIPS=1,4 the fleet sizes to try (default 1 and 4)
//                                                       HOUSES=compact,lowwater only those flags (and none)
// The same world is run once for every flag — none (the fleet's own name from the first day), then each merchant
// house — with the same ships launched on day 5. Prints, per flag and averaged over the seeds: what the ships
// paid into the purse in a day, the share the house took, what the ledger says the house's name spared them
// (dues and repairs), the share the house asks at the end, ships lost; and how the rest of the sea compares
// (other merchants afloat, the people of the harbours, trades a day, the house's own ships and chest).
// `own after 3`: under the smallest house until three ships are afloat, then a fleet of their own (needs SHIPS ≥ 3).
import './tune';
import { MARKET_PORTS } from '../src/sim/data';
import { FLAG, FLAG_HOUSES, flagShare, flagShips, foundFleet, joinHouse } from '../src/sim/flag';
import { ownShips } from '../src/sim/fleet';
import { grantShip } from './grant';
import { advance } from '../src/sim/sim';
import { createWorld } from '../src/sim/world';
import type { Ship, World } from '../src/sim/types';

const days = Number(process.argv[2] ?? 300);
const seeds = process.argv.slice(3).map(Number).filter((n) => Number.isFinite(n));
if (!seeds.length) seeds.push(5, 7, 11);
const sizes = (process.env.SHIPS ?? '1,4').split(',').map(Number);
const HOMES = ['auremar', 'tidewick', 'corran', 'saffron', 'mistral'];

function sea(w: World, house: string | null) {
  const last = w.stats.days.slice(-100);
  const avg = (f: (x: (typeof last)[0]) => number) => last.reduce((a, x) => a + f(x), 0) / Math.max(1, last.length);
  return {
    merchants: w.ships.filter((s) => s.alive && s.kind === 'merchant' && !s.own).length,
    pop: MARKET_PORTS.reduce((a, p) => a + w.ports[p.id].pop, 0),
    trades: avg((x) => x.trades),
    raids: avg((x) => x.raids),
    houseShips: house ? w.ships.filter((s) => s.alive && s.factionId === house).length : 0,
    houseChest: house ? w.factions[house].treasury : 0,
  };
}

function run(seed: number, flag: string | null, n: number, ownAfter = false) {
  const w = createWorld(seed);
  advance(w, 24 * 5);
  if (flag) joinHouse(w, flag);
  const mine: Ship[] = [];
  for (let i = 0; i < n; i++) mine.push(grantShip(w, HOMES[i % HOMES.length])!);
  let founded = 0;
  const fates: Record<string, number> = {};
  const seen = new Set<string>();
  for (let d = 5; d < days; d++) {
    // (`own after 3`: a third of the way in, the fleet raises its own colours)
    if (ownAfter && !founded && d >= days / 3 && foundFleet(w, 'Check')) founded = d;
    advance(w, 24);
    for (const s of mine) {
      if (s.alive || seen.has(s.id)) continue;
      seen.add(s.id);
      const fate = w.graveyard.find((g) => g.id === s.id)?.fate ?? '?';
      fates[fate] = (fates[fate] ?? 0) + 1;
    }
  }
  const paid = mine.reduce((a, s) => a + s.own!.paid, 0);
  // (how the lost ships were lost: the world forgets its dead after a while, so they are looked up at once)
  return { w, paid: paid / (days - 5), dues: w.player.flag.dues / (days - 5), gain: w.player.flag.gain / (days - 5), lost: mine.filter((s) => !s.alive).length, fates, founded };
}

const mean = (xs: number[]) => xs.reduce((a, x) => a + x, 0) / Math.max(1, xs.length);
const f0 = (x: number) => x.toFixed(0).padStart(6);

console.log(`${days} days, seeds ${seeds.join(' ')}; the house's share is ${FLAG.share.perShip * 100}% a ship under the flag (at most ${FLAG.share.max * 100}%), kin's price ${FLAG.edge * 100}%`);
for (const n of sizes) {
  console.log(`\n=== ${n} ship${n > 1 ? 's' : ''} of the player's ===`);
  console.log('flag        purse/day  share/day  spared/day  share%  lost |  merchants     pop  trades  raids | house ships  chest (same house in the world with no flag)');
  const only = process.env.HOUSES?.split(',');
  const flags: { name: string; house: string | null; ownAfter?: boolean }[] = [{ name: 'none', house: null }, ...FLAG_HOUSES.filter((f) => !only || only.includes(f.id)).map((f) => ({ name: f.id, house: f.id }))];
  if (n >= FLAG.foundShips && !only) flags.push({ name: 'own after ⅓', house: 'lowwater', ownAfter: true });
  const bases = seeds.map((seed) => run(seed, null, n));
  for (const fl of flags) {
    const runs = fl.house ? seeds.map((seed) => run(seed, fl.house, n, fl.ownAfter)) : bases;
    const seas = runs.map((r) => sea(r.w, fl.house));
    const baseSeas = bases.map((r) => sea(r.w, fl.house));
    const share = fl.house && !fl.ownAfter ? mean(runs.map((r) => flagShare(r.w, fl.house!))) * 100 : 0;
    console.log(
      `${fl.name.padEnd(11)} ${f0(mean(runs.map((r) => r.paid)))}     ${f0(mean(runs.map((r) => r.dues)))}      ${f0(mean(runs.map((r) => r.gain)))}   ${share.toFixed(1).padStart(5)}  ${mean(runs.map((r) => r.lost)).toFixed(1).padStart(4)} |  ` +
      `${mean(seas.map((s) => s.merchants)).toFixed(1).padStart(8)} ${f0(mean(seas.map((s) => s.pop)))}  ${mean(seas.map((s) => s.trades)).toFixed(1).padStart(6)}  ${mean(seas.map((s) => s.raids)).toFixed(2).padStart(5)} | ` +
      (fl.house ? `${mean(seas.map((s) => s.houseShips)).toFixed(1).padStart(6)} ${f0(mean(seas.map((s) => s.houseChest)))}   (${mean(baseSeas.map((s) => s.houseShips)).toFixed(1)}, ${mean(baseSeas.map((s) => s.houseChest)).toFixed(0)})` : ''),
    );
    const fates: Record<string, number> = {};
    for (const r of runs) for (const k in r.fates) fates[k] = (fates[k] ?? 0) + r.fates[k];
    if (Object.keys(fates).length) console.log(`              lost: ${JSON.stringify(fates)}`);
    if (fl.house && !fl.ownAfter) {
      const per = runs.map((r) => `${r.paid.toFixed(0)}`).join(' ');
      console.log(`              per seed: ${per}   (no flag: ${bases.map((r) => r.paid.toFixed(0)).join(' ')}); ships under the flag at the end ${runs.map((r) => flagShips(r.w, fl.house!)).join(' ')}, the player's afloat ${runs.map((r) => ownShips(r.w).length).join(' ')}`);
    }
  }
}
