import './tune';
// The four houses over a long sea: do their fortunes ever change places?   npx tsx scripts/housecheck.ts [days] [seed …]
// For windows of 250 days prints, house by house: ships afloat (mean of the window), charters held, the chest at the
// window's end, the house's worth (chest + what its ships are worth — mean of the window), what its ships' voyages
// made a day, and the order of the four by worth. Then, for the whole run: how many windows each house spent in each
// place, how often the order changed after day 750, and the widest and narrowest any house's fleet has been.
//   WIN=500                         wider windows;   TALE=0   without the list of sales and new masters
//   MASTER='{"every":96}'            other numbers for the rule that moves the houses (src/sim/master.ts); '{"year":0}' = none
// What to look for: the order moves after day 750, no house is last for good, none shrinks below its floor,
// and the sea (trades, merchants afloat, bankruptcies) is not the worse for it.
import { FACTION, HOUSES } from '../src/sim/data';
import { advance } from '../src/sim/sim';
import { createWorld } from '../src/sim/world';
import type { World } from '../src/sim/types';

const WIN = Number(process.env.WIN ?? 250);
const days = Math.ceil(Number(process.argv[2] ?? 3000) / WIN) * WIN;
const seeds = process.argv.slice(3).map(Number).filter((n) => Number.isFinite(n));
if (!seeds.length) seeds.push(81);
const MERCHANTS = HOUSES.filter((f) => f.kind === 'merchant' && !f.player).map((f) => f.id);
const short = (id: string) => FACTION[id].name.en.replace(/^The /, '').split(' ')[0].slice(0, 8);

interface Cell { ships: number; charter: number; chest: number; worth: number; made: number }
interface Row { end: number; cells: Record<string, Cell>; order: string[]; trades: number; merch: number; bust: number; sales: number; masters: number; drives: string }

export function run(seed: number) {
  const w: World = createWorld(seed);
  const rows: Row[] = [];
  const seen = new Map<number | string, number>();
  const tale: string[] = [];
  let lastId = 0;
  for (let d = 0; d < days; d += WIN) {
    const acc: Record<string, { ships: number; worth: number; made: number }> = {};
    for (const f of MERCHANTS) acc[f] = { ships: 0, worth: 0, made: 0 };
    let trades = 0, bust = 0, sales = 0, masters = 0;
    for (let k = 0; k < WIN; k++) {
      advance(w, 24);
      for (const s of w.ships) {
        if (s.kind !== 'merchant' || s.own || !acc[s.factionId]) continue;
        const was = seen.get(s.id) ?? 0;
        acc[s.factionId].made += s.stats.profit - was;
        seen.set(s.id, s.stats.profit);
        if (s.alive) acc[s.factionId].ships++;
      }
      for (const f of MERCHANTS) acc[f].worth += w.factions[f].worth[w.factions[f].worth.length - 1] ?? 0;
      for (const e of w.chronicle) {
        if (e.id <= lastId) continue;
        if (e.type === 'ev.bankrupt' || e.type === 'ev.turnPirate') bust++;
        const at = String(Math.round(e.t / 24)).padStart(5);
        if (e.type === 'ev.charterSold') { sales++; tale.push(`${at}  ${short(e.factions![0])} buys a charter and a ship off ${short(e.factions![1])} for ${e.data.gold}: now ${e.data.n} and ${e.data.m} ships`); }
        else if (e.type === 'ev.master') { masters++; tale.push(`${at}  ${short(e.factions![0])}: ${e.data.heir} (${e.data.age}${e.data.captain ? `, late of ${e.data.helm}` : ', of the counting-house'}; drive ${w.factions[e.factions![0]].master!.drive.toFixed(2)}) follows ${e.data.old} after ${e.data.years} years`); }
        else if (e.type === 'ev.houseFirst') tale.push(`${at}  ** ${short(e.factions![0])} is now the greatest house (${e.data.n} ships)`);
      }
      if (w.chronicle.length) lastId = w.chronicle[w.chronicle.length - 1].id;
      trades += w.stats.days[w.stats.days.length - 1]?.trades ?? 0;
    }
    const cells: Record<string, Cell> = {};
    for (const f of MERCHANTS) cells[f] = { ships: acc[f].ships / WIN, charter: w.factions[f].charter, chest: w.factions[f].treasury, worth: acc[f].worth / WIN, made: acc[f].made / WIN };
    rows.push({
      end: d + WIN, cells,
      order: [...MERCHANTS].sort((a, b) => cells[b].worth - cells[a].worth),
      trades: trades / WIN,
      merch: w.ships.filter((s) => s.alive && s.kind === 'merchant' && !s.own).length,
      bust, sales, masters,
      drives: MERCHANTS.map((f) => (w.factions[f].master?.drive ?? 0).toFixed(2).slice(1)).join(' '),
    });
  }
  return { w, rows, tale };
}

