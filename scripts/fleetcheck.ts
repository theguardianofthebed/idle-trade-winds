// How do the player's own ships fare, and do they tip the sea?
//   npx tsx scripts/fleetcheck.ts [days] [seed]
// Runs the same world twice — once untouched, once with three of the player's ships —
// and prints how the ships did by strategy and how the rest of the sea compares.
import { MARKET_PORTS } from '../src/sim/data';
import { STRATEGY_IDS, launchOwn, ownShips, purse, setAuto } from '../src/sim/fleet';
import { advance } from '../src/sim/sim';
import { createWorld, netWorth } from '../src/sim/world';
import type { OwnStrategy, World } from '../src/sim/types';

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

for (const set of [['steady', 'daring', 'pathfinder'], ['provider', 'provider', 'daring']] as OwnStrategy[][]) {
  const w = createWorld(seed);
  advance(w, 24 * 5);
  w.player.favor = 100;
  const homes = ['auremar', 'tidewick', 'corran'];
  const mine = set.map((st, i) => {
    w.player.favor = 100;
    const s = launchOwn(w, homes[i], 'favor', st)!;
    if (manual) setAuto(w, s.id, false);
    return s;
  });
  let idleMax = 0;
  const lastMove: Record<string, number> = {};
  for (let d = 5; d < days; d++) {
    advance(w, 24);
    for (const s of mine) {
      if (!s.alive) continue;
      if (s.state !== 'docked') lastMove[s.id] = w.t;
      idleMax = Math.max(idleMax, (w.t - (lastMove[s.id] ?? 24 * 5)) / 24);
    }
  }
  console.log(`with ${set.join('+')}${manual ? ' (awaiting orders)' : ''}`, JSON.stringify(summary(w)));
  for (const s of mine) {
    const g = w.graveyard.find((x) => x.id === s.id);
    console.log(`   ${s.own!.strategy.padEnd(10)} ${s.alive ? 'afloat' : 'LOST: ' + (g?.fate ?? '?') + ' day ' + ((g?.day ?? 0) + 1)} trips ${s.stats.trips} profit ${Math.round(s.stats.profit)} gold ${Math.round(s.gold)} debt ${Math.round(s.debt)} paid ${Math.round(s.own!.paid)} attacked ${s.stats.attacked} cap ${s.capacity}`);
  }
  console.log(`   purse ${Math.round(purse(w))}, afloat ${ownShips(w).length}, longest stay in harbour ${idleMax.toFixed(1)} days`);
}
void STRATEGY_IDS;
