// Slow change: harbours rise and sink through the ranks, towns open workshops,
// houses earn charters for more ships. These tests pin the rules down and make
// sure a long-lived world neither dies nor freezes on its first day's shape.
import { describe, expect, it } from 'vitest';
import { MARKET_PORTS } from '../src/sim/data';
import { RANK_CAP, RANK_MAX, RANK_OF_KIND, SEATS, dailyGrowth, rankOutlook, riseDays, tradeOf, worksNeeded } from '../src/sim/growth';
import { deserialize, serialize } from '../src/sim/save';
import { advance } from '../src/sim/sim';
import { createWorld } from '../src/sim/world';

/** put a harbour in the state where every condition for rising holds */
function ripen(w: ReturnType<typeof createWorld>, id: string) {
  const p = w.ports[id];
  p.pop = RANK_CAP[p.rank] * 0.97;
  p.prosperity = 0.9;
  p.unrest = 0;
  p.works = worksNeeded(p.rank) + 0.3;
  p.treasury = 1e6; // can pay its upkeep
  p.history.trade = new Array(60).fill(20000);
  return p;
}

describe('harbour ranks', () => {
  it('every harbour starts at the rank of its kind and fits inside it', () => {
    const w = createWorld(11);
    for (const def of MARKET_PORTS) {
      const p = w.ports[def.id];
      expect(p.rank).toBe(RANK_OF_KIND[def.kind]);
      expect(p.rank0).toBe(p.rank);
      expect(p.pop).toBeLessThanOrEqual(RANK_CAP[p.rank]);
      expect(p.land).toBeGreaterThanOrEqual(0.7);
      expect(p.land).toBeLessThanOrEqual(1.35);
    }
  });

  it('rises only after every condition has held for the whole spell', () => {
    const w = createWorld(11);
    const p = ripen(w, 'wren');
    const start = p.rank;
    const days = riseDays(start);
    for (let d = 0; d < days - 2; d++) dailyGrowth(w, p);
    expect(p.rank).toBe(start);
    expect(p.rise).toBeGreaterThan(0.9);
    for (let d = 0; d < 3; d++) dailyGrowth(w, p);
    expect(p.rank).toBe(start + 1);
    expect(w.chronicle.some((e) => e.type === 'ev.rankUp' && e.portId === 'wren')).toBe(true);
  });

  it('does not rise while any one condition is missing', () => {
    for (const spoil of ['pop', 'works', 'trade', 'unrest'] as const) {
      const w = createWorld(11);
      const p = ripen(w, 'wren');
      if (spoil === 'pop') p.pop = RANK_CAP[p.rank] * 0.7;
      if (spoil === 'works') p.works = 0;
      if (spoil === 'trade') p.history.trade = new Array(60).fill(600); // some trade, but not a crossroads
      if (spoil === 'unrest') p.unrest = 0.6;
      const start = p.rank;
      for (let d = 0; d < 200; d++) {
        if (spoil === 'works') p.works = 0;
        dailyGrowth(w, p);
      }
      expect(p.rank, spoil).toBe(start);
      const o = rankOutlook(p);
      expect(o.full && o.well && o.built && o.busy, spoil).toBe(false);
    }
  });

  it('a town that rises opens a workshop and earns its house a ship', () => {
    const w = createWorld(11);
    const p = ripen(w, 'lanthe'); // home of the Lowwater Kin
    // make one imported good clearly dear there for a long time
    p.history.price.cloth = new Array(60).fill(p.price.cloth * 3);
    const before = w.factions['lowwater'].charter;
    for (let d = 0; d < riseDays(p.rank) + 2; d++) dailyGrowth(w, p);
    expect(p.rank).toBe(p.rank0 + 1);
    expect(Object.keys(p.crafts).length).toBe(1);
    expect(w.factions['lowwater'].charter).toBe(before + 1);
  });

  it('sinks when it has long been nearly empty, and can rise again', () => {
    const w = createWorld(11);
    const p = w.ports['greywater'];
    const start = p.rank;
    p.pop = RANK_CAP[start - 1] * 0.6;
    for (let d = 0; d < 70; d++) { p.pop = RANK_CAP[start - 1] * 0.6; dailyGrowth(w, p); }
    expect(p.rank).toBe(start - 1);
    expect(w.chronicle.some((e) => e.type === 'ev.rankDown' && e.portId === 'greywater')).toBe(true);
    ripen(w, 'greywater');
    for (let d = 0; d < riseDays(p.rank) + 2; d++) dailyGrowth(w, p);
    expect(p.rank).toBe(start);
  });

  it('there is only one jewel: a rival must out-trade it to take the seat', () => {
    const w = createWorld(11);
    const a = ripen(w, 'auremar');
    for (let d = 0; d < riseDays(a.rank) + 2; d++) dailyGrowth(w, a);
    expect(a.rank).toBe(RANK_MAX);
    const b = w.ports['tidewick'];
    b.rank = RANK_MAX - 1;
    ripen(w, 'tidewick');
    b.history.trade = new Array(60).fill(tradeOf(a) * 0.9); // busy, but not busier than the jewel
    for (let d = 0; d < riseDays(b.rank) + 30; d++) dailyGrowth(w, b);
    expect(b.rank).toBe(RANK_MAX - 1);
    b.history.trade = new Array(60).fill(tradeOf(a) * 1.5);
    for (let d = 0; d < 3; d++) dailyGrowth(w, b);
    expect(b.rank).toBe(RANK_MAX);
    expect(a.rank).toBe(RANK_MAX - 1);
    expect(w.chronicle.some((e) => e.type === 'ev.eclipsed' && e.portId === 'auremar')).toBe(true);
    const jewels = MARKET_PORTS.filter((d) => w.ports[d.id].rank >= RANK_MAX).length;
    expect(jewels).toBeLessThanOrEqual(SEATS[RANK_MAX]);
  });
});

