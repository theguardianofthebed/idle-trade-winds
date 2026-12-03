// ---------------------------------------------------------------------------
// Island shapes: organic coastlines that always stay inside IslandDef.radius,
// a height function per island, terrain meshes with baked vertex colour,
// vegetation, and the shore-distance texture the sea shader uses for shallows.
// ---------------------------------------------------------------------------
import * as THREE from 'three';
import { ISLANDS, PORT } from '../sim/data';
import type { Biome, IslandDef, PortDef } from '../sim/types';
import { Mesher, TAU, angDiff, clamp, fbm, lerp, mix3, mul3, rgb, rng, smooth, vnoise, type RGB } from './util';

const COAST_N = 720;

interface Params {
  rise: number; low: number; lowCap: number; spread: number; rough: number; beach: number; ridge: number;
  cone?: boolean; terr?: number; terrStep?: number; townSlope?: number; peakOff?: number; trees: number;
}

const BIOME_PARAMS: Record<Biome, Params> = {
  verdant: { rise: 0.5, low: 0.16, lowCap: 6, spread: 0.55, rough: 2.2, beach: 0.1, ridge: 0.45, trees: 1 },
  golden: { rise: 0.5, low: 0.2, lowCap: 7, spread: 0.6, rough: 2.0, beach: 0.1, ridge: 0.4, trees: 0.55 },
  rocky: { rise: 0.14, low: 0.34, lowCap: 15, spread: 0.44, rough: 6, beach: 0.03, ridge: 0.9, trees: 0.3 },
  misty: { rise: 0.4, low: 0.2, lowCap: 7, spread: 0.5, rough: 3, beach: 0.08, ridge: 0.55, trees: 0.9 },
  ashen: { rise: 0.3, low: 0.14, lowCap: 5, spread: 0.62, rough: 3.5, beach: 0.1, ridge: 0.3, cone: true, trees: 0.12 },
  pale: { rise: 0.6, low: 0.5, lowCap: 4, spread: 0.8, rough: 0.9, beach: 0.14, ridge: 0.2, trees: 0.14 },
};
const OVERRIDES: Record<string, Partial<Params>> = {
  pellam: { terr: 0.92, terrStep: 6.5, spread: 0.72, ridge: 0.2, rough: 1.2, trees: 0.45 },
  mistral: { terr: 0.85, terrStep: 5.5, spread: 0.62, trees: 0.7 },
  saffron: { terr: 0.6, terrStep: 4.5, trees: 0.5 },
  corran: { townSlope: 0.1, spread: 0.5 },
  greywater: { trees: 2.3, spread: 0.6 },
  ember: { peakOff: 0.1, spread: 0.7 },
  lanthe: { townSlope: 0.02, rough: 1.2, trees: 0.8 },
  wren: { townSlope: 0.06, trees: 0.9 },
  brinemoor: { townSlope: 0.015 },
  hook: { townSlope: 0.08, spread: 0.5, cone: false, ridge: 0.8, rise: 0.2, low: 0.3, lowCap: 9 },
  bell: { townSlope: 0.1, trees: 0.5 },
  auremar: { townSlope: 0.17, trees: 0.6 },
};

export interface Shape {
  def: IslandDef;
  port?: PortDef;
  R: number; cx: number; cz: number;
  /** facing unit vector (ports only) */
  fx: number; fz: number;
  townR: number;
  peakX: number; peakZ: number;
  params: Params;
  coastR(theta: number): number;
  height(x: number, z: number): number;
  /** terrace band index at a point, or -1 */
  band(x: number, z: number): number;
}

const TOWN_R: Record<string, number> = { capital: 0.3, major: 0.27, minor: 0.26, village: 0.3, haven: 0.3, lair: 0.2 };

