// Captains who grow old and hand their ships on (src/sim/succession.ts).   npx tsx scripts/heircheck.ts [days] [seed …]
// Runs each seed twice — nobody ages or retires (SUCCESSION.year = 0: the sea of the morning of 2026-12-26) and with —
// and prints, for windows of 500 days: retirements (merchantmen / wardens, and how many mates were kin), mutinies
// aboard the houses' merchantmen (pirates' are not counted: there are a hundred of those),
// the merchants' captains (mean age, the oldest, how many have had their ship since the window began), merchants
// afloat, bankruptcies, trades a day, risings in uproar and people; then how long captains waited between being due
// and coming ashore, and the merchants' mean temper at the end beside the same sea without.
// What to look for: retirements come at a steady, rare pace and not in clumps; no captain sails on into his eighties
// (a long wait = ships that are never in harbour at the day's end with their accounts square); trade, merchants and
// unrest are what they are without; the houses' tempers do not drift.
//   SUCCESSION='{"from":58}' npx tsx scripts/heircheck.ts 3000 71 72      other numbers
//   WIN=250                                                               narrower windows
import './tune';
import { openPorts } from '../src/sim/data';
import { advance } from '../src/sim/sim';
import { SUCCESSION, due, today } from '../src/sim/succession';
import { createWorld } from '../src/sim/world';
import type { Traits, World } from '../src/sim/types';

const WIN = Number(process.env.WIN ?? 500);
const days = Math.ceil(Number(process.argv[2] ?? 3000) / WIN) * WIN;
const seeds = process.argv.slice(3).map(Number).filter((n) => Number.isFinite(n));
if (!seeds.length) seeds.push(71);
const tuned = { ...SUCCESSION };

interface Row { end: number; retM: number; retW: number; kin: number; mutiny: number; age: number; oldest: number; same: number; merch: number; broke: number; trades: number; unrest: number; pop: number }

function run(seed: number, on: boolean) {
  Object.assign(SUCCESSION, tuned, on ? {} : { year: 0 });
  const w: World = createWorld(seed);
  const rows: Row[] = [];
  const waits: number[] = [];
  const dueSince = new Map<string, number>();
  const gaps: number[] = [];
  let lastRet = 0;
  let lastId = 0;
  for (let d = 0; d < days; d += WIN) {
    const n = { retM: 0, retW: 0, kin: 0, mutiny: 0, broke: 0, unrest: 0 };
    let trades = 0;
    const helm = new Map(w.ships.filter((s) => s.alive && s.kind === 'merchant' && !s.own).map((s) => [s.id, s.captain.name.en]));
    for (let k = 0; k < WIN; k++) {
      advance(w, 24);
      for (const e of w.chronicle) {
        if (e.id <= lastId) continue;
        if (e.type === 'ev.retire') {
          const s = w.ships.find((x) => x.id === e.ships![0]);
          if (s?.kind === 'warden') n.retW++; else n.retM++;
          if (e.data.kin) n.kin++;
          const day = Math.round(e.t / 24);
          // (how long he had been due: a captain whose time came with his ship in harbour went that same day)
          const id = e.ships![0];
          waits.push(dueSince.has(id) ? today(w) - dueSince.get(id)! : 0);
          dueSince.delete(id);
          if (lastRet) gaps.push(day - lastRet);
          lastRet = day;
        } else if (e.type === 'ev.mutiny') { const s = w.ships.find((x) => x.id === e.ships![0]); if (s?.kind === 'merchant' && !s.own) n.mutiny++; }
        else if (e.type === 'ev.bankrupt' || e.type === 'ev.turnPirate') n.broke++;
        else if (e.type === 'ev.unrest') n.unrest++;
      }
      // (after the day's retirements have been read: a captain due and still aboard is waiting for harbour)
      for (const s of w.ships) if (due(w, s) && !dueSince.has(s.id)) dueSince.set(s.id, today(w));
      // (a ship that is gone takes her captain's wait with her)
      for (const id of [...dueSince.keys()]) {
        const s = w.ships.find((x) => x.id === id);
        if (!s || !s.alive) dueSince.delete(id);
        else if (!due(w, s)) dueSince.delete(id);
      }
      if (w.chronicle.length) lastId = w.chronicle[w.chronicle.length - 1].id;
      trades += w.stats.days[w.stats.days.length - 1]?.trades ?? 0;
    }
    const alive = w.ships.filter((s) => s.alive && s.kind === 'merchant' && !s.own);
    rows.push({
      end: d + WIN, ...n,
      age: alive.reduce((a, s) => a + s.captain.age, 0) / Math.max(1, alive.length),
      oldest: Math.max(0, ...w.ships.filter((s) => s.alive && !s.own && s.kind !== 'pirate').map((s) => s.captain.age)),
      same: alive.filter((s) => helm.get(s.id) === s.captain.name.en).length,
      merch: alive.length,
      trades: trades / WIN,
      pop: openPorts(w).reduce((a, p) => a + w.ports[p.id].pop, 0),
    });
  }
  const alive = w.ships.filter((s) => s.alive && s.kind === 'merchant' && !s.own);
  const temper = {} as Record<keyof Traits, number>;
  for (const k of ['bold', 'greed', 'cunning', 'honor', 'wander'] as (keyof Traits)[]) temper[k] = alive.reduce((a, s) => a + s.captain.traits[k], 0) / Math.max(1, alive.length);
  return { w, rows, waits, gaps, temper, stillDue: [...dueSince.values()].map((d0) => today(w) - d0) };
}

