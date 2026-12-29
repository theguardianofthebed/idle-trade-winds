// ---------------------------------------------------------------------------
// The great fire: what moves an old sea's map (2026-12-26).
//
// Measured before this was written (3,000 days, two fresh seas): after day 1,000 or so every seat among the great
// harbours is taken and nothing ever gives one up — not one harbour sank a rank in 6,000 days, the last rose around
// day 1,900, the houses kept the same fleets from day 500 to the end. Growth had rules for rising and none that
// ever came true for falling.
//
// So, rarely, a crowded town burns. A great fire takes a part of its people, half of what lay in its warehouses
// and its harbour works down to what the rank below is built with (two levels at the least), and it costs the town
// its rank — and with the rank the seat it held among the great harbours, which a neighbour that has long stood
// ready may now take (growth.ts: seats, eclipse). The town builds again by the ordinary rules of growth, with three
// things said for it while it mends: its chest goes to its quays and not to feasts, nobody takes the seat it stands
// on, and its old name draws a little trade. Whether it wins its place back is the story of the next year.
//
// Building again takes timber (2026-12-26, second turn). Measured: a burnt town had its quays back in one to three
// days — the chest paid, and "rebuilding" was no story and no ship's business. Now the fire leaves the town so many
// crates of timber to put back into its roofs and warehouses (`wood` for each rank it held); its builders take them
// from the town's own warehouse, a few a day, and it cannot rise again until the last is in. A town that makes
// timber or lies on a timber lane is done in a few weeks; one that ships seldom bring timber to waits — though never
// for ever (`salvage`). And in its first weeks the town puts up a bounty for timber (an order: orders.ts), which
// every captain reckons with like any other.
//
// What it came to (scripts/firecheck.ts, four fresh seas of 3,000 days, beside the same seas with `wood` at 0):
// 30 fires, every town back as before (94–146 days, median 110–122 — as without: the people, not the timber, are what
// a town waits for), the timber all in after 19–47 days (three weeks for a town, seven for the jewel), 21 orders
// cried and every one filled. So on this sea the timber always comes: ships bring it. It did not make timber
// reliably dear at a town that is building (the price there, over the usual: 1.23 before → 1.28 and 1.42 while
// building on two seas, some towns up and some down) — say no such thing on the screen. At half the figures
// (`wood` 30, `saw` 2.5) the same held with fewer orders (17 for 32 fires).
//
// What a great fire is and does is settled here and nowhere else:
//   - `CALAMITY.daily` = 0 and there is none, not a die is thrown, and the sea is the sea of 2026-12-25;
//   - no die is thrown either until a town could burn (none can in a young sea: `apart` days from the world's
//     birth, and only a crowded town of some standing), so a world's first months are what they were;
//   - a town is burnt only from where it stands or above its founding rank: no harbour is ever driven more than one
//     rank below the one it began with, and none twice within `spare` days;
//   - ships are not touched — not a hull, not a hold, not a purse — nor anything of the player's (patronage, a
//     flag, a home harbour's welcome). It is the town's misfortune, and trade's opportunity;
//
// A patron's gift brings the people home (2026-12-29). Measured before this was written (scripts/reliefcheck.ts, six
// towns burnt on day 700): a burnt town was back in 108 days whether the player gave it nothing, one gift or kept
// the first seat there for 6,200 gold (108 / 109 / 112, chance ±3) — it waits some 62 days for its people and then
// its rank's own days of rising, and gold in the chest hastens neither. The one misfortune of the sea that may strike
// the player's own home harbour was the one the purse could do nothing about. Now every gift given while the town is
// winning its rank back (`reliefMost` of them at the most, whoever gives) makes its people return that much faster
// (`relief`): by the town's ordinary rules of growth — the larder still has to feed them — and never past the
// last crate of timber, which the rise waits for as before. Once the people are back a gift is a gift like any
// other (`peopleBack`); and a burnt town takes these gifts even from a patron whose standing is full (fleet.ts:
// canSponsor — found in review: the most devoted patron was the one turned away, for four weeks).
// What it came to (scripts/reliefcheck.ts, 20 fires on three seas): back after 108 days with nothing, 91 with one
// gift, 77 with three; no unrest in any.
//
//   - other files ask `fireOf` / `rebuilding` / `mending` / `risen` / `oldName` / `timberOwed` / `rebuilt`; none
//     reads `port.fire` (`timberAsked` for the screen).
// ---------------------------------------------------------------------------
import { emit, fx } from './chronicle';
import { GOOD, GOOD_IDS, PORT, openPorts } from './data';
import { RANK_CAP, refreshPrices } from './economy';
import { feastCried } from './feast';
import { demote, worksCost, worksNeeded } from './growth';
import { ORDER, cry } from './orders';
import { chance, rand } from './rng';
import type { PortState, World } from './types';

