// ---------------------------------------------------------------------------
// A sail long unseen: a harbour makes much of a ship that has not been in for a long while.
//
// Measured on 2026-12-18 (scripts/charcheck.ts SETS=dials): a captain of the player's set to 'this road and that'
// (the 'wander' dial at its high end) made a little less in a day than one set to 'the roads he knows' — he strays
// from the best road he can see — and got nothing for it but more of the sea's small finds. The high end of the dial
// was simply the worse choice, as the low end of the 'greed' dial was before regulars (regular.ts).
//
// What a roaming captain does have is harbours he has not been to for a long time. So: a harbour a ship of the
// player's comes into to trade after `days` away (or for the first time) — one whose captain is set to roam —
// turns out for it: for that stay it sells the ship its goods a little cheaper and pays a little more for what it
// brings (news from far off, wares the quay has not seen of late). It is the mirror of the regular's price, and
// like it comes on top of a patron's or kin's price (flag.ts, edgeOf). A captain knows where he has long been away
// from and reckons with it when he chooses a road (merchants.ts), and says so (why.longAway).
//
// Why only a captain set to roam (the dial above 60), and more the higher it stands: as with regulars, given to
// every ship of the player's alike it would pay 'steady' and 'daring' too and move the tenth by which the owner
// decided the side that takes the risk should come out ahead (docs/owner-decisions.md, 2026-12-16). The ready-made
// 'steady' (wander 15) and 'daring' (40) trade exactly as they did.
//
// Promises kept here:
//  - only the player's ships, and no dice: a sea without ships of the player's is the same sea to the last throw;
//  - nothing is asked of the player and nothing can be lost by it: it follows from where the ship sails;
//  - what a long absence is, and what it is worth, is said in this file alone: no other file of the simulation
//    reads own.seen, own.guest, own.bound, own.roamGain or own.roamCalls. To take the rule out again, set ROAM.edge to 0: the
//    landings are still remembered, and nothing else reads them.
// Why 2% and not the 3% it began with (2026-12-23, fifty fresh seas at 3%, SETS=roam): at 3% the high end of the dial
// made what its low end makes (111–114 against 110–111 gold a day; 104–106 without the rule) and 'steady' turned to
// roam made what 'steady' makes — but the ready-made 'pathfinder' came to what 'daring' brings (116–119 against
// 116–117). At 2%, the same price a regular gets, the dial's two ends still meet (see docs/simulation-notes.md).
// The figures are measured by scripts/charcheck.ts (SETS=roam; ROAM='{"edge":0}' before it is the sea without).
// ---------------------------------------------------------------------------
import { clamp } from './rng';
import type { Ship, World } from './types';

export const ROAM = {
  /** a harbour the ship has not come into to trade for this many days (or ever) turns out for it */
  days: 30,
  /** the welcome: the share cheaper the ship buys there for that stay, and dearer it sells — with the 'wander' dial
   *  at `full` or above; less below it, and nothing from `from` downward */
  edge: 0.02,
  from: 0.6,
  full: 0.8,
};

/** how much of the welcome this captain is given, 0..1: by how far the 'wander' dial stands toward 'this road and that' */
export function roams(s: Ship): number {
  if (!s.own) return 0;
  return clamp((s.captain.traits.wander - ROAM.from) / (ROAM.full - ROAM.from), 0, 1);
}

/** the better price this ship is given where it has long been away (0: its captain keeps to the roads he knows) */
export function roamRate(s: Ship): number {
  return ROAM.edge * roams(s);
}

/** when the ship last came into this harbour to trade (hour), or null: never, as far as is remembered */
function lastSeen(s: Ship, portId: string): number | null {
  const seen = s.own?.seen;
  if (!seen || !Object.prototype.hasOwnProperty.call(seen, portId)) return null;
  const t = seen[portId];
  return typeof t === 'number' ? t : null;
}

/** the days since the ship last came into this harbour to trade, as they will be `inHours` from now (null: never) */
export function daysAway(w: World, s: Ship, portId: string, inHours = 0): number | null {
  const t = lastSeen(s, portId);
  return t == null ? null : (w.t + inHours - t) / 24;
}

