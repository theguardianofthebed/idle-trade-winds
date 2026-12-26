// ---------------------------------------------------------------------------
// A harbour's order: a bounty cried for goods its shelves have long been bare of.
//
// Why: a captain who stakes much had no great stake to play for — a dear market is back at its usual price after a
// hold or two (docs/ideas.md, 'the big stake', 2026-12-20) — and the sea had no race in it: nothing that two ships
// could both sail for and only one win. Meanwhile harbours sat on chests of thousands of gold with little to spend
// them on, and some of their shelves stood bare for months (Ember Shoals without timber 200 days in 600, Greywater
// without ore 178: measured 2026-12-21).
//
// So a harbour that has wanted a good and found its shelf bare for days on end sets gold aside out of its chest and
// cries an order: so many crates, so much gold on top of the price, within so many days. The bounty is paid by the
// crate as the goods come in, to whoever brings them, until the order is full; a ship that comes in after that gets
// the price of a market just filled and nothing more. Word of an order goes round the whole sea at once (the
// harbour sends it out; nobody has to chance upon it), every captain reckons with it as he loads (merchants.ts)
// — what is still wanted, less what he knows to be on its way there already — and says so.
//
// A second reason to cry one (2026-12-22, feast.ts): a town that has cried a festival of its own puts up part of
// the gold it spends on it as a bounty for its table — wine, tea, spice, glass — until the day the festival begins.
// Such an order (`why: 'feast'`) is paid, raced for and reckoned with like any other; it differs in three things
// only: the gold is the festival's (which the chest spent before, and nobody got), it does not count among the
// orders for bare shelves (`atOnce` is theirs: a feast must not crowd out a hungry town's cry), and the harbour
// does not rest after it.
//
// A third (2026-12-26, calamity.ts): a town that a great fire has burnt puts up a bounty for the timber it builds
// again with (`why: 'fire'`). The same three things hold of it: the gold is the town's own, it stands beside the
// orders for bare shelves, and the harbour does not rest after it.
//
// What it does not do: mend the bare shelves. A shelf is bare because the whole sea is short of the good; an order
// draws it to this harbour and away from another (measured: as many bare shelf-days with orders as without).
//
// What it costs a captain who loses the race: he has loaded crates for the bounty that the market alone would not
// have paid for (about four crates in ten of those loaded with a bounty in mind), and sells them into a market
// another ship has just filled. Three late ships in ten lose money on the voyage. That is the stake: it is every
// captain's alike — but for a careful captain of the player's (the 'bold' dial below its rest), who loads only
// what the market alone would pay for and takes the bounty on that if he is in time (nerve.ts: the player's
// say in the stake, since 2026-12-21).
//
// Promises kept here:
//  - what an order is, when it is cried, what it pays, when it ends and when a ship was too late for it is said in
//    this file alone. To take the rule out again, set ORDER.atOnce to 0: no order is ever cried, and nothing else
//    here does anything;
//  - the gold is the harbour's own: set aside when the order is cried, paid out of that, and what is left when the
//    order ends goes back into the chest. No gold is made or lost (tests/orders.test.ts);
//  - every ship is paid alike, the player's as any other, and the bounty for a crate is always the same: the usual
//    price of the good (a harbour with a thin chest asks for fewer crates, not for cheaper ones);
//  - cried once a day at most, and an order stands the same number of days whatever the size of the step.
// The figures are measured by scripts/ordercheck.ts.
// ---------------------------------------------------------------------------
import { emit } from './chronicle';
import { GOOD, GOOD_IDS, PORT, openPorts } from './data';
import { consRate, targetStock } from './economy';
import { chance, pick } from './rng';
import type { GoodId, PortOrder, PortState, Ship, World } from './types';

export const ORDER = {
  /** no more orders than this stand on the whole sea at one time (0 = no orders at all) */
  atOnce: 2,
  /** on a day when some harbour would cry one and there is room for it, the chance that one is cried */
  daily: 0.2,
  /** a shelf is bare when the price stands at this many times the usual or more (the ceiling is 2.8) */
  bare: 2.7,
  /** only goods a town eats at least this much of in a day are worth an order to it */
  eats: 0.3,
  /** days on end the shelf must have been bare: bread and fish, and anything else */
  afterStaple: 2,
  after: 5,
  /** the order asks for this share of what the harbour likes to keep in store, but no fewer and no more crates than these */
  fill: 0.6,
  min: 16,
  max: 80,
  /** the bounty: this many times the usual price of each crate, on top of what the market pays … */
  worth: 1,
  /** … out of no more than this share of the harbour's chest (a thin chest asks for fewer crates); a harbour that
   *  cannot put up `least` gold cries nothing. (A payment of `least` or more is also what the chronicle makes a headline of.) */
  chest: 0.15,
  least: 150,
  /** a bounty smaller than this is not worth a word from the captain who reckons on it … */
  told: 40,
  /** … and a ship that reckoned on one and was paid less than this share of it, the order being over, came too late */
  late: 0.5,
  /** an order stands this many days */
  days: 6,
  /** and the same harbour cries no other for this many days after it has ended */
  rest: 30,
};