describe('a long-lived world', () => {
  it('keeps trading and keeps changing over three years, without breaking its own limits', () => {
    const w = createWorld(5);
    const ships0 = w.ships.filter((s) => s.alive && s.kind === 'merchant').length;
    let lastId = 0;
    const kinds = new Set<string>();
    const late = new Set<string>();
    for (let d = 0; d < 288; d++) {
      advance(w, 24);
      for (const e of w.chronicle) {
        if (e.id <= lastId) continue;
        kinds.add(e.type);
        if (d >= 192) late.add(e.type);
      }
      if (w.chronicle.length) lastId = w.chronicle[w.chronicle.length - 1].id;
    }
    // alive: trade goes on, and the last year still tells many kinds of stories
    const last = w.stats.days.slice(-30);
    expect(last.reduce((a, x) => a + x.trades, 0) / last.length).toBeGreaterThan(5);
    expect(late.size).toBeGreaterThan(25);
    // changing: someone rose, some house grew, the fleet is larger than on day one
    expect(kinds.has('ev.rankUp')).toBe(true);
    expect(kinds.has('ev.charter')).toBe(true);
    expect(w.ships.filter((s) => s.alive && s.kind === 'merchant').length).toBeGreaterThan(ships0);
    // within limits
    for (const def of MARKET_PORTS) {
      const p = w.ports[def.id];
      expect(p.rank).toBeGreaterThanOrEqual(0);
      expect(p.rank).toBeLessThanOrEqual(RANK_MAX);
      expect(p.pop).toBeLessThanOrEqual(RANK_CAP[Math.min(RANK_MAX, p.rank + 1)]);
      expect(p.works).toBeLessThanOrEqual(5.01);
      expect(Number.isFinite(p.treasury)).toBe(true);
    }
    for (let r = 3; r <= RANK_MAX; r++) expect(MARKET_PORTS.filter((d) => w.ports[d.id].rank >= r).length).toBeLessThanOrEqual(SEATS[r]);
  }, 60000);

  it('two worlds do not grow up alike', () => {
    const story = (seed: number) => {
      const w = createWorld(seed);
      advance(w, 24 * 200);
      return MARKET_PORTS.map((d) => `${w.ports[d.id].rank}:${Object.keys(w.ports[d.id].crafts).join('')}:${w.ports[d.id].land.toFixed(2)}`).join('|');
    };
    expect(story(5)).not.toBe(story(9));
  }, 60000);

  it('an older save (before ranks existed) is upgraded instead of thrown away', () => {
    const w = createWorld(3);
    advance(w, 24 * 3);
    const old = JSON.parse(serialize(w));
    old.version = 3;
    for (const p of Object.values(old.ports) as Record<string, unknown>[]) { delete p.rank; delete p.rank0; delete p.rise; delete p.crafts; delete p.land; }
    for (const f of Object.values(old.factions) as Record<string, unknown>[]) delete f.charter;
    const back = deserialize(JSON.stringify(old));
    expect(back).not.toBeNull();
    for (const def of MARKET_PORTS) {
      const p = back!.ports[def.id];
      expect(p.rank).toBeGreaterThanOrEqual(RANK_OF_KIND[def.kind]);
      expect(p.land).toBe(1);
      expect(p.crafts).toEqual({});
    }
    expect(back!.factions['compact'].charter).toBe(0);
    advance(back!, 24 * 5); // and it runs
  });
});
