// ---------------------------------------------------------------------------
// Regulars: a harbour knows a ship that keeps coming back.
//
// Measured on 2026-12-18 (scripts/charcheck.ts SETS=greed, scripts/callcheck.ts): a captain of the player's set to
// 'near and often' made a tenth less in a day than one set to 'far and fat', and was spared nothing for it — the
// low end of the 'greed' dial was simply the worse choice. Turning the dial harder did not mend it (in this sea the
// margin lies in the distance). What the near captain does have is harbours he keeps coming back to: three calls in
// ten of his are at a harbour he has already called at three times in the twelve days before, against six in a
// hundred for the far captain.
//
// So: a harbour a ship of the player's has come into often of late — one whose captain is set to keep to near
// roads — treats it as a regular — it sells the ship its
// goods a little cheaper and pays a little more for what it brings (as a harbour does for its great patrons:
// patron.ts, and a house's home for its kin: flag.ts). It comes on top of a patron's or kin's price (flag.ts,
// edgeOf): were it only the better of them, a ship would get nothing for its owner's gifts in the very harbours it
// uses daily — the ones where giving was measured to pay (scripts/sponsorcheck.ts).
// A captain knows where he is a regular and reckons with it when he chooses a road (merchants.ts), and says so.
//
// Why only a captain set to 'near and often' (the dial below 40), and more the lower it stands: given to every ship
// of the player's alike it also paid 'steady' (dial 45) more than 'daring' (88), and the tenth by which the owner
// decided the side that takes the risk should come out ahead (docs/owner-decisions.md, 2026-12-16) was gone —
// measured: 117 against 115 gold a day, forty fresh seas. As it is, the dial is what the player turns for it, as
// with nerve.ts: the ready-made 'steady' and 'daring' trade exactly as they did.
//
// Promises kept here:
//  - only the player's ships, and no dice: a sea without ships of the player's is the same sea to the last throw;
//  - nothing is asked of the player and nothing can be lost by it: it follows from where the ship sails;
//  - what regulars are, and what they get, is said in this file alone. To take the rule out again, set
//    REGULAR.edge to 0: the calls are still counted, and nothing else reads them.
//
// Why 2% and not the 3% it began with (2026-12-19, sixty fresh seas, SETS=near): at 3% a ship left on 'steady' with
// only its 'greed' dial turned down to 10 brought the purse what 'daring' does (117 against 117 gold a day; 'steady'
// 104) and was raided the least of all — the careful road paid the bold one's wage. At 2% the low end of the dial
// makes what its middle and its high end make (105 / 105 / 109), and 'steady' turned down to 10 makes 109: a
// little more than 'steady', well short of 'daring'.
// The figures are measured by scripts/charcheck.ts (SETS=greed, near, pair, presets) and scripts/callcheck.ts.
// ---------------------------------------------------------------------------
import { clamp } from './rng';
import type { Ship, World } from './types';

export const REGULAR = {
  /** this many calls at a harbour (the present one counted) … */
  calls: 4,
  /** … within this many days make the ship a regular there */
  days: 12,
  /** the regular's price: the share cheaper the ship buys there, and dearer it sells — with the 'greed' dial at
   *  `full` or below; less above it, and nothing from `from` upward */
  edge: 0.02,
  from: 0.4,
  full: 0.2,
  /** no more calls than this are remembered (a ship makes one or two a day at the very most) */
  keep: 48,
};

/** the calls this ship has made of late at a harbour — as they will be counted `inHours` from now */
export function callsAt(w: World, s: Ship, portId: string, inHours = 0): number {
  const log = s.own?.calls;
  if (!log) return 0;
  const since = w.t + inHours - REGULAR.days * 24;
  let n = 0;
  for (const c of log) if (c.p === portId && c.t >= since) n++;
  return n;
}

/** the ship has come into the harbour it was bound for (merchants.ts — a run for shelter, or back to where it came
 *  from, is no call): remembered */
export function noteCall(w: World, s: Ship, portId: string) {
  const o = s.own;
  if (!o) return;
  const since = w.t - REGULAR.days * 24;
  const log = (o.calls ?? []).filter((c) => c.t >= since);
  log.push({ p: portId, t: w.t });
  o.calls = log.length > REGULAR.keep ? log.slice(-REGULAR.keep) : log;
}

/** how much of a regular's welcome this captain is given, 0..1: by how far the 'greed' dial stands toward 'near and often' */
export function keeps(s: Ship): number {
  if (!s.own) return 0;
  return clamp((REGULAR.from - s.captain.traits.greed) / (REGULAR.from - REGULAR.full), 0, 1);
}

/** the regular's price this ship is given where it is one (0: its captain is not one to keep to his harbours) */
export function regularRate(s: Ship): number {
  return REGULAR.edge * keeps(s);
}

/** is this ship a regular at the harbour? `inHours` (for a captain weighing the road): would it be, were it to come
 *  in after a voyage of so many hours — that call counted, and the calls that will be too old by then not */
export function isRegular(w: World, s: Ship, portId: string, inHours?: number): boolean {
  if (regularRate(s) <= 0) return false;
  return (inHours == null ? callsAt(w, s, portId) : callsAt(w, s, portId, inHours) + 1) >= REGULAR.calls;
}

/** the regular's price for this ship at the harbour (0: it is none there). `inHours`: as isRegular */
export function regularEdge(w: World, s: Ship, portId: string, inHours?: number): number {
  return isRegular(w, s, portId, inHours) ? regularRate(s) : 0;
}

/** the harbours where this ship is a regular now, the most called at first */
export function regularPorts(w: World, s: Ship): string[] {
  const log = s.own?.calls;
  if (!log || regularRate(s) <= 0) return [];
  const seen = [...new Set(log.map((c) => c.p))];
  return seen.filter((p) => isRegular(w, s, p)).sort((a, b) => callsAt(w, s, b) - callsAt(w, s, a) || (a < b ? -1 : 1));
}

/** what the regular's price has come to for this ship, in gold, since it was launched */
export function regularGain(s: Ship): number {
  return s.own?.regularGain ?? 0;
}

/** the regular's price came to this much on a call: kept in the ship's own book */
export function noteRegularGain(s: Ship, gold: number) {
  if (s.own && gold > 0) s.own.regularGain = (s.own.regularGain ?? 0) + gold;
}
