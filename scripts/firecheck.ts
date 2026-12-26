// The great fire and the old sea's map.   npx tsx scripts/firecheck.ts [days] [seed …]
// Runs each seed twice — no great fire ever (CALAMITY.daily = 0: the sea of 2026-12-25) and with — and prints, for
// windows of 500 days: harbours that rose and fell, fires, risings in uproar, people, trade, merchants, the houses'
// fleets and who holds the great seats; then every fire and what became of the town (how long until it won its rank
// back, or that it has not yet). `up` and `down` count every rise and fall, a fire's own fall and the rise that
// mends it among them; the last line also gives the moves that were neither ("of other harbours' own": a town
// rising into a seat left empty, one stepping down for another). What to look for: with fires the map still moves
// after day 1,500, no town is left low for good, the great seats do not empty, unrest and trade are not much the worse.
//   CALAMITY='{"daily":0.01,"apart":100}' npx tsx scripts/firecheck.ts 3000 61 62     other numbers
//   WIN=250                                                                           narrower windows
import { CALAMITY } from '../src/sim/calamity';
import { FACTION, HOUSES, PORT, openPorts } from '../src/sim/data';
import { advance } from '../src/sim/sim';
import { createWorld } from '../src/sim/world';
import type { World } from '../src/sim/types';

const WIN = Number(process.env.WIN ?? 500);
// (whole windows: what is asked for, rounded up)
const days = Math.ceil(Number(process.argv[2] ?? 3000) / WIN) * WIN;
const seeds = process.argv.slice(3).map(Number).filter((n) => Number.isFinite(n));
if (!seeds.length) seeds.push(61);
const tuned = { ...CALAMITY, ...(process.env.CALAMITY ? JSON.parse(process.env.CALAMITY) : {}) };
const MERCHANTS = HOUSES.filter((f) => f.kind === 'merchant').map((f) => f.id);

interface Fire { day: number; port: string; was: number; now: number; back?: number; built?: number; wood?: number; order?: string }
interface Row { end: number; up: number; down: number; fires: number; own: number; unrest: number; pop: number; trades: number; merch: number; fleets: string; top: string }

function run(seed: number, on: boolean) {
  Object.assign(CALAMITY, tuned, on ? {} : { daily: 0 });
  const w: World = createWorld(seed);
  const rows: Row[] = [];
  const fires: Fire[] = [];
  let lastId = 0;
  let unrestDays = 0;
  for (let d = 0; d < days; d += WIN) {
    const n = { up: 0, down: 0, fires: 0, own: 0, unrest: 0 };
    let trades = 0;
    for (let k = 0; k < WIN; k++) {
      advance(w, 24);
      for (const e of w.chronicle) {
        if (e.id <= lastId) continue;
        if (e.type === 'ev.rankUp') {
          n.up++;
          // (the rank is won back from the town's latest fire: an earlier one it never mended stays unmended)
          const f = [...fires].reverse().find((x) => x.port === e.portId);
          if (f && f.back === undefined && e.data.again) f.back = Math.round(e.t / 24);
          else n.own++;
        } else if (e.type === 'ev.rankDown' || e.type === 'ev.eclipsed') { n.down++; n.own++; }
        else if (e.type === 'ev.fire') {
          n.fires++;
          n.down++;
          fires.push({ day: Math.round(e.t / 24), port: e.portId!, was: Number(e.data.was), now: Number(e.data.rank) });
        } else if (e.type === 'ev.unrest') n.unrest++;
        // (the timber a burnt town builds again with, and the order it cries for it: calamity.ts `dailyMend`)
        else if (e.type === 'ev.rebuilt') {
          const f = [...fires].reverse().find((x) => x.port === e.portId);
          if (f) { f.built = Math.round(e.t / 24); f.wood = Number(e.data.qty); }
        } else if (e.type === 'ev.orderFire') {
          const f = [...fires].reverse().find((x) => x.port === e.portId);
          if (f) f.order = `cried day +${Math.round(e.t / 24) - f.day} for ${e.data.qty} crates`;
        } else if (e.type === 'ev.orderFilled' || e.type === 'ev.orderLapsed') {
          const f = [...fires].reverse().find((x) => x.port === e.portId);
          if (f?.order && !/filled|lapsed/.test(f.order) && Math.round(e.t / 24) - f.day <= CALAMITY.days + CALAMITY.cryDays + 1) f.order += e.type === 'ev.orderFilled' ? ', filled' : `, lapsed ${e.data.left} short`;
        }
      }
      if (w.chronicle.length) lastId = w.chronicle[w.chronicle.length - 1].id;
      if (w.incidents.some((i) => i.kind === 'unrest')) unrestDays++;
      trades += w.stats.days[w.stats.days.length - 1]?.trades ?? 0;
    }
    const open = openPorts(w).map((p) => w.ports[p.id]);
    const alive = w.ships.filter((s) => s.alive && s.kind === 'merchant' && !s.own);
    rows.push({
      end: d + WIN, ...n,
      pop: open.reduce((a, p) => a + p.pop, 0),
      trades: trades / WIN,
      merch: alive.length,
      fleets: MERCHANTS.map((f) => alive.filter((s) => s.factionId === f).length).join('/'),
      top: open.filter((p) => p.rank >= 4).sort((a, b) => b.rank - a.rank || a.id.localeCompare(b.id)).map((p) => `${p.id.slice(0, 5)}${p.rank}`).join(' '),
    });
  }
  const open = openPorts(w).map((p) => w.ports[p.id]);
  return { w, rows, fires, unrestDays, low: open.filter((p) => p.rank < p.rank0).map((p) => `${p.id}(${p.rank0}→${p.rank})`) };
}

