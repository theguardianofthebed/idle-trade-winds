// Harbours' orders (src/sim/orders.ts): what they do to the sea.
//
//   npx tsx scripts/ordercheck.ts [days] [seed …]
//
// Each sea is run twice from the same seed — with orders and without (ORDER.atOnce = 0) — and the two are laid side
// by side: how many orders are cried, filled and let lapse, what they pay and to whom, how many ships come too
// late; and what becomes of the rest: the shelves that stood bare, thin larders, risings, the harbours' chests,
// festivals, works, people, the merchants' number and wealth.
// To try other figures: ORDER='{"worth":1.5,"rest":10}' npx tsx scripts/ordercheck.ts 600 5 7 11
// The orders for the table of a festival to come (src/sim/feast.ts) are counted apart, in the lines that begin
// 'feast'. FEAST='{"share":0}' = festivals cried ahead but asking for nothing (the orders for bare shelves alone);
// FEAST='{"ahead":0}' = festivals unannounced, as before 2026-12-22. (The sea 'without' has no orders of either
// kind, but its festivals are cried ahead all the same, unless FEAST says otherwise.)
import './tune';
import { GOOD, GOOD_IDS, MARKET_PORTS, openPorts } from '../src/sim/data';
import { consRate } from '../src/sim/economy';
import { FEAST } from '../src/sim/feast';
import { ORDER } from '../src/sim/orders';
import { advance } from '../src/sim/sim';
import { createWorld, netWorth } from '../src/sim/world';

const days = Number(process.argv[2] ?? 600);
const seeds = process.argv.slice(3).map(Number);
if (!seeds.length) seeds.push(5, 7, 11);
if (process.env.ORDER) {
  const tried = JSON.parse(process.env.ORDER) as Record<string, number>;
  for (const k of Object.keys(tried)) if (!(k in ORDER)) throw new Error(`ORDER has no figure '${k}' (it has: ${Object.keys(ORDER).join(', ')})`);
  Object.assign(ORDER, tried);
}
if (process.env.FEAST) {
  const tried = JSON.parse(process.env.FEAST) as Record<string, number>;
  for (const k of Object.keys(tried)) if (!(k in FEAST)) throw new Error(`FEAST has no figure '${k}' (it has: ${Object.keys(FEAST).join(', ')})`);
  Object.assign(FEAST, tried);
}
const ON = { ...ORDER };

interface Tally {
  cried: number; filled: number; lapsed: number; aside: number; paid: number; late: number;
  bare: number; pinned: number; thin: number; risings: number; unrestDays: number; festivals: number; works: number;
  chest: number; pop: number; merchants: number; worth: number; /** the merchants' mean worth, averaged over every tenth day from the hundredth on (the last day's alone is one throw of the dice) */ worthAll: number; trades: number; lost: number; houses: number;
  byGood: Record<string, number>; byPort: Record<string, number>; bareBy: Record<string, number>;
  /** what voyages made: all of them, those paid a bounty worth the name, those that came too late for one; and the bounties paid */
  all: number[]; won: number[]; missed: number[]; prizes: number[];
  /** the same for the orders cried for a festival's table (counted apart from those above), and the festivals cried ahead */
  feast: { ahead: number; cried: number; filled: number; lapsed: number; aside: number; paid: number; late: number; won: number[]; missed: number[]; prizes: number[]; byGood: Record<string, number>; byPort: Record<string, number> };
}

