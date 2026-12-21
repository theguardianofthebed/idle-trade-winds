// ---------------------------------------------------------------------------
// Nerve: how much a captain of the player's stakes on a voyage.
//
// Until 2026-12-16 the 'bold' dial of the player's ships told almost nothing apart: a captain with the dial at
// nothing and one with it at a hundred made the same in a day, lost money on as many voyages and met the pirates as
// often (scripts/charcheck.ts). And the ready-made 'daring' made a tenth to a fifth more than 'steady' while losing
// no oftener: the names promised a choice that was not there.
//
// The dial now sets the kind of trade a captain makes. The owner's word (2026-12-16): the side that takes the risk
// should make a little more — were the purse filled alike either way, nobody would have cause to stake high.
//  - a careful captain (below 40) trusts harbour talk some days old less, and keeps a sharp lookout, so that a
//    pirate is made out far off and run from in time. One voyage in ten loses money, and seldom much;
//  - a bold captain (above 60) loads crates of the thinnest margin too (old talk he trusts as anyone does). He
//    carries a third as much again; one voyage in seven loses money, and loses more — and for that he brings the
//    purse some 5–10% more in a day, once the ship has found its feet (a new ship with little coin is set back for long by a
//    loss on a high stake). (For some hours of 2026-12-16 a bold captain also took less heed of what other ships
//    carried to the same market: that made him lose oftener and left him no better off than a careful one, and
//    was taken out again when the owner asked that risk be paid.)
//  - between 40 and 60 the dial is at rest: nothing is changed.
//  - and since 2026-12-21, a harbour's order (orders.ts): every captain reckons the bounty into his cargo, and loads
//    crates for it that the market alone would not pay for — which is what a ship that comes in too late loses by.
//    A careful captain does not: he loads only what the market would pay for anyway, and takes the bounty on those
//    crates if he is in time (WARY). The player had no say in that stake before; this is the say.
// One switch belongs with it: a captain told to go around dangerous waters now asks the harbour master which waters
// those are (the raids of the last days), and no longer goes by hearsay alone. Until then the switch cost a tenth of
// the ship's earnings and kept no pirate away.
//
// Only the player's ships: every other captain reckons as before, and a sea without ships of the player's is the
// same sea to the last throw of the dice. Everything here is something the player chose by turning the dial.
// What the dial does is said in this file alone; the figures are measured by scripts/charcheck.ts.
// ---------------------------------------------------------------------------
import { clamp, lerp } from './rng';
import type { Ship, World } from './types';

/**
 * Three figures each: with the dial at 0, at 50 and at 100 — each a multiple of what every other captain goes by, so
 * the middle one is 1 and a ship with the dial at 50 trades exactly as before.
 */
export const NERVE = {
  /** the margin a crate must promise before it is loaded: times the usual (merchants.ts, CARGO.margin — a twentieth
   *  of its cost; a bold captain loads at a fortieth) */
  margin: [1, 1, 0.5],
  /** how long harbour talk is trusted: times the usual nine days over which old prices fade from belief (a careful
   *  captain's doubt; a bold one trusts it as anyone does — see the header for why not longer) */
  trust: [0.4, 1, 1],
  /** how far off a pirate closing in is made out (times the usual) */
  lookout: [2, 1, 1],
} as const;
export type NerveKey = keyof typeof NERVE;

/**
 * A harbour's bounty and a careful captain of the player's: the share of it he counts when he asks whether a crate
 * is worth loading at all (every other captain counts all of it). At 0 he loads no crate for the bounty's sake — to
 * take the rule out again, set it to 1.
 */
export const WARY = { chase: 0 };

/** the dial rests within this much of the middle: there it does nothing, and beyond it a captain's choices are
 *  told as careful or bold. ('pathfinder' stands at 60 and 'provider' at 55: both trade as they always did.) */
export const NERVE_REST = 0.1;

/** the dial as it counts here: the player's own setting, and the middle for every other ship */
const dial = (s: Ship) => (s.own ? clamp(s.captain.traits.bold, 0, 1) : 0.5);
/** how far beyond its rest the dial stands, 0..1 */
const beyond = (b: number) => clamp((Math.abs(b - 0.5) - NERVE_REST) / (0.5 - NERVE_REST), 0, 1);

/** one of NERVE's figures for this captain */
export function nerve(s: Ship, k: NerveKey): number {
  const [lo, mid, hi] = NERVE[k];
  const b = dial(s);
  const x = beyond(b);
  if (x <= 0) return mid;
  const end = b < 0.5 ? lo : hi;
  // (the cube root: a dial once out of its rest soon tells — 'steady' stands at 30, 'daring' at 88, and both are
  //  well on the way to their end)
  return x >= 1 ? end : lerp(mid, end, Math.cbrt(x));
}

/** is this a captain whose choices are to be told as careful, or as bold? (null: neither — the dial is at rest, as
 *  it is for any ship not the player's.) The dial acts exactly where the captain says so. */
export function nerveTold(s: Ship): 'low' | 'high' | null {
  const b = dial(s);
  return beyond(b) <= 0 ? null : b < 0.5 ? 'low' : 'high';
}

/**
 * How much of a harbour's bounty this captain counts in asking whether a crate is worth its room (merchants.ts):
 * all of it, but for a careful captain of the player's (who says so: 'why.orderWary').
 */
export const bountyChase = (s: Ship): number => (nerveTold(s) === 'low' ? WARY.chase : 1);

/**
 * How dangerous a water is taken to be by this captain, who believes `heard` of it. A captain of the player's told
 * to go around dangerous waters asks the harbour master as well — the count of the last days' raids there (it rises
 * with every raid and fades by a tenth a day: combat.ts, sim.ts) — and goes by the worse of the two.
 */
export function dangerSeen(w: World, s: Ship, waterId: string, heard: number): number {
  if (!s.own?.rules.shunDanger) return heard;
  return Math.max(heard, w.waters[waterId]?.danger ?? 0);
}
