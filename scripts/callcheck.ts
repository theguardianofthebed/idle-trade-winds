// How often does a ship of the player's come back to the same harbours? By the 'greed' dial (near and often ↔ far and fat).
//   npx tsx scripts/callcheck.ts [seed...]
// Three ships on each sea (every dial at 50 but greed; 'steady's switches), launched on day 5 and watched for 245 days
// from day 65. For each setting: the calls a ship makes, how many harbours it calls at, the share of its calls made
// at its favourite harbour and at its three favourites, the share of calls at a harbour it had come into no more than
// three (six) days before, and the share at a harbour it had already called at three times or more in the twelve days
// before. (A call is any coming into harbour: a quarter or so are made in ballast, and one in a hundred for shelter.)
// Why it is here (2026-12-18): a captain set to 'near and often' makes a tenth less in a day than one set to 'far and
// fat' and is spared next to nothing for it (scripts/charcheck.ts, SETS=greed). What the near captain does have is
// harbours he keeps coming back to — a rule that paid a regular caller would pay him and hardly the far one. This
// script tells how far apart the two lie in that (docs/ideas.md, "단골"). Some two minutes for six seas.
import './tune';
import { DIALS, setDial, setStrategy } from '../src/sim/fleet';
import { advance } from '../src/sim/sim';
import { createWorld } from '../src/sim/world';
import { grantShip } from './grant';
const HOMES = ['auremar', 'tidewick', 'corran'];
const seeds = process.argv.slice(2).map(Number).filter((n) => Number.isFinite(n));
if (!seeds.length) seeds.push(5, 7, 11, 13, 17, 23);
for (const g of [0, 0.5, 1]) {
  let calls = 0, top1 = 0, top3 = 0, distinct = 0, ships = 0, back6 = 0, back3 = 0, reg = 0;
  for (const seed of seeds) {
    const w = createWorld(seed);
    advance(w, 24 * 5);
    const mine = HOMES.map((h) => { const s = grantShip(w, h, 'steady')!; setStrategy(w, s.id, 'steady'); for (const d of DIALS) setDial(w, s.id, d, 0.5); setDial(w, s.id, 'greed', g); return s; });
    advance(w, 24 * 60);
    const log: { t: number; p: string }[][] = mine.map(() => []);
    const was = mine.map((s) => s.state === 'docked');
    for (let h = 0; h < 245 * 24; h += 1) {
      advance(w, 1);
      mine.forEach((s, i) => {
        const d = s.alive && s.state === 'docked';
        if (d && !was[i]) log[i].push({ t: w.t, p: s.portId! });
        was[i] = d;
      });
    }
    for (const l of log) {
      if (l.length < 20) continue;
      ships++;
      const by: Record<string, number> = {};
      l.forEach((c, k) => {
        by[c.p] = (by[c.p] ?? 0) + 1;
        const prev = l.slice(0, k).filter((x) => x.p === c.p);
        if (prev.some((x) => c.t - x.t <= 6 * 24)) back6++;
        if (prev.some((x) => c.t - x.t <= 3 * 24)) back3++;
        if (prev.filter((x) => c.t - x.t <= 12 * 24).length >= 3) reg++;
      });
      const sorted = Object.values(by).sort((a, b) => b - a);
      calls += l.length; top1 += sorted[0]; top3 += sorted.slice(0, 3).reduce((a, b) => a + b, 0); distinct += sorted.length;
    }
  }
  console.log(`greed ${g * 100}: ships ${ships} calls/ship ${(calls / ships).toFixed(0)} distinct ${(distinct / ships).toFixed(1)} top1 ${(100 * top1 / calls).toFixed(0)}% top3 ${(100 * top3 / calls).toFixed(0)}% back within 3d ${(100 * back3 / calls).toFixed(0)}% 6d ${(100 * back6 / calls).toFixed(0)}% 3+ calls in 12d ${(100 * reg / calls).toFixed(0)}%`);
}