const sum = { ret: 0, kin: 0, waits: [] as number[], gaps: [] as number[], trades: [0, 0], unrest: [0, 0], merch: [0, 0], broke: [0, 0], mutiny: [0, 0], pop: [0, 0], oldest: 0 };
for (const seed of seeds) {
  const t0 = Date.now();
  const off = run(seed, false);
  const on = run(seed, true);
  console.log(`\nseed ${seed} — ${days} days, windows of ${WIN}`);
  console.log('   end |  as before: mutiny age oldest same merch broke trades/d unrest  pop |  captains age: retired(m/w) kin mutiny  age oldest same merch broke trades/d unrest  pop');
  for (let i = 0; i < off.rows.length; i++) {
    const a = off.rows[i], b = on.rows[i];
    const tail = (r: Row) => `${String(r.mutiny).padStart(6)} ${r.age.toFixed(0).padStart(4)} ${String(r.oldest).padStart(6)} ${String(r.same).padStart(4)} ${String(r.merch).padStart(5)} ${String(r.broke).padStart(5)} ${r.trades.toFixed(1).padStart(8)} ${String(r.unrest).padStart(6)} ${r.pop.toFixed(0).padStart(4)}`;
    console.log(`${String(a.end).padStart(6)} | ${' '.repeat(11)}${tail(a)} | ${' '.repeat(14)}${`${b.retM}/${b.retW}`.padStart(12)} ${String(b.kin).padStart(3)} ${tail(b)}`);
    sum.ret += b.retM + b.retW; sum.kin += b.kin;
    sum.trades[0] += a.trades / off.rows.length; sum.trades[1] += b.trades / on.rows.length;
    sum.unrest[0] += a.unrest; sum.unrest[1] += b.unrest; sum.broke[0] += a.broke; sum.broke[1] += b.broke; sum.mutiny[0] += a.mutiny; sum.mutiny[1] += b.mutiny;
    sum.oldest = Math.max(sum.oldest, b.oldest);
  }
  const la = off.rows[off.rows.length - 1], lb = on.rows[on.rows.length - 1];
  sum.merch[0] += la.merch; sum.merch[1] += lb.merch; sum.pop[0] += la.pop; sum.pop[1] += lb.pop;
  sum.waits.push(...on.waits); sum.gaps.push(...on.gaps);
  const tp = (t: Record<string, number>) => Object.entries(t).map(([k, v]) => `${k} ${v.toFixed(2)}`).join('  ');
  console.log(`  merchants' mean temper at the end —  as before: ${tp(off.temper)}   |   with: ${tp(on.temper)}`);
  console.log(`  waits between due and ashore (days): ${on.waits.join(' ') || '—'}${on.stillDue.length ? `   still due at the end: ${on.stillDue.join(' ')}` : ''}`);
  console.log(`  (${((Date.now() - t0) / 1000).toFixed(0)}s)`);
}
const med = (a: number[]) => (a.length ? [...a].sort((x, y) => x - y)[Math.floor(a.length / 2)] : 0);
const n = seeds.length;
console.log(`\nAll ${n} seas of ${days} days:`);
console.log(`  retirements ${sum.ret} (${(sum.ret / n / days * 1000).toFixed(1)} in 1,000 days; kin ${sum.kin}); days between one and the next: median ${med(sum.gaps)}, shortest ${Math.min(...sum.gaps, 9999)}, same day or the next ${sum.gaps.filter((g) => g <= 1).length}`);
console.log(`  wait from due to ashore: median ${med(sum.waits)} days, longest ${Math.max(0, ...sum.waits)};  the oldest captain seen at a window's end: ${sum.oldest}`);
console.log(`  as before → with:  trades/day ${(sum.trades[0] / n).toFixed(1)} → ${(sum.trades[1] / n).toFixed(1)},  unrest ${sum.unrest[0]} → ${sum.unrest[1]},  bankruptcies ${sum.broke[0]} → ${sum.broke[1]},  mutinies ${sum.mutiny[0]} → ${sum.mutiny[1]},  merchants at the end ${(sum.merch[0] / n).toFixed(1)} → ${(sum.merch[1] / n).toFixed(1)},  people ${(sum.pop[0] / n).toFixed(0)} → ${(sum.pop[1] / n).toFixed(0)}`);
