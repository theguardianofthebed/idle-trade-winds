// A burnt town looks burnt and is seen to build again (src/render/ruins.ts).
import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import { U } from '../src/render/env';
import { RUINS, Ruins, scaffoldLayout, scaffoldsUp, sootOf } from '../src/render/ruins';
import { PORT, createWorld } from '../src/sim';
import { CALAMITY, burn, dailyMend, stillBuilding, timberOwed } from '../src/sim/calamity';
import { advance } from '../src/sim/sim';

/** a round island 60 across at the origin, 6 high in the middle, sea (0) around it */
const isle = (x: number, z: number) => Math.max(0, 6 * (1 - Math.hypot(x, z) / 60));
const DAY = 24;

describe('how charred a burnt town looks', () => {
  it('not at all if it never burnt; all of it on the day of the fire', () => {
    expect(sootOf(500, undefined, null)).toBe(0);
    expect(sootOf(99, 100, null)).toBe(0);
    expect(sootOf(100, 100, { left: 120, of: 120 })).toBe(1);
  });

  it('thins with the weeks, and with the timber that goes in — never thickens', () => {
    let last = 1;
    for (let d = 0; d <= CALAMITY.days + 20; d++) {
      // (timber goes in at the builders' best pace)
      const left = Math.max(0, 180 - d * (CALAMITY.saw + CALAMITY.salvage));
      const s = sootOf(100 + d * DAY, 100, left > 0 ? { left, of: 180 } : null);
      expect(s).toBeLessThanOrEqual(last + 1e-12);
      expect(s).toBeGreaterThanOrEqual(0);
      last = s;
    }
    expect(last).toBe(0);
  });

  it('a town whose timber is slow to come stays black for as long as it is owed', () => {
    const late = sootOf(100 + DAY * (CALAMITY.days + 40), 100, { left: 90, of: 120 });
    expect(late).toBeCloseTo(RUINS.owed * 0.75, 10);
    expect(sootOf(100 + DAY * (CALAMITY.days + 40), 100, null)).toBe(0);
  });
});

describe('how many scaffolds stand', () => {
  it('none in a town that never burnt, none while it still burns, none once it is done building', () => {
    expect(scaffoldsUp(500, undefined, null, false, false)).toBe(0);
    expect(scaffoldsUp(100 + DAY * RUINS.wait - 1, 100, { left: 120, of: 120 }, true, true)).toBe(0);
    expect(scaffoldsUp(100 + DAY * 60, 100, null, false, true)).toBe(0);
  });

  it('the first after a couple of days, one more for every sixth of the timber in, all of them before the last crate', () => {
    const t = 100 + DAY * 5;
    expect(scaffoldsUp(t, 100, { left: 120, of: 120 }, true, true)).toBe(1);
    let last = 0;
    const seen = new Set<number>();
    for (let left = 120; left >= 0; left -= 0.5) {
      const n = scaffoldsUp(t, 100, left > 0 ? { left, of: 120 } : null, true, true);
      expect(n).toBeGreaterThanOrEqual(last);
      seen.add(n);
      last = n;
    }
    expect(last).toBe(RUINS.frames);
    expect(seen.size).toBe(RUINS.frames);
  });

  it('a fire that asked for no timber has them go up with the days', () => {
    expect(scaffoldsUp(100 + DAY * 3, 100, null, true, false)).toBe(1);
    expect(scaffoldsUp(100 + DAY * (CALAMITY.days - 1), 100, null, true, false)).toBe(RUINS.frames);
  });

  it('a town whose timber is slow to come shows every one of them before it is done', () => {
    // (salvage alone, long after the first weeks: the last sixth is still going in)
    const t = 100 + DAY * (CALAMITY.days + 200);
    expect(scaffoldsUp(t, 100, { left: 19, of: 120 }, true, true)).toBe(RUINS.frames);
    expect(scaffoldsUp(t, 100, { left: 21, of: 120 }, true, true)).toBe(RUINS.frames - 1);
    expect(scaffoldsUp(t, 100, null, false, true)).toBe(0);
  });
});

