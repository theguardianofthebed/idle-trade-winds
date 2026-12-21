// A harbour's order (src/sim/orders.ts): a bounty cried, out of the harbour's own chest, for a good its shelves
// have long been bare of — paid by the crate to whoever brings it first. Captains reckon with it as they load,
// and a ship that sailed for it and came in after the others gets a filled market and nothing more.
import { readFileSync, readdirSync } from 'node:fs';
import { join } from 'node:path';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { GOOD, GOOD_IDS, openPorts } from '../src/sim/data';
import { consRate } from '../src/sim/economy';
import { FEAST } from '../src/sim/feast';
import { orderSail, setDial, setStrategy } from '../src/sim/fleet';
import { logbookOf } from '../src/sim/logbook';
import { merchantArrive, sailByOrder, tradeOutlook } from '../src/sim/merchants';
import { WARY, bountyChase, nerveTold } from '../src/sim/nerve';
import { ORDER, bountyOn, claim, dailyOrders, leftOf, orderAt, perCrate, wantOf } from '../src/sim/orders';
import { deserialize, serialize } from '../src/sim/save';
import { advance } from '../src/sim/sim';
import { SAVE_VERSION, createWorld } from '../src/sim/world';
import type { GoodId, PortOrder, PortState, Ship, World } from '../src/sim/types';
import { almanacHtml } from '../src/ui/almanac';
import { newFleetUi } from '../src/ui/fleet';
import { bindWorld, eventHtml, setLang, tx } from '../src/ui/i18n';
import { inspectorHtml } from '../src/ui/inspector';
import { logbookHtml } from '../src/ui/logbook';
import { NEWS, NEWS_LATEST } from '../src/ui/news';
import { en } from '../src/ui/lang/en';
import { ko } from '../src/ui/lang/ko';
import { grantShip } from '../scripts/grant';

const KEPT = { ...ORDER };
const WARY_KEPT = { ...WARY };
const FEAST_KEPT = { ...FEAST };
// (these are the orders for bare shelves: the ones for a festival's table have tests of their own — tests/feast.test.ts)
beforeEach(() => { FEAST.share = 0; });
afterEach(() => { Object.assign(ORDER, KEPT); Object.assign(WARY, WARY_KEPT); Object.assign(FEAST, FEAST_KEPT); });

const read = (html: string) => html.replace(/<[^>]*>/g, ' ').replace(/\s+/g, ' ');
const raw = /\{\w+\}|\[[가-힣]+\/[가-힣]+\]|(?:lb|why|own|ui|news|port|alm|ev)\.[a-z]+[.\w]*/i;
const events = (w: World, type: string) => w.chronicle.filter((e) => e.type === type);

/** a young world in which no harbour has anything to cry yet (the prices of five days are not yet written) */
function young(seed = 5): World {
  const w = createWorld(seed);
  advance(w, 24 * 2);
  // (a hungry town may cry one on its second day: the tests begin with none standing and nobody resting)
  for (const o of w.orders) w.ports[o.portId].treasury += o.purse;
  w.orders = [];
  for (const p of openPorts(w)) delete w.ports[p.id].orderRestUntil;
  return w;
}
/** a good this harbour eats enough of to order */
const eaten = (w: World, port: PortState, staple: boolean): GoodId =>
  GOOD_IDS.find((g) => (GOOD[g].cls === 'staple') === staple && consRate(w, port, g) >= ORDER.eats + 0.2)!;
/** the shelf of a good has stood bare for so many days */
function bare(port: PortState, g: GoodId, days: number) {
  const h = port.history.price[g];
  h.length = 0;
  h.push(GOOD[g].basePrice);
  for (let i = 0; i < days; i++) h.push(GOOD[g].basePrice * 2.8);
}
const stand = (w: World, portId: string, good: GoodId, qty = 40, bounty = 800, hours = 6 * 24): PortOrder => {
  const o: PortOrder = { id: w.nextId++, portId, good, qty, filled: 0, bounty, purse: bounty, startT: w.t, endT: w.t + hours };
  w.orders.push(o);
  return o;
};
const allGold = (w: World) => openPorts(w).reduce((a, p) => a + w.ports[p.id].treasury, 0) + w.orders.reduce((a, o) => a + o.purse, 0);

