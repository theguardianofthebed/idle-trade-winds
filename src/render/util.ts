// ---------------------------------------------------------------------------
// Shared helpers for the renderer: math, deterministic noise, colour, and a
// tiny "mesher" that accumulates vertex-coloured triangles into one geometry.
// ---------------------------------------------------------------------------
import * as THREE from 'three';

export const TAU = Math.PI * 2;
export const clamp = (x: number, a = 0, b = 1) => (x < a ? a : x > b ? b : x);
export const lerp = (a: number, b: number, t: number) => a + (b - a) * t;
export const smooth = (a: number, b: number, x: number) => {
  const t = clamp((x - a) / (b - a));
  return t * t * (3 - 2 * t);
};
export function angDiff(a: number, b: number): number {
  let d = (a - b) % TAU;
  if (d > Math.PI) d -= TAU;
  else if (d < -Math.PI) d += TAU;
  return d;
}

export function hashStr(s: string): number {
  let h = 2166136261;
  for (let i = 0; i < s.length; i++) {
    h ^= s.charCodeAt(i);
    h = Math.imul(h, 16777619);
  }
  return h >>> 0;
}

/** small deterministic PRNG (mulberry32) */
export function rng(seed: number): () => number {
  let a = seed >>> 0;
  return () => {
    a = (a + 0x6d2b79f5) | 0;
    let t = Math.imul(a ^ (a >>> 15), 1 | a);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

function ihash(x: number, y: number, s: number): number {
  let h = Math.imul(x, 374761393) ^ Math.imul(y, 668265263) ^ Math.imul(s, 1274126177);
  h = Math.imul(h ^ (h >>> 13), 1274126177);
  return ((h ^ (h >>> 16)) >>> 0) / 4294967296;
}

/** 2D value noise, 0..1 */
export function vnoise(x: number, y: number, s = 0): number {
  const xi = Math.floor(x);
  const yi = Math.floor(y);
  const xf = x - xi;
  const yf = y - yi;
  const u = xf * xf * (3 - 2 * xf);
  const v = yf * yf * (3 - 2 * yf);
  const a = ihash(xi, yi, s);
  const b = ihash(xi + 1, yi, s);
  const c = ihash(xi, yi + 1, s);
  const d = ihash(xi + 1, yi + 1, s);
  return a + (b - a) * u + (c - a) * v + (a - b - c + d) * u * v;
}

/** fractal value noise, 0..1 (clusters around 0.5) */
export function fbm(x: number, y: number, oct = 4, s = 0): number {
  let amp = 0.5;
  let f = 1;
  let sum = 0;
  let norm = 0;
  for (let i = 0; i < oct; i++) {
    sum += amp * vnoise(x * f, y * f, s + i * 17);
    norm += amp;
    amp *= 0.5;
    f *= 2.03;
  }
  return sum / norm;
}

// --- colour ------------------------------------------------------------------

export type RGB = readonly [number, number, number];
const _c = new THREE.Color();
/** sRGB hex -> linear rgb triple */
export function rgb(hex: number | string): RGB {
  _c.set(hex as THREE.ColorRepresentation);
  return [_c.r, _c.g, _c.b];
}
export const mix3 = (a: RGB, b: RGB, t: number): RGB => [a[0] + (b[0] - a[0]) * t, a[1] + (b[1] - a[1]) * t, a[2] + (b[2] - a[2]) * t];
export const mul3 = (a: RGB, k: number): RGB => [a[0] * k, a[1] * k, a[2] * k];

// --- tiling noise texture (shared by sea / sky / clouds) -----------------------

export function makeNoiseTexture(size = 256): THREE.DataTexture {
  const data = new Uint8Array(size * size * 4);
  const tile = (x: number, y: number, period: number, s: number) => {
    const xi = Math.floor(x);
    const yi = Math.floor(y);
    const xf = x - xi;
    const yf = y - yi;
    const u = xf * xf * (3 - 2 * xf);
    const v = yf * yf * (3 - 2 * yf);
    const w = (n: number) => ((n % period) + period) % period;
    const a = ihash(w(xi), w(yi), s);
    const b = ihash(w(xi + 1), w(yi), s);
    const c = ihash(w(xi), w(yi + 1), s);
    const d = ihash(w(xi + 1), w(yi + 1), s);
    return a + (b - a) * u + (c - a) * v + (a - b - c + d) * u * v;
  };
  for (let ch = 0; ch < 4; ch++) {
    for (let y = 0; y < size; y++) {
      for (let x = 0; x < size; x++) {
        let amp = 0.5;
        let period = 4;
        let sum = 0;
        let norm = 0;
        for (let o = 0; o < 5; o++) {
          sum += amp * tile((x / size) * period, (y / size) * period, period, 100 + ch * 31 + o * 7);
          norm += amp;
          amp *= 0.55;
          period *= 2;
        }
        const n = clamp((sum / norm - 0.5) * 1.9 + 0.5);
        data[(y * size + x) * 4 + ch] = Math.round(n * 255);
      }
    }
  }
  const tex = new THREE.DataTexture(data, size, size, THREE.RGBAFormat);
  tex.wrapS = tex.wrapT = THREE.RepeatWrapping;
  tex.magFilter = THREE.LinearFilter;
  tex.minFilter = THREE.LinearMipmapLinearFilter;
  tex.generateMipmaps = true;
  tex.needsUpdate = true;
  return tex;
}

// --- mesher --------------------------------------------------------------------

/**
 * Accumulates non-indexed triangles with per-vertex colour and an "aux" vec4:
 *   aux.x = glow (emissive at night, e.g. windows)   aux.y = sway (wind displacement in world units)
 *   aux.z = lamp (baked warm town light)             aux.w = vegetation weight (season tint)
 * A local frame (origin + yaw + scale) is applied to everything pushed.
 */
export class Mesher {
  pos: number[] = [];
  nor: number[] = [];
  col: number[] = [];
  aux: number[] = [];
  ox = 0; oy = 0; oz = 0; rc = 1; rs = 0; sc = 1;
  glow = 0; sway = 0; lamp = 0; veg = 0;
  /** vertical gradient strength for boxes / lathes (fake AO) */
  grad = 1;

  at(x: number, y: number, z: number, rot = 0, scale = 1): this {
    this.ox = x; this.oy = y; this.oz = z;
    this.rc = Math.cos(rot); this.rs = Math.sin(rot); this.sc = scale;
    return this;
  }
  fx(set: { glow?: number; sway?: number; lamp?: number; veg?: number }): this {
    this.glow = set.glow ?? 0; this.sway = set.sway ?? 0; this.lamp = set.lamp ?? 0; this.veg = set.veg ?? 0;
    return this;
  }
  get count() { return this.pos.length / 3; }

  private wx(x: number, z: number) { return this.ox + (x * this.rc + z * this.rs) * this.sc; }
  private wz(x: number, z: number) { return this.oz + (-x * this.rs + z * this.rc) * this.sc; }
  private wy(y: number) { return this.oy + y * this.sc; }

  private pushV(x: number, y: number, z: number, nx: number, ny: number, nz: number, c: RGB, k: number, sway: number) {
    this.pos.push(x, y, z);
    this.nor.push(nx, ny, nz);
    this.col.push(c[0] * k, c[1] * k, c[2] * k, this.veg);
    this.aux.push(this.glow, sway, this.lamp, 0);
  }

  /** flat-shaded triangle in local space; per-vertex colours, brightness and sway optional */
  tri(
    ax: number, ay: number, az: number, bx: number, by: number, bz: number, cx: number, cy: number, cz: number,
    ca: RGB, cb: RGB = ca, cc: RGB = ca, ka = 1, kb = 1, kc = 1, sa = this.sway, sb = this.sway, sc = this.sway,
  ) {
    const x0 = this.wx(ax, az), y0 = this.wy(ay), z0 = this.wz(ax, az);
    const x1 = this.wx(bx, bz), y1 = this.wy(by), z1 = this.wz(bx, bz);
    const x2 = this.wx(cx, cz), y2 = this.wy(cy), z2 = this.wz(cx, cz);
    const ux = x1 - x0, uy = y1 - y0, uz = z1 - z0;
    const vx = x2 - x0, vy = y2 - y0, vz = z2 - z0;
    let nx = uy * vz - uz * vy, ny = uz * vx - ux * vz, nz = ux * vy - uy * vx;
    const l = Math.hypot(nx, ny, nz) || 1;
    nx /= l; ny /= l; nz /= l;
    this.pushV(x0, y0, z0, nx, ny, nz, ca, ka, sa);
    this.pushV(x1, y1, z1, nx, ny, nz, cb, kb, sb);
    this.pushV(x2, y2, z2, nx, ny, nz, cc, kc, sc);
  }

  /** triangle in WORLD space (frame ignored) with explicit normals; winding is fixed to agree with them */
  triN(
    p0: ArrayLike<number>, p1: ArrayLike<number>, p2: ArrayLike<number>,
    n0: ArrayLike<number>, n1: ArrayLike<number>, n2: ArrayLike<number>,
    c0: RGB, c1: RGB, c2: RGB, v0 = this.veg, v1 = this.veg, v2 = this.veg, l0 = this.lamp, l1 = this.lamp, l2 = this.lamp,
  ) {
    const ux = p1[0] - p0[0], uy = p1[1] - p0[1], uz = p1[2] - p0[2];
    const vx = p2[0] - p0[0], vy = p2[1] - p0[1], vz = p2[2] - p0[2];
    const fx = uy * vz - uz * vy, fy = uz * vx - ux * vz, fz = ux * vy - uy * vx;
    const flip = fx * (n0[0] + n1[0] + n2[0]) + fy * (n0[1] + n1[1] + n2[1]) + fz * (n0[2] + n1[2] + n2[2]) < 0;
    const put = (p: ArrayLike<number>, n: ArrayLike<number>, c: RGB, v: number, l: number) => {
      this.pos.push(p[0], p[1], p[2]);
      this.nor.push(n[0], n[1], n[2]);
      this.col.push(c[0], c[1], c[2], v);
      this.aux.push(this.glow, this.sway, l, 0);
    };
    put(p0, n0, c0, v0, l0);
    if (flip) { put(p2, n2, c2, v2, l2); put(p1, n1, c1, v1, l1); }
    else { put(p1, n1, c1, v1, l1); put(p2, n2, c2, v2, l2); }
  }

  /** flat quad a-b-c-d (local space, any winding) */
  quad(a: ArrayLike<number>, b: ArrayLike<number>, c: ArrayLike<number>, d: ArrayLike<number>, col: RGB, ka = 1, kb = 1, kc = 1, kd = 1) {
    this.tri(a[0], a[1], a[2], b[0], b[1], b[2], c[0], c[1], c[2], col, col, col, ka, kb, kc);
    this.tri(a[0], a[1], a[2], c[0], c[1], c[2], d[0], d[1], d[2], col, col, col, ka, kc, kd);
  }

  /** box with base at y; darker at the bottom. `top` optionally recolours the lid. */
  box(x: number, y: number, z: number, sx: number, sy: number, sz: number, c: RGB, top?: RGB) {
    const x0 = x - sx / 2, x1 = x + sx / 2, z0 = z - sz / 2, z1 = z + sz / 2, y1 = y + sy;
    const lo = 1 - 0.2 * this.grad, hi = 1 + 0.05 * this.grad;
    this.quad([x0, y, z1], [x1, y, z1], [x1, y1, z1], [x0, y1, z1], c, lo, lo, hi, hi);
    this.quad([x1, y, z0], [x0, y, z0], [x0, y1, z0], [x1, y1, z0], c, lo, lo, hi, hi);
    this.quad([x1, y, z1], [x1, y, z0], [x1, y1, z0], [x1, y1, z1], c, lo, lo, hi, hi);
    this.quad([x0, y, z0], [x0, y, z1], [x0, y1, z1], [x0, y1, z0], c, lo, lo, hi, hi);
    this.quad([x0, y1, z1], [x1, y1, z1], [x1, y1, z0], [x0, y1, z0], top ?? c, hi, hi, hi, hi);
  }

  /** gable roof: ridge along local x (axis 'x') or z */
  gable(x: number, y: number, z: number, sx: number, h: number, sz: number, c: RGB, axis: 'x' | 'z' = 'x', gableCol?: RGB) {
    const x0 = x - sx / 2, x1 = x + sx / 2, z0 = z - sz / 2, z1 = z + sz / 2, yt = y + h;
    const g = gableCol ?? c;
    if (axis === 'x') {
      this.quad([x0, y, z1], [x1, y, z1], [x1, yt, z], [x0, yt, z], c, 0.9, 0.9, 1.08, 1.08);
      this.quad([x1, y, z0], [x0, y, z0], [x0, yt, z], [x1, yt, z], c, 0.9, 0.9, 1.08, 1.08);
      this.tri(x0, y, z0, x0, y, z1, x0, yt, z, g, g, g, 0.85, 0.85, 1);
      this.tri(x1, y, z1, x1, y, z0, x1, yt, z, g, g, g, 0.85, 0.85, 1);
    } else {
      this.quad([x1, y, z1], [x1, y, z0], [x, yt, z0], [x, yt, z1], c, 0.9, 0.9, 1.08, 1.08);
      this.quad([x0, y, z0], [x0, y, z1], [x, yt, z1], [x, yt, z0], c, 0.9, 0.9, 1.08, 1.08);
      this.tri(x0, y, z1, x1, y, z1, x, yt, z1, g, g, g, 0.85, 0.85, 1);
      this.tri(x1, y, z0, x0, y, z0, x, yt, z0, g, g, g, 0.85, 0.85, 1);
    }
  }

  /** four-sided pyramid (hip roof / spire) */
  pyramid(x: number, y: number, z: number, sx: number, h: number, sz: number, c: RGB) {
    const x0 = x - sx / 2, x1 = x + sx / 2, z0 = z - sz / 2, z1 = z + sz / 2, yt = y + h;
    this.tri(x0, y, z1, x1, y, z1, x, yt, z, c, c, c, 0.88, 0.88, 1.1);
    this.tri(x1, y, z1, x1, y, z0, x, yt, z, c, c, c, 0.88, 0.88, 1.1);
    this.tri(x1, y, z0, x0, y, z0, x, yt, z, c, c, c, 0.88, 0.88, 1.1);
    this.tri(x0, y, z0, x0, y, z1, x, yt, z, c, c, c, 0.88, 0.88, 1.1);
  }

  /**
   * surface of revolution around local Y at (x,z). profile = [radius, height][] from bottom to top.
   * `cols` may give one colour per profile point.
   */
  lathe(x: number, y: number, z: number, profile: ReadonlyArray<readonly [number, number]>, sides: number, c: RGB | ReadonlyArray<RGB>, phase = 0) {
    const colAt = (i: number): RGB => (typeof (c as RGB)[0] === 'number' ? (c as RGB) : (c as ReadonlyArray<RGB>)[Math.min(i, (c as ReadonlyArray<RGB>).length - 1)]);
    let hmin = Infinity, hmax = -Infinity;
    for (const q of profile) { hmin = Math.min(hmin, q[1]); hmax = Math.max(hmax, q[1]); }
    const hspan = hmax - hmin;
    const shade = (h: number) => (hspan < 0.5 ? 1 : 1 - 0.18 * this.grad + 0.24 * this.grad * ((h - hmin) / hspan));
    for (let i = 0; i < profile.length - 1; i++) {
      const [r0, h0] = profile[i];
      const [r1, h1] = profile[i + 1];
      const c0 = colAt(i), c1 = colAt(i + 1);
      const k0 = shade(h0), k1 = shade(h1);
      for (let s = 0; s < sides; s++) {
        const a0 = phase + (s / sides) * TAU, a1 = phase + ((s + 1) / sides) * TAU;
        const ca0 = Math.cos(a0), sa0 = Math.sin(a0), ca1 = Math.cos(a1), sa1 = Math.sin(a1);
        if (r0 > 1e-4) this.tri(x + ca0 * r0, y + h0, z + sa0 * r0, x + ca1 * r1, y + h1, z + sa1 * r1, x + ca1 * r0, y + h0, z + sa1 * r0, c0, c1, c0, k0, k1, k0);
        if (r1 > 1e-4) this.tri(x + ca0 * r0, y + h0, z + sa0 * r0, x + ca0 * r1, y + h1, z + sa0 * r1, x + ca1 * r1, y + h1, z + sa1 * r1, c0, c1, c1, k0, k1, k1);
      }
    }
  }

  build(): THREE.BufferGeometry {
    const g = new THREE.BufferGeometry();
    g.setAttribute('position', new THREE.Float32BufferAttribute(this.pos, 3));
    g.setAttribute('normal', new THREE.Float32BufferAttribute(this.nor, 3));
    g.setAttribute('aColor', new THREE.Float32BufferAttribute(this.col, 4));
    g.setAttribute('aAux', new THREE.Float32BufferAttribute(this.aux, 4));
    g.computeBoundingSphere();
    return g;
  }
}