export const CALAMITY = {
  /** the chance, on a day when some town could burn, that one does (0 = no great fire ever, and no die thrown) */
  daily: 0.005,
  /** days from one great fire (or from the world's birth) before the sea can see another */
  apart: 150,
  /** days before the same town can burn again */
  spare: 1500,
  /** only a town of at least this rank burns: a village has no crowded lanes of warehouses … */
  rank: 2,
  /** … and only one that is nearly as full as its rank allows (the share of its rank's room that is taken) */
  crowd: 0.92,
  /** the share of its people a burnt town loses at the least … */
  people: 0.3,
  /** … and it is left with no more than this share of the people its lower rank can hold: it has growing to do
   *  before it can rise again, and how long that takes is for its larder and its trade to say (economy.ts GROWTH) */
  room: 0.8,
  /** the share of every good in its warehouses that burns */
  stock: 0.5,
  /** the levels of harbour works that burn at the least — and never more is left than the lower rank's own number
   *  (a town of five levels is left with one, a great city with three): there is always building to do */
  works: 2,
  /** days the town is spoken of as rebuilding (the mark on the map, the smoke over the roofs) */
  days: 30,
  /** an old name still draws trade: until a burnt town has won its rank back, a rise asks this share of the trade it
   *  asks of a newcomer. (Without it the highest seats, once lost, were seldom won back — a rank lower means fewer
   *  hands at work and so less trade than the rank was first earned with: of the great cities and jewels burnt in
   *  six seas of 3,000 days, most stood a thousand days later with everything but the trade. 1 = no such favour.) */
  name: 0.85,
  /** timber the town must put back into its roofs and warehouses before it can rise again: crates for each rank it
   *  held when it burnt (0 = none is asked, no order is cried, and a fire is what it was on the morning of 2026-12-26) */
  wood: 60,
  /** crates a day its builders take from the town's own warehouse while timber lies there … */
  saw: 6,
  /** … leaving this many on the shelf (little enough: the town's own wants go short while it builds) … */
  keep: 4,
  /** … and crates a day made good without any (stone, salvage, driftwood): no town waits on ships for ever */
  salvage: 0.4,
  /** the bounty the town puts up for timber, once, in its first weeks: out of no more than this share of its chest … */
  chest: 0.25,
  /** … standing this many days (longer than an order for a bare shelf: the need does not pass in a week) */
  cryDays: 10,
  /** a patron's gift while the town is winning its rank back: its people return this much faster for each gift
   *  (0 = a gift does nothing for a burnt town, as until 2026-12-29) … */
  relief: 0.4,
  /** … for this many gifts at the most (the fourth is a gift like any other) */
  reliefMost: 3,
};

/** the share of its rank's room a town must have filled to rise (growth.ts: rankOutlook asks the same) */
const FULL = 0.92;

/** what a burnt town builds with */
const WOOD = 'timber' as const;

/** the great fire a town has had, if any: when, the rank it held, and when it won that rank back */
export const fireOf = (port: PortState) => port.fire;

/** has the town a great fire's loss still to make good? (it stands below the rank it burnt at, and has not won it back) */
export function mending(port: PortState): boolean {
  const f = port.fire;
  return !!f && f.back === undefined && port.rank < f.rank;
}

/** the share of a rank's trade a rise asks of this town: less than all of it while it is winning back what a fire took */
export const oldName = (port: PortState): number => (mending(port) ? CALAMITY.name : 1);

/** the gifts that count toward bringing this town's people home: given since its fire, while it was winning its rank back */
export const reliefGifts = (port: PortState): number => (mending(port) ? Math.min(CALAMITY.reliefMost, port.fire!.gifts ?? 0) : 0);

/** how much faster than otherwise people come to this town (economy.ts multiplies what growth it has by this): more
 *  than 1 only in a town that is winning back what a fire took and has been given gifts since */
export const relief = (port: PortState): number => 1 + CALAMITY.relief * reliefGifts(port);

/** the gifts this town was given while it won its rank back (for the line that tells of its return: growth.ts) */
export const giftsTold = (port: PortState): number => port.fire?.gifts ?? 0;

