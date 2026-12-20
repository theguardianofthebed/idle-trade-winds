// How captains reckon a cargo (2026-12-07): what they expect is about what they get, whatever the size of
// the cargo; empty ships do not flock after a promise that is not there; the far harbours are served.
// (The figures behind the limits: `npx tsx scripts/cargocheck.ts 250 5 7 11`.)
import { beforeAll, describe, expect, it } from 'vitest';
import { GOOD, GOOD_IDS, MARKET_PORTS } from '../src/sim/data';
import { advance } from '../src/sim/sim';
import { cargoUnits, createWorld } from '../src/sim/world';

function sea(seed: number, days: number) {
  const w = createWorld(seed);
  let lastId = 0, sailing = 0, laden = 0, pinned = 0, samples = 0;
  const big = { expected: 0, got: 0, n: 0 };
  const mid = { expected: 0, got: 0, n: 0 };
  for (let d = 0; d < days; d++) {
    for (let h = 0; h < 4; h++) {
      advance(w, 6);
      for (const s of w.ships) if (s.alive && s.kind === 'merchant' && s.state !== 'docked') { sailing++; if (cargoUnits(s) > 0) laden++; }
    }
    for (const e of w.chronicle) {
      if (e.id <= lastId || !e.type.startsWith('ev.trade')) continue;
      const qty = Number(e.data?.load ?? 0), expected = Number(e.data?.expected ?? 0); // (what was loaded: a robbed cargo counts at its full size)
      if (expected <= 0 || qty < 25) continue;
      const b = qty > 84 ? big : mid;
      b.expected += expected; b.got += Number(e.data?.profit ?? 0); b.n++;
    }
    if (w.chronicle.length) lastId = w.chronicle[w.chronicle.length - 1].id;
    if (d < 30) continue;
    samples++;
    for (const p of MARKET_PORTS) for (const g of GOOD_IDS) if (w.ports[p.id].price[g] / GOOD[g].basePrice > 2.7) pinned++;
  }
  return { w, laden: laden / sailing, pinned: pinned / samples, big, mid };
}

describe('how captains reckon a cargo', () => {
  let run: ReturnType<typeof sea>;
  let runs: ReturnType<typeof sea>[];
  // (three seas for the figure that one sea's luck moves most — the cells at the ceiling: on 2026-12-21 a new rule
  //  that left the average of sixteen seas where it was, 8.2 against 8.1, moved this one sea from 9.2 to 12.7)
  beforeAll(() => { runs = [7, 5, 11].map((seed) => sea(seed, 150)); run = runs[0]; }, 180000);

  it('a cargo earns about what its captain expected, a big one as well as a middling one', () => {
    // (before: middling cargoes 70-77%, cargoes over 84 units 55-70%, over 120 units half)
    expect(run.mid.n).toBeGreaterThan(300);
    expect(run.big.n).toBeGreaterThan(80);
    const mid = run.mid.got / run.mid.expected;
    const big = run.big.got / run.big.expected;
    expect(mid).toBeGreaterThan(0.85);
    expect(mid).toBeLessThan(1.25);
    expect(big).toBeGreaterThan(0.85);
    expect(big).toBeLessThan(1.25);
  });

  it('ships at sea are mostly laden: no flocks of empty hulls after a promise that is not there', () => {
    // (before: 72-76% of the time at sea was spent laden; now 85-90%)
    expect(run.laden).toBeGreaterThan(0.84);
  });

  it('the far harbours are served: few prices sit at the ceiling', () => {
    // (before: 13-15 of the 120 port × good cells on an average day of the first 150; now 8-11 — one sea in a
    //  dozen stands at 12 or 13 by its own luck, so three are taken together)
    expect(runs.reduce((a, r) => a + r.pinned, 0) / runs.length).toBeLessThan(12.5);
    // …and the sea as a whole trades as busily as before
    const last = run.w.stats.days.slice(-60);
    expect(last.reduce((a, x) => a + x.trades, 0) / last.length).toBeGreaterThan(7);
  });
});
