// Slow change: harbours that rise through the ranks (or sink back), new crafts
// that open when a town grows, and houses that may keep more ships as their
// home harbour prospers. This is what makes day 300 different from day 30.
//
// The rules are deliberately few and visible, so that a watcher can learn them
// and lean on them with a deed (raise works, send food) to tip a town over:
//   a harbour rises a rank when, for an unbroken spell (five weeks for a village,
//   eleven for a great city),
//     - it is nearly full (people ≥ 92% of what its rank can hold),
//     - it is doing well (prosperity above 0.55, little unrest), and
//     - its harbour works are kept up to its rank (rank + ½), and
//     - it is a real crossroads: enough trade passes over its quays (60-day average)
//       (and, if a great fire has burnt it, it has put the timber back into its roofs and warehouses: calamity.ts);
//   it sinks a rank when it has long held far fewer people than the rank below could,
//   or when its trade has long been less than half of what earned it the rank.
//   Land and water do not stay the same for ever: each harbour's yield drifts with the
//   seasons, and now and then a new fishing ground is found or an old vein runs thin.
//   The sea can only carry so many great harbours: one jewel, three great cities,
//   six cities. When the seats are taken, a rising town must out-trade the weakest
//   holder, who then steps down. So no two worlds end with the same map.
//   Harbour works cost upkeep, paid from harbour dues: a busy town keeps its works,
//   a quiet one lets them fall into disrepair unless a patron steps in (a house, a
//   generous captain, the crown, or the watcher).
import { emit, fx } from './chronicle';
import { DAYS_PER_SEASON, FACTION, GOOD, GOOD_IDS, PORT, openPorts } from './data';
import { giftsTold, mending, oldName, rebuilt, risen } from './calamity';
import { CONS_BASE, PROD_BASE, RANK_CAP } from './economy';
import { feastCried, feastDay, herald } from './feast';
import { granted } from './master';

export { RANK_CAP };
import { chance, clamp, gauss, pick } from './rng';
import type { GoodId, PortKind, PortState, World } from './types';

/** 0 landing · 1 village · 2 town · 3 city · 4 great city · 5 jewel of the Reach */
export const RANK_MAX = 5;
export const RANK_OF_KIND: Record<PortKind, number> = { village: 1, haven: 1, minor: 2, major: 3, capital: 4, lair: 0 };
/** days of steady good times before a harbour of this rank rises */
export const riseDays = (rank: number) => 20 + 14 * rank;
/** days of steady emptiness before it sinks */
export const FALL_DAYS = 60;
/** harbour works lost per day to weather and neglect when the town cannot pay for upkeep (one level in about ten months) */
export const WORKS_DECAY = 0.0033;
/** gold a day it costs a town to keep up each level of harbour works */
export const UPKEEP = 12;
/** a house may be chartered this many ships beyond its founding fleet */
export const CHARTER_MAX = 4;

/** what the next half level of harbour works costs a town that builds it out of its own chest */
export const worksCost = (port: PortState) => 1500 + 1200 * port.works;
/** harbour works needed to rise from `rank` to the next */
export const worksNeeded = (rank: number) => rank + 0.5;
/** gold of trade a day (60-day average) a harbour must see before it can rise from `rank` */
export const TRADE_NEEDED = [400, 750, 2000, 3500, 5300, Infinity];
/** how many harbours may hold at least this rank at once (index = rank) */
export const SEATS = [99, 99, 99, 6, 3, 1];
/** a challenger must out-trade the weakest holder by this much to take the seat */
export const ECLIPSE = 1.1;

/** gold traded per day over the last two months */
export function tradeOf(port: PortState): number {
  const h = port.history.trade;
  return h.length ? h.reduce((a, v) => a + v, 0) / h.length : 0;
}

/** how much more (or less) a harbour makes than at its founding size */
export function rankFactor(port: PortState): number {
  return clamp(1 + 0.16 * (port.rank - port.rank0), 0.76, 1.8);
}

export interface RankOutlook {
  rank: number;
  cap: number;
  /** each condition for rising, and whether it holds today */
  full: boolean;
  well: boolean;
  built: boolean;
  busy: boolean;
  /** has it put back what a great fire burnt? (true of a town that never burnt: calamity.ts) */
  rebuilt: boolean;
  needPop: number;
  needWorks: number;
  needTrade: number;
  trade: number;
  /** -1..1: how far along toward rising (+) or sinking (-) */
  rise: number;
  /** true when it is losing people fast enough to sink */
  sinking: boolean;
}