/** would a gift given today still hasten this town's people? (the screen asks, to say so before the gift is given) */
export const reliefOpen = (port: PortState): boolean =>
  CALAMITY.relief > 0 && mending(port) && (port.fire!.gifts ?? 0) < CALAMITY.reliefMost && !peopleBack(port);

/** has a burnt town the people its next rise asks for again? (from then on a gift hastens nothing, and is not
 *  counted or told as if it did — found in review: a town waiting only on timber was told its people "come home
 *  the sooner") */
export const peopleBack = (port: PortState): boolean => port.pop >= RANK_CAP[port.rank] * FULL;

/** a patron has given this town a gift (fleet.ts: sponsor). True if it counts toward bringing its people home. */
export function relieve(port: PortState): boolean {
  if (!reliefOpen(port)) return false;
  port.fire!.gifts = (port.fire!.gifts ?? 0) + 1;
  return true;
}

/** the timber a burnt town is putting back: crates still to go in, and of how many — null for a town that has
 *  none to put in (never burnt, burnt before timber was asked, or done) */
export function timberOwed(port: PortState): { left: number; of: number } | null {
  const f = port.fire;
  return f && f.wood0 !== undefined && (f.wood ?? 0) > 0 ? { left: f.wood!, of: f.wood0 } : null;
}

/** the crates of timber this town's fire asked for in all (null: never burnt, or burnt before timber was asked) */
export const timberAsked = (port: PortState): number | null => port.fire?.wood0 ?? null;

/** the crates of timber the builders would take off this town's shelf today (0: not building, or the shelf is down
 *  to what the town keeps back). The screen counts it into how long the timber lasts; `dailyMend` takes it. */
export function mendDraw(port: PortState): number {
  const f = port.fire;
  if (!f || !((f.wood ?? 0) > 0)) return 0;
  return Math.max(0, Math.min(CALAMITY.saw, port.stock[WOOD] - CALAMITY.keep, f.wood!));
}

/** has the town put back what its fire burnt? (true of a town that never burnt, and of a fire that asked for no timber) */
export const rebuilt = (port: PortState): boolean => !((port.fire?.wood ?? 0) > 0);

/**
 * Once a day for each harbour (sim.ts): a town with timber still to put in builds. Its builders take what lies in
 * the town's own warehouse — `saw` crates a day at the most, and never the last `keep` — and a little is made good
 * without any; when the last crate is in, the chronicle says so. And once, in its first weeks, the town puts up a
 * bounty for timber out of its chest (orders.ts `cry`: the one place an order is made) — unless its own shelf holds
 * all it needs, or its chest does not run to an order worth crying. Throws no die.
 */
export function dailyMend(w: World, port: PortState) {
  const f = port.fire;
  if (!f || !((f.wood ?? 0) > 0)) return;
  const shelf = mendDraw(port);
  if (shelf > 0) {
    port.stock[WOOD] -= shelf;
    refreshPrices(port);
  }
  f.wood = Math.max(0, f.wood! - shelf - CALAMITY.salvage);
  if (f.wood <= 1e-9) {
    f.wood = 0;
    f.built = w.t;
    emit(w, { type: 'ev.rebuilt', tag: 'port', weight: 2, portId: port.id, pos: PORT[port.id].dock, data: { days: Math.max(1, Math.round((w.t - f.t) / 24)), qty: Math.round(f.wood0 ?? 0) } });
    return;
  }
  if (f.cried || !rebuilding(w, port)) return;
  // (what the town's own shelf will not give it: a timber town cries nothing)
  const short = f.wood - Math.max(0, port.stock[WOOD] - CALAMITY.keep);
  const per = GOOD[WOOD].basePrice * ORDER.worth;
  // (the quays come first: what the next level of harbour works will cost stays in the chest — found in review: the
  // bounty left Brinemoor nine gold, and its quays waited a week for it)
  const quays = port.works < worksNeeded(port.rank) ? worksCost(port) : 0;
  const afford = Math.floor((Math.max(0, port.treasury - quays) * CALAMITY.chest) / per / 4) * 4;
  const qty = Math.min(ORDER.max, afford, Math.round(short / 4) * 4);
  const bounty = Math.round(qty * per);
  if (qty < ORDER.min || bounty < ORDER.least) return;
  if (cry(w, port, { good: WOOD, qty, bounty, endT: w.t + CALAMITY.cryDays * 24, why: 'fire' })) f.cried = true;
}

/** is the town still in the first weeks after a great fire? (the mark on the map and the smoke: screen and chronicle only) */
export function rebuilding(w: World, port: PortState): boolean {
  return !!port.fire && w.t < port.fire.t + 24 * CALAMITY.days;
}

