// A festival to come (src/sim/feast.ts): a town that throws a festival of its own cries it some days ahead, pays
// for it at once, and puts up part of that gold as an order for its table — a dear good, paid by the crate to
// whoever brings it before the festival begins.
import { readFileSync, readdirSync } from 'node:fs';
import { join } from 'node:path';
import { afterEach, describe, expect, it } from 'vitest';
import { GOOD, GOOD_IDS, openPorts } from '../src/sim/data';
import { consRate, prodRate } from '../src/sim/economy';
import { FEAST, feastCost, feastCried, feastDay, feastIn, herald, tableOf, tableOrder } from '../src/sim/feast';
import { dailyGrowth } from '../src/sim/growth';
import { dailyIncidents } from '../src/sim/incidents';
import { merchantArrive } from '../src/sim/merchants';
import { ORDER, bountyOn, claim, cry, dailyOrders, leftOf, orderAt, perCrate, tooLate } from '../src/sim/orders';
import { doDeed } from '../src/sim/player';
import { deserialize, serialize } from '../src/sim/save';
import { advance } from '../src/sim/sim';
import { SAVE_VERSION, createWorld } from '../src/sim/world';
import type { GoodId, PortOrder, PortState, World } from '../src/sim/types';
import { almanacHtml } from '../src/ui/almanac';
import { newFleetUi } from '../src/ui/fleet';
import { bindWorld, eventHtml, setLang } from '../src/ui/i18n';
import { feastWhen, inspectorHtml } from '../src/ui/inspector';
import { NEWS, NEWS_LATEST } from '../src/ui/news';

const KEPT = { ...FEAST };
const ORDER_KEPT = { ...ORDER };
afterEach(() => { Object.assign(FEAST, KEPT); Object.assign(ORDER, ORDER_KEPT); setLang('ko'); });

const read = (html: string) => html.replace(/<[^>]*>/g, ' ').replace(/\s+/g, ' ');
const raw = /\{\w+\}|\[[가-힣]+\/[가-힣]+\]|(?:lb|why|own|ui|news|port|alm|ev|brief)\.[a-z]+[.\w]*/i;
const events = (w: World, type: string) => w.chronicle.filter((e) => e.type === type);
const festivals = (w: World, portId: string) => w.incidents.filter((i) => i.kind === 'festival' && i.portId === portId);

/** a young world with no order standing, no harbour resting, and no festival on or cried anywhere */
function young(seed = 5): World {
  const w = createWorld(seed);
  advance(w, 24 * 2);
  for (const o of w.orders) w.ports[o.portId].treasury += o.purse;
  w.orders = [];
  for (const p of openPorts(w)) {
    const port = w.ports[p.id];
    delete port.orderRestUntil;
    delete port.feastAt;
    port.festivalUntil = 0;
  }
  w.incidents = w.incidents.filter((i) => i.kind !== 'festival');
  return w;
}
/** Tidewick: a town that eats all four dear goods and makes none of them, with a chest that can pay for a festival */
function town(w: World, id = 'tidewick'): PortState {
  const port = w.ports[id];
  port.treasury = 20000;
  return port;
}
/** the whole sea's dawn, as far as festivals and orders go, for one harbour: the day's growth, then the day's orders */
function days(w: World, port: PortState, n: number) {
  for (let i = 0; i < n; i++) {
    w.t += 24;
    feastDay(w, port);
    dailyOrders(w);
  }
}
const stand = (w: World, portId: string, good: GoodId, qty = 40, bounty = 800, hours = 6 * 24): PortOrder => {
  const o: PortOrder = { id: w.nextId++, portId, good, qty, filled: 0, bounty, purse: bounty, startT: w.t, endT: w.t + hours };
  w.orders.push(o);
  return o;
};