function run(seed: number, on: boolean): Tally {
  Object.assign(ORDER, ON, on ? {} : { atOnce: 0 });
  const w = createWorld(seed);
  const T: Tally = { cried: 0, filled: 0, lapsed: 0, aside: 0, paid: 0, late: 0, bare: 0, pinned: 0, thin: 0, risings: 0, unrestDays: 0, festivals: 0, works: 0, chest: 0, pop: 0, merchants: 0, worth: 0, worthAll: 0, trades: 0, lost: 0, houses: 0, byGood: {}, byPort: {}, bareBy: {}, all: [], won: [], missed: [], prizes: [], feast: { ahead: 0, cried: 0, filled: 0, lapsed: 0, aside: 0, paid: 0, late: 0, won: [], missed: [], prizes: [], byGood: {}, byPort: {} } };
  let seen = 0;
  /** the harbours whose order — standing, or the last that stood — is one for a feast (a harbour has one at a time) */
  const feasting = new Set<string>();
  // (harbours whose standing order is for timber after a great fire — calamity.ts: neither a bare shelf's nor a table's; firecheck.ts counts those)
  const burning = new Set<string>();
  const sampled: number[] = [];
  for (let d = 0; d < days; d++) {
    advance(w, 24);
    const fresh = w.chronicle.filter((e) => e.id > seen);
    for (const e of fresh) {
      if (/^ev\.trade(Big|Loss)?$/.test(e.type)) {
        // (the voyage's own line follows the order's in the same hour, for the same ship)
        const profit = Number(e.data?.profit ?? 0);
        const same = (x: (typeof fresh)[0]) => x.ships?.[0] === e.ships?.[0] && x.t === e.t;
        const paid = fresh.filter((x) => (x.type === 'ev.orderPaid' || x.type === 'ev.orderFilled') && same(x));
        const prize = paid.reduce((a, x) => a + Number(x.data?.gold ?? 0), 0);
        // (a harbour has one order at a time, and a voyage ends at one harbour: all it was paid is of one kind)
        const B = paid.length && feasting.has(paid[0].portId!) ? T.feast : T;
        T.all.push(profit);
        // (a voyage paid by an order for timber after a great fire is neither's: firecheck.ts)
        if (prize >= ORDER.least && !burning.has(paid[0].portId!)) { B.won.push(profit); B.prizes.push(prize); }
        const late = fresh.find((x) => x.type === 'ev.orderLate' && same(x));
        if (late) (feasting.has(late.portId!) ? T.feast : T).missed.push(profit);
      }
      const K = e.portId && feasting.has(e.portId) ? T.feast : T;
      if (e.type === 'ev.orderFire') { burning.add(e.portId!); feasting.delete(e.portId!); }
      else if (e.portId && burning.has(e.portId) && (e.type === 'ev.orderPaid' || e.type === 'ev.orderFilled' || e.type === 'ev.orderLapsed' || e.type === 'ev.orderLate')) {
        if (e.type === 'ev.orderFilled' || e.type === 'ev.orderLapsed') burning.delete(e.portId);
      } else if (e.type === 'ev.order' || e.type === 'ev.orderFeast') {
        burning.delete(e.portId!);
        const feast = e.type === 'ev.orderFeast';
        if (feast) { feasting.add(e.portId!); T.feast.ahead++; } else feasting.delete(e.portId!);
        const N = feast ? T.feast : T;
        N.cried++;
        N.aside += Number(e.data?.gold ?? 0);
        N.byGood[String(e.data?.good)] = (N.byGood[String(e.data?.good)] ?? 0) + 1;
        N.byPort[e.portId!] = (N.byPort[e.portId!] ?? 0) + 1;
      } else if (e.type === 'ev.feastSoon' && !e.data?.free) T.feast.ahead++; // (a town's own; those that are nobody's doing are told with 'free')
      else if (e.type === 'ev.orderPaid' || e.type === 'ev.orderFilled') {
        K.paid += Number(e.data?.gold ?? 0);
        if (e.type === 'ev.orderFilled') K.filled++;
      } else if (e.type === 'ev.orderLapsed') K.lapsed++;
      else if (e.type === 'ev.orderLate') K.late++;
      else if (e.type === 'ev.unrest') T.risings++;
      else if (e.type === 'ev.festival') T.festivals++;
      else if (e.type === 'ev.portWorks') T.works++;
      else if (e.type === 'ev.bankrupt' || e.type === 'ev.sunk') T.lost++;
    }
    seen = w.chronicle.length ? w.chronicle[w.chronicle.length - 1].id : seen;
    if (d >= 100 && d % 10 === 0) {
      const afloat = w.ships.filter((s) => s.alive && s.kind === 'merchant');
      sampled.push(afloat.reduce((a, s) => a + netWorth(w, s), 0) / Math.max(1, afloat.length));
    }
    // (the figure the 120-day report gives: cells of the founding harbours' price table standing at the ceiling)
    for (const p of MARKET_PORTS) for (const g of GOOD_IDS) if (w.ports[p.id].price[g] / GOOD[g].basePrice > 2.7) T.pinned += 1 / days;
    for (const p of openPorts(w)) {
      const port = w.ports[p.id];
      if (port.unrest > 0.6) T.unrestDays++;
      for (const g of ['grain', 'fish'] as const) if ((port.cover[g] ?? 30) < 2) T.thin++;
      for (const g of GOOD_IDS) {
        if (port.price[g] / GOOD[g].basePrice > 2.7 && consRate(w, port, g) > ORDER.eats) {
          T.bare++;
          T.bareBy[p.id + ':' + g] = (T.bareBy[p.id + ':' + g] ?? 0) + 1;
        }
      }
    }
  }
  const open = openPorts(w);
  T.chest = open.reduce((a, p) => a + w.ports[p.id].treasury, 0) + w.orders.reduce((a, o) => a + o.purse, 0);
  T.pop = open.reduce((a, p) => a + w.ports[p.id].pop, 0);
  const ms = w.ships.filter((s) => s.alive && s.kind === 'merchant');
  T.merchants = ms.length;
  T.worth = ms.reduce((a, s) => a + netWorth(w, s), 0) / Math.max(1, ms.length);
  T.worthAll = sampled.reduce((a, x) => a + x, 0) / Math.max(1, sampled.length);
  T.trades = w.stats.totals.trades;
  T.houses = Object.values(w.factions).reduce((a, f) => a + f.treasury, 0);
  return T;
}

