// ---------------------------------------------------------------------------
// A festival to come: a town that throws a festival of its own cries it some days ahead, and puts up a bounty for
// its table.
//
// Why: festivals broke out with no warning — nothing on this sea was ever *coming*, and a festival was no captain's
// business until it was already on. And the one race the sea has (orders.ts: a bounty for a shelf long bare) was
// only ever run for bread, ore and timber; the dear goods a bold captain likes best had no stake of their own.
// Meanwhile a town with a full chest spent thousands of gold on its festival and the gold went nowhere.
//
// So a town that would have thrown a festival today (growth.ts: a full chest, and the dice) cries it `ahead` days
// before it begins, pays for it at once as it always did — and of that gold puts up a share as an order for its
// table: the dear good it eats and is shortest of, as much of it as the feast will eat over and above ordinary
// days, at the bounty every order pays (orders.ts). The order stands until the festival begins; what is not
// claimed by then goes back into the chest.
//
// Promises kept here:
//  - when a town's own festival is cried, what its table asks for and when it begins is said in this file alone:
//    no other file of the sim reads `feastAt` (tests/feast.test.ts);
//  - the chest is never the worse for it: the town spends on a festival exactly what it spent before (`feastCost`),
//    the bounty is part of that and not on top of it, and what nobody claims comes back;
//  - with FEAST.ahead at 0 a festival begins on the day it is decided, with no order, and every roll of the dice
//    falls as it did before 2026-12-22. With FEAST.share at 0 festivals are still cried ahead, but ask for nothing;
//  - festivals that are nobody's doing (incidents.ts: one breaks out in a town that is doing well) and the
//    watcher's own (player.ts) come as they always did, unannounced. Only the town's own is planned;
//  - a festival once cried is held: the gold is spent, whatever befalls the town in between.
// The figures are measured by scripts/ordercheck.ts (the 'feast' lines).
// ---------------------------------------------------------------------------
import { emit, fx } from './chronicle';
import { GOOD, GOOD_IDS, PORT } from './data';
import { consRate, prodRate } from './economy';
import { ORDER, cry, orderAt } from './orders';
import type { GoodId, PortState, World } from './types';

export const FEAST = {
  /** a town's own festival is cried this many days before it begins (0 = it begins at once, and asks for nothing) */
  ahead: 5,
  /** a festival lasts this many days */
  lasts: 3,
  /** of the gold the town spends on its festival, no more than this share is put up as a bounty for its table (0 = no order) */
  share: 0.4,
  /** the table asks for this many crates for each crate of the good the town eats on an ordinary day: three days of
   *  feasting at nearly twice the usual appetite (economy.ts) eat 2.7 days' worth more than three ordinary days */
  table: 2.7,
};

/** the clock is a sum of small steps: the day of the feast is reckoned with half an hour to spare (as orders.ts does) */
const SLACK = 0.5;

/** what a town spends on a festival of its own */
export const feastCost = (port: PortState) => 600 + port.pop * 30;

/** has this town cried a festival that has not begun yet? */
export const feastCried = (port: PortState) => port.feastAt !== undefined;

/** hours until the festival this town has cried begins (null if none is cried) */
export function feastIn(w: World, port: PortState): number | null {
  return port.feastAt === undefined ? null : Math.max(0, port.feastAt - w.t);
}

/**
 * What the town would ask for its table, out of `budget` gold: the dear good it eats, does not make enough of
 * itself, and is shortest of today (the one whose price stands highest above its usual) — as many crates as the
 * feast will eat over ordinary days, each paid what every order pays. If the budget does not run to an order worth
 * crying for that one, the next shortest is asked for instead. Nothing if the town eats no such good, or the
 * budget runs to none of them.
 */
export function tableOf(w: World, port: PortState, budget: number): { good: GoodId; qty: number; bounty: number } | null {
  const wanted: { good: GoodId; eats: number; dear: number }[] = [];
  for (const g of GOOD_IDS) {
    if (GOOD[g].cls !== 'luxury') continue;
    const eats = consRate(w, port, g);
    if (eats < ORDER.eats || prodRate(w, port, g) >= eats) continue;
    wanted.push({ good: g, eats, dear: port.price[g] / GOOD[g].basePrice });
  }
  // (dearest first; goods equally dear in the order the sea lists them)
  wanted.sort((a, b) => b.dear - a.dear || GOOD_IDS.indexOf(a.good) - GOOD_IDS.indexOf(b.good));
  for (const x of wanted) {
    const per = GOOD[x.good].basePrice * ORDER.worth;
    const afford = Math.floor(budget / per / 4) * 4;
    const qty = Math.min(ORDER.max, afford, Math.max(ORDER.min, Math.round((x.eats * FEAST.table) / 4) * 4));
    const bounty = Math.round(qty * per);
    if (qty >= ORDER.min && bounty >= ORDER.least) return { good: x.good, qty, bounty };
  }
  return null;
}

/** the festival begins: lanterns, three days of it (longer if one is already on — the town does not hold two at once) */
function hold(w: World, port: PortState) {
  const def = PORT[port.id];
  delete port.feastAt;
  const until = w.t + FEAST.lasts * 24;
  const going = port.festivalUntil > w.t ? w.incidents.find((i) => i.kind === 'festival' && i.portId === port.id) : undefined;
  port.festivalUntil = Math.max(port.festivalUntil, until);
  if (going) { going.endT = Math.max(going.endT, until); return; }
  w.incidents.push({ id: w.nextId++, kind: 'festival', portId: port.id, startT: w.t, endT: until, power: 1 });
  emit(w, { type: 'ev.festival', tag: 'port', weight: 2, portId: port.id, pos: def.dock, data: {} });
  fx(w, { kind: 'festival', pos: def.town, portId: port.id });
}

/**
 * A town decides on a festival of its own (growth.ts has found the chest full and rolled the dice): it is paid for
 * now, cried for `ahead` days hence, and an order for its table is put up out of the gold spent on it.
 */
export function herald(w: World, port: PortState) {
  const cost = feastCost(port);
  if (FEAST.ahead <= 0) {
    port.treasury -= cost;
    hold(w, port);
    return;
  }
  const at = w.t + FEAST.ahead * 24;
  const table = FEAST.share > 0 ? tableOf(w, port, cost * FEAST.share) : null;
  // (the order takes its bounty out of the chest itself; the rest of the festival's gold is spent here: `cost` in all)
  const order = table ? cry(w, port, { ...table, endT: at, why: 'feast' }) : null;
  port.treasury -= cost - (order ? order.bounty : 0);
  port.feastAt = at;
  // (the order's own line says when the festival is; a festival that asks for nothing is told by itself)
  if (!order) emit(w, { type: 'ev.feastSoon', tag: 'port', weight: 2, portId: port.id, pos: PORT[port.id].dock, data: { days: FEAST.ahead } });
}

/** once a day for each harbour (growth.ts): the day a festival was cried for has come */
export function feastDay(w: World, port: PortState) {
  if (port.feastAt !== undefined && w.t >= port.feastAt - SLACK) hold(w, port);
}

/** the order for the table of the festival this town has cried, if one stands */
export function tableOrder(w: World, port: PortState) {
  const o = orderAt(w, port.id);
  return o && o.why === 'feast' ? o : undefined;
}