export function makeShape(def: IslandDef): Shape {
  const port = def.portId ? PORT[def.portId] : undefined;
  const R = def.radius;
  const cx = def.center.x, cz = def.center.y;
  const seed = def.seed;
  const P: Params = { ...BIOME_PARAMS[def.biome], ...(OVERRIDES[def.id] ?? {}) };
  const big = R > 40;
  const coast = new Float32Array(COAST_N);
  for (let i = 0; i < COAST_N; i++) {
    const th = (i / COAST_N) * TAU;
    const c = Math.cos(th), s = Math.sin(th);
    const n = fbm(c * 1.25 + seed * 7.13, s * 1.25 + seed * 3.31, 4, seed);
    const n2 = fbm(c * 3.1 + seed * 1.7, s * 3.1 - seed * 2.3, 2, seed + 9);
    let r = big ? 0.8 + (n - 0.5) * 0.52 + (n2 - 0.5) * 0.1 : 0.78 + (n - 0.5) * 0.4;
    r = clamp(r, 0.56, 0.965);
    if (port) {
      const d = angDiff(th, port.facing);
      const w = Math.exp(-(d * d) / (2 * 0.42 * 0.42));
      r = lerp(r, 0.83, Math.min(1, w * 1.15));
      const cape = Math.exp(-((Math.abs(d) - 0.64) ** 2) / (2 * 0.15 * 0.15));
      r = lerp(r, 0.955, cape * 0.75);
    }
    coast[i] = r * R;
  }
  const coastR = (th: number) => {
    let f = ((th % TAU) + TAU) % TAU;
    f = (f / TAU) * COAST_N;
    const i = Math.floor(f);
    const k = f - i;
    return coast[i % COAST_N] * (1 - k) + coast[(i + 1) % COAST_N] * k;
  };

  const rnd = rng(seed * 7919);
  const fx = port ? Math.cos(port.facing) : 0;
  const fz = port ? Math.sin(port.facing) : 0;
  const peakOff = P.peakOff ?? 0.24;
  const peakX = port ? cx - fx * R * peakOff + (rnd() - 0.5) * R * 0.12 : cx + (rnd() - 0.5) * R * 0.25;
  const peakZ = port ? cz - fz * R * peakOff + (rnd() - 0.5) * R * 0.12 : cz + (rnd() - 0.5) * R * 0.25;
  const townR = port ? Math.max(13, R * TOWN_R[port.kind]) : 0;
  const tX = port ? port.town.x : 0, tZ = port ? port.town.y : 0;
  const H = def.height;
  const f1 = 1.9 / Math.max(R, 40);
  const s1 = seed * 1.37, s2 = seed * 2.91;
  const low = Math.min(H * P.low, P.lowCap);
  const slopeK = P.townSlope ?? 0.14;
  const terr = P.terr ?? 0;
  const step = P.terrStep ?? 6;

  const raw = (x: number, z: number): [number, number] => {
    const dx = x - cx, dz = z - cz;
    const d = Math.hypot(dx, dz);
    const rc = coastR(Math.atan2(dz, dx));
    if (d >= rc) return [-Math.min(5, (d - rc) * 0.28) - 0.06, -1];
    const edge = 1 - d / rc;
    const n1 = fbm(x * f1 + s1, z * f1 + s2, 4, seed);
    const n2 = fbm(x * 0.06 + s2, z * 0.06 + s1, 3, seed + 5);
    const ridged = clamp(1 - Math.abs(2 * n1 - 1) * 1.7);
    const pk = Math.hypot(x - peakX, z - peakZ) / (R * P.spread);
    const peak = P.cone ? Math.pow(Math.max(0, 1 - pk * 0.8), 1.3) : Math.exp(-pk * pk * 2.0);
    const inland = smooth(0, P.rise, edge);
    let h = smooth(0, P.beach, edge) * 1.3
      + inland * (low * (0.55 + 0.9 * n1) + (H - low) * peak * (1 - P.ridge + P.ridge * 1.5 * ridged))
      + inland * (n2 - 0.5) * P.rough;
    if (def.id === 'ember') {
      const pd = Math.hypot(x - peakX, z - peakZ);
      h -= smooth(11, 3.5, pd) * 11;
    }
    let tw = 0;
    if (port) {
      const tx = x - tX, tz = z - tZ;
      const td = Math.hypot(tx, tz);
      tw = 1 - smooth(townR * 0.75, townR * 1.7, td);
      if (tw > 0) {
        const a = -(tx * fx + tz * fz);
        const target = (1.9 + clamp(a + townR * 0.6, 0, townR * 2.2) * slopeK) * smooth(0, 0.06, edge) + (n2 - 0.5) * 0.5;
        h = lerp(h, target, tw);
      }
    }
    let band = -1;
    if (terr > 0 && h > 3.2) {
      const q = (h - 3.2) / step;
      const fl = Math.floor(q);
      const fr = q - fl;
      const hh = 3.2 + (fl + smooth(0.72, 1, fr)) * step;
      const k = terr * (1 - tw);
      h = lerp(h, hh, k);
      if (k > 0.3) band = fl;
    }
    h = Math.max(h, 0.1 + 0.5 * smooth(0, 0.06, edge));
    return [h, band];
  };

  return {
    def, port, R, cx, cz, fx, fz, townR, peakX, peakZ, params: P, coastR,
    height: (x, z) => raw(x, z)[0],
    band: (x, z) => raw(x, z)[1],
  };
}

