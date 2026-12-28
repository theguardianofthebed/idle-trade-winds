// ---------------------------------------------------------------------------
// A burnt town looks burnt, and is seen to build again.
//
// A great fire (sim/calamity.ts) was a flash, a column of smoke — and under the smoke the roofs, the trees and the
// lit windows of the town were what they had been the day before. Now two things show it:
//
//   - soot: the roofs and the ground about the middle of the town are charred in patches and their windows are
//     dark (a uniform of the land's material: worldmat.ts `uScorch`). All of it the day of the fire; less as the
//     weeks pass and as the timber goes in; none once the town is no longer spoken of as building again.
//   - scaffolds: frames of new pale timber stand among the houses, the first a couple of days after the fire and
//     one more for every share of the timber that has gone in. They come down when the building is done.
//
// Reads the world, never changes it, and throws no dice: where the scaffolds stand comes of the town's place
// alone. The reckoning (`sootOf`, `scaffoldsUp`, `scaffoldLayout`) is plain maths, tested in tests/ruins.test.ts.
// What "building again" means is calamity.ts's to say (`stillBuilding`, `timberOwed`, `fireOf`).
// ---------------------------------------------------------------------------
import { CALAMITY, fireOf, stillBuilding, timberAsked, timberOwed } from '../sim/calamity';
import { PORTS } from '../sim/data';
import type { World } from '../sim/types';
import * as THREE from 'three';
import { U } from './env';
import { GARLAND, mastSpot, turnOf } from './garland';
import { Mesher, rgb } from './util';

export const RUINS = {
  /** scaffolds a town can have up at once */
  frames: 6,
  /** days after the fire before the first goes up (the embers are still warm) */
  wait: 2,
  /** how near the middle of the town, and how far from it, a scaffold stands */
  near: 7, far: 25,
  /** how far from the middle of the town the soot reaches (it thins to nothing over the outer half) */
  reach: 46,
  /** how much soot is left for as long as timber is still to go in, however long ago the fire was */
  owed: 0.6,
  /** towns that can be shown charred at once (fires are a hundred and fifty days apart: a third would be a wonder) */
  atOnce: 2,
};

/** how much of its smoke-black a town still wears by the clock alone: 1 on the day of the fire, 0 `CALAMITY.days` after */
function fresh(now: number, fireT: number): number {
  if (now < fireT) return 0;
  const u = (now - fireT) / (24 * CALAMITY.days);
  return u >= 1 ? 0 : 1 - u * u;
}

/**
 * How charred a burnt town looks, 0..1: all of it on the day of the fire, thinning over the weeks it is spoken of
 * as rebuilding — and never less than a share of the timber still owed, so that a town whose timber is slow to come
 * stays black for as long as the map says it is building. 0 for a town that never burnt or has done building.
 * `owed`: calamity.ts `timberOwed` (null: nothing to put in).
 */
export function sootOf(now: number, fireT: number | undefined, owed: { left: number; of: number } | null): number {
  if (fireT === undefined || now < fireT) return 0;
  const timber = owed && owed.of > 0 ? RUINS.owed * Math.min(1, Math.max(0, owed.left / owed.of)) : 0;
  return Math.max(fresh(now, fireT), timber);
}

/**
 * How many scaffolds stand in a burnt town: none while it still burns (`RUINS.wait` days), then one, and one more
 * for each further sixth of the timber that has gone in — all of them while the last sixth goes in, and none once the
 * town is done building (`building` false: calamity.ts `stillBuilding`). A fire that asked for no timber has them
 * go up with the days instead.
 */
export function scaffoldsUp(now: number, fireT: number | undefined, owed: { left: number; of: number } | null, building: boolean, asked: boolean): number {
  if (fireT === undefined || !building || now < fireT + 24 * RUINS.wait) return 0;
  const done = asked
    ? (owed && owed.of > 0 ? 1 - Math.min(1, Math.max(0, owed.left / owed.of)) : 1)
    : Math.min(1, (now - fireT) / (24 * CALAMITY.days));
  // (the last goes up while the last share of the timber is still going in: when the last crate is in a town is soon
  // done building, and a slow town never showed its sixth — found in review)
  return Math.min(RUINS.frames, 1 + Math.floor(done * RUINS.frames + 1e-6));
}