/** where a harbour stands on the way to its next rank (also what the inspector shows) */
export function rankOutlook(port: PortState): RankOutlook {
  const cap = RANK_CAP[port.rank];
  const needPop = cap * 0.92; // (calamity.ts FULL says the same: tests/relief.test.ts holds them together)
  const needWorks = worksNeeded(port.rank);
  // (a town winning back the rank a great fire took is asked a little less trade than a newcomer: calamity.ts)
  const needTrade = TRADE_NEEDED[port.rank] * oldName(port);
  return {
    rank: port.rank,
    cap,
    full: port.pop >= needPop,
    well: port.prosperity > 0.55 && port.unrest < 0.25,
    built: port.works >= needWorks,
    busy: tradeOf(port) >= needTrade,
    rebuilt: rebuilt(port),
    needPop,
    needWorks,
    needTrade,
    trade: tradeOf(port),
    rise: port.rise,
    sinking: port.rank > 0 && (port.pop < RANK_CAP[port.rank - 1] * 0.85 || (port.history.trade.length >= 30 && tradeOf(port) < TRADE_NEEDED[port.rank - 1] * 0.5)),
  };
}

/** the good a growing town most wishes it made itself: what has been dearest there for longest */
function wantedCraft(port: PortState): GoodId | null {
  let best: GoodId | null = null;
  let bestScore = 1.12; // only worth a workshop if it has been clearly dear
  for (const g of GOOD_IDS) {
    if (PROD_BASE[port.id][g] > 0 || port.crafts[g]) continue;
    if (CONS_BASE[port.id][g] < 0.3) continue;
    const h = port.history.price[g];
    if (!h.length) continue;
    const avg = h.reduce((a, v) => a + v, 0) / h.length / GOOD[g].basePrice;
    if (avg > bestScore) { bestScore = avg; best = g; }
  }
  return best;
}

function promote(w: World, port: PortState) {
  const def = PORT[port.id];
  port.rank++;
  port.rise = 0;
  port.prosperity = clamp(port.prosperity + 0.06, 0, 1);
  // (a town that has won back the rank a great fire took says so, and how long it was: calamity.ts)
  const again = risen(w, port);
  const helped = again ? giftsTold(port) : 0;
  emit(w, { type: 'ev.rankUp', tag: 'port', weight: 3, portId: port.id, pos: def.dock, data: again ? (helped ? { rank: port.rank, again, relief: helped } : { rank: port.rank, again }) : { rank: port.rank } });
  fx(w, { kind: 'festival', pos: def.town, portId: port.id });
  // a bigger town opens a workshop for something it has long had to buy dear
  if (Object.keys(port.crafts).length < port.rank - port.rank0) {
    const g = wantedCraft(port);
    if (g) {
      const amount = Math.max(4, Math.round(CONS_BASE[port.id][g] * 0.6));
      port.crafts[g] = amount;
      port.effort[g] = 1;
      emit(w, { type: 'ev.craft', tag: 'port', weight: 2, portId: port.id, pos: def.dock, data: { good: g, n: amount } });
    }
  }
  // the house that calls this harbour home is granted another ship
  // (not for a rank won back from a great fire: the fire took no charter, and the return gives none — calamity.ts)
  const f = def.homeFaction ? FACTION[def.homeFaction] : undefined;
  if (f && f.kind === 'merchant' && !again) {
    const fs = w.factions[f.id];
    if (granted(fs) < CHARTER_MAX) {
      fs.charter++;
      emit(w, { type: 'ev.charter', tag: 'faction', weight: 2, portId: port.id, factions: [f.id], pos: def.dock, data: { n: f.crews + fs.charter } });
    }
  }
}

/**
 * Is there room one rank up? If every seat is taken, `rival` is the weakest holder
 * (the one with the least trade among harbours standing exactly on that rank).
 */
export function seatFor(w: World, port: PortState): { free: boolean; rival: PortState | null } {
  const next = port.rank + 1;
  const holders = Object.values(w.ports).filter((p) => !PORT[p.id].hidden && p.rank >= next);
  if (holders.length < SEATS[next]) return { free: true, rival: null };
  // (a town still mending from a great fire is nobody's rival: its seat is not taken from under it — calamity.ts)
  const atRank = holders.filter((p) => p.rank === next && !mending(p)).sort((a, b) => tradeOf(a) - tradeOf(b));
  return { free: false, rival: atRank[0] ?? null };
}

/** a harbour steps down a rank (`quiet`: whoever calls tells the tale itself — an eclipse, a great fire; `keep`:
 *  the home house keeps the charter the rank had earned it — a great fire's way) */
