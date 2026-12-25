// Compact balance metrics over several seeds:  npx tsx scripts/balance.ts [days]
// Prints one line per seed so two versions of the rules can be compared quickly.
import './tune';
import { GOOD, GOOD_IDS, MARKET_PORTS } from '../src/sim/data';
import { advance } from '../src/sim/sim';
import { cargoUnits, createWorld, netWorth } from '../src/sim/world';

const days = Number(process.argv[2] ?? 120);
for (const seed of [20261203, 5, 9, 77]) {
  const w = createWorld(seed);
  let pinned = 0, cheap = 0, samples = 0, n = 0, docked = 0, laden = 0, fill = 0, unrest = 0;
  for (let d = 0; d < days; d++) {
    for (let h = 0; h < 4; h++) {
      advance(w, 6);
      for (const s of w.ships) if (s.alive && s.kind === 'merchant') {
        n++;
        if (s.state === 'docked') docked++;
        else if (cargoUnits(s) > 0) { laden++; fill += cargoUnits(s) / s.capacity; }
      }
    }
    if (d < 30) continue;
    samples++;
    for (const p of MARKET_PORTS) {
      unrest += w.ports[p.id].unrest / MARKET_PORTS.length;
      for (const g of GOOD_IDS) {
        const r = w.ports[p.id].price[g] / GOOD[g].basePrice;
        if (r > 2.7) pinned++;
        if (r < 0.5) cheap++;
      }
    }
  }
  const ms = w.ships.filter((s) => s.alive && s.kind === 'merchant');
  const worth = ms.map((s) => Math.round(netWorth(w, s))).sort((a, b) => a - b);
  const last = w.stats.days.slice(-90);
  const avg = (f: (x: (typeof last)[0]) => number) => last.reduce((a, x) => a + f(x), 0) / last.length;
  const fate: Record<string, number> = {};
  for (const g of w.graveyard) fate[g.kind[0] + ':' + g.fate] = (fate[g.kind[0] + ':' + g.fate] ?? 0) + 1;
  const big = w.chronicle.filter((e) => e.type === 'ev.tradeBig').length / Math.max(1, w.chronicle.filter((e) => e.type.startsWith('ev.trade')).length);
  console.log(
    `seed ${String(seed).padEnd(9)} pinned ${(pinned / samples).toFixed(1)} glut ${(cheap / samples).toFixed(1)} | docked ${Math.round((docked / n) * 100)}% laden ${Math.round((laden / n) * 100)}% fill ${Math.round((fill / laden) * 100)}%` +
    ` | trades/d ${avg((x) => x.trades).toFixed(1)} raids/d ${avg((x) => x.raids).toFixed(2)} | worth ${worth[0]}/${worth[worth.length >> 1]}/${worth[worth.length - 1]} (${ms.length})` +
    ` | pirates ${w.ships.filter((s) => s.alive && s.kind === 'pirate').length} wardens ${w.ships.filter((s) => s.alive && s.kind === 'warden').length} | unrest ${(unrest / samples).toFixed(3)} | bigShare ${(big * 100).toFixed(0)}% | ${Object.entries(fate).map(([k, v]) => k + '×' + v).join(' ')}`,
  );
}
