// Every festival is cried ahead, and captains reckon with one that is coming (src/sim/feast.ts: `foretell`,
// `feastDaysBy`, `feastEats`). Until 2026-12-25 two festivals in three — those that are nobody's doing — broke out
// with no warning, and no captain looked ahead to any festival unless an order was cried for its table.
import { readFileSync } from 'node:fs';
import { afterEach, describe, expect, it } from 'vitest';
import { GOOD, GOOD_IDS, openPorts } from '../src/sim/data';
import { CONS_BASE } from '../src/sim/economy';
import { FEAST, feastCried, feastDay, feastDaysBy, feastEats, feastIn, foretell } from '../src/sim/feast';
import { sailByOrder, tradeOutlook } from '../src/sim/merchants';
import { advance } from '../src/sim/sim';
import { createWorld } from '../src/sim/world';
import type { GoodId, Ship, World } from '../src/sim/types';
import { setLang, t } from '../src/ui/i18n';
import { NEWS } from '../src/ui/news';

const KEPT = { ...FEAST };
afterEach(() => { Object.assign(FEAST, KEPT); setLang('ko'); });

const events = (w: World, type: string) => w.chronicle.filter((e) => e.type === type);
const LUX = GOOD_IDS.filter((g) => GOOD[g].cls === 'luxury');

/** a young world with no festival on or cried anywhere */
function young(seed = 5): World {
  const w = createWorld(seed);
  advance(w, 24 * 2);
  for (const p of openPorts(w)) { delete w.ports[p.id].feastAt; w.ports[p.id].festivalUntil = 0; }
  w.incidents = w.incidents.filter((i) => i.kind !== 'festival');
  return w;
}

describe('a festival that is nobody’s doing is cried ahead', () => {
  it('costs the town nothing, asks for nothing, and is told once', () => {
    const w = young();
    const port = w.ports.tidewick;
    const chest = port.treasury;
    const orders = w.orders.length;
    foretell(w, port);
    expect(port.treasury).toBe(chest);
    expect(w.orders.length).toBe(orders);
    expect(feastCried(port)).toBe(true);
    expect(feastIn(w, port)).toBe(FEAST.ahead * 24);
    expect(port.festivalUntil).toBe(0);
    expect(events(w, 'ev.feastSoon').filter((e) => e.portId === port.id).length).toBe(1);
    expect(events(w, 'ev.festival').filter((e) => e.portId === port.id)).toEqual([]);
  });

  it('is held on its day, for as long as any festival', () => {
    const w = young();
    const port = w.ports.tidewick;
    foretell(w, port);
    for (let d = 1; d < FEAST.ahead; d++) { w.t += 24; feastDay(w, port); expect(port.festivalUntil, `day ${d}`).toBe(0); }
    w.t += 24;
    feastDay(w, port);
    expect(feastCried(port)).toBe(false);
    expect(port.festivalUntil).toBe(w.t + FEAST.lasts * 24);
    expect(events(w, 'ev.festival').filter((e) => e.portId === port.id).length).toBe(1);
    expect(w.incidents.filter((i) => i.kind === 'festival' && i.portId === port.id).length).toBe(1);
  });

  it('with `ahead` at 0 it breaks out at once, as it used to', () => {
    FEAST.ahead = 0;
    const w = young();
    const port = w.ports.tidewick;
    foretell(w, port);
    expect(feastCried(port)).toBe(false);
    expect(port.festivalUntil).toBe(w.t + 72);
    expect(events(w, 'ev.feastSoon')).toEqual([]);
    expect(events(w, 'ev.festival').filter((e) => e.portId === port.id).length).toBe(1);
  });

  it('on a sea left to itself no festival begins that was not cried the day before', () => {
    for (const seed of [3, 7]) {
      const w = createWorld(seed);
      let cried = new Set<string>();
      let on = new Set<string>();
      let begun = 0;
      for (let d = 0; d < 160; d++) {
        advance(w, 24);
        const nowOn = new Set(openPorts(w).filter((p) => w.ports[p.id].festivalUntil > w.t).map((p) => p.id));
        for (const id of nowOn) if (!on.has(id)) { begun++; expect(cried.has(id), `seed ${seed}, day ${d}: ${id}`).toBe(true); }
        on = nowOn;
        cried = new Set(openPorts(w).filter((p) => feastCried(w.ports[p.id])).map((p) => p.id));
      }
      expect(begun, `seed ${seed}`).toBeGreaterThan(4);
    }
  });

  it('incidents.ts starts no festival of its own any more', () => {
    const src = readFileSync('src/sim/incidents.ts', 'utf8');
    expect(src).toMatch(/foretell\(w, pick\(w, cands\)\)/);
    expect(src).not.toMatch(/kind: 'festival'/);
  });
});

