// ---------------------------------------------------------------------------
// Strings of lanterns over a town that is getting ready for a festival.
//
// A town that has cried a festival of its own (sim/feast.ts) says so in the chronicle and beside its name on the
// map — but the town itself looked the same until the day the festival began. Now it can be seen getting ready:
// strings of lanterns go up from a mast in the middle of the town, one more every day or so, and all of them are
// up by the eve. While any festival is on (cried or not) all of them hang.
//
// Reads the world, never changes it, and throws no dice: where the lanterns hang comes of the town's place alone.
// The reckoning (`stringsUp`, `garlandLayout`) is plain maths, tested in tests/garland.test.ts.
// ---------------------------------------------------------------------------
import { PORTS } from '../sim/data';
import { FEAST, feastIn } from '../sim/feast';
import type { World } from '../sim/types';
import * as THREE from 'three';
import { GlowPoints } from './points';
import { Mesher, mul3, rgb, type RGB } from './util';

export const GARLAND = {
  /** strings from the mast, all round the town */
  strings: 6,
  /** lanterns on a string */
  each: 5,
  /** how far from the mast a string is tied down */
  reach: 36,
  /** how high the mast stands over the ground, and how high the far end of a string is tied */
  mast: 19, tie: 5.5,
  /** how far a string sags in the middle, and how many straight pieces its cord is drawn in */
  sag: 2.6, spans: 14,
  /** ground lower than this is the shore: no pole is stood there, unless the string would be shorter than `near` */
  dry: 0.8, near: 12,
  /** no lantern hangs lower than this over the ground under it */
  clear: 3,
};

/**
 * How many strings hang over a town: all of them while a festival is on; none if none is cried; and from the day
 * one is cried, the first at once and one more each time another sixth of the wait has gone — the last goes up
 * most of a day before the festival begins.
 * `hoursLeft`: hours until the festival the town has cried begins (null if it has cried none).
 */
export function stringsUp(hoursLeft: number | null, festivalOn: boolean, ahead = FEAST.ahead): number {
  if (festivalOn) return GARLAND.strings;
  if (hoursLeft === null) return 0;
  const wait = Math.max(1, ahead * 24);
  const gone = Math.min(1, Math.max(0, 1 - hoursLeft / wait));
  // (the clock is a sum of small steps: a hair is added so that a sixth gone reads as a sixth gone)
  return Math.min(GARLAND.strings, 1 + Math.floor(gone * GARLAND.strings + 1e-6));
}

export interface Hung { x: number; y: number; z: number }
/** one string: the cord from the mast top down to its tie, the lanterns on it, and the foot of the pole it is tied to */
export interface Strung { cord: Hung[]; lanterns: Hung[]; foot: Hung }

/**
 * Where the lanterns of a town hang: `GARLAND.strings` strings of `GARLAND.each`, in the order they are put up.
 * The same town gives the same strings every time (`turn` — any number that is the town's own — sets which way
 * the first one points). Each string sags from the mast top to a tie some way off, and is lifted clear of ground
 * that rises under it.
 */
export function garlandLayout(cx: number, cz: number, turn: number, heightAt: (x: number, z: number) => number): Strung[] {
  const out: Strung[] = [];
  const top = heightAt(cx, cz) + GARLAND.mast;
  for (let i = 0; i < GARLAND.strings; i++) {
    // (opposite sides first, so that a town with two strings up does not look lopsided)
    const slot = (i % 2) * (GARLAND.strings / 2) + Math.floor(i / 2);
    const a = turn + (slot / GARLAND.strings) * Math.PI * 2;
    const reach = GARLAND.reach * (0.86 + 0.14 * Math.sin(turn * 7.3 + i * 2.1));
    // (a pole is not stood in the sea: a string that would reach the water is tied down nearer the mast)
    let far = reach;
    while (far > GARLAND.near && heightAt(cx + Math.cos(a) * far, cz + Math.sin(a) * far) < GARLAND.dry) far -= 2;
    const ex = cx + Math.cos(a) * far, ez = cz + Math.sin(a) * far;
    const ground = heightAt(ex, ez);
    const ey = ground + GARLAND.tie;
    const at = (u: number): Hung => {
      const x = cx + (ex - cx) * u, z = cz + (ez - cz) * u;
      const y = top + (ey - top) * u - Math.sin(u * Math.PI) * GARLAND.sag;
      return { x, y: Math.max(y, heightAt(x, z) + GARLAND.clear), z };
    };
    const cord: Hung[] = [];
    for (let k = 0; k <= GARLAND.spans; k++) cord.push(at(k / GARLAND.spans));
    const lanterns: Hung[] = [];
    for (let k = 0; k < GARLAND.each; k++) lanterns.push(at((k + 0.7) / (GARLAND.each + 0.4)));
    out.push({ cord, lanterns, foot: { x: ex, y: ground, z: ez } });
  }
  return out;
}

/**
 * Where the mast stands: the middle of the houses. A town's own point (data.ts) is at its back, where the great
 * house is; its houses run from there down to the quay — so the mast stands halfway from that point to the shore,
 * on the line to the dock.
 */
export function mastSpot(town: { x: number; y: number }, dock: { x: number; y: number }, heightAt: (x: number, z: number) => number): { x: number; z: number } {
  const d = Math.hypot(dock.x - town.x, dock.y - town.y) || 1;
  const ux = (dock.x - town.x) / d, uz = (dock.y - town.y) / d;
  let shore = 0;
  while (shore < d && heightAt(town.x + ux * (shore + 2), town.y + uz * (shore + 2)) >= GARLAND.dry) shore += 2;
  return { x: town.x + ux * shore * 0.5, z: town.y + uz * shore * 0.5 };
}