/** is the town still seen to be building again? The first weeks after the fire, and for as long as timber is still
 *  to go in (the chip and the mark on the map: a town 32 days after its fire read "all calm" over "96 crates still
 *  to go in"). The screen only — no rule asks this. */
export const stillBuilding = (w: World, port: PortState): boolean => rebuilding(w, port) || !!timberOwed(port);

/** hour of the last great fire anywhere (0 in a sea that has had none) */
function lastFire(w: World): number {
  let t = 0;
  for (const id in w.ports) t = Math.max(t, w.ports[id].fire?.t ?? 0);
  return t;
}

/** could this town burn today? */
export function tinder(w: World, port: PortState): boolean {
  const def = PORT[port.id];
  if (def.hidden || port.vacant) return false;
  if (port.rank < CALAMITY.rank || port.rank < port.rank0) return false;
  if (port.pop < RANK_CAP[port.rank] * CALAMITY.crowd) return false;
  if (port.fire && w.t < port.fire.t + 24 * CALAMITY.spare) return false;
  // (a town in uproar has trouble enough, and one making ready for a festival, or holding one, keeps what it has cried)
  if (port.unrest > 0.3 || port.festivalUntil > w.t || feastCried(port)) return false;
  return true;
}

/**
 * The great fire itself. Reckons everything first and then lays hands on the town; throws no die.
 * (Exported for tests and the check tools: the sea's own fires come by `dailyCalamity`.)
 */
export function burn(w: World, port: PortState) {
  const def = PORT[port.id];
  const was = port.rank;
  // (never below what the town's daily reckoning would put straight back: economy.ts keeps a town at six tenths of its founding people)
  const floor = Math.min(def.pop * 0.6, RANK_CAP[Math.max(0, was - 1)]);
  const lower = RANK_CAP[Math.max(0, was - 1)];
  const left = Math.max(0, Math.min(Math.max(port.pop * CALAMITY.people, port.pop - lower * CALAMITY.room), port.pop - floor));
  port.pop -= left;
  for (const g of GOOD_IDS) port.stock[g] *= 1 - CALAMITY.stock;
  refreshPrices(port);
  // the rank goes with the quays (quietly: the fire's own line tells it), and with it the seat among the great
  // harbours — but not the home house's charter: a fire neither takes a ship from a house nor, when the town is back,
  // gives it one (found in review: the fall took a charter only if there was one and the return always granted one,
  // so every fire left the house a ship the richer)
  if (port.rank > 0) demote(w, port, true, true);
  port.works = Math.max(0, Math.min(port.works - CALAMITY.works, port.rank));
  port.fire = { t: w.t, rank: was };
  // (what it will take to build again: asked in timber, a few crates a day — `dailyMend`)
  if (CALAMITY.wood > 0) port.fire.wood = port.fire.wood0 = CALAMITY.wood * was;
  emit(w, { type: 'ev.fire', tag: 'port', weight: 3, portId: port.id, pos: def.dock, data: { rank: port.rank, was, left: Math.round(left * 100) } });
  fx(w, { kind: 'fire', pos: def.town, portId: port.id });
}

/** once a day for the whole sea, after everything else of the day */
export function dailyCalamity(w: World) {
  if (CALAMITY.daily <= 0) return;
  if (w.t < lastFire(w) + 24 * CALAMITY.apart) return;
  const ports = openPorts(w).map((p) => w.ports[p.id]).filter((p) => tinder(w, p));
  if (!ports.length) return;
  if (!chance(w, CALAMITY.daily)) return;
  // the greater the town the likelier: more lanes, more lamps, more warehouses wall to wall
  const weight = (p: PortState) => p.rank - CALAMITY.rank + 1;
  let at = rand(w) * ports.reduce((a, p) => a + weight(p), 0);
  let pick = ports[ports.length - 1];
  for (const p of ports) {
    at -= weight(p);
    if (at < 0) { pick = p; break; }
  }
  burn(w, pick);
}

/**
 * A town rises a rank (growth.ts calls this as it does): if that gives back the rank a great fire took, the days it
 * has been since the fire — and the fire is marked as mended. Otherwise 0.
 */
export function risen(w: World, port: PortState): number {
  const f = port.fire;
  if (!f || f.back !== undefined || port.rank < f.rank) return 0;
  f.back = w.t;
  return Math.max(1, Math.round((w.t - f.t) / 24));
}