/** the clock is a sum of small steps and lands a hair before or after the hour meant: an order's day is reckoned
 *  with half an hour to spare, so that it stands `days` days and not one more whenever the sum falls short */
const SLACK = 0.5;

/** the order standing at a harbour, if any (a harbour has one at a time) */
export function orderAt(w: World, portId: string): PortOrder | undefined {
  for (const o of w.orders) if (o.portId === portId) return o;
  return undefined;
}

/** crates still wanted */
export const leftOf = (o: PortOrder) => Math.max(0, o.qty - o.filled);
/** gold paid for each crate */
export const perCrate = (o: PortOrder) => (o.qty > 0 ? o.bounty / o.qty : 0);

/**
 * What a captain may count on at a harbour he would reach `inHours` from now: the good that is paid for, the gold
 * on top of the price for each crate, and how many crates are still wanted. Nothing if no order stands there, or
 * it will have lapsed before he is in.
 */
export function bountyOn(w: World, portId: string, inHours: number): { good: GoodId; per: number; left: number } | null {
  const o = orderAt(w, portId);
  if (!o || w.t + inHours >= o.endT - SLACK) return null;
  const left = leftOf(o);
  return left > 0 ? { good: o.good, per: perCrate(o), left } : null;
}

function close(w: World, o: PortOrder) {
  const port = w.ports[o.portId];
  port.treasury += o.purse;
  o.purse = 0;
  // (a harbour rests after an order for a bare shelf; the table of a feast is no reason to keep a hungry town waiting)
  if (!o.why) port.orderRestUntil = w.t + ORDER.rest * 24;
  w.orders = w.orders.filter((x) => x !== o);
}

/**
 * A harbour cries an order: the gold is set aside out of its chest, and the whole sea hears of it. This is the one
 * place an order is made (the daily round below, for a shelf long bare; feast.ts, for the table of a festival).
 * Nothing is cried — and nothing touched — if orders are switched off, if one already stands at this harbour, if
 * the hour it would lapse is not ahead, or if the chest does not hold the bounty.
 */
export function cry(w: World, port: PortState, ask: { good: GoodId; qty: number; bounty: number; endT: number; why?: 'feast' | 'fire' }): PortOrder | null {
  if (ORDER.atOnce <= 0 || orderAt(w, port.id)) return null;
  if (!(ask.qty > 0) || !(ask.bounty > 0) || !(ask.endT > w.t) || port.treasury < ask.bounty) return null;
  port.treasury -= ask.bounty;
  const o: PortOrder = { id: w.nextId++, portId: port.id, good: ask.good, qty: ask.qty, filled: 0, bounty: ask.bounty, purse: ask.bounty, startT: w.t, endT: ask.endT };
  if (ask.why) o.why = ask.why;
  w.orders.push(o);
  emit(w, { type: o.why === 'feast' ? 'ev.orderFeast' : o.why === 'fire' ? 'ev.orderFire' : 'ev.order', tag: 'port', weight: 2, portId: o.portId, pos: PORT[o.portId].dock, data: { good: o.good, qty: o.qty, gold: o.bounty, days: Math.round((o.endT - w.t) / 24) } });
  return o;
}

/**
 * A ship has sold `q` crates of a good at this harbour (merchants.ts): if an order stands for it, the crates still
 * wanted are paid their bounty. Returns the gold paid (the caller gives it to the ship).
 */
export function claim(w: World, s: Ship, port: PortState, g: GoodId, q: number): number {
  const o = orderAt(w, port.id);
  if (!o || o.good !== g || !(q > 0)) return 0;
  const n = Math.min(q, leftOf(o));
  if (n <= 0) return 0;
  const pay = Math.min(o.purse, perCrate(o) * n);
  o.filled += n;
  o.purse -= pay;
  // (a hold a pirate has been at holds odd parts of a crate: less than half a crate wanting is none wanting)
  const done = leftOf(o) < 0.5;
  emit(w, {
    // (a few crates that happened to be aboard are no headline: the order filled, or a bounty worth the name, is)
    type: done ? 'ev.orderFilled' : 'ev.orderPaid', tag: 'trade', weight: done || pay >= ORDER.least ? 2 : 1, ships: [s.id], portId: port.id, pos: PORT[port.id].dock, factions: [s.factionId],
    data: { good: g, qty: Math.round(n * 10) / 10, gold: Math.round(pay), left: Math.round(leftOf(o)) },
  });
  if (done) close(w, o);
  return pay;
}

