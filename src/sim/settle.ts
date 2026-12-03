// New settlements: empty shores that fill with people as the years go by.
//
// The rule is meant to be seen and leaned on:
//   - each empty shore looks to the two nearest harbours by sea (its "mothers");
//   - while one of them is crowded and doing well (people ≥ 92% of what its rank can hold,
//     prosperity above 0.55, little unrest) the urge to move on builds, a little every day;
//   - after about six such weeks a few families sail: the mother loses people and some of
//     her chest, and a landing (rank 0) opens with a market of its own;
//   - the sea settles one shore at a time: after each founding the others must wait, longer
//     each time, so the map keeps changing for years instead of filling in one season.
// A watcher who wants a shore settled sooner can feed and build up its mother harbour.
import { emit, fx } from './chronicle';
import { FRONTIER_PORTS, GOOD_IDS, MARKET_PORTS, PORT, openPorts } from './data';
import { CONS_BASE, PROD_BASE, RANK_CAP, refreshPrices, targetStock } from './economy';
import { portPath } from './nav';
import { clamp, gauss } from './rng';
import type { PortDef, PortState, World } from './types';

/** crowded, contented days in a mother harbour before settlers set out (for an ordinary shore) */
export const SETTLE_DAYS = 40;
/**
 * Not every shore tempts people equally, and which one does differs from world to world:
 * in one sea the Far Field is taken first, in another it lies empty for years. (0.55..1.9 × SETTLE_DAYS,
 * fixed by the world's seed so that it needs no place in the save.)
 */
export function settleDays(w: World, siteId: string): number {
  let h = (w.seed | 0) ^ 0x9e3779b9;
  for (let i = 0; i < siteId.length; i++) h = Math.imul(h ^ siteId.charCodeAt(i), 0x85ebca6b);
  h ^= h >>> 15; h = Math.imul(h, 0xc2b2ae35); h ^= h >>> 13;
  const u = (h >>> 0) / 4294967296;
  return Math.round(SETTLE_DAYS * (0.55 + 1.35 * u * u));
}
/** no shore is settled before this day */
export const FIRST_SETTLING = 45;
/** days the sea waits after the n-th founding before the next (n = 1, 2, 3...) */
export const settleGap = (n: number) => 70 + 50 * n;
/** people who leave the mother harbour */
export const SETTLERS = 3;
/** people the new landing begins with (the settlers and those who drift in after them) */
const FIRST_POP = 5.5;

const motherCache: Record<string, string[]> = {};
/** the two founding harbours nearest by sea (never the free anchorage: its people do not plough) */
export function mothersOf(siteId: string): string[] {
  return (motherCache[siteId] ||= MARKET_PORTS.filter((p) => p.kind !== 'haven')
    .map((p) => ({ id: p.id, d: portPath(siteId, p.id).len }))
    .sort((a, b) => a.d - b.d)
    .slice(0, 2)
    .map((x) => x.id));
}

/** is this harbour so full and so comfortable that some of its young will look elsewhere? */
export function overflowing(port: PortState): boolean {
  return !port.vacant && port.pop >= RANK_CAP[port.rank] * 0.92 && port.prosperity > 0.55 && port.unrest < 0.25;
}

export interface SettleOutlook {
  /** 0..1 */
  progress: number;
  mothers: { id: string; ready: boolean }[];
  /** days the sea still waits since the last founding (0 = none) */
  wait: number;
  /** days of crowding still needed if a mother stays ready */
  daysLeft: number;
}

function foundings(w: World): { n: number; lastDay: number } {
  let n = 0;
  let last = -Infinity;
  for (const def of FRONTIER_PORTS) {
    const p = w.ports[def.id];
    if (p && !p.vacant) { n++; last = Math.max(last, (p.foundedT ?? 0) / 24); }
  }
  return { n, lastDay: last };
}

function waitDays(w: World): number {
  const day = w.t / 24;
  const f = foundings(w);
  const earliest = f.n === 0 ? FIRST_SETTLING : f.lastDay + settleGap(f.n);
  return Math.max(0, Math.ceil(earliest - day));
}

