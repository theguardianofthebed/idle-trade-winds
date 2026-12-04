// "Ships sometimes dart as if pulled by a magnet" (owner, at ×1).
// The cause was on screen, not in the simulation: a ship reached the dock point and was then
// slid sideways into its berth on a timer, several times faster than it sails. These tests
// drive the real ship views (no graphics card needed) and measure how fast a drawn ship moves.
import * as THREE from 'three';
import { describe, expect, it } from 'vitest';
import { BERTH_REACH, berthPose, berthWeight, glideLimit } from '../src/render/berth';
import { createEnv } from '../src/render/env';
import { Ships } from '../src/render/ships';
import { PORT, TICK, createWorld, stepWorld } from '../src/sim';
import type { World } from '../src/sim';

const RATE = 0.4; // game hours per real second at ×1
const FPS = 60;

/** run the world at `speed`× for `seconds`, drawing every frame; returns the worst drawn speed of each ship relative to its sailing speed */
function watch(w: World, seconds: number, speed = 1) {
  const ships = new Ships(new THREE.ShaderMaterial());
  const env = createEnv();
  const last = new Map<string, { x: number; z: number }>();
  const worst = { ratio: 0, ship: '', at: 0, state: '' };
  const dt = 1 / FPS;
  const rate = RATE * speed;
  let seen = 0;
  for (let f = 0; f < seconds * FPS; f++) {
    const hours = dt * rate;
    const steps = Math.max(1, Math.ceil(hours / TICK));
    for (let i = 0; i < steps; i++) stepWorld(w, hours / steps);
    w.fx.length = 0;
    ships.update(w, env, dt, () => 0, dt, rate);
    for (const s of w.ships) {
      if (!s.alive) continue;
      const p = ships.pose(s.id);
      if (!p) continue;
      const prev = last.get(s.id);
      last.set(s.id, { x: p.x, z: p.z });
      if (!prev || f < 30) continue; // the first frames place every ship
      seen++;
      const drawn = Math.hypot(p.x - prev.x, p.z - prev.z) / dt; // world units per real second
      const sail = Math.max(s.baseSpeed, s.speed) * rate; // what full sail looks like at this speed
      const ratio = drawn / sail;
      if (ratio > worst.ratio) { worst.ratio = ratio; worst.ship = s.id; worst.at = f; worst.state = s.state; }
    }
  }
  return { worst, seen };
}

describe('ships do not dart on screen', () => {
  it('berths ease in by distance from the dock', () => {
    expect(berthWeight(0)).toBe(1);
    expect(berthWeight(BERTH_REACH)).toBe(0);
    expect(berthWeight(BERTH_REACH * 2)).toBe(0);
    let prev = 1;
    for (let d = 0; d <= BERTH_REACH; d += 1) {
      const k = berthWeight(d);
      expect(k).toBeLessThanOrEqual(prev + 1e-9);
      // no step is abrupt: at most a few percent of the way per world unit
      expect(prev - k).toBeLessThan(0.03);
      prev = k;
    }
  });

  it('every berth lies close to its dock, on the seaward side', () => {
    const port = PORT['auremar'];
    for (let slot = 0; slot < 16; slot++) {
      const b = berthPose(port, slot);
      const d = Math.hypot(b.x - port.dock.x, b.z - port.dock.y);
      expect(d).toBeLessThan(BERTH_REACH * 0.6);
    }
  });

  it('a drawn ship is never allowed more than about twice sailing speed', () => {
    // 14 units an hour at ×1 is 5.6 units a second; the cap is a little over double that
    const perSecond = glideLimit(14, 14, RATE, 1);
    expect(perSecond).toBeGreaterThan(14 * RATE);
    expect(perSecond).toBeLessThan(14 * RATE * 2.8);
  });

  it('at ×1, through a day of arrivals and departures, no ship moves faster than it could sail', () => {
    const w = createWorld(77);
    for (let i = 0; i < 960; i++) { stepWorld(w, TICK); w.fx.length = 0; }
    // one game day = 60 real seconds at ×1: plenty of dockings and sailings among 28 ships
    const { worst, seen } = watch(w, 75, 1);
    expect(seen).toBeGreaterThan(50000);
    // before the fix this was 5–7 (a ship yanked into its berth); pirates chase at 1.22× and
    // a fair wind adds 30%, so a little above 2 is honest sailing
    expect(worst.ratio).toBeLessThan(2.6);
  });

  it('holds at ×8 as well', () => {
    const w = createWorld(5);
    for (let i = 0; i < 960; i++) { stepWorld(w, TICK); w.fx.length = 0; }
    const { worst } = watch(w, 30, 8);
    expect(worst.ratio).toBeLessThan(2.6);
  });
});
