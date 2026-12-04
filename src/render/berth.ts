// ---------------------------------------------------------------------------
// Where a ship is drawn while it is in, entering or leaving a harbour.
//
// The simulation only knows "the dock": one point in open water. On screen
// every moored ship has a berth of its own beside that point. The drawn
// position eases between the sea road and the berth by DISTANCE from the dock,
// not by a timer, so a ship glides into its berth at sailing pace instead of
// arriving at the dock point and then being yanked sideways.
//
// Pure maths, no Three.js: tested in tests/berth.test.ts.
// ---------------------------------------------------------------------------

/** world units from the dock over which a ship eases between the sea road and its berth */
export const BERTH_REACH = 78;
/** inside this distance the ship is at its berth */
export const BERTH_HOLD = 6;
/** berths per harbour */
export const BERTH_SLOTS = 16;

export interface BerthPort {
  dock: { x: number; y: number };
  /** direction (radians) from the island centre towards the harbour */
  facing: number;
}

/** the mooring place of berth `slot` (0..15) at a harbour, in world units */
export function berthPose(port: BerthPort, slot: number): { x: number; z: number; heading: number } {
  const fx = Math.cos(port.facing), fz = Math.sin(port.facing);
  const k = slot % 8;
  const row = slot >> 3;
  const lat = (k % 2 ? 1 : -1) * (Math.floor(k / 2) + 0.5) * 9.5;
  const out = 2 + Math.abs(lat) * 0.16 + row * 15 + (slot % 3) * 1.2;
  return {
    x: port.dock.x + fx * out - fz * lat,
    z: port.dock.y + fz * out + fx * lat,
    heading: port.facing + Math.PI + (lat > 0 ? -0.35 : 0.35) + ((slot * 37) % 10 - 5) * 0.03,
  };
}

/** how much of the berth (1) and how much of the sea road (0) a ship `dist` units from the dock shows */
export function berthWeight(dist: number): number {
  if (dist <= BERTH_HOLD) return 1;
  if (dist >= BERTH_REACH) return 0;
  const u = 1 - (dist - BERTH_HOLD) / (BERTH_REACH - BERTH_HOLD);
  return u * u * (3 - 2 * u);
}

/**
 * The farthest a drawn ship may move this frame (world units).
 * `speed` and `baseSpeed` are in world units per game hour, `simRate` in game hours per real second.
 * A drawn ship follows the simulated one closely, but is never allowed to dart: whatever
 * happens to its target, it moves at most about twice as fast as it could sail.
 */
export function glideLimit(speed: number, baseSpeed: number, simRate: number, dt: number): number {
  const sail = Math.max(speed, baseSpeed * 0.6);
  return (sail * 2 * Math.max(0, simRate) + 3.5) * dt;
}

/** one frame of easing toward a target, limited to `maxStep` */
export function glideStep(cur: number, curZ: number, tx: number, tz: number, ease: number, maxStep: number): { x: number; z: number } {
  const dx = tx - cur, dz = tz - curZ;
  const d = Math.hypot(dx, dz);
  if (d < 1e-6) return { x: tx, z: tz };
  const step = Math.min(d * Math.min(1, ease), maxStep);
  return { x: cur + (dx / d) * step, z: curZ + (dz / d) * step };
}
