// ---------------------------------------------------------------------------
// A price on a pirate's head (2026-12-27 — an old sea's third piece).
//
// Measured before this was written (three fresh seas of 3,000 days): a pirate ship lasts 45–53 days by the median
// and has won one or two raids when she goes — three in four of them taken by the wardens' cutters. But one in
// thirty lives eight months and more and wins twenty, forty, eighty raids (the longest-lived sailed 2,211 days),
// and nothing in the sea said so: the captain who had plundered 70,000 gold was one more black sail, told in the
// same words as the band that put out yesterday.
//
// So when a pirate captain has won `raids` raids (his own: a captain a mutiny put at the helm begins his count that
// day) the Harbour Wardens put a price on the captain's head — gold set aside
// from their own chest — and from that day the sea knows him by a name. Their cutters, choosing a water to
// patrol, are drawn to the one where he last struck; their lookouts know his sails from further off. The tale
// ends as every pirate's does — taken, sunk, lost in a storm, his band broken up or risen against him — and is
// told when it does: how long he was hunted, how many raids he won. The price goes back into the wardens' chest,
// unless a merchantman sank him in a fight: then it is hers (any merchantman's, one of the player's too).
//
// What it is and does is settled here and nowhere else:
//   - `INFAMY.raids` = 0 and nobody is ever named, no gold moves: the sea of 2026-12-26. With it on, no die is
//     thrown here at all (the name is read off the captain's face — or is the one he has already, if the dice
//     that made him gave him an epithet: names.ts) — a sea is die for die what it was until its first price is
//     cried, and after that differs by what the cutters do about him and by the gold that is out of the wardens'
//     chest while the price stands (the chest pays for new cutters and the crown's grants: crew.ts);
//   - the player's call to the wardens comes first: while any water is under their ward no cutter is drawn by a
//     trail (wardens.ts) — the deed does what it did;
//   - the pirate is not made stronger, bolder or richer by his name, and merchants do not treat him otherwise:
//     nothing here reaches a merchant's hull, hold or reckoning (and so nothing reaches the player's ships, but
//     the price, should one of them sink him);
//   - gold is neither made nor lost: the price leaves the wardens' chest on the day it is cried and comes back to
//     it, or goes to the ship that sank him, on the day the tale ends (`fell` — called wherever a pirate can leave
//     the sea or lose his captain: combat.ts, crew.ts);
//   - no other file of the simulation reads `pirate.wanted`. Ask `wantedOf`, `trailIn`, `spotOf`.
// ---------------------------------------------------------------------------
import { emit } from './chronicle';
import { note } from './daybook';
import { epithetOf } from './names';
import type { Ship, Wanted, World } from './types';

export const INFAMY = {
  /** raids won before a price is put on a pirate's head (0 = never: nobody is named, no gold moves, no cutter turns) */
  raids: 20,
  /** so many prices stand at once, and no more */
  atOnce: 2,
  /** the price: so much gold for each raid he has won … */
  price: 40,
  /** … but never more than this share of what the wardens' chest holds that day … */
  chest: 0.25,
  /** … and not cried at all while the chest cannot put up this much (he is named on a later day) */
  least: 300,
  /** a cutter choosing its patrol is drawn to the water of his latest raid, while that raid is no older than so many days … */
  trail: 8,
  /** … by this much (an order to ward a water weighs 1.5, a water in full alarm 3: wardens.ts) */
  pull: 1.2,
  /** a cutter's lookouts know his sails: his distance counts as this much of itself when they scan (1 = like any pirate) */
  spot: 0.75,
  /** the names the sea has for such captains as have none of their own (lang: `byname.N`) */
  names: 16,
};

const DAY = (w: World) => Math.floor(w.t / 24 + 1e-6);

/** the price on this ship's captain, if there is one */
export const wantedOf = (s: Ship): Wanted | undefined => s.pirate?.wanted;

/** the wanted pirates afloat */
export const wantedShips = (w: World): Ship[] => w.ships.filter((s) => s.alive && !!wantedOf(s));

/** is a wanted pirate's trail fresh in this water? — his latest raid was here, and not long ago (for the cutters: wardens.ts) */
export function trailIn(w: World, waterId: string): boolean {
  if (!INFAMY.raids) return false;
  // (the player's ward comes first: a cutter called to a water is not drawn elsewhere by a trail)
  for (const id in w.waters) if (w.waters[id].wardUntil > w.t) return false;
  const day = DAY(w);
  for (const s of w.ships) {
    if (!s.alive || !wantedOf(s)) continue;
    const last = s.pirate!.raids[0];
    if (last && last.water === waterId && day - last.day <= INFAMY.trail) return true;
  }
  return false;
}

/** how near a cutter's lookouts take this pirate to be, against how near he is (wardens.ts) */
export const spotOf = (s: Ship): number => (INFAMY.raids && wantedOf(s) ? INFAMY.spot : 1);

/** the raids this captain has won: the ship's, less those she had won before a mutiny gave her to him */
export const raidsOf = (s: Ship): number => s.stats.raidsWon - (s.pirate?.helmRaids ?? 0);

