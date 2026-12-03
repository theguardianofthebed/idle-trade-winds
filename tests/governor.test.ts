// The frame-rate keeper cannot be tried on the build server (no graphics card),
// so its decisions are checked here with made-up frame times.
import { describe, expect, it } from 'vitest';
import { ResGovernor } from '../src/render/governor';

/** feed `seconds` of frames that each take `ms`; returns how many times the scale changed */
function run(g: ResGovernor, clock: { t: number }, ms: number, seconds: number): number {
  let changes = 0;
  const end = clock.t + seconds * 1000;
  while (clock.t < end) {
    clock.t += ms;
    if (g.frame(clock.t)) changes++;
  }
  return changes;
}

describe('resolution governor', () => {
  it('leaves a smooth machine alone', () => {
    const g = new ResGovernor();
    const c = { t: 0 };
    expect(run(g, c, 16.7, 120)).toBe(0);
    expect(g.scale).toBe(1);
    expect(run(g, c, 6.9, 60)).toBe(0); // 144 Hz screen
  });

  it('steps down on a slow machine, but never below the floor', () => {
    const g = new ResGovernor();
    const c = { t: 0 };
    run(g, c, 40, 60);
    expect(g.scale).toBeCloseTo(0.7, 5);
    run(g, c, 40, 600);
    expect(g.scale).toBeCloseTo(0.7, 5);
  });

  it('does nothing during the first seconds of loading', () => {
    const g = new ResGovernor();
    const c = { t: 0 };
    run(g, c, 60, 4);
    expect(g.scale).toBe(1);
  });

  it('ignores single long hitches and time spent in another window', () => {
    const g = new ResGovernor();
    const c = { t: 0 };
    for (let i = 0; i < 40; i++) {
      run(g, c, 16.7, 3);
      c.t += 5000; // alt-tabbed away
      g.frame(c.t);
    }
    expect(g.scale).toBe(1);
  });

  it('comes back up when things get easier, and does not flap', () => {
    const g = new ResGovernor();
    const c = { t: 0 };
    run(g, c, 30, 20);
    const low = g.scale;
    expect(low).toBeLessThan(1);
    run(g, c, 16.7, 120);
    expect(g.scale).toBe(1);
    // a machine that is only smooth at the lower setting: each try upward fails at once
    const h = new ResGovernor();
    const k = { t: 0 };
    let changes = 0;
    for (let i = 0; i < 4000; i++) {
      // 3 seconds per round: slow whenever the scale is above 0.8
      changes += run(h, k, h.scale > 0.8 + 1e-6 ? 30 : 16.7, 3);
    }
    expect(h.scale).toBeLessThanOrEqual(0.9);
    // 200 minutes of play: it may probe upward now and then (less and less often), not constantly
    expect(changes).toBeLessThan(30);
  });
});