/** a number that is a town's own, from its name: which way its first string points */
export function turnOf(id: string): number {
  let h = 0;
  for (let i = 0; i < id.length; i++) h = (h * 31 + id.charCodeAt(i)) % 6283;
  return h / 1000;
}

// (the town's own lamps are all warm gold: festival colours are told from them by being anything but)
const PAPER: RGB[] = [rgb('#ff4a5e'), rgb('#ffc04a'), rgb('#4fd8d0'), rgb('#ff7a3a'), rgb('#b98aff')];
const CORD = rgb('#3a2e2a');
const POLE = rgb('#6a4a34');
/** paper lit from inside: its own colour by day, glowing by night (worldmat.ts: under 0.5 is "always on, more at night" — 1 would be window glass, dark by day) */
const LIT = 0.45;

/** one string as a mesh: its cord, a pennant on every piece of it, paper lanterns, the pole it is tied to (and the mast with the first) */
function stringMesh(st: Strung, i: number, withMast: boolean, mastFoot: number): THREE.BufferGeometry {
  const m = new Mesher();
  m.at(0, 0, 0).fx({});
  const both = (a: number[], b: number[], c: number[], d: number[], col: RGB) => { m.quad(a, b, c, d, col); m.quad(d, c, b, a, col); };
  for (let k = 0; k < st.cord.length - 1; k++) {
    const p = st.cord[k], q = st.cord[k + 1];
    both([p.x, p.y + 0.09, p.z], [q.x, q.y + 0.09, q.z], [q.x, q.y - 0.09, q.z], [p.x, p.y - 0.09, p.z], CORD);
    // a pennant hangs from the middle of the piece, and its tip moves with the wind
    const col = PAPER[(i * 2 + k) % PAPER.length];
    const ax = p.x + (q.x - p.x) * 0.2, ay = p.y + (q.y - p.y) * 0.2, az = p.z + (q.z - p.z) * 0.2;
    const bx = p.x + (q.x - p.x) * 0.8, by = p.y + (q.y - p.y) * 0.8, bz = p.z + (q.z - p.z) * 0.8;
    const tx = (ax + bx) / 2, ty = (ay + by) / 2 - 1.5, tz = (az + bz) / 2;
    m.tri(ax, ay, az, bx, by, bz, tx, ty, tz, col, col, col, 1, 1, 0.85, 0, 0, 0.35);
    m.tri(bx, by, bz, ax, ay, az, tx, ty, tz, col, col, col, 1, 1, 0.85, 0, 0, 0.35);
  }
  m.box(st.foot.x, st.foot.y - 0.5, st.foot.z, 0.3, GARLAND.tie + 0.7, 0.3, POLE);
  if (withMast) {
    const top = st.cord[0];
    m.box(top.x, mastFoot - 0.5, top.z, 0.42, top.y - mastFoot + 1.1, 0.42, POLE);
    m.fx({ glow: LIT });
    m.box(top.x, top.y + 0.6, top.z, 0.9, 1.1, 0.9, mul3(PAPER[1], 1.15));
    m.fx({});
  }
  st.lanterns.forEach((h, k) => {
    m.fx({});
    m.box(h.x, h.y - 0.45, h.z, 0.08, 0.45, 0.08, CORD);
    m.fx({ glow: LIT });
    m.box(h.x, h.y - 1.5, h.z, 0.8, 1.05, 0.8, mul3(PAPER[(i + k) % PAPER.length], 1.15));
  });
  return m.build();
}

/** draws them: a mesh for each string (built the first time it goes up) and a point of light for each lantern */
export class Garlands {
  group = new THREE.Group();
  glow = new GlowPoints(PORTS.length * GARLAND.strings * (GARLAND.each + 1), true);
  private layouts: Record<string, Strung[]> = {};
  private meshes: Record<string, (THREE.Mesh | undefined)[]> = {};
  private shown = '';
  heightAt: (x: number, z: number) => number = () => 0;

  constructor(private mat: THREE.Material) {}

  update(world: World) {
    let key = '';
    const up: number[] = [];
    for (const def of PORTS) {
      const st = world.ports[def.id];
      const n = st && !st.vacant ? stringsUp(feastIn(world, st), st.festivalUntil > world.t) : 0;
      up.push(n);
      key += n;
    }
    if (key === this.shown) return;
    this.shown = key;
    this.glow.clear();
    PORTS.forEach((def, p) => {
      const meshes = (this.meshes[def.id] ??= []);
      meshes.forEach((gm, i) => { if (gm) gm.visible = i < up[p]; });
      if (!up[p]) return;
      const mast = mastSpot(def.town, def.dock, this.heightAt);
      const lay = (this.layouts[def.id] ??= garlandLayout(mast.x, mast.z, turnOf(def.id), this.heightAt));
      for (let i = 0; i < up[p]; i++) {
        if (!meshes[i]) {
          const gm = new THREE.Mesh(stringMesh(lay[i], i, i === 0, this.heightAt(mast.x, mast.z)), this.mat);
          gm.matrixAutoUpdate = false;
          meshes[i] = gm;
          this.group.add(gm);
        }
        // (a light for each lantern: on at dusk, all but out by day — by day it is the paper that is seen)
        lay[i].lanterns.forEach((h, k) => this.glow.add(h.x, h.y - 1, h.z, PAPER[(i + k) % PAPER.length], 3.8, 0.3, 0.9, 1.7));
      }
      const top = lay[0].cord[0];
      this.glow.add(top.x, top.y + 1.1, top.z, PAPER[1], 4, 0.25, 0.9, 1.3);
    });
    this.glow.commit();
  }

  /** another world is shown: reckon again */
  reset() { this.shown = ''; }
  dispose() {
    this.glow.dispose();
    for (const id in this.meshes) for (const gm of this.meshes[id]) gm?.geometry.dispose();
  }
}