export function makeShapes(): Shape[] {
  return ISLANDS.map(makeShape);
}

// --- shore distance texture ------------------------------------------------------

export const SHORE_RANGE = 110;
export const SHORE_BOUNDS = { minX: -1200, minZ: -860, w: 2400, h: 1720 };

/** R8 texture: 0 on land/coast → 1 at SHORE_RANGE units out to sea */
export function makeShoreTexture(shapes: Shape[], width = 1536): THREE.DataTexture {
  const height = Math.round((width * SHORE_BOUNDS.h) / SHORE_BOUNDS.w);
  const data = new Uint8Array(width * height).fill(255);
  const sx = SHORE_BOUNDS.w / width, sz = SHORE_BOUNDS.h / height;
  for (const sh of shapes) {
    const reach = sh.R + SHORE_RANGE;
    const x0 = Math.max(0, Math.floor((sh.cx - reach - SHORE_BOUNDS.minX) / sx));
    const x1 = Math.min(width - 1, Math.ceil((sh.cx + reach - SHORE_BOUNDS.minX) / sx));
    const z0 = Math.max(0, Math.floor((sh.cz - reach - SHORE_BOUNDS.minZ) / sz));
    const z1 = Math.min(height - 1, Math.ceil((sh.cz + reach - SHORE_BOUNDS.minZ) / sz));
    for (let j = z0; j <= z1; j++) {
      const z = SHORE_BOUNDS.minZ + (j + 0.5) * sz - sh.cz;
      for (let i = x0; i <= x1; i++) {
        const x = SHORE_BOUNDS.minX + (i + 0.5) * sx - sh.cx;
        const d = Math.hypot(x, z);
        if (d > reach) continue;
        const v = clamp((d - sh.coastR(Math.atan2(z, x))) / SHORE_RANGE);
        const b = Math.round(v * 255);
        const idx = j * width + i;
        if (b < data[idx]) data[idx] = b;
      }
    }
  }
  const tex = new THREE.DataTexture(data, width, height, THREE.RedFormat, THREE.UnsignedByteType);
  tex.magFilter = THREE.LinearFilter;
  tex.minFilter = THREE.LinearFilter;
  tex.wrapS = tex.wrapT = THREE.ClampToEdgeWrapping;
  tex.unpackAlignment = 1;
  tex.needsUpdate = true;
  return tex;
}

// --- palette ---------------------------------------------------------------------

