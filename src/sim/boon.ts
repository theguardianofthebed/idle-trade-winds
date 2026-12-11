// ---------------------------------------------------------------------------
// The two blessings (the owner's direction of 2026-12-04, item G).
//
// Favour gathers by itself, and what it is for is two things, both given to a ship:
//  - tidings:  the captain is told the prices — for some days they know every market as it stands today
//              (not as the harbour talk of some days ago has it);
//  - blessing: ill luck is turned aside — for some days most of the sudden misfortunes that would have struck
//              the ship do not: a storm's blow, hands slipping away in harbour, a mutiny.
// A blessing does NOT make a bad bargain good, and it does not turn away what another captain has decided to
// do: pirates choose, chase and fight a blessed ship exactly as any other. It adds no speed and mends nothing.
//
// (The eight other deeds of player.ts and the petitions are still there: whether they go is the owner's to say.)
// All the figures are in days of the game, like the price of hulls; they want setting again once it is settled
// how fast the world runs while the player is away.
// ---------------------------------------------------------------------------
import { emit } from './chronicle';
import { note } from './daybook';
import { chance } from './rng';
import type { Ship, World } from './types';

/** Favour returns by this much every dawn (up to the most the player can hold: world.player.favorMax) */
export const FAVOR_DAILY = 7;

export const BOON = {
  /** telling a captain the prices: what it costs in Favour, and for how many days the captain knows every market as it stands */
  tidings: { cost: 30, days: 3 },
  /** a blessing: what it costs, how many days it lasts, and the share of sudden misfortunes it turns aside */
  blessing: { cost: 15, days: 6, spare: 0.7 },
};

/** the spirits of a crew whose trouble a blessing has turned aside (hands begin to slip away below 0.2) */
export const CALMED = 0.25;

/** is the ship under a blessing now? */
export const blessed = (w: World, s: Ship) => s.blessedUntil > w.t;
/** has the captain been told the prices (and do they still hold)? */
export const informed = (w: World, s: Ship) => s.insightUntil > w.t;

/**
 * A sudden misfortune is about to strike this ship: does its blessing turn it aside?
 * Call this only once the misfortune has been rolled and would happen (a world in which nobody is blessed must
 * throw exactly the dice it threw before there were blessings). The ship keeps count of what it was spared, and
 * says so in the chronicle at most once a day.
 * `data`: for a storm with a name, { storm, stormKo }.
 */
export function turnsAside(w: World, s: Ship, what: 'storm' | 'crew', data: Record<string, string | number> = {}): boolean {
  if (!blessed(w, s) || !chance(w, BOON.blessing.spare)) return false;
  s.spared++;
  note(w, s, 'spared');
  if (w.t - s.sparedT >= 24) {
    s.sparedT = w.t;
    // (a line in the chronicle, never a banner: a misfortune that did not happen is not news to stop the player for.
    //  A storm without a name is told as a squall.)
    const type = what === 'storm' && !data.storm ? 'ev.luck.squall' : 'ev.luck.' + what;
    emit(w, { type, tag: what === 'storm' ? 'weather' : 'crew', weight: 1, ships: [s.id], pos: { ...s.pos }, factions: [s.factionId], data });
  }
  return true;
}
