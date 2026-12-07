// ---------------------------------------------------------------------------
// The shipyard: the player's ships are built for money, and no two come out alike.
//
// Four designs, each good at one thing and poor at another (none is simply the
// better ship). What a harbour's yard would build at this moment is fixed by the
// world's seed, the harbour and how many ships the player has launched so far —
// so the hull shown on the slip is exactly the hull that is launched, and the
// world's own dice are never touched by a look around the yards.
//
// The player is not shown the figures, only three bars (hold, speed, sturdiness)
// and a line such as "a wide hold, but a weak ship".
// ---------------------------------------------------------------------------
import { PORTS } from './data';
import { clamp, hash01 } from './rng';
import type { DesignId, Ship, World } from './types';

export interface Design {
  /** units of cargo */
  hold: number;
  /** world units per hour under full sail */
  speed: number;
  /** damage to the hull (storms, raids) is divided by this */
  sturdy: number;
  crew: number;
  /** price beside the plain trader's */
  price: number;
  /** how far the captain may widen the hold from the ship's own earnings */
  grow: number;
}

/** the plain trader is the ship every player's ship used to be */
export const DESIGNS: Record<DesignId, Design> = {
  /** the ship every crew knows: nothing it is bad at */
  trader: { hold: 84, speed: 13.3, sturdy: 1, crew: 10, price: 1, grow: 108 },
  /** a wide hold on light timbers, and cheap to build */
  hauler: { hold: 112, speed: 13.3, sturdy: 0.85, crew: 10, price: 0.9, grow: 124 },
  /** fast, and dear: a tall rig wants more hands, and the fat cargoes do not fit.
   *  (hold 44 → 52 and speed 14.2 → 14.8 on 2026-12-07: once captains reckoned their cargoes soberly a hold began to
   *  earn its keep, and the old runner earned least of the four while costing most) */
  runner: { hold: 52, speed: 14.8, sturdy: 0.85, crew: 12, price: 1.3, grow: 68 },
  /** heavy timbers that shrug off storms and boarders, and are slow for it */
  stout: { hold: 76, speed: 12.6, sturdy: 1.5, crew: 10, price: 1.15, grow: 100 },
};
export const DESIGN_IDS = Object.keys(DESIGNS) as DesignId[];

/** how far one hull may differ from its design: hold and sturdiness by up to this fraction, speed by a third of it
 *  (so that a runner is always the faster ship, and a plain trader never a slow one) */
export const YARD_SPREAD = 0.09;

/** a hull on the slip: what would be launched if the player paid for it now */
export interface Hull {
  design: DesignId;
  capacity: number;
  baseSpeed: number;
  sturdy: number;
  crew: number;
}

/** -1..1, the same for the same world, harbour, launch count, design and stat */
function grain(w: World, portId: string, design: DesignId, k: number): number {
  const p = Math.max(0, PORTS.findIndex((x) => x.id === portId));
  const d = DESIGN_IDS.indexOf(design);
  const n = Math.imul(w.seed | 0, 0x2545f491) ^ Math.imul(p + 1, 0x9e3779b1) ^ Math.imul(w.player.launched + 1, 0x85ebca6b) ^ Math.imul(d * 4 + k + 1, 0xc2b2ae35);
  return hash01(n) * 2 - 1;
}

/** the hull of this design that this harbour's yard would build now */
export function yardHull(w: World, portId: string, design: DesignId): Hull {
  const d = DESIGNS[design];
  return {
    design,
    // (whole chunks of cargo: a hold of 85 carries no more than one of 84, and the bars should not pretend otherwise)
    capacity: Math.round((d.hold * (1 + YARD_SPREAD * grain(w, portId, design, 0))) / 4) * 4,
    baseSpeed: Math.round(d.speed * (1 + (YARD_SPREAD / 3) * grain(w, portId, design, 1)) * 100) / 100,
    sturdy: Math.round(d.sturdy * (1 + YARD_SPREAD * grain(w, portId, design, 2)) * 100) / 100,
    crew: d.crew,
  };
}

