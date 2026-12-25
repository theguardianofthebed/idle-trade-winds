// Festivals cried ahead, and captains who reckon with them (src/sim/feast.ts): what that does to the sea.
//
//   npx tsx scripts/feastcheck.ts [days] [seed …]
//
// Counted over all the seeds together: festivals held and cried, how many voyages were loaded for a festival (the
// captain says 'why.feast') and whether they made what was expected of them — beside the voyages with a dear good
// on top that were not, and all the rest; what dear goods cost when a festival begins and when it ends; and the
// merchants' mean worth and the people of the sea, to see that nothing else moved.
// To try other figures: FEAST='{"heed":0}' = no captain looks ahead; FEAST='{"ahead":0,"heed":0}' = festivals
// unannounced, as before 2026-12-22.
import './tune';
import { GOOD, GOOD_IDS, openPorts } from '../src/sim/data';
import { FEAST } from '../src/sim/feast';
import { advance } from '../src/sim/sim';
import { createWorld, netWorth } from '../src/sim/world';
import type { GoodId, PortState } from '../src/sim/types';

const days = Number(process.argv[2] ?? 300);
const seeds = process.argv.slice(3).map(Number);
if (!seeds.length) seeds.push(3, 5, 7, 9);
if (process.env.FEAST) {
  const tried = JSON.parse(process.env.FEAST) as Record<string, number>;
  for (const k of Object.keys(tried)) if (!(k in FEAST)) throw new Error(`FEAST has no figure '${k}' (it has: ${Object.keys(FEAST).join(', ')})`);
  Object.assign(FEAST, tried);
}
const LUX = GOOD_IDS.filter((g) => GOOD[g].cls === 'luxury');
const dear = (p: PortState) => LUX.reduce((a, g) => a + p.price[g] / GOOD[g].basePrice, 0) / LUX.length;
const mean = (a: number[]) => a.reduce((x, y) => x + y, 0) / Math.max(1, a.length);
type Kind = 'feast' | 'dear' | 'rest';
const V: Record<Kind, { n: number; exp: number; got: number }> = { feast: { n: 0, exp: 0, got: 0 }, dear: { n: 0, exp: 0, got: 0 }, rest: { n: 0, exp: 0, got: 0 } };
let held = 0, cried = 0, tables = 0;
const atStart: number[] = [], atEnd: number[] = [], worth: number[] = [], people: number[] = [];

for (const seed of seeds) {
  const w = createWorld(seed);
  let seen = 0;
  const decided = new Map<string, number>();
  const kind = new Map<string, Kind>();
  const ledger = new Map<string, unknown>();
  const on = new Set<string>();
  for (let h = 0; h < days * 24; h += 2) {
    advance(w, 2);
    for (const s of w.ships) {
      if (!s.alive || s.kind !== 'merchant' || !s.merchant) continue;
      const d = s.decision;
      if (d && /^goal\.(trade|order)$/.test(d.key) && decided.get(s.id) !== d.t && w.t - d.t <= 2) {
        decided.set(s.id, d.t);
        const top = String(d.params?.good ?? '') as GoodId;
        kind.set(s.id, d.reasons.some((r) => r.key === 'why.feast') ? 'feast' : GOOD[top]?.cls === 'luxury' ? 'dear' : 'rest');
      }
      const l = s.merchant.ledger[0];
      if (l && ledger.get(s.id) !== l) {
        ledger.set(s.id, l);
        const k = kind.get(s.id);
        if (!k) continue;
        V[k].n++; V[k].exp += l.expected; V[k].got += l.profit;
        kind.delete(s.id);
      }
    }
    if (h % 24) continue;
    for (const e of w.chronicle) {
      if (e.id <= seen) continue;
      if (e.type === 'ev.festival') held++;
      if (e.type === 'ev.feastSoon') cried++;
      if (e.type === 'ev.orderFeast') { cried++; tables++; }
    }
    if (w.chronicle.length) seen = w.chronicle[w.chronicle.length - 1].id;
    for (const p of openPorts(w)) {
      const port = w.ports[p.id];
      const f = port.festivalUntil > w.t;
      if (f && !on.has(p.id)) { on.add(p.id); atStart.push(dear(port)); }
      else if (!f && on.has(p.id)) { on.delete(p.id); atEnd.push(dear(port)); }
    }
  }
  const ms = w.ships.filter((s) => s.alive && s.kind === 'merchant');
  worth.push(mean(ms.map((s) => netWorth(w, s))));
  people.push(openPorts(w).reduce((a, p) => a + w.ports[p.id].pop, 0));
}
console.log(`${seeds.length} seas of ${days} days — FEAST ${JSON.stringify(FEAST)}`);
console.log(`festivals held ${held}; cried ahead ${cried} (${tables} of them with an order for the table)`);
for (const [name, k] of [['loaded for a festival', 'feast'], ['dear goods, no festival', 'dear'], ['all other voyages', 'rest']] as [string, Kind][]) {
  const x = V[k];
  console.log(`${name.padEnd(24)} ${String(x.n).padStart(6)} voyages  expected ${(x.exp / Math.max(1, x.n)).toFixed(0).padStart(4)}  made ${(x.got / Math.max(1, x.n)).toFixed(0).padStart(4)}  (${x.exp ? ((x.got / x.exp) * 100).toFixed(0) : '–'}%)`);
}
console.log(`dear goods, price over usual: ${mean(atStart).toFixed(2)} when a festival begins, ${mean(atEnd).toFixed(2)} when it ends`);
console.log(`merchants' mean worth ${mean(worth).toFixed(0)}; people ${mean(people).toFixed(0)}`);