describe('a harbour’s order: when it is cried', () => {
  it('what an order is, is said in orders.ts alone: no other rule of the sea reads the list', () => {
    const dir = join(__dirname, '..', 'src', 'sim');
    const keepers = new Set(['orders.ts', 'types.ts', 'world.ts', 'save.ts']);
    const readers = readdirSync(dir).filter((f) => f.endsWith('.ts') && /\.orders\b|orderRestUntil/.test(readFileSync(join(dir, f), 'utf8')));
    expect(readers.filter((f) => !keepers.has(f))).toEqual([]);
    // (world.ts and save.ts only lay the empty list)
    for (const f of ['world.ts', 'save.ts']) expect(readFileSync(join(dir, f), 'utf8')).not.toMatch(/\.orders\.|\.orders\[/);
  });

  it('a harbour that has found a shelf bare for days sets gold aside out of its chest and cries an order', () => {
    const w = young();
    ORDER.daily = 1;
    const port = w.ports['greywater'];
    const g = eaten(w, port, false);
    port.treasury = 6000;
    // (four days are not yet enough for anything but bread and fish)
    bare(port, g, ORDER.after - 1);
    dailyOrders(w);
    expect(w.orders).toEqual([]);
    bare(port, g, ORDER.after);
    const before = allGold(w);
    dailyOrders(w);
    const o = orderAt(w, 'greywater')!;
    expect(o).toBeTruthy();
    expect(o.good).toBe(g);
    expect(o.qty % 4).toBe(0);
    expect(o.qty).toBeGreaterThanOrEqual(ORDER.min);
    expect(o.qty).toBeLessThanOrEqual(ORDER.max);
    expect(o.bounty).toBeGreaterThanOrEqual(ORDER.least);
    expect(o.bounty).toBeLessThanOrEqual(6000 * ORDER.chest + 1);
    // every crate is paid its usual price again, whatever the chest
    expect(o.bounty).toBe(Math.round(o.qty * GOOD[g].basePrice * ORDER.worth));
    expect(o.purse).toBe(o.bounty);
    expect(o.endT - w.t).toBe(ORDER.days * 24);
    // the gold is the harbour's own: out of the chest, into the purse of the order
    expect(port.treasury).toBeCloseTo(6000 - o.bounty, 6);
    expect(allGold(w)).toBeCloseTo(before, 6);
    const cried = events(w, 'ev.order');
    expect(cried.length).toBe(1);
    expect(cried[0].portId).toBe('greywater');
    expect(cried[0].data).toMatchObject({ good: g, qty: o.qty, gold: o.bounty, days: ORDER.days });
    // a thinner chest asks for fewer crates, not for cheaper ones — and for none when it cannot pay for the fewest
    const big = w.ports['auremar'];
    const bread = eaten(w, big, true);
    bare(big, bread, 30);
    const per = GOOD[bread].basePrice * ORDER.worth;
    const full = wantOf(w, { ...big, treasury: 600000 })!;
    const thin = wantOf(w, { ...big, treasury: (per * (ORDER.min + 5)) / ORDER.chest })!;
    expect(full.qty).toBe(ORDER.max);
    expect(thin.qty).toBe(ORDER.min + 4);
    expect(thin.bounty / thin.qty).toBeCloseTo(full.bounty / full.qty, 6);
    expect(wantOf(w, { ...big, treasury: (per * (ORDER.min - 1)) / ORDER.chest })).toBeNull();
  });

  it('the days must be days on end, and an empty shore cries nothing', () => {
    const w = young();
    ORDER.daily = 1;
    const port = w.ports['greywater'];
    const g = eaten(w, port, false);
    port.treasury = 6000;
    // bare for a month, then a day with goods on the shelf, then bare again for a day short of enough
    bare(port, g, 30);
    port.history.price[g].push(GOOD[g].basePrice * 1.2);
    for (let i = 0; i < ORDER.after - 1; i++) port.history.price[g].push(GOOD[g].basePrice * 2.8);
    expect(wantOf(w, port)).toBeNull();
    port.history.price[g].push(GOOD[g].basePrice * 2.8);
    expect(wantOf(w, port)).not.toBeNull();
    port.vacant = true;
    dailyOrders(w);
    expect(w.orders).toEqual([]);
    port.vacant = false;
    dailyOrders(w);
    expect(w.orders.length).toBe(1);
  });

  it('bread and fish are cried for sooner, and before anything else — in a harbour and among harbours', () => {
    const w = young();
    ORDER.daily = 1;
    const port = w.ports['greywater'];
    port.treasury = 6000;
    const other = eaten(w, port, false);
    const staple = eaten(w, port, true);
    // (the town would spend far more on the other good in a day than on its bread: the bread comes first all the same)
    port.appetite[other] *= 40;
    expect(consRate(w, port, other) * GOOD[other].basePrice).toBeGreaterThan(consRate(w, port, staple) * GOOD[staple].basePrice * 2);
    bare(port, other, 30);
    bare(port, staple, ORDER.afterStaple);
    expect(wantOf(w, port)!.good).toBe(staple);
    bare(port, staple, ORDER.afterStaple - 1);
    expect(wantOf(w, port)!.good).toBe(other);
    // of two other goods, the one the town would spend more on
    const second = GOOD_IDS.find((x) => x !== other && GOOD[x].cls !== 'staple' && consRate(w, port, x) >= ORDER.eats)!;
    bare(port, second, 30);
    expect(wantOf(w, port)!.good).toBe(other);
    // among harbours: one short of bread is heard before any number short of something else
    const hungry = w.ports['wren'];
    hungry.treasury = 6000;
    bare(hungry, eaten(w, hungry, true), ORDER.afterStaple);
    for (const id of ['auremar', 'tidewick', 'saffron', 'corran', 'mistral', 'pellam']) {
      w.ports[id].treasury = 9000;
      bare(w.ports[id], eaten(w, w.ports[id], false), 30);
    }
    dailyOrders(w);
    expect(w.orders.length).toBe(1);
    expect(w.orders[0].portId).toBe('wren');
  });

  it('a harbour too poor to put up a bounty worth the name cries nothing; nor does one for a good it hardly eats', () => {
    const w = young();
    ORDER.daily = 1;
    const port = w.ports['greywater'];
    const g = eaten(w, port, false);
    bare(port, g, 30);
    port.treasury = (ORDER.least - 10) / ORDER.chest;
    expect(wantOf(w, port)).toBeNull();
    dailyOrders(w);
    expect(w.orders).toEqual([]);
    port.treasury = 6000;
    expect(wantOf(w, port)).not.toBeNull();
    // a good the town eats less of than is worth an order: none, however long the shelf has been bare
    ORDER.eats = consRate(w, port, g) + 0.01;
    for (const x of GOOD_IDS) bare(port, x, 0);
    bare(port, g, 30);
    expect(wantOf(w, port)).toBeNull();
    ORDER.eats = consRate(w, port, g) - 0.01;
    expect(wantOf(w, port)!.good).toBe(g);
  });

  it('one order to a harbour, no more than a few on the whole sea, and a rest after each', () => {
    const w = young();
    ORDER.daily = 1;
    const ports = openPorts(w).map((p) => w.ports[p.id]);
    for (const port of ports) {
      port.treasury = 9000;
      for (const g of GOOD_IDS) if (consRate(w, port, g) >= ORDER.eats) bare(port, g, 30);
    }
    // one new order a day on the whole sea, however many harbours would cry one
    dailyOrders(w);
    expect(w.orders.length).toBe(1);
    for (let i = 0; i < 12; i++) dailyOrders(w);
    expect(w.orders.length).toBe(ORDER.atOnce);
    expect(new Set(w.orders.map((o) => o.portId)).size).toBe(ORDER.atOnce);
    // one of them is filled: its harbour rests, and the next order is another harbour's
    const first = w.orders[0];
    const port = w.ports[first.portId];
    const ship = w.ships.find((s) => s.alive && s.kind === 'merchant')!;
    claim(w, ship, port, first.good, first.qty);
    expect(orderAt(w, first.portId)).toBeUndefined();
    expect(port.orderRestUntil).toBe(w.t + ORDER.rest * 24);
    for (let i = 0; i < 12; i++) dailyOrders(w);
    expect(w.orders.length).toBe(ORDER.atOnce);
    expect(orderAt(w, first.portId)).toBeUndefined();
    // …until the rest is over
    w.orders.length = 0;
    for (const p of ports) if (p !== port) p.orderRestUntil = w.t + 99 * 24;
    port.orderRestUntil = w.t - 1;
    dailyOrders(w);
    expect(orderAt(w, first.portId)).toBeTruthy();
  });

  it('on most days nobody cries one (the dice), and with ORDER.atOnce at 0 nobody ever does', () => {
    const w = young();
    const port = w.ports['greywater'];
    port.treasury = 6000;
    bare(port, eaten(w, port, false), 30);
    ORDER.daily = 0;
    for (let i = 0; i < 20; i++) dailyOrders(w);
    expect(w.orders).toEqual([]);
    ORDER.daily = 1;
    ORDER.atOnce = 0;
    for (let i = 0; i < 20; i++) dailyOrders(w);
    expect(w.orders).toEqual([]);
    // a whole sea left to itself for a season with the rule taken out
    const sea = createWorld(7);
    advance(sea, 24 * 60);
    expect(sea.orders).toEqual([]);
    expect(events(sea, 'ev.order')).toEqual([]);
  });
});

describe('a harbour’s order: what it pays', () => {
  it('pays by the crate, to whoever brings the goods, until it is full — and no gold is made or lost', () => {
    const w = young();
    const port = w.ports['greywater'];
    const [a, b] = w.ships.filter((s) => s.alive && s.kind === 'merchant');
    const o = stand(w, 'greywater', 'ore', 40, 800);
    const before = allGold(w);
    expect(perCrate(o)).toBe(20);
    // another good is not what was asked for
    expect(claim(w, a, port, 'grain', 12)).toBe(0);
    expect(claim(w, a, port, 'ore', 12)).toBeCloseTo(240, 6);
    expect(leftOf(o)).toBe(28);
    expect(o.purse).toBeCloseTo(560, 6);
    expect(events(w, 'ev.orderPaid').length).toBe(1);
    expect(events(w, 'ev.orderPaid')[0].data).toMatchObject({ good: 'ore', qty: 12, gold: 240, left: 28 });
    // the second ship brings more than is still wanted: it is paid for what is, and the order is done
    expect(claim(w, b, port, 'ore', 60)).toBeCloseTo(560, 6);
    expect(orderAt(w, 'greywater')).toBeUndefined();
    expect(events(w, 'ev.orderFilled').length).toBe(1);
    expect(events(w, 'ev.orderFilled')[0].ships).toEqual([b.id]);
    // a third comes to a filled order
    expect(claim(w, a, port, 'ore', 20)).toBe(0);
    // every coin of the bounty went from the chest to the two ships
    expect(before - allGold(w)).toBeCloseTo(800, 6);
    // a hold pirates have been at holds odd parts of a crate: with less than half a crate wanting the order is done,
    // and the few coins not paid go back into the chest
    const chest = port.treasury;
    delete port.orderRestUntil;
    stand(w, 'greywater', 'ore', 40, 800);
    expect(claim(w, a, port, 'ore', 39.6)).toBeCloseTo(792, 6);
    expect(orderAt(w, 'greywater')).toBeUndefined();
    expect(port.treasury).toBeCloseTo(chest + 8, 6);
    expect(events(w, 'ev.orderFilled').length).toBe(2);
    // …and with half a crate or more wanting it stands
    delete port.orderRestUntil;
    stand(w, 'greywater', 'ore', 40, 800);
    claim(w, a, port, 'ore', 39.4);
    expect(orderAt(w, 'greywater')).toBeTruthy();
  });

  it('an order nobody filled lapses on its day, and what is left of the purse goes back into the chest', () => {
    const w = young();
    const port = w.ports['greywater'];
    const ship = w.ships.find((s) => s.alive && s.kind === 'merchant')!;
    const chest = port.treasury;
    const o = stand(w, 'greywater', 'ore', 40, 800, 30);
    claim(w, ship, port, 'ore', 10);
    ORDER.daily = 0;
    dailyOrders(w);
    expect(orderAt(w, 'greywater')).toBe(o);
    w.t += 31;
    dailyOrders(w);
    expect(orderAt(w, 'greywater')).toBeUndefined();
    expect(port.treasury).toBeCloseTo(chest + 600, 6);
    expect(events(w, 'ev.orderLapsed')[0].data).toMatchObject({ good: 'ore', left: 30 });
    expect(port.orderRestUntil).toBe(w.t + ORDER.rest * 24);
    // the clock is a sum of small steps and may stand a hair short of the hour: the order lapses on its day all the
    // same (it stood six days or seven by that hair, before), and a captain no longer counts on it by then
    delete port.orderRestUntil;
    const p = stand(w, 'greywater', 'ore', 40, 800, ORDER.days * 24);
    w.t = p.endT - 24 - 1e-7;
    dailyOrders(w);
    expect(orderAt(w, 'greywater')).toBe(p);
    expect(bountyOn(w, 'greywater', 1)).not.toBeNull();
    w.t = p.endT - 1e-7;
    expect(bountyOn(w, 'greywater', 0)).toBeNull();
    dailyOrders(w);
    expect(orderAt(w, 'greywater')).toBeUndefined();
  });

  it('a captain counts on it only for a harbour he would reach before the order lapses', () => {
    const w = young();
    const o = stand(w, 'greywater', 'ore', 40, 800, 48);
    expect(bountyOn(w, 'greywater', 20)).toEqual({ good: 'ore', per: 20, left: 40 });
    expect(bountyOn(w, 'greywater', 48)).toBeNull();
    expect(bountyOn(w, 'wren', 1)).toBeNull();
    o.filled = 40;
    expect(bountyOn(w, 'greywater', 20)).toBeNull();
  });
});

describe('a harbour’s order: captains and ships', () => {
  /** a ship lying in a harbour with plenty of a good to load, and a near harbour to carry it to */
  function lying(w: World, own = false): { s: Ship; here: PortState; g: GoodId; dest: string } {
    const s = own ? grantShip(w, 'auremar', 'steady')! : w.ships.find((x) => x.alive && x.kind === 'merchant' && !x.own)!;
    // (laid in her home harbour with an empty hold and nothing under way)
    s.state = 'docked';
    s.portId = s.homePortId;
    s.destPortId = null;
    s.pursuerId = null;
    s.path = [];
    s.merchant!.trip = undefined;
    const here = w.ports[s.portId!];
    const g = GOOD_IDS.slice().sort((x, y) => here.stock[y] - here.stock[x])[0];
    here.stock[g] = Math.max(here.stock[g], 200);
    s.cargo = {};
    s.gold = 4000;
    const dest = tradeOutlook(w, s).sort((x, y) => x.days - y.days)[0].port;
    return { s, here, g, dest };
  }
  /** one of the player's ships about to come in at Greywater with ore aboard, having reckoned on so much bounty */
  function inbound(w: World, ore: number, hoped?: number): Ship {
    const s = grantShip(w, 'auremar', 'steady')!;
    s.cargo = { ore };
    s.gold = 0;
    s.hull = 100;
    s.crew = s.maxCrew;
    s.state = 'sailing';
    s.portId = null;
    s.destPortId = 'greywater';
    s.merchant!.trip = { from: 'auremar', to: 'greywater', startT: w.t - 30, expected: 300, spent: 250, goods: { ore: 12 }, incident: false, ...(hoped ? { hoped, hopedAt: w.t } : {}) };
    return s;
  }
  /** all the gold there is: aboard, in the houses' and the harbours' chests, and set aside for orders */
  const worldGold = (w: World) => w.ships.reduce((a, s) => a + (s.alive ? s.gold : 0), 0) + Object.values(w.factions).reduce((a, f) => a + f.treasury, 0) + allGold(w);

  it('a captain reckons the bounty into the cargo he would load — for the crates still wanted, not for more', () => {
    const w = young();
    const { s, g, dest } = lying(w);
    const plain = tradeOutlook(w, s).find((x) => x.port === dest)!;
    const o = stand(w, dest, g, 16, 1600);
    const rich = tradeOutlook(w, s).find((x) => x.port === dest)!;
    expect(rich.profit!).toBeGreaterThan(plain.profit! + 400);
    // never more than the whole bounty on top of what the cargo could make at its best
    expect(rich.profit!).toBeLessThanOrEqual(Math.max(plain.profit!, 0) + 1600 + s.capacity * GOOD[g].basePrice * 3);
    // four crates wanted pay for four
    o.filled = 12;
    const thin = tradeOutlook(w, s).find((x) => x.port === dest)!;
    expect(thin.profit!).toBeLessThan(rich.profit!);
    expect(thin.profit!).toBeLessThanOrEqual(Math.max(plain.profit!, 0) + 4 * 100 + s.capacity * GOOD[g].basePrice * 3);
    // crates of it still aboard from before count against what is wanted
    o.filled = 0;
    s.cargo = { [g]: 16 };
    const laden = tradeOutlook(w, s).find((x) => x.port === dest)!;
    s.cargo = {};
    expect(laden.profit!).toBeLessThan(rich.profit! - 400);
    // an order that will have lapsed before the ship is in counts for nothing
    o.endT = w.t + 1;
    expect(tradeOutlook(w, s).find((x) => x.port === dest)!.profit).toBeCloseTo(plain.profit!, 6);
  });

  it('the captain says so first of all when he takes the road for it — and says nothing of a bounty too small to name', () => {
    const w = young();
    const { s, g, dest } = lying(w);
    stand(w, dest, g, 40, 4000);
    s.busyUntil = w.t;
    let left = 400;
    while (s.state === 'docked' && left-- > 0) advance(w, 0.1);
    expect(s.state).toBe('sailing');
    // (a bounty of a hundred gold a crate is not left lying)
    expect(s.destPortId).toBe(dest);
    expect(s.decision!.reasons[0]).toMatchObject({ key: 'why.order', params: { port: dest, good: g } });
    expect(s.decision!.reasons[0].params!.gold).toBe(Math.round(s.merchant!.trip!.hoped!));
    expect(s.merchant!.trip!.hoped!).toBeGreaterThan(ORDER.told);
    expect(s.cargo[g]!).toBeGreaterThanOrEqual(Math.min(40, s.capacity - 8));
    // the same harbour with a bounty of a few coins: it is reckoned in, and not worth a word
    const v = young(7);
    const again = lying(v);
    stand(v, again.dest, again.g, 16, 16);
    again.s.busyUntil = v.t;
    left = 400;
    while (again.s.state === 'docked' && left-- > 0) advance(v, 0.1);
    expect(again.s.decision!.reasons.some((r) => r.key === 'why.order')).toBe(false);
    if (again.s.destPortId === again.dest) expect(again.s.merchant!.trip!.hoped ?? 0).toBeLessThan(ORDER.told);
  });

  it('cargo of it that he knows to be on its way there already counts against what is wanted', () => {
    const w = young();
    const { s, g, dest } = lying(w);
    // (a captain who hears everything said in harbour)
    s.captain.traits.cunning = 1;
    const first = w.ships.find((x) => x.alive && x.kind === 'merchant' && !x.own && x !== s)!;
    first.state = 'sailing';
    first.portId = null;
    first.destPortId = dest;
    first.cargo = { [g]: 40 };
    // with the whole order known to be on its way, the bounty adds nothing to his reckoning …
    const noOrder = tradeOutlook(w, s).find((x) => x.port === dest)!.profit!;
    const o = stand(w, dest, g, 40, 4000);
    expect(tradeOutlook(w, s).find((x) => x.port === dest)!.profit!).toBeCloseTo(noOrder, 6);
    // … with half of it on its way, half the order is still his to win …
    first.cargo = { [g]: 20 };
    const half = tradeOutlook(w, s).find((x) => x.port === dest)!.profit!;
    // … and with nothing on its way, all of it
    first.cargo = {};
    const all = tradeOutlook(w, s).find((x) => x.port === dest)!.profit!;
    expect(all).toBeGreaterThan(half + 1000);
    w.orders = w.orders.filter((x) => x !== o);
    first.cargo = { [g]: 20 };
    expect(half).toBeGreaterThan(tradeOutlook(w, s).find((x) => x.port === dest)!.profit! + 1000);
  });

  it('a ship that brings the goods is paid on top of the price — once, out of the purse — and it is in her profit and her logbook, not in the trade of the day', () => {
    const w = young();
    // the same arrival on two seas that differ by the order alone
    const run = (withOrder: boolean) => {
      const v = deserialize(serialize(w))!;
      const s = inbound(v, 12, withOrder ? 240 : undefined);
      const port = v.ports['greywater'];
      if (withOrder) stand(v, 'greywater', 'ore', 40, 800);
      const gold = worldGold(v), trade = port.tradeToday, value = v.stats.today.tradeValue, chest = port.treasury;
      merchantArrive(v, s, 'greywater');
      return { v, s, port, made: worldGold(v) - gold, trade: port.tradeToday - trade, value: v.stats.today.tradeValue - value, dues: port.treasury - chest, line: logbookOf(s)[0] };
    };
    const plain = run(false);
    const paid = run(true);
    expect(paid.line.bounty).toBe(240);
    expect(paid.line.late).toBeUndefined();
    expect(plain.line.bounty).toBeUndefined();
    // what the market paid is the same on both seas; the bounty comes on top of it, and both are in the profit
    expect(paid.line.got).toBe(plain.line.got);
    expect(paid.line.profit).toBe(plain.line.profit + 240);
    expect(paid.line.profit).toBe(Math.round(paid.line.got + 240 - 250));
    // the bounty is moved, not made: the gold in the world grows by what the market paid on both seas alike
    // (were the ship not paid, or paid twice, the two would differ by the bounty)
    expect(paid.made).toBeCloseTo(plain.made, 4);
    expect(paid.s.gold).toBeGreaterThan(plain.s.gold + 200);
    expect(leftOf(orderAt(paid.v, 'greywater')!)).toBe(28);
    expect(orderAt(paid.v, 'greywater')!.purse).toBeCloseTo(560, 6);
    // the harbour's trade of the day, the sea's, and the dues are those of the market's price alone
    expect(paid.trade).toBeCloseTo(plain.trade, 6);
    expect(paid.value).toBeCloseTo(plain.value, 6);
    expect(paid.dues).toBeCloseTo(plain.dues, 6);
    expect(events(paid.v, 'ev.orderPaid').length).toBe(1);
    expect(events(paid.v, 'ev.orderLate')).toEqual([]);
  });

  it('a ship that sailed for the bounty and found the order over is told so — what she missed, not more — and it stands in her logbook', () => {
    const w = young();
    // (the order wants eleven and a half crates more: she is paid 230 of the 480 she counted on, and it is full)
    const s = inbound(w, 24, 480);
    const o = stand(w, 'greywater', 'ore', 40, 800);
    o.filled = 28.5;
    o.purse = 230;
    merchantArrive(w, s, 'greywater');
    const v = logbookOf(s)[0];
    expect(v.late).toBe(true);
    expect(v.bounty).toBe(230);
    const late = events(w, 'ev.orderLate');
    expect(late.length).toBe(1);
    expect(late[0].ships).toEqual([s.id]);
    expect(late[0].data).toMatchObject({ gold: 250 });
    // paid a little more than half of what she counted on: not late
    const t = inbound(w, 24, 480);
    delete w.ports['greywater'].orderRestUntil;
    const p = stand(w, 'greywater', 'ore', 40, 800);
    p.filled = 27.5;
    p.purse = 250;
    merchantArrive(w, t, 'greywater');
    expect(logbookOf(t)[0].bounty).toBe(250);
    expect(logbookOf(t)[0].late).toBeUndefined();
    // found no order at all (it had lapsed): late, by all she had counted on
    const u = inbound(w, 24, 480);
    merchantArrive(w, u, 'greywater');
    expect(logbookOf(u)[0].late).toBe(true);
    expect(events(w, 'ev.orderLate')[1].data).toMatchObject({ gold: 480 });
    // a ship that never counted on a bounty, or on one too small to name, is not "late" for one
    for (const hoped of [undefined, ORDER.told - 1]) {
      const n = inbound(w, 8, hoped);
      merchantArrive(w, n, 'greywater');
      expect(logbookOf(n)[0].late).toBeUndefined();
    }
    expect(events(w, 'ev.orderLate').length).toBe(2);
  });

  it('she is not called late when the order still wants the goods (pirates left her a few crates), nor in a harbour she was not bound for', () => {
    const w = young();
    // robbed on the way: four crates of twenty-four reach an order that still wants forty
    const s = inbound(w, 4, 480);
    stand(w, 'greywater', 'ore', 40, 800);
    merchantArrive(w, s, 'greywater');
    expect(logbookOf(s)[0].bounty).toBe(80);
    expect(logbookOf(s)[0].late).toBeUndefined();
    expect(leftOf(orderAt(w, 'greywater')!)).toBe(36);
    // the player turns a ship that hoped for Greywater's bounty toward Wren: she hopes for nothing there
    const t = inbound(w, 24, 480);
    expect(orderSail(w, t.id, 'wren')).toBe(true);
    expect(t.merchant!.trip!.to).toBe('wren');
    expect(t.merchant!.trip!.hoped).toBeUndefined();
    merchantArrive(w, t, 'wren');
    expect(logbookOf(t)[0].late).toBeUndefined();
    expect(logbookOf(t)[0].bidden).toBe(true);
    // sent where she was going anyway, she keeps her hope
    const u = inbound(w, 24, 480);
    expect(orderSail(w, u.id, 'greywater')).toBe(true);
    expect(u.merchant!.trip!.hoped).toBe(480);
    expect(events(w, 'ev.orderLate')).toEqual([]);
  });

  it('a harbour the player names: the captain loads for its order and says so, and a hope for another harbour is dropped', () => {
    const w = young();
    const { s, g, dest } = lying(w, true);
    // (the dial at rest: a careful captain loads for an order only what the market would pay for — below)
    setDial(w, s.id, 'bold', 0.5);
    stand(w, dest, g, 40, 4000);
    sailByOrder(w, s, dest, true);
    expect(s.merchant!.trip!.bidden).toBe(true);
    expect(s.merchant!.trip!.hoped!).toBeGreaterThan(1000);
    expect(s.decision!.reasons.some((r) => r.key === 'why.order' && r.params?.port === dest && r.params?.good === g)).toBe(true);
    // lying in harbour with cargo for one order, sent to a harbour without one: the old hope does not sail along
    const v = young(7);
    const b = lying(v, true);
    b.s.cargo = { ore: 8 };
    b.s.merchant!.trip = { from: 'auremar', to: 'greywater', startT: v.t - 10, expected: 300, spent: 200, goods: { ore: 8 }, incident: false, hoped: 480 };
    sailByOrder(v, b.s, b.dest, false);
    expect(b.s.merchant!.trip!.to).toBe(b.dest);
    expect(b.s.merchant!.trip!.hoped).toBeUndefined();
  });

  it('a bounty won or missed teaches the captain nothing of the road: the habit follows what the market paid', () => {
    const w = young();
    const habit = (hoped: number | undefined, order: boolean) => {
      const v = deserialize(serialize(w))!;
      const s = inbound(v, 12, hoped);
      // (what he reckoned the voyage would make: the market's part, and the bounty he hoped for on top)
      s.merchant!.trip!.expected = 300 + (hoped ?? 0);
      if (order) stand(v, 'greywater', 'ore', 40, 800);
      merchantArrive(v, s, 'greywater');
      return s.merchant!.routePref['auremar>greywater'];
    };
    const plain = habit(undefined, false);
    // won the bounty he hoped for, or missed it altogether: the road is remembered as the market made it
    expect(habit(240, true)).toBeCloseTo(plain, 6);
    expect(habit(240, false)).toBeCloseTo(plain, 6);
  });

  it('on a sea left to itself orders are cried, most are filled, some ships come too late — and the chests keep their books', () => {
    const w = createWorld(5);
    let cried = 0, done = 0, lapsed = 0, late = 0, aside = 0, paid = 0, back = 0, seen = 0;
    /** what is still set aside for the order standing at each harbour, by the chronicle's telling */
    const owed = new Map<string, number>();
    const stood = new Map<string, number>();
    for (let d = 0; d < 240; d++) {
      advance(w, 24);
      for (const e of w.chronicle) {
        if (e.id <= seen) continue;
        const gold = Number(e.data?.gold ?? 0);
        if (e.type === 'ev.order') { cried++; aside += gold; owed.set(e.portId!, gold); stood.set(e.portId!, e.t); }
        if (e.type === 'ev.orderPaid' || e.type === 'ev.orderFilled') { paid += gold; owed.set(e.portId!, (owed.get(e.portId!) ?? 0) - gold); }
        if (e.type === 'ev.orderFilled') done++;
        if (e.type === 'ev.orderLapsed') {
          lapsed++;
          back += owed.get(e.portId!) ?? 0;
          // an order stands its days and no more, whatever the clock's last decimals
          expect((e.t - stood.get(e.portId!)!) / 24).toBeCloseTo(ORDER.days, 3);
        }
        if (e.type === 'ev.orderLate') late++;
      }
      seen = w.chronicle[w.chronicle.length - 1].id;
      expect(w.orders.length).toBeLessThanOrEqual(ORDER.atOnce);
      for (const o of w.orders) {
        expect(o.purse).toBeGreaterThanOrEqual(-1e-6);
        expect(o.filled).toBeLessThanOrEqual(o.qty);
        // what is left in the purse is what is left of the order, at the price of the day it was cried
        expect(o.purse).toBeCloseTo(perCrate(o) * leftOf(o), 4);
        expect(perCrate(o)).toBeCloseTo(GOOD[o.good].basePrice * ORDER.worth, 1);
      }
    }
    expect(cried).toBeGreaterThanOrEqual(8);
    expect(cried).toBeLessThanOrEqual(45);
    expect(done).toBeGreaterThan(cried / 2);
    expect(done + lapsed + w.orders.length).toBe(cried);
    // (the events tell whole gold pieces: the sum is right to within one for each payment)
    const standing = w.orders.reduce((a, o) => a + o.purse, 0);
    expect(Math.abs(aside - paid - back - standing)).toBeLessThan(cried * 3 + 5);
    // ships do come too late on such a sea, and not every ship that sails for a bounty
    expect(late).toBeGreaterThan(0);
    expect(late).toBeLessThan(cried * 2);
  });
});

// The player's say in it (2026-12-21, second turn; src/sim/nerve.ts, WARY): every captain loads crates for a bounty
// that the market alone would not pay for, and loses by them if he comes too late. A careful captain of the
// player's — the 'bold' dial below 40, as 'steady' has it — loads only what the market would pay for anyway.
describe('a harbour’s order: a careful captain of the player’s', () => {
  /**
   * One of the player's ships lying in harbour, a near harbour, and a good that lies here in plenty and that the
   * captain would NOT carry there for what the market pays (found by letting him load on a copy of the sea).
   */
  function scene(seed: number, dialAt: number | 'steady'): { w: World; s: Ship; dest: string; dull: GoodId } | null {
    const w = young(seed);
    const s = grantShip(w, 'auremar', 'steady')!;
    if (dialAt !== 'steady') setDial(w, s.id, 'bold', dialAt);
    s.state = 'docked'; s.portId = s.homePortId; s.destPortId = null; s.pursuerId = null; s.path = [];
    s.merchant!.trip = undefined;
    s.cargo = {};
    s.gold = 6000;
    const here = w.ports[s.portId!];
    for (const g of GOOD_IDS) here.stock[g] = Math.max(here.stock[g], 60);
    // (the harbour his cargo would make most at: there is something he would carry there)
    const dest = tradeOutlook(w, s).sort((x, y) => (y.profit ?? 0) - (x.profit ?? 0))[0].port;
    const v = JSON.parse(JSON.stringify(w)) as World;
    const t = v.ships.find((x) => x.id === s.id)!;
    sailByOrder(v, t, dest, true);
    const dull = GOOD_IDS.find((g) => !t.cargo[g]);
    return dull && GOOD_IDS.some((g) => (t.cargo[g] ?? 0) >= 8) ? { w, s, dest, dull } : null;
  }
  const first = (dialAt: number | 'steady') => { for (const seed of [5, 7, 11, 13, 17, 23]) { const x = scene(seed, dialAt); if (x) return x; } throw new Error('no sea with a dull good'); };

  it('who is careful: the player’s ships with the dial below its rest — nobody else, and not with the dial at rest or high', () => {
    const w = young();
    const mine = grantShip(w, 'auremar', 'steady')!;
    expect(nerveTold(mine)).toBe('low');
    expect(bountyChase(mine)).toBe(0);
    for (const v of [0, 0.2, 0.39]) { setDial(w, mine.id, 'bold', v); expect(bountyChase(mine), String(v)).toBe(0); }
    for (const v of [0.4, 0.5, 0.6, 0.61, 1]) { setDial(w, mine.id, 'bold', v); expect(bountyChase(mine), String(v)).toBe(1); }
    for (const p of ['daring', 'pathfinder', 'provider'] as const) { setStrategy(w, mine.id, p); expect(bountyChase(mine), p).toBe(1); }
    const other = w.ships.find((x) => x.alive && x.kind === 'merchant' && !x.own)!;
    for (const v of [0, 0.2, 0.9]) { other.captain.traits.bold = v; expect(bountyChase(other)).toBe(1); }
    // …and it is said in nerve.ts alone
    for (const f of readdirSync('src/sim').filter((x) => x.endsWith('.ts') && x !== 'nerve.ts')) expect(readFileSync(join('src/sim', f), 'utf8'), f).not.toMatch(/\bWARY\b/);
  });

  it('a captain with the dial at rest loads a good for the bounty that the market alone would not pay for', () => {
    const { w, s, dest, dull } = first(0.5);
    const plain = tradeOutlook(w, s).find((x) => x.port === dest)!.profit!;
    stand(w, dest, dull, 40, 40 * GOOD[dull].basePrice * 4);
    expect(tradeOutlook(w, s).find((x) => x.port === dest)!.profit!).toBeGreaterThan(plain + 200);
    sailByOrder(w, s, dest, true);
    expect(s.cargo[dull] ?? 0).toBeGreaterThanOrEqual(8);
    expect(s.merchant!.trip!.hoped!).toBeGreaterThan(ORDER.told);
    expect(s.decision!.reasons.some((r) => r.key === 'why.orderWary')).toBe(false);
  });

  it('a careful one leaves it ashore, reckons on no bounty for it — and says so', () => {
    const { w, s, dest, dull } = first('steady');
    const plain = tradeOutlook(w, s).find((x) => x.port === dest)!;
    stand(w, dest, dull, 40, 40 * GOOD[dull].basePrice * 4);
    const wary = tradeOutlook(w, s).find((x) => x.port === dest)!;
    // the cargo he would load is the cargo he would have loaded without the order
    expect(wary.profit!).toBeCloseTo(plain.profit!, 6);
    expect(wary.qty).toBe(plain.qty);
    sailByOrder(w, s, dest, true);
    expect(s.cargo[dull] ?? 0).toBe(0);
    expect(s.merchant!.trip!.hoped).toBeUndefined();
    expect(s.decision!.reasons.some((r) => r.key === 'why.order')).toBe(false);
    expect(s.decision!.reasons).toContainEqual(expect.objectContaining({ key: 'why.orderWary', params: { port: dest, good: dull } }));
    // with the rule taken out again (WARY.chase = 1) he loads for it as everyone does
    const again = first('steady');
    WARY.chase = 1;
    stand(again.w, again.dest, again.dull, 40, 40 * GOOD[again.dull].basePrice * 4);
    sailByOrder(again.w, again.s, again.dest, true);
    expect(again.s.cargo[again.dull] ?? 0).toBeGreaterThanOrEqual(8);
  });

  it('a good the market would pay for anyway he loads, and counts its bounty: he is paid like any ship if he is in time', () => {
    const { w, s, dest } = first('steady');
    const v = JSON.parse(JSON.stringify(w)) as World;
    const t = v.ships.find((x) => x.id === s.id)!;
    sailByOrder(v, t, dest, true);
    const good = GOOD_IDS.slice().sort((a, b) => (t.cargo[b] ?? 0) - (t.cargo[a] ?? 0))[0];
    expect(t.cargo[good]!).toBeGreaterThanOrEqual(8);
    stand(w, dest, good, 40, 40 * GOOD[good].basePrice);
    sailByOrder(w, s, dest, true);
    expect(s.cargo[good]!).toBeGreaterThanOrEqual(t.cargo[good]! - 4);
    expect(s.merchant!.trip!.hoped!).toBeGreaterThan(ORDER.told);
    expect(s.decision!.reasons.some((r) => r.key === 'why.order' && r.params?.good === good)).toBe(true);
  });

  it('left to himself he says it too (first after the bounty, if he names one) — and says nothing where his care changed no crate', () => {
    const { w, s, dest, dull } = first('steady');
    stand(w, dest, dull, 40, 40 * GOOD[dull].basePrice * 4);
    s.busyUntil = w.t;
    let left = 400;
    while (s.state === 'docked' && left-- > 0) advance(w, 0.1);
    expect(s.state).toBe('sailing');
    expect(s.cargo[dull] ?? 0).toBe(0);
    const said = s.decision!.reasons.filter((r) => r.key === 'why.orderWary');
    // (whichever road he took: the order's harbour with another cargo, or another harbour he would not have taken)
    expect(said).toHaveLength(1);
    expect(said[0].params).toEqual({ port: dest, good: dull });
    expect(s.decision!.reasons.indexOf(said[0])).toBeLessThanOrEqual(1);
    // an order for a good that lies nowhere near: nothing he would have loaded, nothing to say
    const v = first('steady');
    const here = v.w.ports[v.s.portId!];
    here.stock[v.dull] = 0;
    stand(v.w, v.dest, v.dull, 40, 40 * GOOD[v.dull].basePrice * 4);
    sailByOrder(v.w, v.s, v.dest, true);
    expect(v.s.decision!.reasons.some((r) => r.key === 'why.orderWary')).toBe(false);
  });

  it('it is the careful captain’s alone: a sea without ships of the player’s, and ships with the dial at rest or high, sail the same with the rule in and out', () => {
    const run = (tune: (w: World) => void, chase: number) => {
      const w = createWorld(5);
      advance(w, 24 * 2);
      tune(w);
      ORDER.daily = 1;
      WARY.chase = chase;
      advance(w, 24 * 40);
      WARY.chase = 0;
      return serialize(w);
    };
    const fleets: [string, (w: World) => void][] = [
      ['nobody', () => {}],
      ['daring', (w) => { for (const h of ['auremar', 'tidewick']) grantShip(w, h, 'daring'); }],
      ['at rest', (w) => { for (const [h, v] of [['auremar', 0.4], ['tidewick', 0.6]] as const) setDial(w, grantShip(w, h, 'steady')!.id, 'bold', v); }],
    ];
    for (const [name, tune] of fleets) expect(run(tune, 1) === run(tune, 0), name).toBe(true);
  }, 120000);

  it('the captain’s word, the dial’s and the setting’s descriptions and the news say it, in both languages', () => {
    for (const lang of ['ko', 'en'] as const) {
      const d = lang === 'ko' ? ko : en;
      expect(d['why.orderWary']).toMatch(/\{port\}.*\{good\}/);
      expect(d['own.dial.bold.tip']).toMatch(lang === 'ko' ? /주문/ : /harbour’s order/);
      expect(d['own.strat.steady.tip']).toMatch(lang === 'ko' ? /주문/ : /harbour’s order/);
      expect(d['news.wary.how']).toMatch(/\{bold\}.*\{steady\}/);
    }
    expect(NEWS.find((x) => x.id === 'wary')).toMatchObject({ n: 18 });
  });
});

describe('a harbour’s order: kept and told', () => {
  it('is kept in the save, and a world from before orders opens with none standing', () => {
    const w = young();
    stand(w, 'greywater', 'ore', 40, 800);
    w.ports['greywater'].orderRestUntil = 777;
    const back = deserialize(serialize(w))!;
    expect(back.orders).toEqual(w.orders);
    expect(back.ports['greywater'].orderRestUntil).toBe(777);
    const old = JSON.parse(serialize(w)) as World;
    old.version = 16;
    delete (old as Partial<World>).orders;
    const up = deserialize(JSON.stringify(old))!;
    expect(up.version).toBe(SAVE_VERSION);
    expect(up.orders).toEqual([]);
    advance(up, 24 * 3);
    expect(Array.isArray(up.orders)).toBe(true);
  });

  it('the harbour’s panel, the almanac and the map’s talk lay the order open, in both languages', () => {
    const w = young();
    const o = stand(w, 'greywater', 'ore', 40, 800);
    o.filled = 12;
    o.purse = 560;
    bindWorld(w);
    for (const lang of ['ko', 'en'] as const) {
      setLang(lang);
      const panel = read(inspectorHtml(w, { kind: 'port', id: 'greywater' }, false, newFleetUi()));
      expect(panel).toContain(lang === 'ko' ? '항구의 주문' : "The harbour's order");
      expect(panel).toContain('800');
      expect(panel).toContain(lang === 'ko' ? '아직 28단위 모자람' : '28 crates still wanted');
      expect(panel).toContain(lang === 'ko' ? '한 단위에 20금씩' : '20 gold a crate');
      expect(panel).toContain(lang === 'ko' ? '6일 남음' : '6 days left');
      expect(panel).toContain(lang === 'ko' ? '주문: 광석' : 'Order: Ore');
      expect(panel).not.toMatch(raw);
      // a harbour without one says nothing of orders
      expect(read(inspectorHtml(w, { kind: 'port', id: 'wren' }, false, newFleetUi()))).not.toContain(lang === 'ko' ? '항구의 주문' : "The harbour's order");
      const alm = read(almanacHtml(w, 'trade', null, null as never));
      expect(alm).toContain(lang === 'ko' ? '항구의 주문 1' : "Harbours' orders 1");
      expect(alm).toContain('28 / 40');
      expect(alm).toContain('560');
      expect(alm).not.toMatch(raw);
    }
    w.orders.length = 0;
    setLang('ko');
    expect(read(almanacHtml(w, 'trade', null, null as never))).toContain('지금 걸린 주문이 없습니다');
    setLang('en');
  });

  it('the list of harbours a ship of the player’s may be sent to marks the one where an order stands', () => {
    const w = young();
    const s = grantShip(w, 'auremar', 'steady')!;
    bindWorld(w);
    stand(w, 'greywater', 'ore', 40, 800);
    const ui = newFleetUi();
    ui.destOpen = true;
    for (const lang of ['ko', 'en'] as const) {
      setLang(lang);
      const html = inspectorHtml(w, { kind: 'ship', id: s.id }, false, ui);
      expect(html.match(/class="order-mark"/g)?.length).toBe(1);
      expect(html).toContain(lang === 'ko' ? '주문이 걸려 있습니다: 광석에 웃돈' : 'An order stands here: a reward for Ore');
      expect(read(html)).not.toMatch(raw);
    }
    setLang('en');
  });

  it('every sentence of it reads whole in both languages; the logbook marks the bounty and the late ship; the news has its line', () => {
    const w = young();
    const s = grantShip(w, 'auremar', 'steady')!;
    bindWorld(w);
    const port = w.ports['greywater'];
    stand(w, 'greywater', 'ore', 40, 800);
    w.t += 1;
    claim(w, s, port, 'ore', 12);
    claim(w, s, port, 'ore', 28);
    stand(w, 'greywater', 'ore', 40, 800, 2);
    w.t += 3;
    ORDER.daily = 0;
    dailyOrders(w);
    for (const type of ['ev.orderPaid', 'ev.orderFilled', 'ev.orderLapsed']) expect(events(w, type).length).toBe(1);
    const told = [...events(w, 'ev.orderPaid'), ...events(w, 'ev.orderFilled'), ...events(w, 'ev.orderLapsed'),
      { id: 0, t: w.t, type: 'ev.order', tag: 'port' as const, weight: 2 as const, portId: 'greywater', data: { good: 'ore', qty: 40, gold: 800, days: 6 } },
      { id: 0, t: w.t, type: 'ev.orderLate', tag: 'trade' as const, weight: 1 as const, portId: 'greywater', ships: [s.id], data: { gold: 480 } }];
    s.own!.logbook = [
      { from: 'auremar', to: 'greywater', t: w.t, days: 1.5, goods: { ore: 24 }, sold: 24, spent: 600, got: 900, profit: 780, expected: 700, bounty: 480 },
      { from: 'auremar', to: 'greywater', t: w.t, days: 1.5, goods: { ore: 24 }, sold: 24, spent: 600, got: 500, profit: -100, expected: 700, late: true },
    ];
    for (const lang of ['ko', 'en'] as const) {
      setLang(lang);
      for (const e of told) {
        const line = read(eventHtml(e));
        expect(line).not.toMatch(raw);
        expect(line.length).toBeGreaterThan(20);
      }
      const why = read(tx('why.order', { port: 'greywater', good: 'ore', gold: 480 }));
      expect(why).not.toMatch(raw);
      expect(why).toContain('480');
      const log = read(logbookHtml(s, true));
      expect(log).toContain(lang === 'ko' ? '주문의 웃돈 +480금' : "the order's reward +480 gold");
      expect(log).toContain(lang === 'ko' ? '주문에 한발 늦음' : 'too late for the order');
      expect(log).not.toMatch(raw);
    }
    setLang('en');
    // the game says so itself: the newest line of "what is new"
    const item = NEWS.find((x) => x.id === 'orders')!;
    expect(item.n).toBe(17);
    for (const d of [ko, en] as Record<string, string>[]) {
      expect(d['news.orders']).toBeTruthy();
      expect(d['news.orders.how']).toBeTruthy();
      expect(d['news.orders'] + d['news.orders.how']).not.toMatch(/선단|fleet/i);
    }
  });
});