interface Pal { sand: RGB; low: RGB; high: RGB; rock: RGB; peak: RGB; dark: RGB }
const PAL: Record<Biome, Pal> = {
  verdant: { sand: rgb('#ecdcae'), low: rgb('#86c460'), high: rgb('#4f9b55'), rock: rgb('#9a9482'), peak: rgb('#b4b29a'), dark: rgb('#3f7f4c') },
  golden: { sand: rgb('#f2dfa8'), low: rgb('#c6c56c'), high: rgb('#9fb05a'), rock: rgb('#c9ab82'), peak: rgb('#e0cca0'), dark: rgb('#8a9a4c') },
  rocky: { sand: rgb('#bdb6a6'), low: rgb('#86a070'), high: rgb('#6f8a6c'), rock: rgb('#82859a'), peak: rgb('#b8bccc'), dark: rgb('#5c6074') },
  misty: { sand: rgb('#d2d6c4'), low: rgb('#62a88c'), high: rgb('#3f8478'), rock: rgb('#7c8c94'), peak: rgb('#b8c8cc'), dark: rgb('#2f6a66') },
  ashen: { sand: rgb('#3d373c'), low: rgb('#5e5254'), high: rgb('#6c5c58'), rock: rgb('#4a4248'), peak: rgb('#352f34'), dark: rgb('#2c272c') },
  pale: { sand: rgb('#f5f0e2'), low: rgb('#e4e4d2'), high: rgb('#bccca4'), rock: rgb('#d2ccbc'), peak: rgb('#dcd8ca'), dark: rgb('#a8bc94') },
};
const BANDS: Record<string, RGB[]> = {
  pellam: [rgb('#dcc65c'), rgb('#74a24e'), rgb('#e6d274'), rgb('#7d6aa0'), rgb('#8fb65a')],
  mistral: [rgb('#4f9f6c'), rgb('#72bb7e'), rgb('#3f8a64'), rgb('#8cc88a')],
  saffron: [rgb('#e2953c'), rgb('#b9c460'), rgb('#cc5a30'), rgb('#ecc64a')],
};

/** returns [r,g,b,veg] */
function terrainColor(sh: Shape, x: number, z: number, h: number, ny: number, band: number, out: number[]) {
  const pal = PAL[sh.def.biome];
  const H = sh.def.height;
  const slope = 1 - ny;
  const patch = fbm(x * 0.035 + sh.def.seed, z * 0.035 - sh.def.seed, 3, sh.def.seed + 3);
  const hk = clamp(h / Math.max(H * 0.75, 8));
  let c: RGB = mix3(pal.low, pal.high, smooth(0.05, 0.6, hk + (patch - 0.5) * 0.5));
  c = mix3(c, pal.dark, smooth(0.55, 0.75, patch) * 0.5);
  let veg = 1;
  if (band >= 0 && BANDS[sh.def.id]) {
    const bs = BANDS[sh.def.id];
    const bc = bs[((band % bs.length) + bs.length) % bs.length];
    // crop rows: fine stripes following the contour
    const rows = 0.9 + 0.14 * Math.sin((x - sh.cx) * 1.1 + (z - sh.cz) * 0.7);
    c = mix3(c, mul3(bc, rows), 0.82 * (1 - smooth(0.12, 0.3, slope)));
    veg = 0.45;
  }
  // peaks
  const pk = smooth(0.62, 0.95, hk);
  c = mix3(c, pal.peak, pk * 0.7);
  veg *= 1 - pk * 0.7;
  // cliffs
  const rockW = smooth(0.2, 0.42, slope + (patch - 0.5) * 0.12);
  c = mix3(c, mix3(pal.rock, pal.dark, 0.25 * patch), rockW);
  veg *= 1 - rockW;
  // sand & wet edge
  const sandW = 1 - smooth(0.9, 2.6, h + (patch - 0.5) * 1.2);
  c = mix3(c, pal.sand, sandW * (1 - rockW * 0.6));
  veg *= 1 - sandW;
  if (h < 0.35) c = mix3(c, mul3(pal.sand, 0.72), smooth(0.35, -0.3, h));
  if (sh.def.id === 'ember') {
    const pd = Math.hypot(x - sh.peakX, z - sh.peakZ);
    c = mix3(c, rgb('#2a2024'), smooth(16, 6, pd) * 0.8);
  }
  const k = 0.9 + patch * 0.22;
  out[0] = c[0] * k; out[1] = c[1] * k; out[2] = c[2] * k; out[3] = veg;
}

// --- vegetation ------------------------------------------------------------------

