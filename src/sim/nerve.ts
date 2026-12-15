// ---------------------------------------------------------------------------
// Nerve: how much a captain of the player's stakes on a voyage.
//
// Until 2026-12-16 the 'bold' dial of the player's ships told almost nothing apart: a captain with the dial at
// nothing and one with it at a hundred made the same in a day, lost money on as many voyages and met the pirates as
// often (scripts/charcheck.ts). And the ready-made 'daring' made a fifth more than 'steady' while losing no oftener:
// the names promised a choice that was not there.
//
// The dial now sets the kind of trade a captain makes, and is meant to leave what he makes in a day about the same:
//  - a careful captain (below 50) sails on fresh news only — harbour talk some days old is taken for little — and
//    keeps a sharp lookout, so that a pirate is made out far off and run from in time. He seldom loses much;
//  - a bold captain (above 50) takes old talk for true, loads crates of the thinnest margin too, and races other
//    ships to a dear market without counting what they carry. His best voyages are the best on the sea, and a fifth
//    of them lose money.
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
   *  of its cost; a bold captain loads at a hundredth) */
  margin: [1, 1, 0.2],
  /** how long harbour talk is trusted: times the usual nine days over which old prices fade from belief */
  trust: [0.4, 1, 3],
  /** how much heed is paid to cargo other ships are already carrying to the same market (times the captain's usual) */
  heed: [1, 1, 0.5],
  /** how far off a pirate closing in is made out (times the usual) */
  lookout: [2, 1, 1],
} as const;
export type NerveKey = keyof typeof NERVE;

/** how far from the middle the dial must stand before a captain's choices are told as careful or bold */
export const NERVE_TOLD = 0.15;

/** the dial as it counts here: the player's own setting, and the middle for every other ship */
const dial = (s: Ship) => (s.own ? clamp(s.captain.traits.bold, 0, 1) : 0.5);

/** one of NERVE's figures for this captain */
export function nerve(s: Ship, k: NerveKey): number {
  const [lo, mid, hi] = NERVE[k];
  const b = dial(s);
  // (the square root: a dial set a little off the middle already tells — 'steady' stands at 30, 'daring' at 88)
  const x = Math.sqrt(Math.abs(b - 0.5) * 2);
  const end = b < 0.5 ? lo : hi;
  return x >= 1 ? end : lerp(mid, end, x);
}

/** is this a captain whose choices are to be told as careful, or as bold? (null: neither — and any ship not the player's) */
export function nerveTold(s: Ship): 'low' | 'high' | null {
  const b = dial(s);
  return b <= 0.5 - NERVE_TOLD ? 'low' : b >= 0.5 + NERVE_TOLD ? 'high' : null;
}

/**
 * How dangerous a water is taken to be by this captain, who believes `heard` of it. A captain of the player's told
 * to go around dangerous waters asks the harbour master as well — the count of the last days' raids there (it rises
 * with every raid and fades by a tenth a day: combat.ts, sim.ts) — and goes by the worse of the two.
 */
export function dangerSeen(w: World, s: Ship, waterId: string, heard: number): number {
  if (!s.own?.rules.shunDanger) return heard;
  return Math.max(heard, w.waters[waterId]?.danger ?? 0);
}