/** one scaffold: where it stands, which way it is turned, how wide, deep and tall it is */
export interface Scaffold { x: number; y: number; z: number; rot: number; w: number; d: number; h: number }

/**
 * Where a town's scaffolds stand, in the order they go up: round the middle of the town (`cx`, `cz`), on dry
 * ground. The same town gives the same places every time (`turn` — any number that is the town's own).
 */
export function scaffoldLayout(cx: number, cz: number, turn: number, heightAt: (x: number, z: number) => number): Scaffold[] {
  const out: Scaffold[] = [];
  for (let i = 0; i < RUINS.frames; i++) {
    // (opposite sides first, as the festival strings go up: two scaffolds do not stand side by side)
    const slot = (i % 2) * (RUINS.frames / 2) + Math.floor(i / 2);
    const a = turn * 1.7 + 0.5 + (slot / RUINS.frames) * Math.PI * 2;
    const wob = 0.5 + 0.5 * Math.sin(turn * 5.1 + i * 2.7);
    let r = RUINS.near + (RUINS.far - RUINS.near) * wob;
    // (none is stood in the sea: one that would reach the water stands nearer the middle)
    while (r > 2 && heightAt(cx + Math.cos(a) * r, cz + Math.sin(a) * r) < GARLAND.dry) r -= 2;
    const x = cx + Math.cos(a) * r, z = cz + Math.sin(a) * r;
    out.push({
      x, z, y: heightAt(x, z), rot: turn * 3.1 + i * 1.9,
      w: 4.6 + 1.6 * Math.sin(turn * 2.3 + i * 4.1) ** 2, d: 3.4 + 1.2 * Math.cos(turn * 1.9 + i * 3.3) ** 2, h: 6.2 + 2.4 * wob,
    });
  }
  return out;
}

const NEW_WOOD = rgb('#d9b98a');
const PLANK = rgb('#c2a070');
const ROPE = rgb('#6e5a48');
const CHARRED = rgb('#1c1a1b');

/** one scaffold as a mesh: four poles, two rings of ledgers, planks to stand on, a ladder, a stack of timber beside it */
function scaffoldMesh(s: Scaffold): THREE.BufferGeometry {
  const m = new Mesher();
  m.at(s.x, s.y, s.z, s.rot).fx({});
  const hw = s.w / 2, hd = s.d / 2, t = 0.28;
  for (const [px, pz] of [[-hw, -hd], [hw, -hd], [hw, hd], [-hw, hd]]) m.box(px, -0.6, pz, t, s.h + 0.6 + (px * pz > 0 ? 0.9 : 0.3), t, NEW_WOOD);
  for (const lv of [0.42, 0.8]) {
    const y = s.h * lv;
    m.box(0, y, -hd, s.w + 0.5, t * 0.8, t * 0.8, NEW_WOOD);
    m.box(0, y, hd, s.w + 0.5, t * 0.8, t * 0.8, NEW_WOOD);
    m.box(-hw, y, 0, t * 0.8, t * 0.8, s.d + 0.5, NEW_WOOD);
    m.box(hw, y, 0, t * 0.8, t * 0.8, s.d + 0.5, NEW_WOOD);
    // planks to stand on, along one side at each level
    m.box(0, y + t * 0.8, lv < 0.5 ? -hd + 0.5 : hd - 0.5, s.w - 0.2, 0.1, 0.9, PLANK);
  }
  // a brace across the front, and a ladder leaning on one end
  const both = (a: number[], b: number[], c: number[], d: number[]) => { m.quad(a, b, c, d, ROPE); m.quad(d, c, b, a, ROPE); };
  both([-hw, 0.2, -hd - 0.02], [-hw, 0.45, -hd - 0.02], [hw, s.h * 0.42 + 0.25, -hd - 0.02], [hw, s.h * 0.42, -hd - 0.02]);
  for (const side of [-0.28, 0.28]) both([hw + 1.5, 0, side - 0.05], [hw + 1.5, 0, side + 0.05], [hw + 0.15, s.h * 0.8, side + 0.05], [hw + 0.15, s.h * 0.8, side - 0.05]);
  // what the fire left of the house that stood here, and the new timber waiting to go up
  m.box(-hw * 0.4, -0.3, hd * 0.2, 0.34, 2.3, 0.34, CHARRED);
  m.box(hw * 0.5, -0.3, -hd * 0.3, 0.3, 1.4, 0.3, CHARRED);
  for (let k = 0; k < 3; k++) m.box(-hw - 1.3, k * 0.3, 0, 0.9 - k * 0.22, 0.3, s.d * 0.9, k % 2 ? PLANK : NEW_WOOD);
  return m.build();
}

