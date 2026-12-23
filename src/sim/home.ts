// ---------------------------------------------------------------------------
// The harbour's own ship: a home harbour makes much of a ship that keeps coming home.
//
// Measured on 2026-12-18 and again on 2026-12-24 (scripts/charcheck.ts SETS=dials, SETS=honor): the 'honor' dial
// ("his own way ↔ home and neighbours") changed next to nothing a player could see. Turned all the way up, a ship
// of the player's made one call in five at its home harbour instead of one in seven, stood by a neighbour under
// attack about once in three hundred days, and brought the purse what it brought turned all the way down. It was
// the last of the four dials that could be left anywhere.
//
// So: a ship of the player's whose captain is set to hold to home (the dial above 60) and that comes into its home
// harbour to trade — the harbour it was launched in — is that harbour's own ship for the stay: it buys there a
// little cheaper and sells a little dearer (as a harbour does for its regulars: regular.ts, and for a sail long
// unseen: roam.ts). And such a captain feels the pull of home the more the longer he has been away, so the ship
// does come home: it is a ship of that harbour, which the low end of the dial is not.
//
// The price comes on top of a patron's or kin's (flag.ts, edgeOf), as the regular's and the long-absent sail's do.
// Of those three — the ship's own doing — only one is paid in a harbour: at home, the home harbour's price if it is
// at least what the others would come to (flag.ts, ownEdges). A ship cannot be made much of twice over for coming
// in to the same quay.
//
// Why only a captain set to hold to home, and more the higher the dial stands: as with regular.ts and roam.ts, the
// ready-made 'steady' (dial 60), 'daring' (30) and 'pathfinder' (50) must trade exactly as they did — the tenth by
// which the owner decided the side that takes the risk should come out ahead (docs/owner-decisions.md, 2026-12-16)
// rests on it. The ready-made 'provider' (94) is the setting this is for.
//
// Promises kept here:
//  - only the player's ships, and no dice: a sea without ships of the player's is the same sea to the last throw,
//    and so is a sea whose ships of the player's have the dial at 60 or below;
//  - nothing is asked of the player: it follows from where the ship sails (and the pull changes where that is —
//    measured not to cost the ship anything: see the figures in docs/simulation-notes.md, "모항의 배");
//  - the price is for the stay the ship came in on, and never more than the dial stood for when it put to sea for
//    home (else the dial could be left low while the road is chosen and turned up at the quay: found in roam.ts);
//  - what a home harbour does for its own ship is said in this file alone. To take the rule out again, set
//    HOME.edge and HOME.pull to 0: the homecomings are still remembered, and nothing else reads them.
//
// Why 1% and not the regular's 2%, and why the pull stands at 60 (2026-12-24, forty fresh seas — the tables are in
// docs/simulation-notes.md, "모항의 배"): the regular's price and the long-absent sail's make up for what their end
// of a dial costs; this one makes up for nothing, since the high end of 'honor' cost nothing. At 2% a ship left on
// 'steady' with 'honor', 'greed' and 'wander' all turned to their paying ends came to what 'daring' makes (115
// against 117 gold a day) — the careful road paid the bold one's wage. At 1%, with only one of the three paid on a
// quay, it makes 108–110 ('steady' 107, 'daring' 116), and the two ends of the dial make the same within the
// scatter (111 against 111–115). The pull was measured to cost a ship nothing (it sets where the ship sails, not
// what it makes): at 60 a captain all the way up makes one voyage in three for home, against one in six all the
// way down; at 120 the ready-made 'provider' came too near to 'daring' for comfort on one set of seas.
// The figures are measured by scripts/charcheck.ts (SETS=honor, with HOMESHIP='{"edge":0,"pull":0}' SETS=honorlow
// before it for the same seas without the rule).
// ---------------------------------------------------------------------------
import { clamp } from './rng';
import type { Ship, World } from './types';

export const HOME = {
  /** the home harbour's price: the share cheaper its own ship buys there, and dearer it sells — with the 'honor'
   *  dial at `full` or above; less below it, and nothing from `from` downward */
  edge: 0.01,
  from: 0.6,
  full: 0.8,
  /** the pull of home on such a captain when he chooses a road: this much (in the gold-a-day his roads are scored
   *  in) once he has been away `longing` days or more, growing evenly from nothing on the day he left */
  pull: 60,
  longing: 10,
  /** the captain says that home draws him once the pull has grown to this much (roads score a couple of hundred;
   *  a novelty is told from 8) */
  told: 20,
};

/** how much of a home harbour's welcome this captain is given, 0..1: by how far the 'honor' dial stands toward 'home and neighbours' */
export function holds(s: Ship): number {
  if (!s.own) return 0;
  return clamp((s.captain.traits.honor - HOME.from) / (HOME.full - HOME.from), 0, 1);
}

/** the better price this ship is given at home (0: its captain goes his own way) */
export function homeRate(s: Ship): number {
  return HOME.edge * holds(s);
}

/** is the ship lying in its home harbour as the harbour's own — did it come home to trade, this stay? */
export function isHome(s: Ship, portId: string): boolean {
  return !!s.own && !!s.own.athome && portId === s.homePortId;
}

