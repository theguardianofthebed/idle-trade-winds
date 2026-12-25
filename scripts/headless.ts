// Headless run for balancing:  npm run sim -- [days] [seed]
import './tune';
import { GOOD, GOOD_IDS, MARKET_PORTS, WATERS } from '../src/sim/data';
import { FEAST } from '../src/sim/feast';
import { advance } from '../src/sim/sim';
// (FEAST='{"ahead":0}' = festivals unannounced and no orders for their tables, as before 2026-12-22)
if (process.env.FEAST) Object.assign(FEAST, JSON.parse(process.env.FEAST));
import { createWorld, netWorth } from '../src/sim/world';

const days = Number(process.argv[2] ?? 60);
const seed = Number(process.argv[3] ?? 20261203);
const w = createWorld(seed);
const t0 = Date.now();
const step = Math.max(1, Math.round(days / 6));
for (let d = 0; d < days; d += step) {
  advance(w, 24 * step);
  const ms = w.ships.filter((s) => s.alive && s.kind === 'merchant');
  const ps = w.ships.filter((s) => s.alive && s.kind === 'pirate');
  const last = w.stats.days.slice(-step);
  const sum = (f: (x: (typeof last)[0]) => number) => last.reduce((a, x) => a + f(x), 0);
  const gold = ms.map((s) => Math.round(netWorth(w, s))).sort((a, b) => a - b);
  console.log(
    `day ${String(d + step).padStart(4)} | merchants ${ms.length} worth min/med/max ${gold[0]}/${gold[gold.length >> 1]}/${gold[gold.length - 1]}` +
    ` | pirates ${ps.length} gold ${ps.map((s) => Math.round(s.gold)).join(',')}` +
    ` | trades/d ${(sum((x) => x.trades) / step).toFixed(1)} raids/d ${(sum((x) => x.raids) / step).toFixed(2)} sunk ${sum((x) => x.sunk)}`,
  );
}
console.log(`\n${days} days in ${Date.now() - t0} ms; chronicle ${w.chronicle.length}; totals`, w.stats.totals);
const types: Record<string, number> = {};
for (const e of w.chronicle) types[e.type] = (types[e.type] || 0) + 1;
console.log(Object.entries(types).sort((a, b) => b[1] - a[1]).map(([k, v]) => `${k.replace('ev.', '')}:${v}`).join('  '));
console.log('\nprice/base by port (rows) x good:');
console.log(' '.repeat(11) + GOOD_IDS.map((g) => g.padStart(7)).join(''));
for (const p of MARKET_PORTS) {
  const port = w.ports[p.id];
  console.log(p.id.padEnd(11) + GOOD_IDS.map((g) => (port.price[g] / GOOD[g].basePrice).toFixed(2).padStart(7)).join('') + `  pop ${port.pop.toFixed(0)} pros ${port.prosperity.toFixed(2)} unrest ${port.unrest.toFixed(2)}`);
}
let pinned = 0; for (const p of MARKET_PORTS) for (const g of GOOD_IDS) if (w.ports[p.id].price[g] / GOOD[g].basePrice > 2.7) pinned++;
console.log('pinned-high cells:', pinned, '/ 120');
console.log('\nwaters danger:', WATERS.map((x) => `${x.id}:${w.waters[x.id].danger.toFixed(2)}(${w.waters[x.id].incidents})`).join(' '));
console.log('factions:', Object.values(w.factions).map((f) => `${f.id}:${Math.round(f.treasury)}`).join(' '));
const lanes = Object.values(w.stats.lanes).sort((a, b) => b.trips - a.trips).slice(0, 8);
console.log('top lanes:', lanes.map((l) => `${l.from}>${l.to}(${l.trips.toFixed(1)},${l.topGood})`).join(' '));
console.log('graveyard:', w.graveyard.map((g) => `${g.name.en}:${g.fate}@${g.day}`).join(', '));
const top = w.ships.filter((s) => s.alive && s.kind === 'merchant').sort((a, b) => b.stats.profit - a.stats.profit).slice(0, 4);
console.log('top merchants:', top.map((s) => `${s.name.en} ${Math.round(s.stats.profit)} in ${s.stats.trips} trips`).join(' | '));
const sample = w.ships.find((s) => s.alive && s.kind === 'merchant' && s.decision?.options.length);
console.log('\nsample decision:', JSON.stringify(sample?.decision, null, 0)?.slice(0, 900));
