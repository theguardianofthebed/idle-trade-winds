// Strings of lanterns over a town that is getting ready for a festival (src/render/garland.ts).
import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import { GARLAND, Garlands, garlandLayout, mastSpot, stringsUp, turnOf } from '../src/render/garland';
import { PORTS, createWorld } from '../src/sim';
import { FEAST } from '../src/sim/feast';
import { advance } from '../src/sim/sim';

/** a round island 60 across at the origin, 6 high in the middle, sea (0) around it */
const isle = (x: number, z: number) => Math.max(0, 6 * (1 - Math.hypot(x, z) / 60));

describe('how many strings are up', () => {
  it('none over a town that has cried no festival, all of them while one is on', () => {
    expect(stringsUp(null, false)).toBe(0);
    expect(stringsUp(null, true)).toBe(GARLAND.strings);
    expect(stringsUp(40, true)).toBe(GARLAND.strings);
  });

  it('the first goes up the hour the festival is cried, and they only ever go up from there', () => {
    const wait = FEAST.ahead * 24;
    expect(stringsUp(wait, false)).toBe(1);
    let last = 0;
    const seen = new Set<number>();
    for (let left = wait; left >= 0; left -= 0.1) {
      const n = stringsUp(left, false);
      expect(n).toBeGreaterThanOrEqual(last);
      expect(n).toBeLessThanOrEqual(GARLAND.strings);
      seen.add(n);
      last = n;
    }
    // (one at a time: every number from one to all of them is seen on the way)
    expect(seen.size).toBe(GARLAND.strings);
  });

  it('all of them are up most of a day before the festival begins', () => {
    expect(stringsUp(18, false)).toBe(GARLAND.strings);
    expect(stringsUp(0, false)).toBe(GARLAND.strings);
  });

  it('a clock that is a sum of small steps does not hold a string back', () => {
    const wait = FEAST.ahead * 24;
    let t = 0;
    for (let i = 0; i < wait * 10 / GARLAND.strings; i++) t += 0.1; // a sixth of the wait, give or take a hair
    expect(stringsUp(wait - t, false)).toBe(2);
  });
});

describe('where they hang', () => {
  const lay = garlandLayout(0, 20, 1.3, isle);

  it('so many strings of so many lanterns, the same every time', () => {
    expect(lay.length).toBe(GARLAND.strings);
    for (const s of lay) expect(s.lanterns.length).toBe(GARLAND.each);
    expect(garlandLayout(0, 20, 1.3, isle)).toEqual(lay);
    expect(garlandLayout(0, 20, 2.3, isle)).not.toEqual(lay);
  });

  it('no lantern and no cord hangs in the ground, and every string starts at the mast top', () => {
    for (const s of lay) {
      for (const h of [...s.lanterns, ...s.cord.slice(1)]) expect(h.y).toBeGreaterThanOrEqual(isle(h.x, h.z) + GARLAND.clear - 1e-9);
      expect(s.cord[0]).toEqual({ x: 0, y: isle(0, 20) + GARLAND.mast, z: 20 });
    }
  });

  it('no pole is stood in the sea: a string that would reach the water is tied down nearer the mast', () => {
    // (a mast near the shore: some strings would reach past it)
    const near = garlandLayout(0, 40, 0.2, isle);
    let pulledIn = 0;
    for (const s of near) {
      const far = Math.hypot(s.foot.x, s.foot.z - 40);
      if (far < GARLAND.reach * 0.7) pulledIn++;
      if (far > GARLAND.near + 1e-9) expect(isle(s.foot.x, s.foot.z)).toBeGreaterThanOrEqual(GARLAND.dry);
    }
    expect(pulledIn).toBeGreaterThan(0);
  });

  it('the mast stands between the town\'s own point and the shore, on dry ground', () => {
    const m = mastSpot({ x: 0, y: 10 }, { x: 0, y: 90 }, isle);
    expect(m.x).toBeCloseTo(0);
    expect(m.z).toBeGreaterThan(10);
    expect(isle(m.x, m.z)).toBeGreaterThanOrEqual(GARLAND.dry);
    // (a town whose point is already at the water's edge keeps its mast there)
    expect(mastSpot({ x: 0, y: 59.9 }, { x: 0, y: 90 }, isle)).toEqual({ x: 0, z: 59.9 });
  });

  it('every town has a turn of its own that is a plain number', () => {
    for (const p of PORTS) expect(Number.isFinite(turnOf(p.id))).toBe(true);
    expect(new Set(PORTS.map((p) => turnOf(p.id))).size).toBeGreaterThan(PORTS.length / 2);
  });
});

describe('drawing them', () => {
  it('reads the world and changes nothing in it; lanterns are lit for the strings that are up', () => {
    const w = createWorld(31);
    advance(w, 24 * 3);
    const g = new Garlands({} as never);
    g.update(w);
    const quiet = Object.values(w.ports).filter((p) => p.festivalUntil > w.t || p.feastAt !== undefined).length;
    if (!quiet) expect(g.glow.count).toBe(0);

    const port = w.ports[PORTS.find((p) => !w.ports[p.id].vacant && !(w.ports[p.id].festivalUntil > w.t))!.id];
    port.feastAt = w.t + FEAST.ahead * 24 * 0.5; // half the wait gone: four strings of six
    const before = JSON.stringify(w);
    const had = g.glow.count;
    g.update(w);
    expect(JSON.stringify(w)).toBe(before);
    expect(g.glow.count - had).toBe(4 * GARLAND.each + 1);

    // the festival begins: all of them
    delete port.feastAt;
    port.festivalUntil = w.t + 48;
    g.update(w);
    expect(g.glow.count - had).toBe(GARLAND.strings * GARLAND.each + 1);
    // and when it is over they come down
    port.festivalUntil = w.t - 1;
    g.update(w);
    expect(g.glow.count).toBe(had);
  });

  it('throws no dice of its own (the same town looks the same on every screen)', () => {
    const src = readFileSync('src/render/garland.ts', 'utf8');
    expect(src).not.toMatch(/Math\.random|Date\.now/);
  });
});