/** the name the sea gives this captain: read off his face, not the dice — the next one along, if another wanted
 *  captain afloat already bears it. None for a captain who has a name of his own already ("Ossian the Widow" — the
 *  dice gave seven pirates in ten an epithet): he is known by that one, and a second would be one too many */
function bynameOf(w: World, s: Ship): number | undefined {
  if (epithetOf(s.captain.name)) return undefined;
  const taken = new Set(wantedShips(w).map((o) => o.pirate!.wanted!.byname));
  let n = s.captain.portraitSeed % INFAMY.names;
  for (let i = 0; i < INFAMY.names && taken.has(n); i++) n = (n + 1) % INFAMY.names;
  return n;
}

/** this pirate ship's present captain begins his count of raids today (save.ts: a ship of a world from before
 *  captains' own raids were counted, that has had a mutiny — nobody is hunted for raids that may have been another's) */
export function countAfresh(s: Ship) {
  if (s.kind === 'pirate' && s.pirate && s.pirate.helmRaids === undefined) s.pirate.helmRaids = s.stats.raidsWon;
}

/**
 * The end of the day: a pirate who has won enough raids has a price put on his head, if the wardens' chest can put
 * it up and fewer than `atOnce` prices stand. The one with the most raids first. Throws no die.
 */
export function dailyInfamy(w: World) {
  if (!INFAMY.raids) return;
  const chest = w.factions['wardens'];
  if (!chest) return;
  let standing = wantedShips(w).length;
  if (standing >= INFAMY.atOnce) return;
  const due = w.ships
    .filter((s) => s.alive && s.kind === 'pirate' && s.pirate && !s.pirate.wanted && raidsOf(s) >= INFAMY.raids)
    .sort((a, b) => raidsOf(b) - raidsOf(a) || (a.id < b.id ? -1 : 1));
  for (const s of due) {
    if (standing >= INFAMY.atOnce) break;
    const raids = raidsOf(s);
    const price = Math.round(Math.min(INFAMY.price * raids, chest.treasury * INFAMY.chest));
    if (price < INFAMY.least) break;
    chest.treasury -= price;
    const day = DAY(w);
    const byname = bynameOf(w, s);
    s.pirate!.wanted = { day, price, ...(byname === undefined ? {} : { byname }), raids };
    standing++;
    emit(w, {
      type: 'ev.wanted', tag: 'piracy', weight: 3, ships: [s.id], pos: { ...s.pos }, factions: [s.factionId, 'wardens'],
      // (no `byname` in the tale of a captain known by his own name: the sentence without one is chosen by that)
      data: { captain: s.captain.name.en, captainKo: s.captain.name.ko, ...(byname === undefined ? {} : { byname }), price, raids },
    });
  }
}

/** the ways the tale of a wanted pirate ends */
export type Fall = 'captured' | 'fight' | 'storm' | 'disbanded' | 'mutiny';
const FALLS: Fall[] = ['captured', 'fight', 'storm', 'disbanded', 'mutiny'];

/**
 * A pirate has left the sea, or lost his captain: if there was a price on that head, the tale is told and the gold
 * goes where it belongs — to the merchantman who sank him in a fight, and otherwise back into the wardens' chest
 * (a cutter that takes him has done its duty). Nothing happens for a ship with no price on it, so the callers need
 * not ask. Throws no die.
 */
export function fell(w: World, s: Ship, how: string, by?: Ship) {
  const price = s.pirate?.wanted;
  const raids = raidsOf(s);
  // (a crew that has put its captain ashore: the next one's count of raids begins today — the ship's old raids are
  //  not his, and the wardens do not put a price on a man for what another did)
  if (INFAMY.raids && how === 'mutiny' && s.pirate) s.pirate.helmRaids = s.stats.raidsWon;
  if (!price) return;
  delete s.pirate!.wanted;
  // (any other way a band comes to an end — sold up, paid off — is told as a band that broke up)
  const fall: Fall = FALLS.includes(how as Fall) ? (how as Fall) : 'disbanded';
  // (a merchantman who is going down in the same fight takes no price with her: combat.ts sinks the pirate first)
  const prize = fall === 'fight' && !!by && by.alive && by.hull > 0 && by.kind === 'merchant';
  if (prize) {
    by!.gold += price.price;
    by!.stats.profit += price.price;
    // (one of the player's: a stroke of luck in the fleet's book, and the gold reaches the purse the way a ship's gold does)
    note(w, by!, 'finds');
  } else if (w.factions['wardens']) w.factions['wardens'].treasury += price.price;
  emit(w, {
    type: 'ev.wantedEnd', tag: 'piracy', weight: 3, ships: by ? [s.id, by.id] : [s.id], pos: { ...s.pos },
    factions: by ? [s.factionId, by.factionId] : [s.factionId],
    data: {
      captain: s.captain.name.en, captainKo: s.captain.name.ko, ...(price.byname === undefined ? {} : { byname: price.byname }), price: price.price,
      how: FALLS.indexOf(fall), prize: prize ? 1 : 0,
      // (the day of the hunt it ended on: the day the price was cried is the first)
      days: Math.max(0, DAY(w) - price.day) + 1, raids,
    },
  });
}
