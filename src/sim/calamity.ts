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
// What a great fire is and does is settled here and nowhere else:
//   - `CALAMITY.daily` = 0 and there is none, not a die is thrown, and the sea is the sea of 2026-12-25;
//   - no die is thrown either until a town could burn (none can in a young sea: `apart` days from the world's
//     birth, and only a crowded town of some standing), so a world's first months are what they were;
//   - a town is burnt only from where it stands or above its founding rank: no harbour is ever driven more than one
//     rank below the one it began with, and none twice within `spare` days;
//   - ships are not touched — not a hull, not a hold, not a purse — nor anything of the player's (patronage, a
//     flag, a home harbour's welcome). It is the town's misfortune, and trade's opportunity;
//   - other files ask `fireOf` / `rebuilding` / `mending` / `risen` / `oldName`; none reads `port.fire`.
// ---------------------------------------------------------------------------
import { emit, fx } from './chronicle';
import { GOOD_IDS, PORT, openPorts } from './data';
import { RANK_CAP, refreshPrices } from './economy';
import { feastCried } from './feast';
import { demote } from './growth';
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
};

/** the great fire a town has had, if any: when, the rank it held, and when it won that rank back */
export const fireOf = (port: PortState) => port.fire;

/** has the town a great fire's loss still to make good? (it stands below the rank it burnt at, and has not won it back) */
export function mending(port: PortState): boolean {
  const f = port.fire;
  return !!f && f.back === undefined && port.rank < f.rank;
}

/** the share of a rank's trade a rise asks of this town: less than all of it while it is winning back what a fire took */
export const oldName = (port: PortState): number => (mending(port) ? CALAMITY.name : 1);

/** is the town still in the first weeks after a great fire? (the mark on the map and the smoke: screen and chronicle only) */
export function rebuilding(w: World, port: PortState): boolean {
  return !!port.fire && w.t < port.fire.t + 24 * CALAMITY.days;
}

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
