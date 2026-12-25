// The late sea: risings and the houses' quarrels.   npx tsx scripts/latecheck.ts [days] [seed...]
// Runs a world a long while without a screen and tells, window by window of 250 days:
//   - risings: how many began, how many days some harbour was in uproar, where, and what the town was
//     short of when it rose (rank, people, the cover of each staple in days);
//   - the houses: where each pair of merchant houses stands at the window's end, how often they undercut
//     one another and did one another a good turn, and the feuds, peaces and alliances told in the chronicle.
// Run it after touching HUNGER (economy.ts), the unrest rules (incidents.ts) or relations between houses.
// Add `rel` after the seeds for the mean pull of each kind of act on the houses' regard (per 100 days).
import './tune';
import { GOOD, GOOD_IDS, HOUSES, PORT, openPorts } from '../src/sim/data';
import { consRate } from '../src/sim/economy';
import { REGARD } from '../src/sim/relations';
import { advance } from '../src/sim/sim';
import { createWorld } from '../src/sim/world';

const args = process.argv.slice(2).filter((a) => /^\d+$/.test(a)).map(Number);
const flags = new Set(process.argv.slice(2).filter((a) => !/^\d+$/.test(a)));
const days = args[0] ?? 1500;
const seeds = args.length > 1 ? args.slice(1) : [5];
const WIN = 250;
const STAPLES = GOOD_IDS.filter((g) => GOOD[g].cls === 'staple');
const merchants = HOUSES.filter((f) => f.kind === 'merchant').map((f) => f.id);
const pairs: [string, string][] = [];
for (let i = 0; i < merchants.length; i++) for (let j = i + 1; j < merchants.length; j++) pairs.push([merchants[i], merchants[j]]);
const short = (id: string) => id.slice(0, 4);