describe('a festival to come: cried ahead, paid for at once', () => {
  it('when a festival is to begin is said in feast.ts alone: no other rule of the sea reads the hour', () => {
    const dir = join(__dirname, '..', 'src', 'sim');
    const readers = readdirSync(dir).filter((f) => f.endsWith('.ts') && /feastAt/.test(readFileSync(join(dir, f), 'utf8')));
    expect(readers.sort()).toEqual(['feast.ts', 'types.ts']);
    // (and the town's own festival is decided in one place: growth.ts rolls the dice and hands it over)
    expect(readFileSync(join(dir, 'growth.ts'), 'utf8')).toMatch(/!feastCried\(port\)[^\n]*chance\(w, 0\.04\)\) herald\(w, port\)/);
    expect(readFileSync(join(dir, 'incidents.ts'), 'utf8')).toMatch(/festivalUntil < w\.t && !feastCried\(p\)/);
  });

  it('the town pays what a festival always cost, the festival begins `ahead` days later and lasts three', () => {
    const w = young();
    const port = town(w);
    const cost = feastCost(port);
    expect(cost).toBe(600 + port.pop * 30);
    const t0 = w.t;
    herald(w, port);
    // paid for now, in full: the order's bounty is part of the cost and not on top of it
    const o = tableOrder(w, port)!;
    expect(o).toBeTruthy();
    expect(port.treasury + o.purse).toBeCloseTo(20000 - cost + o.bounty, 6);
    expect(port.treasury).toBeCloseTo(20000 - cost, 6);
    // cried, not begun
    expect(feastCried(port)).toBe(true);
    expect(feastIn(w, port)).toBe(FEAST.ahead * 24);
    expect(port.festivalUntil).toBeLessThanOrEqual(w.t);
    expect(festivals(w, port.id)).toEqual([]);
    expect(events(w, 'ev.festival')).toEqual([]);
    days(w, port, FEAST.ahead - 1);
    expect(feastCried(port)).toBe(true);
    expect(events(w, 'ev.festival')).toEqual([]);
    days(w, port, 1);
    // the day has come
    expect(feastCried(port)).toBe(false);
    expect(feastIn(w, port)).toBeNull();
    expect(w.t).toBe(t0 + FEAST.ahead * 24);
    expect(port.festivalUntil).toBe(w.t + FEAST.lasts * 24);
    expect(festivals(w, port.id).length).toBe(1);
    expect(festivals(w, port.id)[0]).toMatchObject({ startT: w.t, endT: w.t + 72 });
    expect(events(w, 'ev.festival').length).toBe(1);
    expect(w.fx.some((f) => f.kind === 'festival' && f.portId === port.id)).toBe(true);
    // and nothing more comes of it afterwards
    days(w, port, 6);
    expect(events(w, 'ev.festival').length).toBe(1);
    expect(festivals(w, port.id).length).toBe(1);
  });

  it('the day is the day whatever the last decimals of the clock', () => {
    for (const off of [-0.0000004, 0.0000004]) {
      const w = young();
      const port = town(w);
      herald(w, port);
      w.t += FEAST.ahead * 24 - 24 + off;
      feastDay(w, port);
      expect(feastCried(port)).toBe(true);
      w.t += 24;
      feastDay(w, port);
      expect(feastCried(port)).toBe(false);
      expect(port.festivalUntil).toBeGreaterThan(w.t);
    }
  });

  it('with `ahead` at 0 the festival begins on the day it is decided, as it used to, and asks for nothing', () => {
    FEAST.ahead = 0;
    const w = young();
    const port = town(w);
    const cost = feastCost(port);
    herald(w, port);
    expect(port.treasury).toBeCloseTo(20000 - cost, 6);
    expect(feastCried(port)).toBe(false);
    expect(port.festivalUntil).toBe(w.t + 72);
    expect(festivals(w, port.id).length).toBe(1);
    expect(events(w, 'ev.festival').length).toBe(1);
    expect(w.orders).toEqual([]);
    expect(events(w, 'ev.orderFeast').concat(events(w, 'ev.feastSoon'))).toEqual([]);
  });

  it('with `share` at 0, or with orders switched off, it is cried ahead all the same — and costs the same', () => {
    for (const off of ['share', 'orders'] as const) {
      Object.assign(FEAST, KEPT); Object.assign(ORDER, ORDER_KEPT);
      if (off === 'share') FEAST.share = 0; else ORDER.atOnce = 0;
      const w = young();
      const port = town(w);
      const cost = feastCost(port);
      herald(w, port);
      expect(w.orders).toEqual([]);
      expect(port.treasury).toBeCloseTo(20000 - cost, 6);
      expect(feastIn(w, port)).toBe(FEAST.ahead * 24);
      expect(events(w, 'ev.feastSoon').length).toBe(1);
      expect(events(w, 'ev.feastSoon')[0].data).toMatchObject({ days: FEAST.ahead });
      expect(events(w, 'ev.orderFeast')).toEqual([]);
    }
  });

  it('a town that has cried a festival decides on no other until that one is over', () => {
    /** four hundred dawns with a full chest (the dice say yes one day in twenty-five): how many festivals are decided on? */
    const decided = (cried: boolean) => {
      const w = young();
      const port = town(w);
      for (let i = 0; i < 400; i++) {
        port.treasury = 20000;
        port.unrest = 0;
        port.festivalUntil = 0;
        if (cried) port.feastAt = w.t + 99; else delete port.feastAt;
        for (const o of [...w.orders]) w.orders.splice(w.orders.indexOf(o), 1);
        dailyGrowth(w, port);
      }
      return events(w, 'ev.orderFeast').length + events(w, 'ev.feastSoon').length;
    };
    expect(decided(false)).toBeGreaterThan(5);
    expect(decided(true)).toBe(0);
  });

  it('the day’s round of the harbour begins it: a festival once cried is held, whatever has befallen the town', () => {
    const w = young();
    const port = town(w);
    herald(w, port);
    w.t += FEAST.ahead * 24;
    // (the town is in uproar on the day: the gold is spent, the festival is held all the same)
    port.unrest = 0.9;
    port.treasury = 0;
    dailyGrowth(w, port);
    expect(feastCried(port)).toBe(false);
    expect(port.festivalUntil).toBe(w.t + FEAST.lasts * 24);
    expect(events(w, 'ev.festival').length).toBe(1);
  });

  it('no festival breaks out of itself in a town that is making ready for its own', () => {
    /** festivals that broke out over three hundred dawns on a sea where every town is doing well */
    const broke = (cried: boolean) => {
      const w = young();
      for (let i = 0; i < 300; i++) {
        w.t += 24;
        for (const p of openPorts(w)) {
          const port = w.ports[p.id];
          port.prosperity = 0.9;
          port.unrest = 0;
          port.festivalUntil = 0;
          if (cried) port.feastAt = w.t + 99; else delete port.feastAt;
        }
        dailyIncidents(w);
      }
      // (since 2026-12-25 a festival that is nobody's doing is cried ahead too: it is the cry that is counted)
      return events(w, 'ev.festival').length + events(w, 'ev.feastSoon').length;
    };
    expect(broke(false)).toBeGreaterThan(5);
    expect(broke(true)).toBe(0);
  });

  it('deciding on a festival throws no dice, and with `ahead` at 0 takes the numbers it always took', () => {
    for (const ahead of [0, KEPT.ahead]) {
      FEAST.ahead = ahead;
      const w = young();
      const port = town(w);
      const rng = w.rng;
      const id = w.nextId;
      herald(w, port);
      expect(w.rng).toBe(rng);
      if (ahead > 0) continue;
      // as before 2026-12-22: the festival's own number first, then its line in the chronicle, and no other
      expect(festivals(w, port.id)[0].id).toBe(id);
      expect(events(w, 'ev.festival')[0].id).toBe(id + 1);
      expect(w.nextId).toBe(id + 2);
    }
  });

  it('a festival of the watcher’s own in the meantime is not doubled: the town’s runs on from it', () => {
    const w = young();
    const port = town(w);
    herald(w, port);
    days(w, port, FEAST.ahead - 1);
    w.player.favor = 100;
    expect(doDeed(w, 'festival', port.id)).toBe(true);
    expect(festivals(w, port.id).length).toBe(1);
    const told = events(w, 'ev.festival').length;
    days(w, port, 1);
    expect(feastCried(port)).toBe(false);
    expect(festivals(w, port.id).length).toBe(1);
    expect(festivals(w, port.id)[0].endT).toBe(w.t + 72);
    expect(port.festivalUntil).toBe(w.t + 72);
    expect(events(w, 'ev.festival').length).toBe(told);
  });
});