const sum = { fires: 0, back: 0, backDays: 0, open: 0, built: 0, builtDays: 0, cried: 0, filled: 0, backs: [] as number[], builts: [] as number[], lateMoves: [0, 0], lateOwn: [0, 0], unrest: [0, 0], trades: [0, 0], pop: [0, 0] };
for (const seed of seeds) {
  const t0 = Date.now();
  const off = run(seed, false);
  const on = run(seed, true);
  console.log(`\nseed ${seed} — ${days} days, windows of ${WIN}  (houses: ${MERCHANTS.map((f) => FACTION[f].name.en.split(' ')[0]).join('/')})`);
  console.log('  end  |      no fire: up down unrest  pop trades/d merch fleets    great seats            |    with fire: up down fires unrest  pop trades/d merch fleets    great seats');
  for (let i = 0; i < off.rows.length; i++) {
    const a = off.rows[i], b = on.rows[i];
    const cell = (r: Row, fire: boolean) => `${String(r.up).padStart(3)} ${String(r.down).padStart(4)} ${fire ? String(r.fires).padStart(5) + ' ' : ''}${String(r.unrest).padStart(6)} ${r.pop.toFixed(0).padStart(4)} ${r.trades.toFixed(1).padStart(8)} ${String(r.merch).padStart(5)} ${r.fleets.padEnd(9)} ${r.top.padEnd(22)}`;
    console.log(`${String(a.end).padStart(6)} | ${' '.repeat(12)}${cell(a, false)} | ${' '.repeat(12)}${cell(b, true)}`);
    if (a.end > 1500) { sum.lateMoves[0] += a.up + a.down; sum.lateMoves[1] += b.up + b.down; sum.lateOwn[0] += a.own; sum.lateOwn[1] += b.own; }
    sum.unrest[0] += a.unrest; sum.unrest[1] += b.unrest;
  }
  const lastA = off.rows[off.rows.length - 1], lastB = on.rows[on.rows.length - 1];
  sum.trades[0] += lastA.trades; sum.trades[1] += lastB.trades; sum.pop[0] += lastA.pop; sum.pop[1] += lastB.pop;
  console.log(`  days with a rising somewhere: ${off.unrestDays} without, ${on.unrestDays} with.  Below founding rank at the end: ${on.low.join(', ') || 'none'} (without: ${off.low.join(', ') || 'none'})`);
  for (const f of on.fires) {
    sum.fires++;
    if (f.back !== undefined) { sum.back++; sum.backDays += f.back - f.day; sum.backs.push(f.back - f.day); } else sum.open++;
    if (f.built !== undefined) { sum.built++; sum.builtDays += f.built - f.day; sum.builts.push(f.built - f.day); }
    if (f.order) { sum.cried++; if (/filled/.test(f.order)) sum.filled++; }
    const p = on.w.ports[f.port];
    console.log(`  fire day ${String(f.day).padStart(4)}  ${PORT[f.port].name.en.padEnd(16)} rank ${f.was}→${f.now}  ${f.back !== undefined ? `won it back in ${f.back - f.day} days` : `not yet (${days - f.day} days on: rank ${p.rank}, people ${(p.pop * 100).toFixed(0)}, works ${p.works.toFixed(1)}, prosperity ${p.prosperity.toFixed(2)})`}${CALAMITY.wood > 0 ? `;  timber ${f.built !== undefined ? `all ${f.wood} crates in after ${f.built - f.day} days` : 'not all in yet'}, order ${f.order ?? 'none'}` : ''}`);
  }
  console.log(`  (${((Date.now() - t0) / 1000).toFixed(0)}s)`);
}
const n = seeds.length;
console.log(`\nall ${n} seas: ${sum.fires} fires (${(sum.fires / n / days * 1000).toFixed(1)} per 1,000 days); ${sum.back} towns won their rank back (mean ${sum.back ? Math.round(sum.backDays / sum.back) : '–'} days), ${sum.open} have not yet`);
const span = (a: number[]) => (a.length ? `${Math.min(...a)}–${Math.max(...a)}, median ${[...a].sort((x, y) => x - y)[Math.floor(a.length / 2)]}` : '–');
console.log(`  days to win the rank back: ${span(sum.backs)};  timber all in: ${sum.built} towns, days ${span(sum.builts)};  orders for timber: ${sum.cried} cried, ${sum.filled} filled`);
console.log(`  rises + falls after day 1,500: ${sum.lateMoves[0]} without → ${sum.lateMoves[1]} with (of other harbours' own, not a fire's fall or its mending: ${sum.lateOwn[0]} → ${sum.lateOwn[1]});  risings in uproar: ${sum.unrest[0]} → ${sum.unrest[1]};  at the end: trades/day ${(sum.trades[0] / n).toFixed(1)} → ${(sum.trades[1] / n).toFixed(1)}, people ${(sum.pop[0] / n).toFixed(0)} → ${(sum.pop[1] / n).toFixed(0)}`);