/**
 * A ship that reckoned on `hoped` gold of bounty as it loaded (at the hour `since`) is in at the harbour it loaded
 * for, and has been paid `got`: did it come too late? Only if it was paid well short of what it reckoned on *and
 * the order is over* — a ship that pirates left a few crates to has not come late to an order that still wants
 * the rest. An order cried here after the ship loaded is another order (a harbour may cry one for its feast's
 * table the day after one for a bare shelf is filled, and the other way round): the one sailed for is over.
 */
export function tooLate(w: World, portId: string, hoped: number, got: number, since: number): boolean {
  if (hoped < ORDER.told || got >= hoped * ORDER.late) return false;
  const o = orderAt(w, portId);
  return !o || o.startT > since || leftOf(o) < 0.5;
}

/** how many of the last days the shelf of a good has been bare at this harbour, counted back from today */
function bareDays(port: PortState, g: GoodId): number {
  const h = port.history.price[g];
  const floor = ORDER.bare * GOOD[g].basePrice;
  let n = 0;
  for (let i = h.length - 1; i >= 0 && h[i] >= floor - 0.005; i--) n++;
  return n;
}

/** what this harbour would cry an order for today, if anything: the good it misses most, how much, for how much */
export function wantOf(w: World, port: PortState): { good: GoodId; qty: number; bounty: number } | null {
  let good: GoodId | null = null;
  let most = 0;
  for (const g of GOOD_IDS) {
    const eats = consRate(w, port, g);
    if (eats < ORDER.eats) continue;
    const staple = GOOD[g].cls === 'staple';
    if (bareDays(port, g) < (staple ? ORDER.afterStaple : ORDER.after)) continue;
    // bread and fish before anything else; otherwise what the town would spend most on in a day
    const missed = eats * GOOD[g].basePrice * (staple ? 100 : 1);
    if (missed > most) { most = missed; good = g; }
  }
  if (!good) return null;
  // (each crate is paid its usual price again: a chest that cannot pay that for all it would like asks for fewer)
  const per = GOOD[good].basePrice * ORDER.worth;
  const afford = Math.floor((port.treasury * ORDER.chest) / per / 4) * 4;
  const qty = Math.min(ORDER.max, afford, Math.max(ORDER.min, Math.round((targetStock(port.id, good) * ORDER.fill) / 4) * 4));
  const bounty = Math.round(qty * per);
  return qty >= ORDER.min && bounty >= ORDER.least ? { good, qty, bounty } : null;
}

/** once a day (sim.ts): orders whose day has come lapse; and a harbour that has long missed a good may cry a new one */
export function dailyOrders(w: World) {
  for (const o of [...w.orders]) {
    if (w.t < o.endT - SLACK) continue;
    emit(w, { type: 'ev.orderLapsed', tag: 'port', weight: 1, portId: o.portId, pos: PORT[o.portId].dock, data: { good: o.good, qty: o.qty, left: Math.round(leftOf(o)) } });
    close(w, o);
  }
  // (`atOnce` counts the orders for bare shelves: one for a feast's table stands beside them)
  if (w.orders.filter((o) => !o.why).length >= ORDER.atOnce) return;
  const asking: { port: PortState; good: GoodId; qty: number; bounty: number }[] = [];
  for (const p of openPorts(w)) {
    const port = w.ports[p.id];
    if (p.hidden || port.vacant || orderAt(w, p.id) || w.t < (port.orderRestUntil ?? 0)) continue;
    const want = wantOf(w, port);
    if (want) asking.push({ port, ...want });
  }
  // (an order is a rare thing: on most days nobody cries one. Which harbour's it is, the dice say too)
  if (!asking.length || !chance(w, ORDER.daily)) return;
  // (a town short of bread or fish is heard before one short of anything else)
  const hungry = asking.filter((x) => GOOD[x.good].cls === 'staple');
  const a = pick(w, hungry.length ? hungry : asking);
  cry(w, a.port, { good: a.good, qty: a.qty, bounty: a.bounty, endT: w.t + ORDER.days * 24 });
}