if (process.argv[1]?.endsWith('housecheck.ts')) {
  const all = { sales: 0, masters: 0, changes: 0, windows: 0, lastFor: [] as number[], firstFor: [] as number[], trades: 0, merch: 0, bust: 0 };
  for (const seed of seeds) {
    const t0 = Date.now();
    const { rows, tale } = run(seed);
    console.log(`\nseed ${seed} — ${days} days, windows of ${WIN}.  Each house: ships afloat / charters / chest k / worth k / voyages' gold a day`);
    console.log(`   end | ${MERCHANTS.map((f) => short(f).padEnd(27)).join(' | ')} | order by worth        trades/d merch bust sold new-masters drives`);
    for (const r of rows) {
      const cell = (c: Cell) => `${c.ships.toFixed(1).padStart(4)} ${String(c.charter).padStart(1)} ${(c.chest / 1000).toFixed(1).padStart(5)}k ${(c.worth / 1000).toFixed(1).padStart(5)}k ${c.made.toFixed(0).padStart(5)}`;
      console.log(`${String(r.end).padStart(6)} | ${MERCHANTS.map((f) => cell(r.cells[f]).padEnd(27)).join(' | ')} | ${r.order.map((f) => short(f).slice(0, 4)).join(' > ')}  ${r.trades.toFixed(1).padStart(5)} ${String(r.merch).padStart(5)} ${String(r.bust).padStart(4)} ${String(r.sales).padStart(4)} ${String(r.masters).padStart(5)}        ${r.drives}`);
    }
    if (process.env.TALE !== '0') for (const line of tale) console.log(`  ${line}`);
    const late = rows.filter((r) => r.end > 750);
    all.sales += late.reduce((a, r) => a + r.sales, 0); all.masters += late.reduce((a, r) => a + r.masters, 0);
    // the order of the houses by the ships they keep (which is what a sale moves): how often the house with the most changes
    const lead = late.map((r) => [...MERCHANTS].sort((a, b) => r.cells[b].ships - r.cells[a].ships)[0]);
    const tail = late.map((r) => [...MERCHANTS].sort((a, b) => r.cells[a].ships - r.cells[b].ships)[0]);
    console.log(`  by ships kept — windows as the largest:  ${MERCHANTS.map((f) => `${short(f)} ${lead.filter((x) => x === f).length}`).join('   ')}   as the smallest:  ${MERCHANTS.map((f) => `${short(f)} ${tail.filter((x) => x === f).length}`).join('   ')}`);
    let changes = 0;
    for (let i = 1; i < late.length; i++) if (late[i].order.join() !== late[i - 1].order.join()) changes++;
    const place = (f: string, at: number) => late.filter((r) => r.order[at] === f).length;
    console.log(`  after day 750 (${late.length} windows): the order changed ${changes} times.  Windows spent first / last:  ${MERCHANTS.map((f) => `${short(f)} ${place(f, 0)}/${place(f, MERCHANTS.length - 1)}`).join('   ')}`);
    console.log(`  fleets, narrowest–widest window mean after day 750:  ${MERCHANTS.map((f) => `${short(f)} ${Math.min(...late.map((r) => r.cells[f].ships)).toFixed(1)}–${Math.max(...late.map((r) => r.cells[f].ships)).toFixed(1)}`).join('   ')}   (${((Date.now() - t0) / 1000).toFixed(0)}s)`);
    all.changes += changes; all.windows += late.length - 1;
    all.lastFor.push(Math.max(...MERCHANTS.map((f) => place(f, MERCHANTS.length - 1))) / late.length);
    all.firstFor.push(Math.max(...MERCHANTS.map((f) => place(f, 0))) / late.length);
    all.trades += late.reduce((a, r) => a + r.trades, 0) / late.length; all.merch += late.reduce((a, r) => a + r.merch, 0) / late.length; all.bust += late.reduce((a, r) => a + r.bust, 0);
  }
  const n = seeds.length;
  const pct = (a: number[]) => a.map((x) => `${Math.round(x * 100)}%`).join(' ');
  console.log(`\nall ${n} seas after day 750: the order changed in ${all.changes} of ${all.windows} window-to-window steps;  the house most often first held it ${pct(all.firstFor)} of the windows, the one most often last ${pct(all.lastFor)}`);
  console.log(`  charters sold ${(all.sales / n).toFixed(1)} a sea, new masters ${(all.masters / n).toFixed(1)} a sea`);
  console.log(`  trades a day ${(all.trades / n).toFixed(1)}, merchants afloat ${(all.merch / n).toFixed(1)}, bankruptcies ${(all.bust / n).toFixed(1)} a sea`);
}