for (const seed of seeds) {
  const w = createWorld(seed);
  console.log(`\n=== seed ${seed}, ${days} days ===`);
  let lastId = 0;
  const total = { risings: 0, unrestDays: 0, feud: 0, reconcile: 0, alliance: 0, allianceEnd: 0 };
  const everBelow = new Set<string>();
  const everAbove = new Set<string>();
  for (let d0 = 0; d0 < days; d0 += WIN) {
    const risings: string[] = [];
    const daysIn: Record<string, number> = {};
    let anyDays = 0;
    const ev: Record<string, number> = {};
    // what moved each pair, by the reason written in the houses' notes (summed over the window)
    const moved: Record<string, Record<string, number>> = {};
    const seenNotes = new Set<string>();
    const lo: Record<string, number> = {};
    const hi: Record<string, number> = {};
    // the larder: on how many days was a harbour's thinnest staple under one, three, eight days of eating?
    const thin: Record<string, [number, number, number, number]> = {};
    for (let k = 0; k < WIN && d0 + k < days; k++) {
      const before = new Set(w.incidents.filter((i) => i.kind === 'unrest').map((i) => i.portId));
      advance(w, 24);
      const day = d0 + k + 1;
      const now = w.incidents.filter((i) => i.kind === 'unrest');
      if (now.length) anyDays++;
      for (const i of now) {
        daysIn[i.portId!] = (daysIn[i.portId!] ?? 0) + 1;
        if (!before.has(i.portId)) {
          const p = w.ports[i.portId!];
          const cover = STAPLES.map((g) => `${g} ${(p.stock[g] / Math.max(0.01, consRate(w, p, g))).toFixed(1)}d`).join(' ');
          risings.push(`      day ${day}: ${i.portId} (rank ${p.rank}${p.rank > p.rank0 ? '+' : ''}, pop ${p.pop.toFixed(0)} of ${PORT[p.id].pop} at first) — ${cover}, purse ${Math.round(p.treasury)}`);
        }
      }
      for (const e of w.chronicle) {
        if (e.id <= lastId) continue;
        if (e.type === 'ev.feud' || e.type === 'ev.reconcile' || e.type === 'ev.alliance' || e.type === 'ev.allianceEnd') ev[e.type] = (ev[e.type] ?? 0) + 1;
      }
      if (w.chronicle.length) lastId = w.chronicle[w.chronicle.length - 1].id;
      for (const p of openPorts(w)) {
        const st = w.ports[p.id];
        const least = Math.min(...STAPLES.map((g) => st.stock[g] / Math.max(0.01, consRate(w, st, g))));
        const t = (thin[p.id] ||= [0, 0, 0, 0]);
        t[3]++;
        if (least < 1) t[0]++;
        if (least < 3) t[1]++;
        if (least < 8) t[2]++;
      }
      for (const a of merchants) {
        for (const n of w.factions[a].relationNotes) {
          if (n.day !== day - 1 && n.day !== day) continue;
          if (merchants.indexOf(n.other) <= merchants.indexOf(a)) continue;
          const id = `${a}|${n.other}|${n.key}|${n.day}`;
          // a note grows through its day; count it once it can grow no more
          if (n.day === day - 1 && !seenNotes.has(id)) {
            seenNotes.add(id);
            const key = `${a}|${n.other}`;
            (moved[key] ||= {})[n.key] = (moved[key][n.key] ?? 0) + n.delta;
          }
        }
      }
      for (const [a, b] of pairs) {
        const r = w.factions[a].relations[b];
        const key = `${a}|${b}`;
        lo[key] = Math.min(lo[key] ?? r, r);
        hi[key] = Math.max(hi[key] ?? r, r);
        if (r <= REGARD.feudAt) everBelow.add(key);
        if (r >= REGARD.allyAt) everAbove.add(key);
      }
    }
    total.risings += risings.length;
    total.unrestDays += anyDays;
    total.feud += ev['ev.feud'] ?? 0;
    total.reconcile += ev['ev.reconcile'] ?? 0;
    total.alliance += ev['ev.alliance'] ?? 0;
    total.allianceEnd += ev['ev.allianceEnd'] ?? 0;
    const open = openPorts(w);
    console.log(`\n  days ${d0 + 1}–${Math.min(days, d0 + WIN)}: risings ${risings.length}, days with a harbour in uproar ${anyDays}` + (Object.keys(daysIn).length ? ` (${Object.entries(daysIn).sort((a, b) => b[1] - a[1]).map(([p, n]) => `${p} ${n}`).join(', ')})` : '') + ` | people ${Math.round(open.reduce((a, p) => a + w.ports[p.id].pop, 0))}`);
    for (const r of risings) console.log(r);
    {
      const all = Object.values(thin).reduce((a, t) => [a[0] + t[0], a[1] + t[1], a[2] + t[2], a[3] + t[3]], [0, 0, 0, 0]);
      const pct = (n: number, of: number) => `${Math.round((100 * n) / Math.max(1, of))}%`;
      const worst = Object.entries(thin).sort((a, b) => b[1][0] / b[1][3] - a[1][0] / a[1][3]).slice(0, 5).filter(([, t]) => t[0] > 0);
      console.log(`    larders (days the thinnest staple was under 1 / 3 / 8 days of eating): all harbours ${pct(all[0], all[3])} / ${pct(all[1], all[3])} / ${pct(all[2], all[3])}` + (worst.length ? ` | barest: ${worst.map(([id, t]) => `${id} ${pct(t[0], t[3])}/${pct(t[1], t[3])}/${pct(t[2], t[3])} (pop ${w.ports[id].pop.toFixed(0)})`).join(', ')}` : ''));
    }
    console.log(`    houses: ${pairs.map(([a, b]) => `${short(a)}-${short(b)} ${w.factions[a].relations[b].toFixed(0)} [${lo[`${a}|${b}`].toFixed(0)}..${hi[`${a}|${b}`].toFixed(0)}]`).join('  ')}`);
    console.log(`    told: feuds ${ev['ev.feud'] ?? 0}, peaces ${ev['ev.reconcile'] ?? 0}, alliances ${ev['ev.alliance'] ?? 0}, alliances ended ${ev['ev.allianceEnd'] ?? 0} | at feud now: ${w.incidents.filter((i) => i.kind === 'feud').map((i) => `${short(i.factionA!)}-${short(i.factionB!)}`).join(' ') || 'none'}`);
    if (flags.has('rel')) {
      const per100 = 100 / WIN;
      for (const [a, b] of pairs) {
        const m = moved[`${a}|${b}`] ?? {};
        console.log(`      ${short(a)}-${short(b)}: ` + (Object.entries(m).sort((x, y) => x[1] - y[1]).map(([k, v]) => `${k.replace('rel.', '')} ${(v * per100).toFixed(1)}`).join(', ') || 'nothing passed between them') + ' (per 100 days)');
      }
    }
  }
  console.log(`\n  whole run: risings ${total.risings}, days with a harbour in uproar ${total.unrestDays} of ${days} | feuds ${total.feud}, peaces ${total.reconcile}, alliances ${total.alliance}, ended ${total.allianceEnd} | pairs ever at feud ${everBelow.size} of ${pairs.length}, ever allied ${everAbove.size} of ${pairs.length}`);
  console.log(`  merchants at the end: ${w.ships.filter((s) => s.alive && s.kind === 'merchant').length}, pirates ${w.ships.filter((s) => s.alive && s.kind === 'pirate').length} | houses: ${merchants.map((m) => `${short(m)} ${w.ships.filter((s) => s.alive && s.factionId === m).length} ships`).join(', ')}`);
}