const LEAF: Record<Biome, RGB[]> = {
  verdant: [rgb('#4f9d4c'), rgb('#63b257'), rgb('#3f8a4a'), rgb('#7cc063')],
  golden: [rgb('#7f9a48'), rgb('#5f8a44'), rgb('#96a852')],
  rocky: [rgb('#4c7a5a'), rgb('#3f6a54')],
  misty: [rgb('#2f6a5c'), rgb('#27584f'), rgb('#3a7a66')],
  ashen: [rgb('#5a5a4a'), rgb('#6a6048')],
  pale: [rgb('#9db884'), rgb('#b4c690')],
};
const TRUNK = rgb('#6b4f3a');

export function treeRound(m: Mesher, x: number, y: number, z: number, s: number, leaf: RGB, rot = 0) {
  m.at(x, y, z, rot, s).fx({});
  m.box(0, -0.3, 0, 0.36, 1.6, 0.36, TRUNK);
  m.fx({ sway: 0.3 * s, veg: 1 });
  m.lathe(0, 0, 0, [[0.0, 0.95], [1.25, 1.5], [1.5, 2.5], [0.95, 3.5], [0, 3.95]], 5, [mul3(leaf, 0.7), mul3(leaf, 0.82), leaf, mul3(leaf, 1.12), mul3(leaf, 1.2)], rot);
  m.fx({});
}
export function treePine(m: Mesher, x: number, y: number, z: number, s: number, leaf: RGB, rot = 0) {
  m.at(x, y, z, rot, s).fx({});
  m.box(0, -0.3, 0, 0.3, 1.5, 0.3, TRUNK);
  m.fx({ sway: 0.22 * s, veg: 0.6 });
  m.lathe(0, 0, 0, [[1.35, 0.9], [0.5, 2.6]], 5, [mul3(leaf, 0.72), leaf], rot);
  m.lathe(0, 0, 0, [[1.0, 2.2], [0.0, 4.6]], 5, [mul3(leaf, 0.9), mul3(leaf, 1.25)], rot + 0.6);
  m.fx({});
}
export function treeCypress(m: Mesher, x: number, y: number, z: number, s: number, leaf: RGB) {
  m.at(x, y, z, 0, s).fx({ sway: 0.25 * s, veg: 0.5 });
  m.lathe(0, 0, 0, [[0.0, 0.1], [0.55, 0.9], [0.62, 2.8], [0, 5.4]], 5, [mul3(leaf, 0.65), mul3(leaf, 0.8), leaf, mul3(leaf, 1.2)]);
  m.fx({});
}
export function bush(m: Mesher, x: number, y: number, z: number, s: number, leaf: RGB) {
  m.at(x, y, z, x * 3.1, s).fx({ sway: 0.08 * s, veg: 1 });
  m.lathe(0, 0, 0, [[0.0, -0.2], [0.9, 0.2], [0.75, 0.8], [0, 1.15]], 5, [mul3(leaf, 0.7), mul3(leaf, 0.85), leaf, mul3(leaf, 1.15)]);
  m.fx({});
}
export function rock(m: Mesher, x: number, y: number, z: number, s: number, c: RGB, rot: number) {
  m.at(x, y, z, rot, s).fx({});
  m.lathe(0, 0, 0, [[1.0, -0.6], [1.15, 0.25], [0.7, 1.0], [0, 1.25]], 5, [mul3(c, 0.7), mul3(c, 0.9), c, mul3(c, 1.15)], rot);
}