/** would this harbour count the ship long away, were it to come in `inHours` from now? (Whatever its dial says.) */
export function longAway(w: World, s: Ship, portId: string, inHours = 0): boolean {
  if (!s.own) return false;
  const d = daysAway(w, s, portId, inHours);
  return d == null || d >= ROAM.days;
}

/** is the ship lying in this harbour as a sail long unseen — did it come in so, this stay? */
export function isGuest(s: Ship, portId: string): boolean {
  return !!s.own && s.own.guest?.p === portId;
}

/**
 * The welcome's price for this ship at the harbour (0: none). Without `inHours`: now, lying there — it holds for
 * the stay the ship came in on, and is never more than the dial stood for when the ship put to sea for it (a dial
 * turned up at the quay buys nothing). With `inHours` (for a captain weighing the road): as it would be were the
 * ship to come in after a voyage of so many hours.
 */
export function roamEdge(w: World, s: Ship, portId: string, inHours?: number): number {
  const rate = roamRate(s);
  if (rate <= 0) return 0;
  if (inHours == null) return isGuest(s, portId) ? Math.min(rate, s.own!.guest!.rate) : 0;
  return longAway(w, s, portId, inHours) ? rate : 0;
}

/**
 * The ship puts to sea for a harbour (merchants.ts, depart) on a road reckoned at `inHours`: it is nobody's guest
 * any more, and what its captain could count on for the harbour ahead is kept — the welcome he reckoned his cargo
 * with is the one he gets, should he come in an hour sooner than he thought; and the dial as it stood now is the
 * most the welcome will be worth (else it could be left low while the road is chosen and turned up before landing).
 */
export function noteLeaving(w: World, s: Ship, dest: string, inHours = 0) {
  const o = s.own;
  if (!o) return;
  delete o.guest;
  const rate = roamRate(s);
  const due = longAway(w, s, dest, inHours);
  // (put back to sea for the same harbour after a run for shelter: what was promised first still stands)
  const was = o.bound?.p === dest ? o.bound : null;
  o.bound = { p: dest, rate: was ? Math.min(was.rate, rate) : rate, due: was ? was.due || due : due };
}

/** the ship has come into the harbour it was bound for (merchants.ts, beside regular.ts's noteCall — a run for
 *  shelter is no landing): was it long away? Then, if its captain is one to roam, it is the harbour's guest for
 *  this stay. Remembered either way. */
export function noteLanding(w: World, s: Ship, portId: string) {
  const o = s.own;
  if (!o) return;
  const b = o.bound;
  delete o.bound;
  delete o.guest;
  const rate = Math.min(roamRate(s), b ? (b.p === portId ? b.rate : 0) : roamRate(s));
  if (rate > 0 && (longAway(w, s, portId) || (b?.p === portId && b.due))) {
    o.guest = { p: portId, rate };
    o.roamCalls = (o.roamCalls ?? 0) + 1;
  }
  (o.seen ??= {})[portId] = w.t;
}

/** of these harbours, the ones that would turn out for the ship were it to come in today (whatever its dial says):
 *  those never called at first, then the longest away (for its book) */
export function welcomingPorts(w: World, s: Ship, ids: string[]): string[] {
  const at = (p: string) => lastSeen(s, p) ?? -1;
  return ids.filter((p) => longAway(w, s, p)).sort((a, b) => at(a) - at(b) || (a < b ? -1 : 1));
}

/** how many times this ship has been welcomed as a sail long unseen, and what that has come to in gold */
export function roamGain(s: Ship): number {
  return s.own?.roamGain ?? 0;
}
export function roamCalls(s: Ship): number {
  return s.own?.roamCalls ?? 0;
}

/** the welcome's price came to this much on a call: kept in the ship's own book */
export function noteRoamGain(s: Ship, gold: number) {
  if (s.own && gold > 0) s.own.roamGain = (s.own.roamGain ?? 0) + gold;
}