describe('a festival to come: the order for its table', () => {
  it('asks for the dear good the town eats and is shortest of — not one it makes enough of itself', () => {
    const w = young();
    const port = town(w);
    const lux = GOOD_IDS.filter((g) => GOOD[g].cls === 'luxury');
    for (const g of lux) port.price[g] = GOOD[g].basePrice;
    port.price.spice = GOOD.spice.basePrice * 1.8;
    port.price.wine = GOOD.wine.basePrice * 1.4;
    expect(tableOf(w, port, 5000)!.good).toBe('spice');
    port.price.spice = GOOD.spice.basePrice * 0.9;
    expect(tableOf(w, port, 5000)!.good).toBe('wine');
    // Saffron grows its own spice and tea: however dear they stand, its table asks for something else
    const saffron = town(w, 'saffron');
    for (const g of lux) saffron.price[g] = GOOD[g].basePrice;
    saffron.price.spice = GOOD.spice.basePrice * 2.5;
    expect(prodRate(w, saffron, 'spice')).toBeGreaterThan(consRate(w, saffron, 'spice'));
    expect(tableOf(w, saffron, 5000)!.good).not.toBe('spice');
    // a hamlet that eats none of them asks for nothing
    const wren = w.ports['wren'];
    expect(lux.every((g) => consRate(w, wren, g) < ORDER.eats || prodRate(w, wren, g) >= consRate(w, wren, g))).toBe(true);
    expect(tableOf(w, wren, 5000)).toBeNull();
  });

  it('asks for what the feast will eat over ordinary days, in fours, each crate paid its usual price — within the gold it has', () => {
    const w = young();
    const port = town(w, 'auremar');
    // (a great city: three times the mouths of the young town)
    port.pop *= 3;
    const ask = tableOf(w, port, 100000)!;
    expect(ask.qty).toBeGreaterThanOrEqual(ORDER.min * 2 + 8);
    const eats = consRate(w, port, ask.good);
    expect(ask.qty % 4).toBe(0);
    expect(ask.qty).toBe(Math.min(ORDER.max, Math.max(ORDER.min, Math.round((eats * FEAST.table) / 4) * 4)));
    expect(ask.bounty).toBe(Math.round(ask.qty * GOOD[ask.good].basePrice * ORDER.worth));
    // a thin purse asks for fewer crates, never for cheaper ones
    const thin = tableOf(w, port, ask.bounty / 2 + 1)!;
    expect(thin.qty).toBeLessThan(ask.qty);
    expect(thin.bounty).toBeLessThanOrEqual(ask.bounty / 2 + 1);
    expect(thin.bounty / thin.qty).toBeCloseTo(GOOD[ask.good].basePrice * ORDER.worth, 6);
    // a purse that does not run to the dearest asks for the next shortest it can pay for …
    const lux = GOOD_IDS.filter((g) => GOOD[g].cls === 'luxury');
    for (const g of lux) port.price[g] = GOOD[g].basePrice * (g === 'spice' ? 2 : g === 'tea' ? 1.5 : 1);
    expect(tableOf(w, port, 100000)!.good).toBe('spice');
    const purse = ORDER.min * GOOD.spice.basePrice - 1;
    expect(tableOf(w, port, purse)).toMatchObject({ good: 'tea', qty: Math.floor(purse / GOOD.tea.basePrice / 4) * 4 });
    // … and one that runs to an order worth crying for none of them asks for nothing
    const cheapest = Math.min(...lux.filter((g) => consRate(w, port, g) >= ORDER.eats).map((g) => GOOD[g].basePrice));
    expect(tableOf(w, port, ORDER.min * cheapest - 1)).toBeNull();
    expect(tableOf(w, port, 0)).toBeNull();
  });

  it('the bounty is a share of the festival’s gold, stands until the festival begins, and is paid like any other', () => {
    const w = young();
    const port = town(w);
    const cost = feastCost(port);
    const ask = tableOf(w, port, cost * FEAST.share)!;
    herald(w, port);
    const o = tableOrder(w, port)!;
    expect(o).toMatchObject({ portId: port.id, good: ask.good, qty: ask.qty, bounty: ask.bounty, purse: ask.bounty, filled: 0, why: 'feast', startT: w.t, endT: w.t + FEAST.ahead * 24 });
    expect(o.bounty).toBeLessThanOrEqual(cost * FEAST.share);
    expect(perCrate(o)).toBeCloseTo(GOOD[o.good].basePrice * ORDER.worth, 6);
    // the whole sea hears of it in one line, which says when the festival is
    expect(events(w, 'ev.orderFeast').length).toBe(1);
    expect(events(w, 'ev.orderFeast')[0]).toMatchObject({ portId: port.id, weight: 2, data: { good: o.good, qty: o.qty, gold: o.bounty, days: FEAST.ahead } });
    expect(events(w, 'ev.feastSoon').concat(events(w, 'ev.order'))).toEqual([]);
    // a captain may count on it if he is in before the festival, and not after
    expect(bountyOn(w, port.id, 24)).toMatchObject({ good: o.good, left: o.qty });
    expect(bountyOn(w, port.id, FEAST.ahead * 24 + 1)).toBeNull();
    // a ship that brings some of it is paid by the crate out of the purse
    const s = w.ships.find((x) => x.kind === 'merchant')!;
    const gold = claim(w, s, port, o.good, 8);
    expect(gold).toBeCloseTo(8 * perCrate(o), 6);
    expect(o.purse).toBeCloseTo(o.bounty - gold, 6);
    expect(leftOf(o)).toBe(o.qty - 8);
  });

  it('what nobody claims goes back into the chest when the festival begins; the harbour does not rest after it', () => {
    const w = young();
    const port = town(w);
    const cost = feastCost(port);
    herald(w, port);
    const o = tableOrder(w, port)!;
    const s = w.ships.find((x) => x.kind === 'merchant')!;
    const paid = claim(w, s, port, o.good, 4);
    days(w, port, FEAST.ahead);
    expect(orderAt(w, port.id)).toBeUndefined();
    expect(events(w, 'ev.orderLapsed').length).toBe(1);
    expect(port.festivalUntil).toBeGreaterThan(w.t);
    // spent: the festival, less the part of the bounty nobody came for
    expect(port.treasury).toBeCloseTo(20000 - cost + (o.bounty - paid), 4);
    expect(port.orderRestUntil).toBeUndefined();
    // filled to the last crate, it ends there and then — and still no rest
    const v = young();
    const again = town(v);
    herald(v, again);
    const full = tableOrder(v, again)!;
    claim(v, v.ships.find((x) => x.kind === 'merchant')!, again, full.good, full.qty);
    expect(orderAt(v, again.id)).toBeUndefined();
    expect(events(v, 'ev.orderFilled').length).toBe(1);
    expect(again.treasury).toBeCloseTo(20000 - feastCost(again), 4);
    expect(again.orderRestUntil).toBeUndefined();
    expect(feastCried(again)).toBe(true);
  });

  it('a harbour that rests after an order for a bare shelf cries its table all the same, and its rest is left as it was', () => {
    const w = young();
    const port = town(w);
    const rest = w.t + 20 * 24;
    port.orderRestUntil = rest;
    herald(w, port);
    const o = tableOrder(w, port)!;
    expect(o).toBeTruthy();
    claim(w, w.ships.find((x) => x.kind === 'merchant')!, port, o.good, o.qty);
    expect(orderAt(w, port.id)).toBeUndefined();
    expect(port.orderRestUntil).toBe(rest);
    // and one that lapses leaves it alone too
    const v = young();
    const other = town(v);
    other.orderRestUntil = v.t + 20 * 24;
    herald(v, other);
    days(v, other, FEAST.ahead);
    expect(orderAt(v, other.id)).toBeUndefined();
    expect(other.orderRestUntil).toBe(v.t - FEAST.ahead * 24 + 20 * 24);
  });

  it('an order is not cried — and nothing is touched — if the chest does not hold the bounty or its hour is not ahead', () => {
    const w = young();
    const port = town(w);
    const before = JSON.stringify(w);
    port.treasury = 500;
    const thin = JSON.stringify(w);
    expect(cry(w, port, { good: 'wine', qty: 16, bounty: 560, endT: w.t + 48, why: 'feast' })).toBeNull();
    expect(JSON.stringify(w)).toBe(thin);
    port.treasury = 20000;
    for (const endT of [w.t, w.t - 1]) expect(cry(w, port, { good: 'wine', qty: 16, bounty: 560, endT, why: 'feast' })).toBeNull();
    for (const bad of [{ qty: 0, bounty: 560 }, { qty: 16, bounty: 0 }]) expect(cry(w, port, { good: 'wine', ...bad, endT: w.t + 48 })).toBeNull();
    expect(JSON.stringify(w)).toBe(before);
    expect(cry(w, port, { good: 'wine', qty: 16, bounty: 560, endT: w.t + 48, why: 'feast' })).toMatchObject({ purse: 560, why: 'feast' });
    expect(port.treasury).toBe(20000 - 560);
  });

  it('a ship that sailed for an order that is over came too late, though another order stands at the harbour now', () => {
    // the table is filled; next day the harbour cries for something else; the ship that loaded for the table comes in
    const w = young();
    const port = town(w);
    herald(w, port);
    const table = tableOrder(w, port)!;
    const loaded = w.t;
    claim(w, w.ships.find((x) => x.kind === 'merchant')!, port, table.good, table.qty);
    w.t += 24;
    const shelf = cry(w, port, { good: 'grain', qty: 40, bounty: 560, endT: w.t + 6 * 24 })!;
    expect(shelf).toBeTruthy();
    expect(tooLate(w, port.id, 400, 0, loaded)).toBe(true);
    // (a ship that loaded for the order standing now, and brought too little of it, has not: it still wants the rest)
    expect(tooLate(w, port.id, 400, 0, w.t)).toBe(false);
    // and the other way round: a shelf's order filled, the table cried a day later
    const v = young();
    const other = town(v);
    const first = cry(v, other, { good: 'ore', qty: 16, bounty: 400, endT: v.t + 6 * 24 })!;
    const then = v.t;
    claim(v, v.ships.find((x) => x.kind === 'merchant')!, other, 'ore', 16);
    expect(first.purse).toBe(0);
    v.t += 24;
    herald(v, other);
    expect(tableOrder(v, other)).toBeTruthy();
    expect(tooLate(v, other.id, 400, 0, then)).toBe(true);
    // told so in the chronicle when she comes in (the voyage remembers the hour its captain reckoned on the bounty)
    const s = v.ships.find((x) => x.kind === 'merchant' && x.merchant)!;
    s.cargo = { ore: 12 };
    s.state = 'sailing';
    s.destPortId = other.id;
    s.merchant!.trip = { from: 'auremar', to: other.id, startT: then - 30, expected: 300, spent: 250, goods: { ore: 12 }, incident: false, hoped: 300, hopedAt: then };
    merchantArrive(v, s, other.id);
    expect(events(v, 'ev.orderLate').length).toBe(1);
  });

  it('a harbour has one order at a time: with one standing for a bare shelf, the festival is cried without a table', () => {
    const w = young();
    const port = town(w);
    const cost = feastCost(port);
    const shelf = stand(w, port.id, 'ore', 40, 800);
    herald(w, port);
    expect(w.orders).toEqual([shelf]);
    expect(tableOrder(w, port)).toBeUndefined();
    expect(port.treasury).toBeCloseTo(20000 - cost, 6);
    expect(feastCried(port)).toBe(true);
    expect(events(w, 'ev.feastSoon').length).toBe(1);
  });

  it('does not count among the orders for bare shelves: a feast keeps no hungry town waiting', () => {
    const w = young();
    herald(w, town(w));
    herald(w, town(w, 'auremar'));
    expect(w.orders.filter((o) => o.why === 'feast').length).toBe(2);
    // two tables stand; a town out of bread for days still gets its cry (and a second one after it)
    ORDER.daily = 1;
    for (const id of ['greywater', 'ember', 'lanthe']) {
      const port = w.ports[id];
      port.treasury = 9000;
      const h = port.history.price.grain;
      h.length = 0;
      for (let i = 0; i < 6; i++) h.push(GOOD.grain.basePrice * 2.8);
    }
    for (let i = 0; i < 6; i++) dailyOrders(w);
    expect(w.orders.filter((o) => !o.why).length).toBe(ORDER.atOnce);
    expect(w.orders.filter((o) => o.why === 'feast').length).toBe(2);
  });
});