function plantTrees(m: Mesher, sh: Shape, detail: number) {
  const { def, R } = sh;
  const rnd = rng(def.seed * 104729 + 7);
  const P = sh.params;
  const leaves = LEAF[def.biome];
  const pal = PAL[def.biome];
  const target = Math.round(clamp(R * R * 0.017 * P.trees, 2, 330) * detail);
  let placed = 0;
  const pineBias = def.biome === 'misty' || def.biome === 'rocky' ? 0.9 : def.biome === 'verdant' ? 0.18 : 0.05;
  for (let tries = 0; tries < target * 14 && placed < target; tries++) {
    const a = rnd() * TAU;
    const rr = Math.sqrt(rnd()) * R * 0.95;
    const x = sh.cx + Math.cos(a) * rr, z = sh.cz + Math.sin(a) * rr;
    const h = sh.height(x, z);
    if (h < (def.id === 'greywater' ? 1.0 : 1.8)) continue;
    if (sh.port) {
      const td = Math.hypot(x - sh.port.town.x, z - sh.port.town.y);
      if (td < sh.townR * (def.id === 'greywater' ? 1.0 : 1.18)) continue;
    }
    if (sh.band(x, z) >= 0 && rnd() > 0.1) continue;
    const e = 1.5;
    const sl = Math.hypot(sh.height(x + e, z) - sh.height(x - e, z), sh.height(x, z + e) - sh.height(x, z - e)) / (2 * e);
    if (sl > 1.15) continue;
    if (def.id === 'ember' && Math.hypot(x - sh.peakX, z - sh.peakZ) < 22) continue;
    const forest = fbm(x * 0.03 + def.seed * 3, z * 0.03 + def.seed, 3, def.seed + 21);
    const dens = def.id === 'greywater' ? 0.2 : 0.47;
    if (forest < dens && rnd() > 0.12) continue;
    const hk = h / def.height;
    if (hk > 0.82 && def.biome !== 'misty') continue;
    const s = (0.95 + rnd() * 0.75) * (R < 40 ? 0.8 : 1.15);
    const leaf = mul3(leaves[Math.floor(rnd() * leaves.length)], 0.88 + rnd() * 0.26);
    const pick = rnd();
    if (def.biome === 'ashen' || def.biome === 'pale') bush(m, x, h, z, s * 1.2, leaf);
    else if (pick < pineBias || hk > 0.55) treePine(m, x, h, z, s * 1.15, leaf, rnd() * TAU);
    else if (def.biome === 'golden' && pick > 0.62) treeCypress(m, x, h, z, s * 1.05, mul3(leaf, 0.8));
    else treeRound(m, x, h, z, s, leaf, rnd() * TAU);
    placed++;
  }
  // boulders & sea stacks
  const nRocks = Math.round((def.biome === 'rocky' || def.biome === 'ashen' ? 16 : 6) * (R / 80) * detail) + (R < 40 ? 3 : 0);
  for (let i = 0; i < nRocks; i++) {
    const a = rnd() * TAU;
    const rc = sh.coastR(a);
    const nearSea = rnd() < 0.55;
    const rr = nearSea ? Math.min(rc + 2 + rnd() * 7, R - 3) : rc * (0.3 + rnd() * 0.6);
    const x = sh.cx + Math.cos(a) * rr, z = sh.cz + Math.sin(a) * rr;
    if (sh.port) {
      if (Math.abs(angDiff(a, sh.port.facing)) < 0.75 && rr > rc * 0.5) continue;
      if (Math.hypot(x - sh.port.town.x, z - sh.port.town.y) < sh.townR * 1.2) continue;
    }
    const h = sh.height(x, z);
    rock(m, x, Math.max(h, -0.6), z, (nearSea ? 1.4 : 1.0) * (0.9 + rnd() * 1.6), mul3(pal.rock, 0.85 + rnd() * 0.25), rnd() * TAU);
  }
}

// --- terrain mesh ----------------------------------------------------------------

