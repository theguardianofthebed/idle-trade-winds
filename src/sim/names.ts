// ---------------------------------------------------------------------------
// One name for each of the old sea's people (2026-12-30).
//
// A sea that has run for years has had hundreds of captains, drawn from thirty-odd given names and two dozen family
// names: two captains afloat on the same day bore the same full name now and then, and so did a captain and the
// master of a house. And a pirate the dice had already called "Ossian the Widow" was given a second name on the day
// the wardens put a price on his head.
//
// What is settled here:
//   - a new captain (world.ts `makeCaptain`, succession.ts for a mate of the old captain's kin) and a master from the
//     counting-house (master.ts `stranger`) do not take the full name of anybody living: the captain of a ship
//     afloat, the master of a house and those before him it remembers, an old captain a house keeps in mind (`livingNames`: master.ts, which alone
//     reads the houses' people). The dead and the forgotten leave their names free;
//   - NOT A DIE IS THROWN OR SKIPPED for it. The dice pick as they always did; if the name they give is borne, the
//     family name (a pirate's epithet; for kin, the given name) is the next along its list that makes a free one.
//     Nothing in the simulation turns on a name — but one sentence does: a mate who bears the old captain's
//     family name is told as his kin (succession.ts), and that is read off the name he ends with;
//   - `NAMES.apart` = false and names are what the dice give, as before;
//   - a name the player gives a captain is the player's affair: it is not checked, and the sea's later captains
//     keep clear of it like any other.
// ---------------------------------------------------------------------------
import { PIRATE_EPITHETS } from './data';
import type { LText } from './types';

export const NAMES = {
  /** the living do not share a full name (false = names as the dice give them, as before 2026-12-30 — the same sea
   *  die for die either way: only who is called what differs) */
  apart: true,
};

/** the epithet in a pirate captain's name ("Ossian the Widow" · "과부 오시안"), if the dice gave him one: he is
 *  known by it, and the sea gives him no second name (infamy.ts). Read off the name itself, so a captain of an old
 *  save is told the same way */
export const epithetOf = (name: LText): LText | undefined =>
  PIRATE_EPITHETS.find((ep) => name.en.endsWith(' ' + ep.en) && name.ko.startsWith(ep.ko + ' '));

/**
 * The first name nobody bears among `make(at)`, `make(at + 1)` … round a list of `n` — and `make(at)`, the one the
 * dice gave, if every one of them is borne (or `skip`ped). Throws no die.
 */
export function freeName(taken: Set<string>, at: number, n: number, make: (i: number) => LText, skip?: (i: number) => boolean): LText {
  if (!NAMES.apart) return make(at);
  for (let k = 0; k < n; k++) {
    const i = (at + k) % n;
    if (skip?.(i)) continue;
    const name = make(i);
    if (!taken.has(name.en) && !taken.has(name.ko)) return name;
  }
  return make(at);
}
