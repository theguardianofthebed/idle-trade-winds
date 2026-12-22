// The player's ships are drawn to their designs (src/render/ships.ts: shipShape, shipGeo).
import { describe, expect, it } from 'vitest';
import { shipGeo, shipShape } from '../src/render/ships';
import { createWorld } from '../src/sim';
import { FACTIONS, OWN_FACTION } from '../src/sim/data';
import { serialize } from '../src/sim/save';
import { advance } from '../src/sim/sim';
import { DESIGN_IDS, DESIGNS } from '../src/sim/yard';
import type { DesignId, Ship } from '../src/sim/types';
import { NEWS } from '../src/ui/news';
import { en } from '../src/ui/lang/en';
import { ko } from '../src/ui/lang/ko';
import { grantShip } from '../scripts/grant';

const DRAWN = DESIGN_IDS.filter((d) => d !== 'trader');

/** how far the mesh reaches: [length, height above the keel line, beam] */
function reach(shape: string, kind: Ship['kind'] = 'merchant', look = OWN_FACTION) {
  const g = shipGeo(kind, look, shape).geo;
  g.computeBoundingBox();
  const b = g.boundingBox!;
  return { len: b.max.x - b.min.x, top: b.max.y, beam: b.max.z - b.min.z, tris: g.getAttribute('position').count / 3 };
}

/** the deck's half-width amidships: the widest the mesh is below `y` */
function beamBelow(shape: string, y: number) {
  const p = shipGeo('merchant', OWN_FACTION, shape).geo.getAttribute('position');
  let w = 0;
  for (let i = 0; i < p.count; i++) if (p.getY(i) < y) w = Math.max(w, Math.abs(p.getZ(i)));
  return w;
}

describe('what a ship is drawn as', () => {
  it('one of the player’s ships built to a design of its own is drawn as that design; a plain trader as any merchant', () => {
    const w = createWorld(11);
    const made = new Map<DesignId, Ship>();
    for (const d of DESIGN_IDS) made.set(d, grantShip(w, 'auremar', 'steady', d)!);
    for (const d of DRAWN) expect(shipShape(made.get(d)!)).toBe(d);
    expect(shipShape(made.get('trader')!)).toMatch(/^merchant[12]$/);
  });

  it('the design is kept however the hold has been widened since', () => {
    const w = createWorld(11);
    for (const d of DRAWN) {
      const s = grantShip(w, 'auremar', 'steady', d)!;
      for (const cap of [20, 60, 90, 150]) { s.capacity = cap; expect(shipShape(s)).toBe(d); }
    }
  });

  it('every other ship on the sea is drawn exactly as before: by its kind and the size of its hold', () => {
    const w = createWorld(7);
    advance(w, 24 * 30);
    const seen = new Set<string>();
    for (const s of w.ships) {
      const shape = shipShape(s);
      seen.add(shape);
      if (s.kind !== 'merchant') expect(shape).toBe(s.kind);
      else expect(shape).toBe(`merchant${s.capacity < 55 ? 0 : s.capacity < 84 ? 1 : 2}`);
    }
    for (const d of DRAWN) expect(seen.has(d)).toBe(false);
    expect(seen.has('pirate')).toBe(true);
  });

  it('a name that is no design (from an old or a meddled save) draws a merchant, not nothing', () => {
    const w = createWorld(11);
    const s = grantShip(w, 'auremar', 'steady', 'hauler')!;
    for (const bad of ['constructor', '__proto__', 'toString', '', 'galleon']) {
      (s.own as { design: string }).design = bad;
      expect(shipShape(s)).toMatch(/^merchant[0-2]$/);
    }
    delete (s.own as { design?: string }).design;
    expect(shipShape(s)).toMatch(/^merchant[0-2]$/);
  });

  it('it only reads the ship', () => {
    const w = createWorld(11);
    for (const d of DESIGN_IDS) grantShip(w, 'auremar', 'steady', d);
    const before = serialize(w);
    for (const s of w.ships) shipShape(s);
    expect(serialize(w)).toBe(before);
  });
});

describe('the three designs can be told apart by their outline', () => {
  const plain = reach('merchant1');
  const hauler = reach('hauler'), runner = reach('runner'), stout = reach('stout');

  it('each is a ship of its own: no two meshes alike, none empty', () => {
    const all = [reach('merchant0'), plain, reach('merchant2'), hauler, runner, stout];
    for (const r of all) expect(r.tris).toBeGreaterThan(200);
    expect(new Set(all.map((r) => `${r.len.toFixed(2)}|${r.top.toFixed(2)}|${r.beam.toFixed(2)}|${r.tris}`)).size).toBe(all.length);
  });

  it('the hauler is the broadest in the hull and low in the rig', () => {
    for (const other of ['merchant1', 'merchant2', 'runner', 'stout']) expect(beamBelow('hauler', 2.2)).toBeGreaterThan(beamBelow(other, 2.2) * 1.08);
    expect(hauler.top).toBeLessThan(plain.top);
    expect(hauler.top).toBeLessThan(runner.top);
  });

  it('the runner is the longest, the narrowest in the hull and the tallest', () => {
    for (const r of [plain, hauler, stout, reach('merchant2')]) {
      expect(runner.len).toBeGreaterThan(r.len);
      expect(runner.top).toBeGreaterThan(r.top);
    }
    for (const other of ['merchant1', 'merchant2', 'hauler', 'stout']) expect(beamBelow('runner', 1.9)).toBeLessThan(beamBelow(other, 1.9));
  });

  it('the oak-built ship is the shortest of the three and broad for its length', () => {
    expect(stout.len).toBeLessThan(hauler.len);
    expect(stout.len).toBeLessThan(runner.len);
    expect(beamBelow('stout', 2.6) / stout.len).toBeGreaterThan(beamBelow('runner', 2.6) / runner.len * 1.5);
  });

  it('every house’s colours can wear every design (a ship under a house’s flag wears that house’s)', () => {
    for (const f of FACTIONS) for (const d of DRAWN) expect(reach(d, 'merchant', f.id).tris).toBe(reach(d).tris);
  });

  it('a shape that is no shape draws the smallest merchant (and pirates and wardens are untouched by a design’s name)', () => {
    expect(reach('galleon').tris).toBe(reach('merchant0').tris);
    expect(reach('pirate', 'pirate', FACTIONS.find((f) => f.kind === 'pirate')!.id).tris).toBeGreaterThan(200);
  });

  it('the drawing follows the yard’s own table: a design added there must be drawn or named here', () => {
    expect(Object.keys(DESIGNS).sort()).toEqual(['hauler', 'runner', 'stout', 'trader']);
  });
});

describe('the news has its line', () => {
  it('entry 21, in both languages, naming the designs by the yard’s own names', () => {
    const item = NEWS.find((x) => x.id === 'shapes')!;
    expect(item.n).toBe(21);
    for (const d of [ko, en] as Record<string, string>[]) {
      expect(d['news.shapes']).toBeTruthy();
      for (const hole of ['hauler', 'runner', 'stout']) expect(d['news.shapes.how']).toContain(`{${hole}}`);
      expect(d['news.shapes.how']).not.toMatch(/선단|fleet/i);
    }
    expect(item.say).toEqual({ hauler: 'own.design.hauler', runner: 'own.design.runner', stout: 'own.design.stout' });
  });
});