describe('where the scaffolds stand', () => {
  it('the same town gives the same places; all on dry ground, about the middle of the town', () => {
    const a = scaffoldLayout(0, 0, 1.234, isle), b = scaffoldLayout(0, 0, 1.234, isle);
    expect(a).toEqual(b);
    expect(a).toHaveLength(RUINS.frames);
    for (const s of a) {
      expect(Math.hypot(s.x, s.z)).toBeLessThanOrEqual(RUINS.far + 1e-9);
      expect(s.y).toBeCloseTo(isle(s.x, s.z), 10);
      expect(s.h).toBeGreaterThan(4);
    }
    // a town on a spit of sand: none is stood in the sea
    const spit = (x: number, z: number) => (Math.abs(x) < 9 && Math.abs(z) < 9 ? 3 : 0);
    for (const s of scaffoldLayout(0, 0, 4.2, spit)) expect(spit(s.x, s.z)).toBeGreaterThan(0);
    // and no two in the same place
    const keys = new Set(a.map((s) => `${Math.round(s.x)},${Math.round(s.z)}`));
    expect(keys.size).toBe(RUINS.frames);
  });
});

describe('the drawing of it', () => {
  const lit = () => U.uScorch.value.filter((v) => v.w > 0);

  it('reads the world and changes nothing in it; the soot follows the fire and goes when the building is done', () => {
    const w = createWorld(31);
    advance(w, DAY * 2);
    const r = new Ruins({} as never);
    r.update(w);
    expect(lit()).toHaveLength(0);
    expect(r.group.children).toHaveLength(0);

    const town = w.ports.tidewick;
    burn(w, town);
    let before = JSON.stringify(w);
    r.update(w);
    expect(JSON.stringify(w)).toBe(before);
    expect(lit()).toHaveLength(1);
    expect(lit()[0].w).toBe(1);
    // (the soot lies about the middle of the houses, not out at the quay)
    const def = PORT.tidewick;
    expect(Math.hypot(lit()[0].x - def.town.x, lit()[0].y - def.town.y)).toBeLessThan(Math.hypot(def.dock.x - def.town.x, def.dock.y - def.town.y));
    expect(r.group.children.filter((c) => c.visible)).toHaveLength(0);

    // days pass and the timber goes in: scaffolds go up, the soot thins
    let most = 0, soot = 1;
    for (let d = 0; d < 400 && stillBuilding(w, town); d++) {
      w.t += DAY;
      town.stock.timber = Math.max(town.stock.timber, 30);
      dailyMend(w, town);
      before = JSON.stringify(w);
      r.update(w);
      expect(JSON.stringify(w)).toBe(before);
      const up = r.group.children.filter((c) => c.visible).length;
      if (stillBuilding(w, town)) {
        expect(up).toBeGreaterThanOrEqual(most);
        most = up;
        expect(lit()).toHaveLength(1);
        expect(lit()[0].w).toBeLessThanOrEqual(soot);
        soot = lit()[0].w;
      }
    }
    expect(most).toBe(RUINS.frames);
    expect(timberOwed(town)).toBeNull();
    // done: the scaffolds come down and the roofs are clean
    r.update(w);
    expect(r.group.children.filter((c) => c.visible)).toHaveLength(0);
    expect(lit()).toHaveLength(0);
    r.dispose();
  });

  it('two towns can be shown charred at once, and the shader has room for exactly as many', () => {
    expect(U.uScorch.value).toHaveLength(RUINS.atOnce);
    const mat = readFileSync('src/render/worldmat.ts', 'utf8');
    expect(mat).toContain(`uniform vec4 uScorch[${RUINS.atOnce}]`);
    expect(mat).toContain(`i < ${RUINS.atOnce}; i++`);
    const w = createWorld(7);
    burn(w, w.ports.tidewick);
    w.t += DAY * 10;
    burn(w, w.ports.auremar);
    const r = new Ruins({} as never);
    r.update(w);
    expect(lit()).toHaveLength(2);
    // (the blackest first)
    expect(U.uScorch.value[0].w).toBeGreaterThanOrEqual(U.uScorch.value[1].w);
    r.dispose();
    expect(lit()).toHaveLength(0);
  });

  it('only the land is charred: ships, festival strings and scaffolds are drawn with the plain material', () => {
    const src = readFileSync('src/render/index.ts', 'utf8');
    expect(src).toContain('this.landMat = makeWorldMaterial(true)');
    for (const plain of ['new Ships(this.worldMat)', 'new Garlands(this.worldMat)', 'new Ruins(this.worldMat)']) expect(src).toContain(plain);
    expect(src).toContain('stage.ruins.update(world)');
  });
});