/** draws them: the soot (a uniform of the land's material) and a mesh for each scaffold (built the first time it goes up) */
export class Ruins {
  group = new THREE.Group();
  private layouts: Record<string, Scaffold[]> = {};
  private meshes: Record<string, (THREE.Mesh | undefined)[]> = {};
  private mids: Record<string, { x: number; z: number }> = {};
  private shown = '';
  heightAt: (x: number, z: number) => number = () => 0;

  constructor(private mat: THREE.Material) {}

  update(world: World) {
    let key = '';
    const up: number[] = [];
    const black: { x: number; z: number; soot: number }[] = [];
    for (const def of PORTS) {
      const st = world.ports[def.id];
      const fire = st && !st.vacant ? fireOf(st) : undefined;
      if (!st || !fire) { up.push(0); key += '0'; continue; }
      const owed = timberOwed(st);
      const building = stillBuilding(world, st);
      const soot = building ? sootOf(world.t, fire.t, owed) : 0;
      if (soot > 0) {
        const mid = (this.mids[def.id] ??= mastSpot(def.town, def.dock, this.heightAt));
        black.push({ x: mid.x, z: mid.z, soot });
      }
      const n = scaffoldsUp(world.t, fire.t, owed, building, timberAsked(st) !== null);
      up.push(n);
      key += n;
    }
    // the blackest towns first, should there ever be more than can be shown
    black.sort((a, b) => b.soot - a.soot);
    const slots = U.uScorch.value;
    for (let i = 0; i < slots.length; i++) {
      const b = black[i];
      if (b) slots[i].set(b.x, b.z, RUINS.reach, b.soot);
      else slots[i].set(0, 0, 1, 0);
    }
    if (key === this.shown) return;
    this.shown = key;
    PORTS.forEach((def, p) => {
      const meshes = (this.meshes[def.id] ??= []);
      meshes.forEach((gm, i) => { if (gm) gm.visible = i < up[p]; });
      if (!up[p]) return;
      const mid = (this.mids[def.id] ??= mastSpot(def.town, def.dock, this.heightAt));
      const lay = (this.layouts[def.id] ??= scaffoldLayout(mid.x, mid.z, turnOf(def.id), this.heightAt));
      for (let i = 0; i < up[p]; i++) {
        if (meshes[i]) continue;
        const gm = new THREE.Mesh(scaffoldMesh(lay[i]), this.mat);
        gm.matrixAutoUpdate = false;
        meshes[i] = gm;
        this.group.add(gm);
      }
    });
  }

  /** another world is shown: reckon again */
  reset() { this.shown = ''; }
  dispose() {
    for (const id in this.meshes) for (const gm of this.meshes[id]) gm?.geometry.dispose();
    for (const s of U.uScorch.value) s.set(0, 0, 1, 0);
  }
}