/** what the inspector shows for an empty shore */
export function settleOutlook(w: World, siteId: string): SettleOutlook {
  const site = w.ports[siteId];
  const progress = clamp(site.settle ?? 0, 0, 1);
  return {
    progress,
    mothers: mothersOf(siteId).map((id) => ({ id, ready: overflowing(w.ports[id]) })),
    wait: waitDays(w),
    daysLeft: Math.ceil((1 - progress) * settleDays(w, siteId)),
  };
}

function found(w: World, def: PortDef, site: PortState, mother: PortState) {
  site.vacant = false;
  site.settle = 1;
  site.mother = mother.id;
  site.foundedT = w.t;
  site.pop = FIRST_POP;
  site.rank = 0;
  site.rank0 = 0;
  site.rise = 0;
  site.works = 0;
  site.unrest = 0.05;
  site.prosperity = 0.55;
  // good land is why they came, but how good differs from world to world
  site.land = clamp(1.05 + gauss(w) * 0.14, 0.75, 1.4);
  const purse = Math.min(mother.treasury * 0.25, 1200);
  mother.treasury -= purse;
  site.treasury = 300 + purse;
  mother.pop = Math.max(PORT[mother.id].pop * 0.6, mother.pop - SETTLERS);
  // they bring stores for the first weeks, and none of what they hope to sell
  for (const g of GOOD_IDS) {
    // (things nobody here makes or wants still sit at their ordinary price: an empty shelf must not read as a famine)
    site.stock[g] = targetStock(def.id, g) * (PROD_BASE[def.id][g] > 0 ? 0.35 : CONS_BASE[def.id][g] > 0 ? 0.9 : 1);
    site.effort[g] = 1;
    site.history.price[g] = [];
  }
  site.history.pop = [];
  site.history.prosperity = [];
  site.history.unrest = [];
  site.history.trade = [];
  // the mother's friends are the daughter's friends
  for (const f in mother.standing) site.standing[f] = Math.round(mother.standing[f] * 0.5);
  refreshPrices(site);
  // every quay hears of the new landing and what it pays
  const day = Math.floor(w.t / 24);
  for (const other of Object.values(w.ports)) other.news.prices[def.id] = { day, p: { ...site.price } };
  emit(w, { type: 'ev.settled', tag: 'world', weight: 3, portId: def.id, pos: def.dock, data: { mother: mother.id, n: SETTLERS } });
  fx(w, { kind: 'festival', pos: def.town, portId: def.id });
  fx(w, { kind: 'spawn', pos: def.dock, portId: def.id });
}

/** once a day for the whole sea */
export function dailySettling(w: World) {
  const wait = waitDays(w);
  let ready: { def: PortDef; site: PortState; mother: PortState } | null = null;
  for (const def of FRONTIER_PORTS) {
    const site = w.ports[def.id];
    if (!site || !site.vacant) continue;
    // the fullest ready mother is the one whose people go
    let mother: PortState | null = null;
    for (const id of mothersOf(def.id)) {
      const m = w.ports[id];
      if (overflowing(m) && (!mother || m.pop / RANK_CAP[m.rank] > mother.pop / RANK_CAP[mother.rank])) mother = m;
    }
    const before = site.settle ?? 0;
    if (mother) {
      // past 1 it keeps counting, so that the shore that has waited longest is settled first
      site.settle = Math.min(3, before + 1 / settleDays(w, def.id));
      site.mother = mother.id;
      if (before < 0.5 && site.settle >= 0.5) emit(w, { type: 'ev.settleTalk', tag: 'port', weight: 2, portId: mother.id, pos: PORT[mother.id].dock, data: { site: def.id } });
      if (site.settle >= 1 && (!ready || site.settle > (ready.site.settle ?? 0))) ready = { def, site, mother };
    } else site.settle = Math.min(before, 1) * 0.985;
  }
  if (ready && wait === 0) found(w, ready.def, ready.site, ready.mother);
}

/** how many shores have been settled so far */
export function settledCount(w: World): number {
  return openPorts(w).length - MARKET_PORTS.length;
}
