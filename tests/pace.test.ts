// The pace of the sea in the game's window (src/pace.ts): whatever the frame rate and the speed, the world takes
// whole steps of TICK — so a world played in the window is the one `advance` and `replay` make.
import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import { PACE, ahead, newPace, stepsDue } from '../src/pace';
import { clock } from '../src/ui/i18n';
import { issue, replay, type Command, type Stamped } from '../src/sim/command';
import { grantShip } from '../scripts/grant';
import { serialize } from '../src/sim/save';
import { advance, stepWorld, TICK } from '../src/sim/sim';
import { createWorld } from '../src/sim/world';

/** a small dice of the test's own (the world's are not touched) */
function dice(seed: number) {
  let s = seed >>> 0;
  return () => ((s = (Math.imul(s, 1664525) + 1013904223) >>> 0) / 4294967296);
}

/** the window's loop, as src/main.ts runs it: frames of any length at any speed */
function play(w: ReturnType<typeof createWorld>, frames: { dt: number; scale: number }[], each?: (steps: number) => void): number {
  const p = newPace();
  let taken = 0;
  for (const f of frames) {
    const n = stepsDue(p, Math.min(0.1, Math.max(0, f.dt)) * f.scale);
    for (let i = 0; i < n; i++) { stepWorld(w, TICK); w.fx.length = 0; }
    taken += n;
    expect(ahead(p)).toBeGreaterThanOrEqual(0);
    expect(ahead(p)).toBeLessThan(TICK);
    each?.(taken);
  }
  return taken;
}

const SPEEDS = [0, 0.4, 1.2, 3.2, 9.6]; // paused and the four speeds, in hours a second