const f = (x: number, n = 0) => x.toFixed(n).padStart(10);
const rows: [string, (t: Tally) => number, number?][] = [
  ['orders cried', (t) => t.cried], ['  filled', (t) => t.filled], ['  lapsed', (t) => t.lapsed], ['  gold set aside', (t) => t.aside], ['  gold paid', (t) => t.paid],
  ['  ships too late', (t) => t.late],
  ['feasts cried ahead', (t) => t.feast.ahead], ['feast orders', (t) => t.feast.cried], ['  filled', (t) => t.feast.filled], ['  lapsed', (t) => t.feast.lapsed], ['  gold set aside', (t) => t.feast.aside], ['  gold paid', (t) => t.feast.paid],
  ['  ships too late', (t) => t.feast.late],
  ['bare shelf-days', (t) => t.bare], ['pinned cells / 120', (t) => t.pinned], ['thin larder-days', (t) => t.thin], ['risings', (t) => t.risings], ['days in uproar', (t) => t.unrestDays],
  ['festivals', (t) => t.festivals], ['harbour works', (t) => t.works], ['chests, all', (t) => t.chest], ['people', (t) => t.pop],
  ['merchants', (t) => t.merchants], ['  worth, mean', (t) => t.worth], ['  worth, all the while', (t) => t.worthAll], ['voyages', (t) => t.trades], ['ships lost', (t) => t.lost], ['houses, all', (t) => t.houses],
];
const sum: { on: Tally; off: Tally }[] = [];
const t0 = Date.now();
for (const seed of seeds) {
  const off = run(seed, false);
  const on = run(seed, true);
  sum.push({ on, off });
  console.log(`\nseed ${seed}, ${days} days` + ' '.repeat(8) + 'without' + '    with');
  for (const [name, get] of rows) console.log(`  ${name.padEnd(20)}${f(get(off), name.startsWith('pinned') ? 1 : 0)}${f(get(on), name.startsWith('pinned') ? 1 : 0)}`);
  console.log('  orders by good: ' + Object.entries(on.byGood).sort((a, b) => b[1] - a[1]).map(([k, v]) => `${k} ${v}`).join(', '));
  console.log('  orders by harbour: ' + Object.entries(on.byPort).sort((a, b) => b[1] - a[1]).map(([k, v]) => `${k} ${v}`).join(', '));
  if (on.feast.cried) console.log('  feast orders: ' + Object.entries(on.feast.byGood).sort((a, b) => b[1] - a[1]).map(([k, v]) => `${k} ${v}`).join(', ') + ' — ' + Object.entries(on.feast.byPort).sort((a, b) => b[1] - a[1]).map(([k, v]) => `${k} ${v}`).join(', '));
  const cells = new Set([...Object.keys(off.bareBy), ...Object.keys(on.bareBy)]);
  console.log('  barest shelves (days without → with): ' + [...cells].sort((a, b) => (off.bareBy[b] ?? 0) - (off.bareBy[a] ?? 0)).slice(0, 10).map((k) => `${k} ${off.bareBy[k] ?? 0}→${on.bareBy[k] ?? 0}`).join(', '));
}
if (sum.length > 1) {
  console.log(`\nall ${sum.length} seas, mean` + ' '.repeat(10) + 'without' + '    with');
  for (const [name, get] of rows) {
    const a = sum.reduce((x, s) => x + get(s.off), 0) / sum.length;
    const b = sum.reduce((x, s) => x + get(s.on), 0) / sum.length;
    console.log(`  ${name.padEnd(20)}${f(a, 1)}${f(b, 1)}`);
  }
}
// what a voyage makes, over all the seas with orders: any voyage, one paid a bounty worth the name, one too late for it
const q = (a: number[], at: number) => { const b = a.slice().sort((x, y) => x - y); return Math.round(b[Math.floor((b.length - 1) * at)] ?? 0); };
const mean = (a: number[]) => Math.round(a.reduce((x, y) => x + y, 0) / Math.max(1, a.length));
const line = (name: string, a: number[]) => console.log(`  ${name.padEnd(34)}${String(a.length).padStart(6)} voyages: mean ${mean(a)}, one in ten below ${q(a, 0.1)}, half below ${q(a, 0.5)}, one in ten above ${q(a, 0.9)}`);
const allOn = sum.map((s) => s.on);
console.log('\nwhat a voyage makes (gold), on the seas with orders');
line('any voyage', allOn.flatMap((t) => t.all));
line(`paid a bounty of ${ORDER.least} or more`, allOn.flatMap((t) => t.won));
line('  the bounty itself', allOn.flatMap((t) => t.prizes));
const missed = allOn.flatMap((t) => t.missed);
line('came too late for one', missed);
console.log(`  of those too late, ${missed.filter((x) => x < 0).length} of ${missed.length} lost money`);
if (allOn.some((t) => t.feast.cried)) {
  console.log('the same for the orders of a feast\'s table');
  line(`paid a bounty of ${ORDER.least} or more`, allOn.flatMap((t) => t.feast.won));
  line('  the bounty itself', allOn.flatMap((t) => t.feast.prizes));
  const fm = allOn.flatMap((t) => t.feast.missed);
  line('came too late for one', fm);
  console.log(`  of those too late, ${fm.filter((x) => x < 0).length} of ${fm.length} lost money`);
}
console.log(`\n${((Date.now() - t0) / 1000).toFixed(0)} s`);
