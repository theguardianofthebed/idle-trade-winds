// How do the player's own ships fare, and do they tip the sea?
//   npx tsx scripts/fleetcheck.ts [days] [seed] [manual]        FIVE=1 … the full fleet of five instead of three
// Runs the same world several times — once untouched, then with three of the player's ships set
// to the ready-made temperaments, and with the dials and switches pushed to their extremes —
// and prints how the ships did and how the rest of the sea compares.
import './tune';
import { MARKET_PORTS } from '../src/sim/data';
import { DIALS, RULE_IDS, ownShips, purse, setAuto, setDial, setRule } from '../src/sim/fleet';
import { grantShip } from './grant';
import { advance } from '../src/sim/sim';
import { createWorld, netWorth } from '../src/sim/world';
import type { DesignId, OwnPreset, World } from '../src/sim/types';

const days = Number(process.argv[2] ?? 400);
const seed = Number(process.argv[3] ?? 20261203);
const manual = process.argv.includes('manual');

function summary(w: World) {
  const ms = w.ships.filter((s) => s.alive && s.kind === 'merchant' && !s.own);
  const worth = ms.map((s) => netWorth(w, s)).sort((a, b) => a - b);
  const last = w.stats.days.slice(-100);
  const avg = (f: (x: (typeof last)[0]) => number) => last.reduce((a, x) => a + f(x), 0) / Math.max(1, last.length);
  return {
    merchants: ms.length,
    pirates: w.ships.filter((s) => s.alive && s.kind === 'pirate').length,
    medianWorth: Math.round(worth[worth.length >> 1] ?? 0),
    trades: +avg((x) => x.trades).toFixed(1),
    raids: +avg((x) => x.raids).toFixed(2),
    pop: +MARKET_PORTS.reduce((a, p) => a + w.ports[p.id].pop, 0).toFixed(0),
    pros: +(MARKET_PORTS.reduce((a, p) => a + w.ports[p.id].prosperity, 0) / MARKET_PORTS.length).toFixed(2),
  };
}

const base = createWorld(seed);
advance(base, 24 * days);
console.log(`seed ${seed}, ${days} days`);
console.log('untouched  ', JSON.stringify(summary(base)));

/** a fleet to try: three temperaments, or every dial at one value and every switch one way */
type Fleet = { name: string; presets?: OwnPreset[]; dial?: number; rules?: boolean; mixed?: boolean; designs?: DesignId[] };
const FLEETS: Fleet[] = [
  { name: 'steady+daring+pathfinder', presets: ['steady', 'daring', 'pathfinder'] },
  { name: 'provider+provider+daring', presets: ['provider', 'provider', 'daring'] },
  { name: 'built at the yard: hauler+runner+stout (steady)', designs: ['hauler', 'runner', 'stout'] },
  { name: 'built at the yard: three runners (daring)', designs: ['runner', 'runner', 'runner'], presets: ['daring', 'daring', 'daring'] },
  { name: 'built at the yard: three haulers (provider)', designs: ['hauler', 'hauler', 'hauler'], presets: ['provider', 'provider', 'provider'] },
  { name: 'all dials 0, all switches on', dial: 0, rules: true },
  { name: 'all dials 0, all switches off', dial: 0, rules: false },
  { name: 'all dials 100, all switches on', dial: 1, rules: true },
  { name: 'all dials 100, all switches off', dial: 1, rules: false },
  { name: 'dials and switches at odds (timid but sails storms, bold but shuns danger, …)', mixed: true },
];

for (const set of FLEETS) {
  const w = createWorld(seed);
  advance(w, 24 * 5);
  // three ships, or (FIVE=1) the full five
  const homes = process.env.FIVE ? ['auremar', 'tidewick', 'corran', 'saffron', 'mistral'] : ['auremar', 'tidewick', 'corran'];
  const mine = homes.map((home, i) => {
    // every hull is paid for with exactly the gold it costs (the purse starts empty either way)
    const s = grantShip(w, home, set.presets?.[i % (set.presets?.length ?? 1)] ?? 'steady', set.designs?.[i % (set.designs?.length ?? 1)] ?? 'trader')!;
    if (set.dial !== undefined) {
      for (const d of DIALS) setDial(w, s.id, d, set.dial);
      for (const r of RULE_IDS) setRule(w, s.id, r, !!set.rules);
    }
    if (set.mixed) {
      DIALS.forEach((d, k) => setDial(w, s.id, d, (i + k) % 2 ? 1 : 0));
      RULE_IDS.forEach((r, k) => setRule(w, s.id, r, (i + k) % 2 === 0));
    }
    if (manual) setAuto(w, s.id, false);
    return s;
  });
  let idleMax = 0;
  const lastMove: Record<string, number> = {};
  // looked at every three hours, so that a ship met in harbour on two mornings running is not taken for one that never left
  for (let h = 5 * 24; h < days * 24; h += 3) {
    advance(w, 3);
    for (const s of mine) {
      if (!s.alive) continue;
      if (s.state !== 'docked') lastMove[s.id] = w.t;
      idleMax = Math.max(idleMax, (w.t - (lastMove[s.id] ?? 24 * 5)) / 24);
    }
  }
  console.log(`with ${set.name}${manual ? ' (awaiting orders)' : ''}`, JSON.stringify(summary(w)));
  for (const s of mine) {
    const g = w.graveyard.find((x) => x.id === s.id);
    console.log(`   ${s.own!.design.padEnd(7)} ${s.own!.strategy.padEnd(10)} ${s.alive ? 'afloat' : 'LOST: ' + (g?.fate ?? '?') + ' day ' + ((g?.day ?? 0) + 1)} trips ${s.stats.trips} profit ${Math.round(s.stats.profit)} gold ${Math.round(s.gold)} debt ${Math.round(s.debt)} paid ${Math.round(s.own!.paid)} attacked ${s.stats.attacked} cap ${s.capacity}`);
  }
  console.log(`   purse ${Math.round(purse(w))}, afloat ${ownShips(w).length}, longest stay in harbour ${idleMax.toFixed(1)} days`);
}