describe('the pace of the window', () => {
  it('pays the hours out in whole steps, and keeps what is left for the next frame', () => {
    const p = newPace();
    expect(stepsDue(p, TICK * 0.4)).toBe(0);
    expect(stepsDue(p, TICK * 0.4)).toBe(0);
    expect(stepsDue(p, TICK * 0.4)).toBe(1);
    expect(ahead(p)).toBeCloseTo(TICK * 0.2, 9);
    expect(stepsDue(p, TICK * 3)).toBe(3);
    expect(ahead(p)).toBeCloseTo(TICK * 0.2, 9);
    // ten tenths of a step are one step, not nine tenths and a rounding error
    const q = newPace();
    let n = 0;
    for (let i = 0; i < 1000; i++) n += stepsDue(q, TICK / 10);
    expect(n).toBe(100);
  });

  it('takes nothing for no time, time running backwards, or nonsense', () => {
    const p = newPace();
    for (const h of [0, -1, NaN, Infinity, -Infinity, undefined as unknown as number]) expect(stepsDue(p, h)).toBe(0);
    expect(ahead(p)).toBe(0);
  });

  it('never asks a frame for more than the fence, and lets the rest go', () => {
    const p = newPace();
    expect(stepsDue(p, 1000)).toBe(PACE.most);
    expect(ahead(p)).toBe(0);
    expect(stepsDue(p, TICK)).toBe(1);
  });

  it('neither gains nor loses time: ragged frames at every speed sail the hours that passed', () => {
    const d = dice(7);
    const p = newPace();
    let hours = 0, n = 0;
    for (let i = 0; i < 20000; i++) {
      const h = (0.002 + d() * 0.098) * SPEEDS[Math.floor(d() * SPEEDS.length)];
      hours += h;
      n += stepsDue(p, h);
    }
    expect(Math.abs(n * TICK + ahead(p) - hours)).toBeLessThan(1e-6);
  });

  it('the same sea at sixty frames a second, at six, and with nobody drawing it at all', () => {
    // the same hours of play, cut into frames two ways
    const frames = (seed: number, fps: number) => {
      const d = dice(seed);
      const out: { dt: number; scale: number }[] = [];
      for (const scale of [1.2, 0.4, 0, 9.6, 3.2, 1.2]) {
        const want = scale === 0 ? 3 : 36 / scale; // seconds: thirty-six hours of sea at each speed, and a pause
        let had = 0;
        while (had < want - 1e-9) {
          const dt = Math.min((0.5 + d()) / fps, 0.1, want - had);
          out.push({ dt, scale });
          had += dt;
        }
      }
      return out;
    };
    const hours = 36 * 5;
    const fast = createWorld(31), slow = createWorld(31), bare = createWorld(31);
    const a = play(fast, frames(1, 60));
    const b = play(slow, frames(2, 6));
    // neither a step more nor a step fewer than the hours that passed (the last may still be owed)
    for (const n of [a, b]) expect(Math.abs(n - hours / TICK)).toBeLessThanOrEqual(1);
    advance(bare, hours);
    for (const [w, n] of [[fast, a], [slow, b]] as const) {
      for (let i = n; i < hours / TICK; i++) { stepWorld(w, TICK); w.fx.length = 0; }
      expect(Math.round(w.t / TICK)).toBe(Math.round(bare.t / TICK));
      expect(serialize(w) === serialize(bare)).toBe(true);
    }
  });

  it('what the player did in the window can be played again from the list alone', () => {
    const start = () => {
      const w = createWorld(13);
      advance(w, 48);
      w.factions.keeper.treasury += 4000;
      return w;
    };
    const a = start();
    const ship = grantShip(a, 'auremar')!;
    const b = start();
    expect(grantShip(b, 'auremar')!.id).toBe(ship.id);
    const t0 = a.t;

    const d = dice(99);
    const said: Command[] = [
      { do: 'strategy', ship: ship.id, strategy: 'daring' }, { do: 'dial', ship: ship.id, dial: 'bold', value: 12 },
      { do: 'rule', ship: ship.id, rule: 'shunDanger', on: true }, { do: 'sponsor', port: 'auremar' }, { do: 'dial', ship: ship.id, dial: 'greed', value: 20 },
    ];
    const log: Stamped[] = [];
    const told: boolean[] = [];
    const p = newPace();
    let k = 0;
    // a hand on the mouse between frames: whenever it clicks, the world stands on a whole step
    while (a.t - t0 < 24 * 12) {
      if (k < said.length && d() < 0.002) {
        log.push({ t: a.t, cmd: said[k] });
        told.push(issue(a, said[k++]).ok);
      }
      const n = stepsDue(p, (0.004 + d() * 0.05) * SPEEDS[1 + Math.floor(d() * 4)]);
      for (let i = 0; i < n; i++) { stepWorld(a, TICK); a.fx.length = 0; }
    }
    expect(k).toBe(said.length);
    expect(told.filter(Boolean).length).toBeGreaterThanOrEqual(3);

    const outcomes = replay(b, JSON.parse(JSON.stringify(log)), a.t - t0);
    expect(outcomes.map((o) => o.ok)).toEqual(told);
    expect(serialize(b) === serialize(a)).toBe(true);
  });

  it('the window steps the world by TICK and nothing else, as many times as the pace says', () => {
    const main = readFileSync(new URL('../src/main.ts', import.meta.url), 'utf8');
    const calls = main.match(/stepWorld\s*\([^)]*\)/g) ?? [];
    expect(calls.length).toBeGreaterThanOrEqual(2);
    for (const c of calls) expect(c).toBe('stepWorld(world, TICK)');
    // nobody else in the window's file moves the world, under this name or another
    expect(main).not.toMatch(/\badvance\s*\(|\breplay\s*\(|[=:(]\s*stepWorld\b/);
    // (the days sailed at once for the time the game was shut — src/catchup.ts — take the window's place for a
    //  while, and they too go by TICK and nothing else)
    expect(main).toMatch(/const steps = catching \? 0 : stepsDue\(pace, realDt \* scale\);\s*if \(steps > 0\) \{\s*try \{\s*for \(let i = 0; i < steps; i\+\+\) stepWorld\(world, TICK\);/);
    expect(main.match(/\bsail\s*\(/g)?.length).toBe(1);
    const catchup = readFileSync(new URL('../src/catchup.ts', import.meta.url), 'utf8');
    const steps = catchup.match(/stepWorld\s*\([^)]*\)/g) ?? [];
    expect(steps).toEqual(['stepWorld(w, TICK)']);
    expect(catchup).not.toMatch(/\badvance\s*\(|\breplay\s*\(|\bissue\s*\(|Date\.now|Math\.random/);
  });

  it('the clock in the ribbon reads whole hours as whole hours', () => {
    let t = 0;
    const seen = new Set<string>();
    for (let i = 0; i < 24 * 10 * 40; i++) { t += TICK; seen.add(clock(t).slice(3)); }
    expect([...seen].sort()).toEqual(['00', '06', '12', '18', '24', '30', '36', '42', '48', '54']);
    expect(clock(23.999999999)).toBe('00:00');
    expect(clock(24 * 3 + 7.5)).toBe('07:30');
  });
});