describe('the days of feasting before a ship is in', () => {
  it('none where no festival is on or cried', () => {
    const w = young();
    expect(feastDaysBy(w, w.ports.tidewick, 240)).toBe(0);
  });
  it('of a festival going on: what is left of it, or the voyage, whichever is shorter', () => {
    const w = young();
    const port = w.ports.tidewick;
    port.festivalUntil = w.t + 48;
    expect(feastDaysBy(w, port, 12)).toBeCloseTo(0.5, 9);
    expect(feastDaysBy(w, port, 48)).toBeCloseTo(2, 9);
    expect(feastDaysBy(w, port, 500)).toBeCloseTo(2, 9);
  });
  it('of a festival cried: nothing until it begins, then day by day, and never more than it lasts', () => {
    const w = young();
    const port = w.ports.tidewick;
    port.feastAt = w.t + 48;
    expect(feastDaysBy(w, port, 24)).toBe(0);
    expect(feastDaysBy(w, port, 48)).toBe(0);
    expect(feastDaysBy(w, port, 72)).toBeCloseTo(1, 9);
    expect(feastDaysBy(w, port, 48 + FEAST.lasts * 24 + 200)).toBeCloseTo(FEAST.lasts, 9);
  });
  it('one going on and one cried are not counted twice over', () => {
    const w = young();
    const port = w.ports.tidewick;
    port.festivalUntil = w.t + 48;
    port.feastAt = w.t + 24;
    // (the town does not hold two at once: the second runs on from the first — to hour 24 + 72)
    expect(feastDaysBy(w, port, 1000)).toBeCloseTo((24 + FEAST.lasts * 24) / 24, 9);
  });
});

describe('what a captain takes the feast to have eaten', () => {
  it('only dear goods, only where a festival falls before he is in, and in step with the days and the town’s usual appetite', () => {
    const w = young();
    const port = w.ports.tidewick;
    const g = LUX.find((x) => CONS_BASE.tidewick[x] > 0)!;
    expect(feastEats(w, port, g, 240)).toBe(0);
    port.feastAt = w.t + 48;
    expect(feastEats(w, port, g, 40)).toBe(0);
    const one = feastEats(w, port, g, 72);
    expect(one).toBeCloseTo(FEAST.heed * 0.9 * CONS_BASE.tidewick[g], 9);
    expect(feastEats(w, port, g, 96)).toBeCloseTo(one * 2, 9);
    for (const x of GOOD_IDS.filter((y) => GOOD[y].cls !== 'luxury')) expect(feastEats(w, port, x, 96), x).toBe(0);
    FEAST.heed = 0;
    expect(feastEats(w, port, g, 96)).toBe(0);
  });
});