export function demote(w: World, port: PortState, quiet = false, keep = false) {
  const def = PORT[port.id];
  port.rank--;
  port.rise = 0;
  if (!quiet) emit(w, { type: 'ev.rankDown', tag: 'port', weight: 3, portId: port.id, pos: def.dock, data: { rank: port.rank } });
  const f = def.homeFaction ? FACTION[def.homeFaction] : undefined;
  // (what the rank had earned the house is taken back — of what the crown granted it, not of what it has bought
  //  off another house: master.ts `granted`. Found in review: a house holding only bought charters lost them, went
  //  below nothing granted, and was then paid by the crown to take a charter)
  if (!keep && f && f.kind === 'merchant' && w.factions[f.id].charter > 0 && granted(w.factions[f.id]) > 0) w.factions[f.id].charter--;
}

/**
 * Once a day for the whole sea: the slow turning of fortune.
 * At each change of season every harbour's yield wanders a little (and leans back
 * toward the ordinary); a few times in a decade one harbour's fortune turns for good.
 */
export function dailyFortune(w: World) {
  const day = Math.floor(w.t / 24);
  const ports = openPorts(w).map((p) => w.ports[p.id]);
  if (day % DAYS_PER_SEASON === 0) {
    for (const p of ports) p.land = clamp(p.land + gauss(w) * 0.05 + (1 - p.land) * 0.03, 0.6, 1.45);
  }
  if (chance(w, 0.008)) {
    const p = pick(w, ports);
    const boon = chance(w, 0.55);
    const before = p.land;
    p.land = clamp(p.land + (boon ? 0.22 : -0.22), 0.6, 1.45);
    if (Math.abs(p.land - before) > 0.05) {
      emit(w, { type: boon ? 'ev.boon' : 'ev.bane', tag: 'port', weight: 2, portId: p.id, pos: PORT[p.id].dock, data: { good: mainGood(p) } });
    }
  }
}

/** what a harbour is best known for making */
function mainGood(port: PortState): GoodId {
  let best: GoodId = 'fish';
  let most = -1;
  for (const g of GOOD_IDS) {
    const v = (PROD_BASE[port.id][g] + (port.crafts[g] ?? 0)) * GOOD[g].basePrice;
    if (v > most) { most = v; best = g; }
  }
  return best;
}

/** once a day per market harbour, after its ordinary daily bookkeeping */
export function dailyGrowth(w: World, port: PortState) {
  const def = PORT[port.id];
  if (def.hidden || port.vacant) return;
  // quays silt up and cranes rust unless the town can pay for their upkeep out of its harbour dues
  const upkeep = UPKEEP * port.works;
  if (port.treasury >= upkeep) port.treasury -= upkeep;
  else port.works = Math.max(0, port.works - WORKS_DECAY);
  // a festival the town cried some days ago begins today (feast.ts) …
  feastDay(w, port);
  // … and a town with a full chest decides on a festival of its own now and then: paid for now, cried for some days
  // hence, with a bounty for its table (feast.ts — what it costs and what it asks for is said there)
  // (not a town that is mending from a great fire: what is in its chest goes to its quays — calamity.ts)
  if (port.treasury > 5000 + port.pop * 120 && port.festivalUntil < w.t && !feastCried(port) && port.unrest < 0.3 && !mending(port) && chance(w, 0.04)) herald(w, port);
  const o = rankOutlook(port);

  // a thriving, crowded town spends its harbour dues on works of its own
  // (and a town mending from a great fire builds before it is crowded again: it has the chest and not yet the people)
  if ((o.full || mending(port)) && o.well && !o.built && port.works < 5) {
    const cost = worksCost(port);
    if (port.treasury >= cost) {
      port.treasury -= cost;
      port.works = Math.min(5, port.works + 0.5);
      emit(w, { type: 'ev.portWorks', tag: 'port', weight: 2, portId: port.id, pos: def.dock, data: { gold: Math.round(cost) } });
      fx(w, { kind: 'invest', pos: def.town, portId: port.id });
    }
  }

  if (port.rank < RANK_MAX && o.full && o.well && o.built && o.busy && o.rebuilt) port.rise = Math.min(1, Math.max(0, port.rise) + 1 / riseDays(port.rank));
  else if (o.sinking) port.rise = Math.max(-1, Math.min(0, port.rise) - 1 / FALL_DAYS);
  else port.rise *= 0.96;

  if (port.rise >= 1) {
    const seat = seatFor(w, port);
    if (seat.free) promote(w, port);
    else if (seat.rival && tradeOf(port) > tradeOf(seat.rival) * ECLIPSE) {
      // the newcomer has out-traded an old name: one rises, the other steps down
      emit(w, { type: 'ev.eclipsed', tag: 'port', weight: 3, portId: seat.rival.id, pos: PORT[seat.rival.id].dock, data: { rival: port.id, rank: seat.rival.rank - 1 } });
      demote(w, seat.rival, true);
      promote(w, port);
    } else port.rise = 1; // ready, and waiting for a seat
  } else if (port.rise <= -1) demote(w, port);
}
