// New settlements: empty shores that are settled from a crowded harbour nearby.
import { describe, expect, it } from 'vitest';
import { FRONTIER_PORTS, GOOD, GOOD_IDS, MARKET_PORTS, PORT, PORTS, openPorts } from '../src/sim/data';
import { RANK_CAP } from '../src/sim/growth';
import { portPath } from '../src/sim/nav';
import { canDeed } from '../src/sim/player';
import { deserialize, serialize } from '../src/sim/save';
import { FIRST_SETTLING, dailySettling, mothersOf, overflowing, settleDays, settleGap, settleOutlook, settledCount } from '../src/sim/settle';
import { advance } from '../src/sim/sim';
import { createWorld } from '../src/sim/world';

type W = ReturnType<typeof createWorld>;
function crowd(w: W, id: string) {
  const p = w.ports[id];
  p.pop = RANK_CAP[p.rank] * 0.97;
  p.prosperity = 0.9;
  p.unrest = 0;
  return p;
}
/** run only the settling rule for some days, keeping one harbour crowded */
function wait(w: W, days: number, keep: string[]) {
  for (let d = 0; d < days; d++) {
    w.t += 24;
    for (const id of keep) crowd(w, id);
    dailySettling(w);
  }
}

describe('empty shores', () => {
  it('begin with nobody: no people, no stores, no market, no deeds', () => {
    const w = createWorld(7);
    expect(FRONTIER_PORTS.length).toBeGreaterThanOrEqual(3);
    for (const def of FRONTIER_PORTS) {
      const p = w.ports[def.id];
      expect(p.vacant).toBe(true);
      expect(p.pop).toBe(0);
      expect(Object.values(p.stock).every((v) => v === 0)).toBe(true);
      expect(canDeed(w, 'relief', def.id).ok).toBe(false);
    }
    expect(openPorts(w).map((p) => p.id)).toEqual(MARKET_PORTS.map((p) => p.id));
    expect(settledCount(w)).toBe(0);
  });

  it('can be reached by sea from every harbour', () => {
    for (const f of FRONTIER_PORTS) for (const p of PORTS) {
      if (p.id === f.id) continue;
      const path = portPath(p.id, f.id);
      expect(path.pts.length, `${p.id} -> ${f.id}`).toBeGreaterThan(1);
      expect(path.len).toBeGreaterThan(0);
    }
  });

  it('nobody sails to an empty shore, and nothing happens there', () => {
    const w = createWorld(7);
    advance(w, 24 * 30);
    for (const def of FRONTIER_PORTS) {
      const p = w.ports[def.id];
      expect(p.vacant).toBe(true);
      expect(p.pop).toBe(0);
      expect(p.history.trade.length).toBe(0);
    }
    for (const s of w.ships) expect(FRONTIER_PORTS.some((f) => f.id === s.destPortId || f.id === s.portId)).toBe(false);
  });

  it('are settled from a crowded, contented harbour nearby — and not from an empty one', () => {
    const w = createWorld(7);
    const site = FRONTIER_PORTS[0];
    const [m0] = mothersOf(site.id);
    expect(PORT[m0].kind).not.toBe('haven');
    // nobody is crowded: nothing builds
    for (const def of MARKET_PORTS) { w.ports[def.id].pop = RANK_CAP[w.ports[def.id].rank] * 0.5; }
    wait(w, 200, []);
    expect(w.ports[site.id].vacant).toBe(true);
    expect(w.ports[site.id].settle ?? 0).toBeLessThan(0.01);
    // the mother fills up: after the shore's own number of days, families sail
    const need = settleDays(w, site.id);
    const popBefore = RANK_CAP[w.ports[m0].rank] * 0.97;
    wait(w, need - 2, [m0]);
    expect(w.ports[site.id].vacant).toBe(true);
    expect(settleOutlook(w, site.id).progress).toBeGreaterThan(0.8);
    expect(overflowing(w.ports[m0])).toBe(true);
    wait(w, 3, [m0]);
    const p = w.ports[site.id];
    expect(p.vacant).toBe(false);
    expect(p.mother).toBe(m0);
    expect(p.pop).toBeGreaterThan(3);
    expect(p.rank).toBe(0);
    expect(w.ports[m0].pop).toBeLessThan(popBefore); // the mother gave up people
    expect(openPorts(w).some((d) => d.id === site.id)).toBe(true);
    expect(w.chronicle.some((e) => e.type === 'ev.settled' && e.portId === site.id)).toBe(true);
    // every quay has heard of it
    expect(w.ports['auremar'].news.prices[site.id]).toBeTruthy();
    expect(canDeed(w, 'relief', site.id).ok).toBe(true);
    // nothing is priced as if there were a famine on the first morning
    for (const g of GOOD_IDS) expect(p.price[g] / GOOD[g].basePrice, g).toBeLessThan(2.2);
  });

  it('the sea settles one shore at a time, with a longer wait after each', () => {
    const w = createWorld(7);
    const all = MARKET_PORTS.filter((p) => p.kind !== 'haven').map((p) => p.id);
    const foundedOn: number[] = [];
    for (let d = 0; d < 900 && foundedOn.length < FRONTIER_PORTS.length; d++) {
      const before = settledCount(w);
      wait(w, 1, all);
      if (settledCount(w) > before) {
        expect(settledCount(w)).toBe(before + 1);
        foundedOn.push(w.t / 24);
      }
    }
    expect(foundedOn.length).toBe(FRONTIER_PORTS.length);
    expect(foundedOn[0]).toBeGreaterThanOrEqual(FIRST_SETTLING);
    for (let i = 1; i < foundedOn.length; i++) expect(foundedOn[i] - foundedOn[i - 1]).toBeGreaterThanOrEqual(settleGap(i) - 1);
  });

  it('different worlds favour different shores', () => {
    const order = (seed: number) => FRONTIER_PORTS.map((f) => f.id).sort((a, b) => settleDays(createWorld(seed), a) - settleDays(createWorld(seed), b)).join('>');
    const seen = new Set([1, 2, 3, 4, 5, 6, 7, 8].map(order));
    expect(seen.size).toBeGreaterThan(2);
  });

  it('a settled shore lives: it trades, grows and survives a save', { timeout: 120000 }, () => {
    const w = createWorld(5);
    advance(w, 24 * 420);
    const settled = FRONTIER_PORTS.filter((f) => !w.ports[f.id].vacant);
    expect(settled.length).toBeGreaterThanOrEqual(1);
    const first = settled.sort((a, b) => w.ports[a.id].foundedT! - w.ports[b.id].foundedT!)[0];
    const p = w.ports[first.id];
    expect(p.pop).toBeGreaterThan(5);
    expect(p.history.trade.reduce((a, v) => a + v, 0)).toBeGreaterThan(0);
    expect(p.unrest).toBeLessThan(0.6);
    expect(w.stats.days.every((d) => Number.isFinite(d.pop))).toBe(true);
    const back = deserialize(serialize(w))!;
    expect(back.ports[first.id].vacant).toBe(false);
    expect(openPorts(back).length).toBe(openPorts(w).length);
    advance(w, 24);
    advance(back, 24);
    expect(serialize(back)).toBe(serialize(w));
  });

  it('a world saved before the shores existed gains them, empty, without disturbing its dice', () => {
    const w = createWorld(9);
    advance(w, 24 * 3);
    const old = JSON.parse(serialize(w));
    old.version = 4;
    for (const f of FRONTIER_PORTS) delete old.ports[f.id];
    const back = deserialize(JSON.stringify(old))!;
    expect(back).not.toBeNull();
    expect(back.rng).toBe(w.rng);
    for (const f of FRONTIER_PORTS) expect(back.ports[f.id].vacant).toBe(true);
    advance(back, 24 * 2);
    expect(back.ships.filter((s) => s.alive).length).toBeGreaterThan(10);
  });
});
