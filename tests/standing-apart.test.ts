// The player's ships stand apart from two habits of the houses' captains that an owner never chose:
// quarrelling with other houses over price, and giving their surplus to the home harbour instead of the purse.
import { describe, expect, it } from 'vitest';
import { HOUSES, OWN_FACTION } from '../src/sim/data';
import { ownShips } from '../src/sim/fleet';
import { relation } from '../src/sim/relations';
import { advance } from '../src/sim/sim';
import { createWorld } from '../src/sim/world';
import { grantShip } from '../scripts/grant';
import type { World } from '../src/sim/types';

const HOMES = ['auremar', 'tidewick', 'corran', 'saffron', 'mistral'];
const MERCHANT_HOUSES = HOUSES.filter((f) => f.kind === 'merchant').map((f) => f.id);

function fleetOfFive(seed: number, days: number) {
  const w = createWorld(seed);
  advance(w, 24 * 5);
  for (const h of HOMES) grantShip(w, h);
  const seen = new Set<number>();
  const mine: World['chronicle'] = [];
  for (let d = 0; d < days; d++) {
    advance(w, 24);
    for (const e of w.chronicle.slice(-500)) {
      if (seen.has(e.id)) continue;
      seen.add(e.id);
      if (e.factions?.includes(OWN_FACTION) || e.ships?.some((id) => w.ships.find((s) => s.id === id)?.own)) mine.push(e);
    }
  }
  return { w, mine };
}

describe('the player’s ships stand apart', () => {
  it('a fleet of five does not fall out with the houses by selling beside them', () => {
    const { w, mine } = fleetOfFive(5, 250);
    expect(ownShips(w).length).toBeGreaterThanOrEqual(3);
    // (before: −23 to −53 with every house by day 400, and a feud declared — all through the undercutting rule)
    for (const h of MERCHANT_HOUSES) expect(relation(w, OWN_FACTION, h)).toBeGreaterThanOrEqual(-12);
    expect(w.factions[OWN_FACTION].relationNotes.some((n) => n.key === 'rel.undercut')).toBe(false);
    expect(mine.some((e) => e.type === 'ev.feud')).toBe(false);
    // and the houses still quarrel among themselves as before
    expect(MERCHANT_HOUSES.some((h) => w.factions[h].relationNotes.some((n) => n.key === 'rel.undercut'))).toBe(true);
  });

  it('a captain of the player’s gives the surplus to the purse, never to the harbour unasked', () => {
    const { w, mine } = fleetOfFive(7, 250);
    expect(mine.some((e) => e.type === 'ev.endow')).toBe(false);
    expect(ownShips(w).reduce((a, s) => a + s.own!.paid, 0)).toBeGreaterThan(20000);
  });
});