export type BuildStat = 'hold' | 'speed' | 'sturdy';
export const BUILD_STATS: BuildStat[] = ['hold', 'speed', 'sturdy'];

/** 0..1 for a bar: the plain trader's design sits in the middle; 2.5 times the hold, twice the sturdiness or 1.3 times the speed fills it */
function level(x: number, plain: number, full: number): number {
  return clamp(0.5 + 0.5 * Math.log(Math.max(1e-6, x) / plain) / Math.log(full), 0.04, 1);
}

/** the three bars of a hull or a ship: how it compares with the plain trader, never the figures themselves */
export function buildBars(h: { capacity: number; baseSpeed: number; sturdy?: number }): Record<BuildStat, number> {
  const p = DESIGNS.trader;
  return { hold: level(h.capacity, p.hold, 2.5), speed: level(h.baseSpeed, p.speed, 1.3), sturdy: level(h.sturdy ?? 1, p.sturdy, 2) };
}

/**
 * One line about a hull, as a text key: what it is best at and what it is worst at
 * ('own.build.sum.hold.sturdy' = a wide hold, but a weak ship), or only one of the two, or 'even'.
 */
export function buildVerdict(bars: Record<BuildStat, number>): string {
  const sorted = [...BUILD_STATS].sort((a, b) => bars[b] - bars[a]);
  const hi = bars[sorted[0]] > 0.56 ? sorted[0] : null;
  const lo = bars[sorted[2]] < 0.42 ? sorted[2] : null;
  if (hi && lo) return `own.build.sum.${hi}.${lo}`;
  if (hi) return `own.build.sum.hi.${hi}`;
  if (lo) return `own.build.sum.lo.${lo}`;
  return 'own.build.sum.even';
}

/** every line buildVerdict can return (so the tests can ask both languages for each) */
export const VERDICT_KEYS: string[] = [
  'own.build.sum.even',
  ...BUILD_STATS.flatMap((a) => [`own.build.sum.hi.${a}`, `own.build.sum.lo.${a}`, ...BUILD_STATS.filter((b) => b !== a).map((b) => `own.build.sum.${a}.${b}`)]),
];

/** is this a design the yards build? (a name from a save or from the page is not trusted: 'constructor' is not a ship) */
export const isDesign = (id: unknown): id is DesignId => typeof id === 'string' && Object.hasOwn(DESIGNS, id);

/** how far this ship's captain may widen the hold from the ship's earnings (other crews: 150, as ever) */
export function holdLimit(s: Ship): number {
  return s.own && isDesign(s.own.design) ? DESIGNS[s.own.design].grow : 150;
}

/** how much one widening adds to the hold */
export const WIDEN = 12;

/** may the hold be widened once more? One of the player's hulls never passes its design's limit.
 *  (Other crews: while under 150, as ever — their last widening may carry them a little past it.) */
export function canWiden(s: Ship): boolean {
  return s.own ? s.capacity + WIDEN <= holdLimit(s) : s.capacity < 150;
}

/** a hold counts as "sailed full" when no more than this much room was left */
export const PACKED_ROOM = 6;
/** one of the player's captains widens the hold only when at least this share of late sailings left full
 *  (a hold that is never filled only costs upkeep: other crews have not learned this) */
export const PACKED_ENOUGH = 0.35;

/** remember how full the hold was as the ship put to sea (a slow average over the last dozen sailings) */
export function notePacked(s: Ship, units: number) {
  if (!s.own) return;
  s.own.packed = (s.own.packed ?? 0) * 0.88 + (units >= s.capacity - PACKED_ROOM ? 0.12 : 0);
}

/** damage to the hull, after the timbers have had their say (a sturdier ship takes less of it). Returns what was taken. */
export function batter(s: Ship, damage: number): number {
  const hit = damage / clamp(s.sturdy ?? 1, 0.5, 2.5);
  s.hull -= hit;
  return hit;
}
