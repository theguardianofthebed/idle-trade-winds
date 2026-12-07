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