/**
 * The home harbour's price for this ship at the harbour (0: none — it is not its home, or its captain is not one
 * to hold to it). Without `inHours`: now, lying there — it holds for the stay the ship came home on, and is never
 * more than the dial stood for when the ship put to sea for home. With `inHours` (for a captain weighing the
 * road): as it would be were the ship to come in after a voyage.
 */
export function homeEdge(_w: World, s: Ship, portId: string, inHours?: number): number {
  if (!s.own || portId !== s.homePortId) return 0;
  const rate = homeRate(s);
  if (rate <= 0) return 0;
  if (inHours == null) return s.own.athome ? Math.min(rate, s.own.athome.rate) : 0;
  return rate;
}

/** the days since the ship last lay in its home harbour as the harbour's own or was launched there (0 while it lies there) */
export function daysFromHome(w: World, s: Ship): number {
  const o = s.own;
  if (!o) return 0;
  if (s.state === 'docked' && s.portId === s.homePortId) return 0;
  return Math.max(0, (w.t - (o.homeT ?? w.t)) / 24);
}

/**
 * The pull of home on this captain as he weighs a road to `dest` (merchants.ts): nothing unless that is his home
 * harbour and he is one to hold to it; then the more the longer he has been away, up to HOME.pull. In the same
 * coin his roads are scored in. No dice.
 */
export function homePull(w: World, s: Ship, dest: string): number {
  if (!s.own || dest !== s.homePortId || HOME.pull <= 0) return 0;
  const k = holds(s);
  if (k <= 0) return 0;
  return HOME.pull * k * clamp(daysFromHome(w, s) / HOME.longing, 0, 1);
}

/** does the pull of home weigh enough with this captain, on the road to `dest`, for him to say so? */
export function pullTold(w: World, s: Ship, dest: string): boolean {
  const pull = homePull(w, s, dest);
  return pull > 0 && pull >= HOME.told;
}

/**
 * The ship puts to sea for a harbour (merchants.ts, depart): it lies at home no longer, and if it is bound for
 * home the dial as it stood now is the most the home harbour's price will be worth when it is in. A ship that puts
 * to sea for another harbour is promised nothing at home: should it be turned for home on the way (an order of the
 * player's at sea does not pass through `depart`), it comes in as a caller like any other — else the dial could
 * be left low for the choice of road and turned up with the helm (found in review).
 */
export function noteHomeLeaving(w: World, s: Ship, dest: string) {
  const o = s.own;
  if (!o) return;
  if (s.portId === s.homePortId) o.homeT = w.t;
  delete o.athome;
  const rate = dest === s.homePortId ? homeRate(s) : 0;
  // (put back to sea after a run for shelter, the voyage still the same: no more than what was promised first)
  o.homing = { rate: o.homing ? Math.min(o.homing.rate, rate) : rate };
}

/** the ship has come into a harbour it was not bound for and its voyage ends there (merchants.ts — driven in, and
 *  nothing aboard to carry on with): whatever it was promised for that voyage is over. The next putting to sea
 *  begins anew. */
export function noteHomeAstray(s: Ship) {
  if (s.own) delete s.own.homing;
}

/** what the home harbour's price will be worth to this ship when next it comes home to trade: on the way home
 *  now, what it was promised on putting to sea (0 if it put to sea for another harbour and was turned); else
 *  what the dial stands for (for the ship's book) */
export function homeDue(s: Ship): number {
  const o = s.own;
  if (!o) return 0;
  const rate = homeRate(s);
  if (s.state !== 'docked' && s.destPortId === s.homePortId) return Math.min(rate, o.homing?.rate ?? 0);
  return rate;
}

/** the ship has come into the harbour it was bound for (merchants.ts, beside regular.ts's noteCall — a run for
 *  shelter is no landing): if that is home and its captain is one to hold to it, it is the harbour's own ship for
 *  this stay. */
export function noteHomeLanding(w: World, s: Ship, portId: string) {
  const o = s.own;
  if (!o) return;
  const b = o.homing;
  delete o.homing;
  delete o.athome;
  if (portId !== s.homePortId) return;
  o.homeT = w.t;
  // (it gets what it was promised when it put to sea for home, and no more than the dial stands for now; a ship
  //  that did not put to sea for home — turned on the way — was promised nothing)
  const rate = Math.min(homeRate(s), b ? b.rate : 0);
  if (rate > 0) {
    o.athome = { rate };
    o.homeCalls = (o.homeCalls ?? 0) + 1;
  }
}

/** how many times this ship has come home as its harbour's own, and what that has come to in gold */
export function homeGain(s: Ship): number {
  return s.own?.homeGain ?? 0;
}
export function homeCalls(s: Ship): number {
  return s.own?.homeCalls ?? 0;
}

/** the home harbour's price came to this much on a call: kept in the ship's own book */
export function noteHomeGain(s: Ship, gold: number) {
  if (s.own && gold > 0) s.own.homeGain = (s.own.homeGain ?? 0) + gold;
}
