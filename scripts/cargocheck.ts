// Do big cargoes pay what their captains expect, and are the far harbours fed?
//   npx tsx scripts/cargocheck.ts [days] [seed...]
// One line per seed (and a line for all seeds together): how full the holds sail, what a cargo of
// each size earned against what its captain expected, how many price cells sit at the ceiling,
// and how the sea as a whole is doing. Run it before and after touching how captains reckon a
// cargo (merchants.ts `buildBundle`) or how harbours pay for what they are short of (economy.ts).
//   TUNE='{"key":value}' tries other figures without editing the rules (see `CARGO` in merchants.ts).
//   ORDER='{"atOnce":0}' is the same sea without harbours' orders (see `ORDER` in orders.ts).
import './tune';
import { GOOD, GOOD_IDS, MARKET_PORTS } from '../src/sim/data';
import { consRate, prodRate } from '../src/sim/economy';
import { CARGO } from '../src/sim/merchants';
import { FEAST } from '../src/sim/feast';
import { ORDER } from '../src/sim/orders';
import { advance } from '../src/sim/sim';
import { cargoUnits, createWorld, netWorth } from '../src/sim/world';

if (process.env.TUNE) Object.assign(CARGO, JSON.parse(process.env.TUNE));
// (the sea without harbours' orders: ORDER='{"atOnce":0}' — orders.ts)
if (process.env.ORDER) Object.assign(ORDER, JSON.parse(process.env.ORDER));
// (festivals unannounced and no orders for their tables: FEAST='{"ahead":0}' — feast.ts)
if (process.env.FEAST) Object.assign(FEAST, JSON.parse(process.env.FEAST));
const days = Number(process.argv[2] ?? 250);
const seeds = process.argv.slice(3).map(Number).filter((n) => Number.isFinite(n));
if (!seeds.length) seeds.push(5, 7, 11);

const BUCKETS = [24, 48, 84, 120, Infinity];
const label = ['≤24', '25-48', '49-84', '85-120', '121+'];
const all = { exp: BUCKETS.map(() => 0), got: BUCKETS.map(() => 0), n: BUCKETS.map(() => 0) };

console.log(`${days} days, seeds ${seeds.join(', ')}${process.env.TUNE ? '  TUNE ' + process.env.TUNE : ''}`);
for (const seed of seeds) {
  const w = createWorld(seed);
  const pop0: Record<string, number> = {};
  for (const p of MARKET_PORTS) pop0[p.id] = w.ports[p.id].pop;
  const exp = BUCKETS.map(() => 0), got = BUCKETS.map(() => 0), n = BUCKETS.map(() => 0);
  let lastId = 0, pinned = 0, samples = 0, unrest = 0, hungry = 0;
  const cell: Record<string, number> = {}; // share of days each port × good sat at the ceiling
  const made: Record<string, number> = {}, eaten: Record<string, number> = {};
  let sail = 0, laden = 0, load = 0, fill = 0, full = 0;
  for (let d = 0; d < days; d++) {
    for (let h = 0; h < 4; h++) {
      advance(w, 6);
      for (const s of w.ships) if (s.alive && s.kind === 'merchant' && s.state !== 'docked') {
        sail++;
        const u = cargoUnits(s);
        if (u > 0) { laden++; load += u; fill += u / s.capacity; if (u > s.capacity - 4) full++; }
      }
    }
    for (const e of w.chronicle) {
      if (e.id <= lastId || !e.type.startsWith('ev.trade')) continue;
      // by what was loaded, not what was landed: a cargo the pirates lightened is still the cargo its captain reckoned on
      const q = Number(e.data?.load ?? e.data?.qty ?? 0), x = Number(e.data?.expected ?? 0);
      if (q <= 0 || x <= 0) continue;
      const b = BUCKETS.findIndex((m) => q <= m);
      exp[b] += x; got[b] += Number(e.data?.profit ?? 0); n[b]++;
    }
    if (w.chronicle.length) lastId = w.chronicle[w.chronicle.length - 1].id;
    if (d < 30) continue;
    samples++;
    for (const p of MARKET_PORTS) {
      const port = w.ports[p.id];
      unrest += port.unrest / MARKET_PORTS.length;
      if (!p.hidden && (port.cover.grain < 1.2 || port.cover.fish < 1.2)) hungry++;
      for (const g of GOOD_IDS) {
        if (port.price[g] / GOOD[g].basePrice > 2.7) { pinned++; cell[p.id + ':' + g] = (cell[p.id + ':' + g] ?? 0) + 1; }
        if (process.env.DETAIL && !port.vacant && !p.hidden) { made[g] = (made[g] ?? 0) + prodRate(w, port, g); eaten[g] = (eaten[g] ?? 0) + consRate(w, port, g); }
      }
    }
  }
  const ms = w.ships.filter((s) => s.alive && s.kind === 'merchant');
  const worth = ms.map((s) => Math.round(netWorth(w, s))).sort((a, b) => a - b);
  const last = w.stats.days.slice(-Math.min(100, days));
  const avg = (f: (x: (typeof last)[0]) => number) => last.reduce((a, x) => a + f(x), 0) / last.length;
  const ratios = MARKET_PORTS.filter((p) => !p.hidden).map((p) => ({ id: p.id, r: w.ports[p.id].pop / pop0[p.id] })).sort((a, b) => a.r - b.r);
  const paid = label.map((l, i) => `${l} ${n[i] ? Math.round((100 * got[i]) / exp[i]) + '%' : '—'}(${n[i]})`).join(' ');
  for (let i = 0; i < BUCKETS.length; i++) { all.exp[i] += exp[i]; all.got[i] += got[i]; all.n[i] += n[i]; }
  console.log(
    `seed ${String(seed).padEnd(4)} pinned ${(pinned / samples).toFixed(1)} hungry ports ${(hungry / samples).toFixed(2)} unrest ${(unrest / samples).toFixed(3)}` +
    ` | trades/d ${avg((x) => x.trades).toFixed(1)} value/d ${avg((x) => x.tradeValue).toFixed(0)} raids/d ${avg((x) => x.raids).toFixed(2)}` +
    ` | merchants ${ms.length} worth ${worth[0]}/${worth[worth.length >> 1]}/${worth[worth.length - 1]} hold ${(ms.reduce((a, s) => a + s.capacity, 0) / ms.length).toFixed(0)}` +
    ` | pop ${MARKET_PORTS.reduce((a, p) => a + w.ports[p.id].pop, 0).toFixed(0)} least ${ratios[0].r.toFixed(2)}(${ratios[0].id.slice(0, 6)})` +
    ` | laden ${Math.round((100 * laden) / sail)}% load ${(load / laden).toFixed(0)} fill ${Math.round((100 * fill) / laden)}% full ${Math.round((100 * full) / laden)}%` +
    ` | got/expected ${paid}`,
  );
  if (process.env.DETAIL) {
    console.log('      at the ceiling (share of days): ' + Object.entries(cell).sort((a, b) => b[1] - a[1]).slice(0, 24).map(([k, v]) => `${k} ${Math.round((100 * v) / samples)}%`).join('  '));
    console.log('      made/eaten per day: ' + GOOD_IDS.map((g) => `${g} ${(made[g] / samples).toFixed(1)}/${(eaten[g] / samples).toFixed(1)}`).join('  '));
  }
}
if (seeds.length > 1) console.log('all seeds  got/expected ' + label.map((l, i) => `${l} ${all.n[i] ? Math.round((100 * all.got[i]) / all.exp[i]) + '%' : '—'}(${all.n[i]})`).join(' '));