describe('a festival to come: on a sea left to itself', () => {
  it('festivals are cried, begin on their day, their tables are mostly filled — and the chests keep their books', () => {
    const w = createWorld(5);
    let seen = 0;
    const criedAt = new Map<string, number>();
    const owed = new Map<string, number>();
    let cried = 0, tables = 0, begun = 0, aside = 0, paid = 0, back = 0, filled = 0, lapsed = 0;
    const feasting = new Set<string>();
    for (let d = 0; d < 400; d++) {
      advance(w, 24);
      for (const e of w.chronicle) {
        if (e.id <= seen) continue;
        const gold = Number(e.data?.gold ?? 0);
        if (e.type === 'ev.orderFeast' || e.type === 'ev.feastSoon') {
          cried++;
          expect(criedAt.has(e.portId!)).toBe(false);
          criedAt.set(e.portId!, e.t);
          expect(e.data?.days).toBe(FEAST.ahead);
          if (e.type === 'ev.orderFeast') { tables++; aside += gold; owed.set(e.portId!, gold); feasting.add(e.portId!); }
        }
        // (an order of another kind at the same harbour — for a bare shelf, or timber after a great fire — is not the table's)
        if (e.type === 'ev.order' || e.type === 'ev.orderFire') feasting.delete(e.portId!);
        if ((e.type === 'ev.orderPaid' || e.type === 'ev.orderFilled') && feasting.has(e.portId!)) {
          paid += gold;
          owed.set(e.portId!, (owed.get(e.portId!) ?? 0) - gold);
          if (e.type === 'ev.orderFilled') filled++;
        }
        if (e.type === 'ev.orderLapsed' && feasting.has(e.portId!)) { lapsed++; back += owed.get(e.portId!) ?? 0; }
        if (e.type === 'ev.festival' && criedAt.has(e.portId!)) {
          // a festival that was cried begins `ahead` days after the cry, to the hour (one that is nobody's doing
          // is cried at another minute of the dawn than the town's own, and begins with the dawn all the same)
          expect(Math.abs(e.t - criedAt.get(e.portId!)! - FEAST.ahead * 24)).toBeLessThan(0.25);
          criedAt.delete(e.portId!);
          begun++;
        }
      }
      seen = w.chronicle[w.chronicle.length - 1].id;
      // one order to a harbour; the orders for bare shelves keep to their own number; a table stands no longer than its feast is off
      expect(new Set(w.orders.map((o) => o.portId)).size).toBe(w.orders.length);
      expect(w.orders.filter((o) => !o.why).length).toBeLessThanOrEqual(ORDER.atOnce);
      for (const o of w.orders) {
        expect(o.purse).toBeCloseTo(perCrate(o) * leftOf(o), 4);
        if (o.why === 'feast') {
          expect(w.ports[o.portId].feastAt).toBe(o.endT);
          expect(o.endT - o.startT).toBe(FEAST.ahead * 24);
        }
      }
      for (const p of openPorts(w)) {
        const port = w.ports[p.id];
        if (feastCried(port)) expect(feastIn(w, port)!).toBeLessThanOrEqual(FEAST.ahead * 24);
      }
    }
    expect(cried).toBeGreaterThanOrEqual(4);
    expect(tables).toBeGreaterThanOrEqual(3);
    expect(begun + criedAt.size).toBe(cried);
    expect(begun).toBeGreaterThanOrEqual(cried - 2);
    expect(criedAt.size).toBeLessThanOrEqual(openPorts(w).filter((p) => feastCried(w.ports[p.id])).length);
    expect(filled).toBeGreaterThan(tables / 2);
    const standing = w.orders.filter((o) => o.why === 'feast');
    expect(filled + lapsed + standing.length).toBe(tables);
    // (the events tell whole gold pieces: the sum is right to within one for each payment)
    expect(Math.abs(aside - paid - back - standing.reduce((a, o) => a + o.purse, 0))).toBeLessThan(tables * 4 + 5);
  });
});

