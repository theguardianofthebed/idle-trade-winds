// A pirate with a price on the captain's head is seen at sea (2026-12-27, second turn). The night before gave such a
// captain a name, a hunt and an ending — in the chronicle, the ship's panel and the almanac — and nothing on the
// sea itself: the ship the whole sea was talking about was one more black sail. Now she is drawn under red sails and
// a long red streamer (src/render/ships.ts: 'wanted'), and wears a red tag with the name sailors have for the
// captain (src/render/index.ts, pings.ts). Only the picture: the simulation is not asked anything but `wantedOf`.
import { describe, expect, it } from 'vitest';
import { WANTED_RED, WANTED_SHAPE, shipGeo, shipShape } from '../src/render/ships';
import { rgb } from '../src/render/util';
import { FACTIONS } from '../src/sim/data';
import { INFAMY, dailyInfamy, fell, wantedOf } from '../src/sim/infamy';
import { serialize } from '../src/sim/save';
import { createWorld } from '../src/sim/world';
import { en } from '../src/ui/lang/en';
import { ko } from '../src/ui/lang/ko';
import { NEWS } from '../src/ui/news';
import type { Ship, World } from '../src/sim/types';

const pirates = (w: World) => w.ships.filter((s) => s.alive && s.kind === 'pirate');

/** a sea with one pirate who has won enough raids, and the price cried */
function hunted(seed = 11): { w: World; p: Ship } {
  const w = createWorld(seed);
  w.t = 24 * 40;
  w.factions.wardens.treasury = 6000;
  const p = pirates(w)[0];
  p.stats.raidsWon = INFAMY.raids;
  dailyInfamy(w);
  expect(wantedOf(p)).toBeTruthy();
  return { w, p };
}

/** how many of a mesh's corners are (nearly) of one colour */
function cornersOf(geo: ReturnType<typeof shipGeo>['geo'], hex: string, k = 1): number {
  const c = geo.getAttribute('aColor');
  const [r, g, b] = rgb(hex);
  let n = 0;
  for (let i = 0; i < c.count; i++) if (Math.abs(c.getX(i) - r * k) < 0.02 && Math.abs(c.getY(i) - g * k) < 0.02 && Math.abs(c.getZ(i) - b * k) < 0.02) n++;
  return n;
}
function reach(shape: string, look: string) {
  const g = shipGeo('pirate', look, shape).geo;
  g.computeBoundingBox();
  const b = g.boundingBox!;
  return { len: b.max.x - b.min.x, top: b.max.y, beam: b.max.z - b.min.z, tris: g.getAttribute('position').count / 3 };
}

describe('what a wanted pirate is drawn as', () => {
  it('a shape of her own from the day the price is cried — and every other pirate as before', () => {
    const { w, p } = hunted();
    expect(shipShape(p)).toBe(WANTED_SHAPE);
    for (const o of pirates(w)) if (o !== p) expect(shipShape(o)).toBe('pirate');
    for (const s of w.ships) if (s.kind !== 'pirate') expect(shipShape(s)).not.toBe(WANTED_SHAPE);
  });

  it('she strikes the red when the tale ends with her still afloat: a mutiny puts another captain at the helm', () => {
    const { w, p } = hunted();
    fell(w, p, 'mutiny');
    expect(wantedOf(p)).toBeUndefined();
    expect(shipShape(p)).toBe('pirate');
  });

  it('with the rule off (a sea where nobody is named) no pirate is drawn so', () => {
    const w = createWorld(11);
    for (const s of w.ships) expect(shipShape(s)).not.toBe(WANTED_SHAPE);
  });

  it('it only reads the ship', () => {
    const { w } = hunted();
    const before = serialize(w);
    for (const s of w.ships) shipShape(s);
    expect(serialize(w)).toBe(before);
  });

  it('the same hull under red: as long and as broad in the water, taller by her streamer’s pole, and red where the band’s cloth was', () => {
    const bands = FACTIONS.filter((x) => x.kind === 'pirate');
    expect(bands.length).toBeGreaterThan(0);
    for (const f of bands) {
      const plain = reach('pirate', f.id), red = reach(WANTED_SHAPE, f.id);
      expect(red.beam).toBeCloseTo(plain.beam, 5);
      expect(red.top).toBeGreaterThan(plain.top + 1);
      expect(red.tris).toBeGreaterThan(plain.tris);
      // (the streamer trails astern of the mast and may reach a little past the hull — never by much)
      expect(red.len).toBeGreaterThanOrEqual(plain.len - 1e-6);
      expect(red.len).toBeLessThan(plain.len + 4);
      const a = shipGeo('pirate', f.id, 'pirate'), b = shipGeo('pirate', f.id, WANTED_SHAPE);
      expect(cornersOf(a.geo, WANTED_RED)).toBe(0);
      expect(cornersOf(b.geo, WANTED_RED)).toBeGreaterThan(60); // the sails
      expect(cornersOf(b.geo, WANTED_RED, 1.15)).toBeGreaterThan(8); // the streamer
      // the stern lantern burns red, where it burnt the band's colour
      expect(b.lanternCol).not.toEqual(a.lanternCol);
      expect(b.lanternCol[0]).toBeGreaterThan(b.lanternCol[2] * 2);
      expect(b.lantern).toEqual(a.lantern);
      expect(b.len).toBe(a.len);
    }
  });
});

describe('the news has its line', () => {
  it('entry 35, in both languages, naming the panel by its own name', () => {
    const item = NEWS.find((x) => x.id === 'redsail')!;
    expect(item.n).toBe(35);
    expect(item.say).toEqual({ wanted: 'insp.wanted' });
    for (const d of [ko, en] as Record<string, string>[]) {
      expect(d['news.redsail']).toBeTruthy();
      expect(d['news.redsail.how']).toContain('{wanted}');
      expect(d['news.redsail.how']).not.toMatch(/선단|fleet/i);
    }
    // (the list of what is new is read by its titles, and entry 4's whole title is “깃발” / “Flags”: a sentence here that
    //  used the word would be taken for that entry — tests/welcome.test.ts found it)
    expect(ko['news.redsail.how']).not.toContain(ko['news.flag']);
    expect(en['news.redsail.how']).not.toContain(en['news.flag']);
  });
});