export function buildTerrain(m: Mesher, sh: Shape, detail: number) {
  const { R, cx, cz } = sh;
  const rings = Math.round(clamp(R / 2.5, 12, 56) * (detail < 1 ? 0.75 : 1));
  const segs = Math.round(clamp(R * 0.95, 36, 132) * (detail < 1 ? 0.75 : 1));
  const total = rings + 2; // + underwater skirt
  const vp: Float32Array[] = [];
  const vn: Float32Array[] = [];
  const vc: number[][] = [];
  const lampR = sh.townR;
  const idx = (k: number, s: number) => k * segs + (s % segs);
  const tmp = [0, 0, 0, 0];
  const eps = 1.1;
  for (let k = 0; k <= total; k++) {
    for (let s = 0; s < segs; s++) {
      const th = (s / segs) * TAU;
      const rc = sh.coastR(th);
      let d: number;
      if (k <= rings) {
        const t = k / rings;
        // slightly denser sampling toward the coast
        d = rc * (1 - Math.pow(1 - t, 1.15));
      } else d = Math.min(rc + (k - rings) * 7, Math.max(rc + 0.5, R - 0.2 + (k - rings) * 0.1));
      const x = cx + Math.cos(th) * d, z = cz + Math.sin(th) * d;
      let h: number;
      let band = -1;
      if (k === rings) h = -0.08;
      else if (k > rings) h = -1.6 * (k - rings);
      else { h = sh.height(x, z); band = sh.band(x, z); }
      let nx = 0, ny = 1, nz = 0;
      if (k < rings) {
        const hx = sh.height(x + eps, z) - sh.height(x - eps, z);
        const hz = sh.height(x, z + eps) - sh.height(x, z - eps);
        nx = -hx / (2 * eps); nz = -hz / (2 * eps);
        const l = Math.hypot(nx, 1, nz);
        nx /= l; ny = 1 / l; nz /= l;
      }
      vp.push(new Float32Array([x, h, z]));
      vn.push(new Float32Array([nx, ny, nz]));
      terrainColor(sh, x, z, h, ny, band, tmp);
      let lamp = 0;
      if (sh.port && !sh.port.frontier) lamp = (1 - smooth(lampR * 0.25, lampR * 1.2, Math.hypot(x - sh.port.town.x, z - sh.port.town.y))) * 0.8;
      vc.push([tmp[0], tmp[1], tmp[2], tmp[3], lamp]);
    }
  }
  m.at(0, 0, 0).fx({});
  const FACET = 0.4;
  const fn = [0, 0, 0];
  const n0 = [0, 0, 0], n1 = [0, 0, 0], n2 = [0, 0, 0];
  const emit = (a: number, b: number, c: number) => {
    const pa = vp[a], pb = vp[b], pc = vp[c];
    const ux = pb[0] - pa[0], uy = pb[1] - pa[1], uz = pb[2] - pa[2];
    const vx = pc[0] - pa[0], vy = pc[1] - pa[1], vz = pc[2] - pa[2];
    fn[0] = uy * vz - uz * vy; fn[1] = uz * vx - ux * vz; fn[2] = ux * vy - uy * vx;
    let l = Math.hypot(fn[0], fn[1], fn[2]);
    if (l < 1e-9) return;
    if (fn[1] < 0) l = -l;
    fn[0] /= l; fn[1] /= l; fn[2] /= l;
    const blend = (n: Float32Array, o: number[]) => {
      o[0] = lerp(n[0], fn[0], FACET); o[1] = lerp(n[1], fn[1], FACET); o[2] = lerp(n[2], fn[2], FACET);
      const ll = Math.hypot(o[0], o[1], o[2]);
      o[0] /= ll; o[1] /= ll; o[2] /= ll;
    };
    blend(vn[a], n0); blend(vn[b], n1); blend(vn[c], n2);
    const ca = vc[a], cb = vc[b], cc = vc[c];
    m.triN(pa, pb, pc, n0, n1, n2, ca as unknown as RGB, cb as unknown as RGB, cc as unknown as RGB, ca[3], cb[3], cc[3], ca[4], cb[4], cc[4]);
  };
  for (let k = 0; k < total; k++) {
    for (let s = 0; s < segs; s++) {
      if (k === 0) {
        emit(idx(0, 0), idx(1, s), idx(1, s + 1));
        continue;
      }
      const a = idx(k, s), b = idx(k, s + 1), c = idx(k + 1, s), d = idx(k + 1, s + 1);
      if ((k + s) & 1) { emit(a, c, d); emit(a, d, b); }
      else { emit(a, c, b); emit(b, c, d); }
    }
  }
  plantTrees(m, sh, detail);
}

export { vnoise };