describe('a festival to come: kept and told', () => {
  it('is kept in the save, and a world from before opens with none cried', () => {
    const w = young();
    const port = town(w);
    herald(w, port);
    const back = deserialize(serialize(w))!;
    expect(back.ports[port.id].feastAt).toBe(port.feastAt);
    expect(back.orders).toEqual(w.orders);
    expect(back.orders[0].why).toBe('feast');
    const old = JSON.parse(serialize(young())) as World;
    old.version = 17;
    const up = deserialize(JSON.stringify(old))!;
    expect(up.version).toBe(SAVE_VERSION);
    expect(SAVE_VERSION).toBeGreaterThanOrEqual(18);
    expect(openPorts(up).some((p) => feastCried(up.ports[p.id]))).toBe(false);
    expect(up.orders).toEqual([]);
  });

  it('the screen says when the festival is and what its table asks for, in both languages', () => {
    const w = young();
    const port = town(w);
    herald(w, port);
    const o = tableOrder(w, port)!;
    bindWorld(w);
    for (const lang of ['ko', 'en'] as const) {
      setLang(lang);
      const panel = read(inspectorHtml(w, { kind: 'port', id: port.id }, false, newFleetUi()));
      expect(panel).toContain(lang === 'ko' ? `축제까지 ${FEAST.ahead}일` : `Festival in ${FEAST.ahead} days`);
      expect(panel).toContain(lang === 'ko' ? `${FEAST.ahead}일 남음` : `${FEAST.ahead} days left`);
      expect(panel).toContain(lang === 'ko' ? '축제 주문:' : 'Feast order:');
      expect(panel).toContain(lang === 'ko' ? '축제를 앞두고' : 'With a festival coming');
      expect(panel).toContain(lang === 'ko' ? `${FEAST.ahead}일 앞서 알립니다` : `cries it ${FEAST.ahead} days ahead`);
      expect(panel).toContain(lang === 'ko' ? '축제를 앞두고 있습니다' : 'A festival is coming here');
      expect(panel).toContain(String(o.qty));
      expect(panel).not.toMatch(raw);
      const alm = read(almanacHtml(w, 'trade', null, null as never));
      expect(alm).toContain(lang === 'ko' ? '축제 준비' : 'for a festival');
      expect(read(almanacHtml(w, 'glance', null, null as never))).toContain(lang === 'ko' ? '곧 축제가 열릴 곳' : 'A festival is coming at');
      for (const e of [...events(w, 'ev.orderFeast'), { id: 0, t: w.t, type: 'ev.feastSoon', tag: 'port' as const, weight: 2 as const, portId: port.id, data: { days: FEAST.ahead } }]) {
        const line = read(eventHtml(e));
        expect(line).not.toMatch(raw);
        expect(line).toContain(String(FEAST.ahead));
      }
    }
    // the festival and the order that ends when it begins are counted alike, an hour on, a day on and at the last
    setLang('ko');
    // (the nearest whole day: an hour after "in 5 days" it is still 5 days, a day after it is 4 — it used to say 4 and 3)
    for (const [on, both] of [[1, `${FEAST.ahead}일`], [25, `${FEAST.ahead - 1}일`], [FEAST.ahead * 24 - 30, '30시간']] as const) {
      const v = JSON.parse(JSON.stringify(w)) as World;
      v.t += on;
      bindWorld(v);
      const panel = read(inspectorHtml(v, { kind: 'port', id: port.id }, false, newFleetUi()));
      expect(panel).toContain(`축제까지 ${both}`);
      expect(panel).toContain(`${both} 남음`);
    }
    bindWorld(w);
    // a town with no festival cried says none of it
    setLang('ko');
    const calm = read(inspectorHtml(w, { kind: 'port', id: 'greywater' }, false, newFleetUi()));
    expect(calm).not.toContain('축제까지');
    expect(calm).not.toContain('축제 주문');
    expect(calm).not.toContain('축제를 앞두고');
  });

  it('says how long until the festival the way an order’s deadline is said', () => {
    setLang('ko');
    expect(feastWhen(120)).toBe('축제까지 5일');
    expect(feastWhen(119)).toBe('축제까지 5일');
    expect(feastWhen(107)).toBe('축제까지 4일');
    expect(feastWhen(92)).toBe('축제까지 4일');
    expect(feastWhen(48)).toBe('축제까지 2일');
    expect(feastWhen(47)).toBe('축제까지 47시간');
    expect(feastWhen(2)).toBe('축제까지 2시간');
    expect(feastWhen(1)).toBe('곧 축제');
    setLang('en');
    expect(feastWhen(120)).toBe('Festival in 5 days');
    expect(feastWhen(30)).toBe('Festival in 30 hours');
    expect(feastWhen(0)).toBe('Festival very soon');
  });

  it('the game says so itself: an entry of what is new (the newest, the night it was made)', () => {
    expect(NEWS.find((x) => x.id === 'feast')).toMatchObject({ n: 19, day: '2026-12-22' });
    expect(NEWS_LATEST).toBeGreaterThanOrEqual(19);
  });
});
