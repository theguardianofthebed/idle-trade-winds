// Does the world keep living?   npx tsx scripts/longrun.ts [days] [seed] [window]
// Runs a long stretch without a screen and prints one line per window of days,
// so it is easy to see whether trade dries up, events stop varying, a harbour
// never recovers, or everything freezes into one shape.
import './tune';
import { FRONTIER_PORTS, GOOD, GOOD_IDS, MARKET_PORTS, openPorts } from '../src/sim/data';
import { FEAST } from '../src/sim/feast';
import { advance } from '../src/sim/sim';
// (FEAST='{"ahead":0}' = festivals unannounced and no orders for their tables, as before 2026-12-22)
if (process.env.FEAST) Object.assign(FEAST, JSON.parse(process.env.FEAST));
import { createWorld, netWorth } from '../src/sim/world';

const days = Number(process.argv[2] ?? 1200);
const seed = Number(process.argv[3] ?? 20261203);
const win = Number(process.argv[4] ?? 100);
const w = createWorld(seed);
const pop0: Record<string, number> = {};
for (const p of MARKET_PORTS) pop0[p.id] = w.ports[p.id].pop;
let lastId = 0;
// (the graveyard keeps only its last sixty: ships gone are counted day by day, as they go — counted at the window's
//  end they read 0 from about day 750 on, which is what this tool printed until 2026-12-26)
const buried = new Set<string>();
const t0 = Date.now();
console.log(`seed ${seed}`);
console.log('day   | merch pir ward | trades/d raids/d | kinds | worth med   | pop    min..max port | unrest low-pros pinned | new sunk left | faction gold min..max');
for (let d = 0; d < days; d += win) {
  const types = new Map<string, number>();
  let unrestDays = 0;
  let sunk = 0;
  let left = 0;
  const ids0 = new Set(w.ships.map((s) => s.id));
  for (let k = 0; k < win; k++) {
    advance(w, 24);
    for (const e of w.chronicle) if (e.id > lastId) types.set(e.type, (types.get(e.type) ?? 0) + 1);
    if (w.chronicle.length) lastId = w.chronicle[w.chronicle.length - 1].id;
    if (w.incidents.some((i) => i.kind === 'unrest')) unrestDays++;
    for (const g of w.graveyard) {
      if (buried.has(g.id)) continue;
      buried.add(g.id);
      if (g.fate === 'sunk') sunk++; else left++;
    }
  }
  const alive = (k: string) => w.ships.filter((s) => s.alive && s.kind === k);
  const ms = alive('merchant');
  const last = w.stats.days.slice(-win);
  const avg = (f: (x: (typeof last)[0]) => number) => last.reduce((a, x) => a + f(x), 0) / Math.max(1, last.length);
  const worth = ms.map((s) => Math.round(netWorth(w, s))).sort((a, b) => a - b);
  const ratios = MARKET_PORTS.map((p) => ({ id: p.id, r: w.ports[p.id].pop / pop0[p.id] })).sort((a, b) => a.r - b.r);
  let pinned = 0;
  for (const p of MARKET_PORTS) for (const g of GOOD_IDS) if (w.ports[p.id].price[g] / GOOD[g].basePrice > 2.7) pinned++;
  const lowPros = MARKET_PORTS.filter((p) => w.ports[p.id].prosperity < 0.2).length;
  const gold = Object.values(w.factions).map((f) => Math.round(f.treasury)).sort((a, b) => a - b);
  const born = w.ships.filter((s) => !ids0.has(s.id)).length;
  // (all the harbours there are now: the shores settled since the world began are harbours too)
  const totalPop = openPorts(w).reduce((a, p) => a + w.ports[p.id].pop, 0);
  console.log(
    `${String(d + win).padStart(5)} | ${String(ms.length).padStart(5)} ${String(alive('pirate').length).padStart(3)} ${String(alive('warden').length).padStart(4)} | ${avg((x) => x.trades).toFixed(1).padStart(8)} ${avg((x) => x.raids).toFixed(2).padStart(7)} | ${String(types.size).padStart(5)} | ${String(worth[worth.length >> 1] ?? 0).padStart(11)} | ${totalPop.toFixed(0).padStart(6)} ${ratios[0].r.toFixed(2)}(${ratios[0].id.slice(0, 6)})..${ratios[ratios.length - 1].r.toFixed(2)}(${ratios[ratios.length - 1].id.slice(0, 6)}) | ${String(unrestDays).padStart(6)} ${String(lowPros).padStart(8)} ${String(pinned).padStart(6)} | ${String(born).padStart(3)} ${String(sunk).padStart(4)} ${String(left).padStart(4)} | ${gold[0]}..${gold[gold.length - 1]}`,
  );
  console.log('        ranks ' + MARKET_PORTS.map((p) => `${p.id.slice(0, 4)}:${w.ports[p.id].rank}${w.ports[p.id].rank > w.ports[p.id].rank0 ? '+' : w.ports[p.id].rank < w.ports[p.id].rank0 ? '-' : ''}(w${w.ports[p.id].works.toFixed(1)})`).join(' ') + ' | charters ' + Object.values(w.factions).map((f) => f.charter).join('') + ' | crafts ' + MARKET_PORTS.flatMap((p) => Object.keys(w.ports[p.id].crafts).map((g) => `${p.id.slice(0, 4)}:${g}`)).join(' ') + ' | port gold ' + MARKET_PORTS.map((p) => Math.round(w.ports[p.id].treasury / 100) / 10).join(','));
  console.log('        shores ' + FRONTIER_PORTS.map((p) => { const st = w.ports[p.id]; return st.vacant ? `${p.id.slice(0, 5)}:— (${Math.round((st.settle ?? 0) * 100)}%)` : `${p.id.slice(0, 5)}:r${st.rank} pop${st.pop.toFixed(1)} pros${st.prosperity.toFixed(2)} tr${Math.round(st.history.trade.reduce((a, v) => a + v, 0) / Math.max(1, st.history.trade.length))} day${Math.round((st.foundedT ?? 0) / 24)}`; }).join(' | '));
  if (process.argv.includes('types')) console.log('      ', [...types.entries()].sort((a, b) => b[1] - a[1]).map(([k, v]) => `${k.replace('ev.', '')}:${v}`).join(' '));
}
console.log(`${days} days in ${((Date.now() - t0) / 1000).toFixed(1)} s`);
