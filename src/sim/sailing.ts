// Movement shared by every kind of ship.
import { daylight } from './chronicle';
import { ISLANDS, waterAt } from './data';
import { pushToSea } from './nav';
import { clamp } from './rng';
import { cargoUnits } from './world';
import type { Ship, Vec2, WeatherCell, World } from './types';

/** a storm does a ship harm where it is stronger than this (sim.ts: stormToll). The interface reckons with the same figure when it warns of a storm ahead. */
export const STORM_HARM = 0.3;

export function weatherAt(w: World, p: Vec2): { rain: number; storm: number; fog: number; cell?: WeatherCell } {
  let rain = 0, storm = 0, fog = 0;
  let cell: WeatherCell | undefined;
  for (const c of w.cells) {
    const d = Math.hypot(p.x - c.pos.x, p.y - c.pos.y);
    if (d > c.radius) continue;
    const k = c.intensity * clamp((1 - d / c.radius) * 2.2, 0, 1);
    if (c.kind === 'storm') { if (k > storm) { storm = k; cell = c; } }
    else if (c.kind === 'rain') rain = Math.max(rain, k);
    else fog = Math.max(fog, k);
  }
  return { rain, storm, fog, cell };
}

/** how far a lookout can see from p (1 = clear noon) */
export function visibility(w: World, p: Vec2): number {
  const wx = weatherAt(w, p);
  const light = 0.45 + 0.55 * daylight(w.t);
  return light * (1 - 0.6 * wx.fog) * (1 - 0.3 * wx.storm) * (1 - 0.15 * wx.rain);
}

export function currentSpeed(w: World, s: Ship): number {
  let v = s.baseSpeed;
  const wx = weatherAt(w, s.pos);
  v *= 1 - 0.42 * wx.storm - 0.1 * wx.rain - 0.14 * wx.fog;
  // the trade winds: a following wind helps, a headwind hinders
  const rel = Math.cos(s.heading - w.wind.dir);
  v *= 1 + 0.16 * rel * w.wind.speed;
  v *= 0.62 + 0.38 * clamp(s.hull / 80, 0, 1);
  if (s.capacity > 0) v *= 1 - 0.1 * (cargoUnits(s) / s.capacity);
  if (s.omenUntil > w.t) v *= 0.85;
  const water = w.waters[waterAt(s.pos.x, s.pos.y)];
  if (water.fairWindUntil > w.t) v *= 1.3;
  if (water.illWindUntil > w.t) v *= 0.7;
  if (s.state === 'fleeing') v *= 1.08;
  return v;
}

function angDiff(a: number, b: number) {
  let d = a - b;
  while (d > Math.PI) d -= Math.PI * 2;
  while (d < -Math.PI) d += Math.PI * 2;
  return d;
}

/** steer toward a point, sliding around islands. Returns distance left. */
export function steerToward(w: World, s: Ship, target: Vec2, dt: number, speedMul = 1, avoid = true): number {
  const dx = target.x - s.pos.x;
  const dy = target.y - s.pos.y;
  const d = Math.hypot(dx, dy);
  let want = Math.atan2(dy, dx);
  // look ahead for land and slide along it
  const look = 46;
  const ax = s.pos.x + Math.cos(want) * look;
  const ay = s.pos.y + Math.sin(want) * look;
  if (avoid && d > 60) for (const isl of ISLANDS) {
    const r = isl.radius + 22;
    const ix = ax - isl.center.x;
    const iy = ay - isl.center.y;
    if (ix * ix + iy * iy < r * r) {
      const toC = Math.atan2(isl.center.y - s.pos.y, isl.center.x - s.pos.x);
      const side = angDiff(want, toC) >= 0 ? 1 : -1;
      want = toC + side * (Math.PI / 2 + 0.25);
      break;
    }
  }
  const turn = 2.6 * dt; // radians per hour
  const diff = angDiff(want, s.heading);
  s.heading += clamp(diff, -turn, turn);
  if (s.heading > Math.PI) s.heading -= Math.PI * 2;
  else if (s.heading < -Math.PI) s.heading += Math.PI * 2;
  const v = currentSpeed(w, s) * speedMul * (0.55 + 0.45 * Math.max(0, Math.cos(diff)));
  s.speed = v;
  const step = Math.min(v * dt, d);
  s.pos.x += Math.cos(s.heading) * step;
  s.pos.y += Math.sin(s.heading) * step;
  return d - step;
}

/** follow s.path; returns true on arrival at the final point */
export function followPath(w: World, s: Ship, dt: number): boolean {
  if (s.pathIdx >= s.path.length) return true;
  const last = s.pathIdx === s.path.length - 1;
  const left = steerToward(w, s, s.path[s.pathIdx], dt, 1, false);
  if (left < (last ? 5 : 16)) {
    s.pathIdx++;
    if (s.pathIdx >= s.path.length) return true;
  }
  return false;
}

export function setPath(s: Ship, pts: Vec2[]) {
  s.path = pts.map((p) => ({ x: p.x, y: p.y }));
  // skip the first point if we are already on it
  s.pathIdx = s.path.length > 1 && Math.hypot(s.path[0].x - s.pos.x, s.path[0].y - s.pos.y) < 20 ? 1 : 0;
}

export function keepAtSea(s: Ship) {
  const p = pushToSea(s.pos, 8);
  s.pos.x = p.x;
  s.pos.y = p.y;
}

export function fighting(s: Ship): number {
  return s.crew * s.arms * (0.5 + 0.5 * s.hull / 100) * (0.65 + 0.6 * s.morale);
}
