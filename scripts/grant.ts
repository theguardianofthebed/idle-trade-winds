// For the check scripts and the tests: put one of the player's ships on the water without waiting for the purse.
// Exactly the gold the hull costs is put into the purse first, so the purse is no fuller afterwards than before.
// (The player has no such gift: after the first ship, every hull is paid for with what the ships have earned.)
import { OWN_FACTION } from '../src/sim/data';
import { launchCost, launchOwn } from '../src/sim/fleet';
import type { DesignId, OwnPreset, Ship, World } from '../src/sim/types';

export function grantShip(w: World, portId: string, strategy: OwnPreset = 'steady', design: DesignId = 'trader'): Ship | null {
  w.factions[OWN_FACTION].treasury += launchCost(w, design).gold;
  const s = launchOwn(w, portId, 'gold', strategy, design);
  if (!s) w.factions[OWN_FACTION].treasury -= launchCost(w, design).gold;
  return s;
}

/**
 * The same for a sea of many players (scripts/crowdcheck.ts): the game knows one player with five ships at most,
 * so the ships already afloat are kept out of the yard's sight while the next one is launched — every ship is then
 * somebody's first, at the first ship's price. All of them share the one purse and the one name (there is no second
 * player in the simulation yet): what this tells is how the sea bears the ships, not how many purses fare.
 */
export function grantBeyond(w: World, portId: string, strategy: OwnPreset = 'steady', design: DesignId = 'trader'): Ship | null {
  const afloat = w.ships.filter((s) => s.alive && !!s.own);
  // (the purse all of them share may be in the red — it lends to ships in debt — and a purse in the red builds
  //  nothing: the hull is paid for beside it, and the purse is left exactly as it was)
  const held = w.factions[OWN_FACTION].treasury;
  w.factions[OWN_FACTION].treasury = 0;
  for (const s of afloat) s.alive = false;
  try {
    return grantShip(w, portId, strategy, design);
  } finally {
    for (const s of afloat) s.alive = true;
    w.factions[OWN_FACTION].treasury = held;
  }
}
