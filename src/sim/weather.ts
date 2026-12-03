// Wind and weather cells (rain, storms, fog) that drift across the Reach.
import { TICK, emit, fx, hourOf } from './chronicle';
import { PORTS, STORM_NAMES, WATER, WORLD_BOUNDS } from './data';
import { seasonOf } from './economy';
import { chance, clamp, dist, pick, rand, range } from './rng';
import type { WeatherCell, WeatherKind, World } from './types';

export function spawnCell(w: World, kind: WeatherKind, at?: { x: number; y: number }, intensity?: number): WeatherCell {
  const fromWest = Math.cos(w.wind.dir) > 0;
  const pos = at ?? (kind === 'fog'
    ? { x: range(w, -900, 900), y: range(w, -600, 600) }
    : { x: fromWest ? WORLD_BOUNDS.minX - 150 : WORLD_BOUNDS.maxX + 150, y: range(w, -650, 650) });
  if (kind === 'fog' && !at && chance(w, 0.5)) {
    const c = WATER[chance(w, 0.5) ? 'quiet' : 'bellsound'].center;
    pos.x = c.x + range(w, -120, 120);
    pos.y = c.y + range(w, -100, 100);
  }
  const power = intensity ?? (kind === 'storm' ? range(w, 0.55, 1) : range(w, 0.4, 0.9));
  const speed = kind === 'fog' ? range(w, 0.5, 2) : kind === 'storm' ? range(w, 7, 12) : range(w, 5, 9);
  const dir = w.wind.dir + range(w, -0.35, 0.35);
  const cell: WeatherCell = {
    id: w.nextId++, kind, pos,
    vel: { x: Math.cos(dir) * speed, y: Math.sin(dir) * speed },
    radius: kind === 'storm' ? range(w, 170, 290) : kind === 'rain' ? range(w, 200, 340) : range(w, 150, 260),
    intensity: power, bornT: w.t, dieT: w.t + (kind === 'fog' ? range(w, 8, 20) : range(w, 40, 90)),
  };
  if (kind === 'storm' && power > 0.78) {
    cell.name = pick(w, STORM_NAMES);
    w.stats.today.storms++;
    emit(w, { type: 'ev.stormBorn', tag: 'weather', weight: 2, pos: { ...cell.pos }, data: { storm: cell.name.en, stormKo: cell.name.ko } });
  }
  w.cells.push(cell);
  return cell;
}

export function tickWeather(w: World, dt: number) {
  // the wind wanders
  if (chance(w, dt * 0.02)) w.wind.targetDir = w.wind.dir + range(w, -1.2, 1.2);
  let d = w.wind.targetDir - w.wind.dir;
  while (d > Math.PI) d -= Math.PI * 2;
  while (d < -Math.PI) d += Math.PI * 2;
  w.wind.dir += d * dt * 0.05;
  w.wind.speed = clamp(w.wind.speed + range(w, -0.02, 0.02) * Math.sqrt(dt * TICK) * 4, 0.25, 1);

  const season = seasonOf(w.t);
  const stormRate = [0.012, 0.007, 0.022, 0.028][season];
  const rainRate = [0.03, 0.014, 0.03, 0.024][season];
  const hour = hourOf(w.t);
  const fogRate = (hour > 2 && hour < 9 ? 0.05 : 0.008) * [1.2, 0.5, 1, 1.4][season];
  const count = (k: WeatherKind) => w.cells.filter((c) => c.kind === k).length;
  if (count('storm') < 2 && chance(w, stormRate * dt)) spawnCell(w, 'storm');
  if (count('rain') < 3 && chance(w, rainRate * dt)) spawnCell(w, 'rain');
  if (count('fog') < 3 && chance(w, fogRate * dt)) spawnCell(w, 'fog');

  for (const c of w.cells) {
    c.pos.x += c.vel.x * dt;
    c.pos.y += c.vel.y * dt;
    if (c.kind === 'fog' && hour > 10 && hour < 17) c.dieT -= dt * 2; // sun burns fog away
    if (c.kind === 'storm' && c.name) {
      // lightning for the renderer
      if (chance(w, dt * 1.2)) fx(w, { kind: 'lightning', pos: { x: c.pos.x + range(w, -c.radius, c.radius) * 0.6, y: c.pos.y + range(w, -c.radius, c.radius) * 0.6 }, power: c.intensity });
      for (const p of PORTS) {
        if (p.hidden || w.ports[p.id]?.vacant) continue;
        const key = 'hit' + p.id;
        const near = dist(p.dock, c.pos) < c.radius * 0.55;
        const tagged = (c as unknown as Record<string, number>)[key];
        if (near && !tagged) {
          (c as unknown as Record<string, number>)[key] = 1;
          const port = w.ports[p.id];
          // a named storm on a harbour: boats smashed, stores soaked
          for (const g of ['fish', 'grain', 'salt'] as const) port.stock[g] *= 0.88;
          port.prosperity = clamp(port.prosperity - 0.04, 0, 1);
          emit(w, { type: 'ev.stormLandfall', tag: 'weather', weight: 2, portId: p.id, pos: p.dock, data: { storm: c.name.en, stormKo: c.name.ko } });
        }
      }
    }
  }
  const before = w.cells.length;
  w.cells = w.cells.filter((c) => w.t < c.dieT && c.pos.x > WORLD_BOUNDS.minX - 500 && c.pos.x < WORLD_BOUNDS.maxX + 500 && c.pos.y > WORLD_BOUNDS.minY - 500 && c.pos.y < WORLD_BOUNDS.maxY + 500);
  void before;
  const cover = w.cells.reduce((s, c) => s + (c.kind === 'fog' ? 0.08 : c.kind === 'rain' ? 0.18 : 0.3) * c.intensity, 0);
  const seasonal = [0.25, 0.12, 0.35, 0.45][season];
  w.overcast = clamp(w.overcast + (clamp(seasonal + cover, 0, 1) - w.overcast) * dt * 0.08 + (rand(w) - 0.5) * Math.sqrt(dt * TICK) * 0.01, 0, 1);
}
