// A sea with the ships of many players on it (scripts/crowdcheck.ts measures what such a sea does; this holds the
// two things that measuring rests on: the ships beyond the fifth are ordinary ships of the player's, and none of
// them comes to lie still).
import { describe, expect, it } from 'vitest';
import { MARKET_PORTS, OWN_FACTION, PORT } from '../src/sim/data';
import { OWN_MAX, canLaunch, ownShips, purse } from '../src/sim/fleet';
import { advance } from '../src/sim/sim';
import { createWorld } from '../src/sim/world';
import { grantBeyond } from '../scripts/grant';

const yards = (w: ReturnType<typeof createWorld>) => MARKET_PORTS.filter((p) => !PORT[p.id].hidden && PORT[p.id].kind !== 'haven' && !w.ports[p.id].vacant).map((p) => p.id);

describe('a crowded sea', () => {
  it('launches ships beyond the fifth without touching the purse, and the game itself still stops at five', () => {
    const w = createWorld(41);
    advance(w, 24 * 3);
    const at = yards(w);
    // (a purse in the red must not stand in the way, and must be left in the red)
    w.factions[OWN_FACTION].treasury = -700;
    for (let i = 0; i < 12; i++) {
      const s = grantBeyond(w, at[i % at.length], i % 2 ? 'daring' : 'steady');
      expect(s?.own, `ship ${i + 1}`).toBeTruthy();
      expect(purse(w)).toBe(-700);
    }
    expect(ownShips(w)).toHaveLength(12);
    expect(new Set(ownShips(w).map((s) => s.id)).size).toBe(12);
    expect(12).toBeGreaterThan(OWN_MAX);
    // a ship that is gone stays gone when the next one is launched (only the ships afloat were put out of sight)
    const gone = ownShips(w)[3];
    gone.alive = false;
    expect(grantBeyond(w, at[0])?.own).toBeTruthy();
    expect(gone.alive).toBe(false);
    expect(ownShips(w)).toHaveLength(12);
    // a harbour where nothing can be built: nothing is launched, and ships and purse are as they were
    expect(grantBeyond(w, 'no-such-harbour')).toBeNull();
    expect(ownShips(w)).toHaveLength(12);
    expect(purse(w)).toBe(-700);
    w.factions[OWN_FACTION].treasury = 1e7;
    expect(canLaunch(w, at[0], 'gold')).toEqual({ ok: false, why: 'own.full' });
  });

  it('thirty ships of players on one sea: none of them comes to lie still, and most have traded', () => {
    const w = createWorld(43);
    advance(w, 24 * 3);
    const at = yards(w);
    const presets = ['steady', 'daring', 'pathfinder', 'provider'] as const;
    const mine = Array.from({ length: 30 }, (_, i) => grantBeyond(w, at[(i * 7) % at.length], presets[i % 4])!);
    const moved: Record<string, number> = {};
    let idle = 0;
    for (let h = 0; h < 45 * 24; h += 6) {
      advance(w, 6);
      for (const s of mine) {
        if (!s.alive) continue;
        if (s.state !== 'docked') moved[s.id] = w.t;
        idle = Math.max(idle, (w.t - (moved[s.id] ?? s.bornT)) / 24);
      }
    }
    // (a captain who finds nothing worth the voyage leaves after four days all the same: fleet.ts)
    expect(idle).toBeLessThan(7);
    expect(mine.filter((s) => s.alive && s.stats.trips > 0).length).toBeGreaterThan(20);
  }, 60000);
});