describe('a captain reckons with a festival to come', () => {
  /** a ship of the sea's own in harbour, a town it could carry dear goods to, and how long the voyage is */
  function scene(seed: number): { w: World; s: Ship; dest: string; hours: number } | null {
    const w = young(seed);
    for (const s of w.ships) {
      if (!s.alive || s.kind !== 'merchant' || s.own || s.state !== 'docked' || !s.portId) continue;
      for (const o of tradeOutlook(w, s)) {
        if (!o.top || GOOD[o.top].cls !== 'luxury' || !(CONS_BASE[o.port][o.top] > 0)) continue;
        // (…and a voyage long enough, a cargo dear enough, for the feast to be worth a word to him)
        const plain = o.profit!;
        w.ports[o.port].feastAt = w.t;
        const lifted = tradeOutlook(w, s).find((y) => y.port === o.port)!.profit!;
        delete w.ports[o.port].feastAt;
        if (lifted < plain + 30) continue;
        return { w, s, dest: o.port, hours: (o.days + 0.45) * 24 };
      }
    }
    return null;
  }
  const first = () => { for (const seed of [5, 7, 11, 13, 17, 23, 29]) { const x = scene(seed); if (x) return x; } throw new Error('no ship with dear goods to carry'); };
  const profit = (x: { w: World; s: Ship; dest: string }) => tradeOutlook(x.w, x.s).find((o) => o.port === x.dest)!.profit!;

  it('a cargo of dear goods is reckoned to make more where a festival will be on before the ship is in', () => {
    const x = first();
    const plain = profit(x);
    x.w.ports[x.dest].feastAt = x.w.t; // (it begins today: days of feasting before he is in)
    expect(profit(x)).toBeGreaterThan(plain + 20);
  });

  it('not where the festival begins only after he is in — and not at all with `heed` at 0', () => {
    const x = first();
    const plain = profit(x);
    x.w.ports[x.dest].feastAt = x.w.t + x.hours + 24;
    expect(profit(x)).toBe(plain);
    x.w.ports[x.dest].feastAt = x.w.t;
    FEAST.heed = 0;
    expect(profit(x)).toBe(plain);
  });

  it('a festival elsewhere changes nothing for this road', () => {
    const x = first();
    const plain = profit(x);
    const other = openPorts(x.w).find((p) => p.id !== x.dest && p.id !== x.s.portId)!;
    x.w.ports[other.id].feastAt = x.w.t;
    expect(profit(x)).toBe(plain);
  });

  it('he says so when he sails — and does not when there is no festival', () => {
    const a = first();
    sailByOrder(a.w, a.s, a.dest, true);
    expect(a.s.decision!.reasons.some((r) => r.key === 'why.feast')).toBe(false);
    const b = first();
    b.w.ports[b.dest].feastAt = b.w.t;
    sailByOrder(b.w, b.s, b.dest, true);
    expect(LUX.some((g: GoodId) => (b.s.cargo[g] ?? 0) > 0)).toBe(true);
    const said = b.s.decision!.reasons.find((r) => r.key === 'why.feast')!;
    expect(said.params).toMatchObject({ port: b.dest });
    expect(Number(said.params!.gold)).toBeGreaterThanOrEqual(20);
    // …and it is one of the reasons that is never left out when there are too many to tell
    expect(readFileSync('src/sim/merchants.ts', 'utf8')).toMatch(/HOME_SAID = new Set\(\[[^\]]*'why\.feast'/);
  });

  it('on a sea left to itself captains do sail for festivals, and only for harbours where one is on or cried', () => {
    const w = createWorld(7);
    const seen = new Map<string, number>();
    let said = 0;
    for (let h = 0; h < 24 * 150; h += 2) {
      advance(w, 2);
      for (const s of w.ships) {
        if (!s.alive || s.kind !== 'merchant' || !s.decision || seen.get(s.id) === s.decision.t) continue;
        seen.set(s.id, s.decision.t);
        const r = s.decision.reasons.find((x) => x.key === 'why.feast');
        if (!r || w.t - s.decision.t > 2) continue;
        said++;
        const port = w.ports[String(r.params!.port)];
        expect(port.festivalUntil > s.decision.t || feastCried(port), `${String(r.params!.port)} at ${s.decision.t}`).toBe(true);
      }
    }
    expect(said).toBeGreaterThan(5);
  });
});

describe('the same sea twice', () => {
  it('is the same sea: festivals cried ahead and captains who look to them throw no dice of their own', () => {
    const run = () => { const w = createWorld(11); advance(w, 24 * 40); return JSON.stringify(w); };
    expect(run()).toBe(run());
  });
});

describe('the words', () => {
  it('the captain’s reason is written in both tongues, and names the harbour', () => {
    for (const lang of ['ko', 'en'] as const) {
      setLang(lang);
      const said = t('why.feast', { port: 'X', gold: 40 });
      expect(said, lang).not.toMatch(/why\.feast|\{/);
      expect(said, lang).toContain('X');
    }
  });
  it('the game’s own news tells of it: entry 30, in both tongues', () => {
    const item = NEWS.find((x) => x.id === 'foretold')!;
    expect(item.n).toBe(30);
    for (const lang of ['ko', 'en'] as const) {
      setLang(lang);
      for (const k of ['news.foretold', 'news.foretold.how']) expect(t(k), `${lang} ${k}`).not.toMatch(/news\.|\{/);
    }
  });
});
