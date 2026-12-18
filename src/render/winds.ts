// ---------------------------------------------------------------------------
// The little winds: luminous wisps that flow along the sea lanes where trade
// is alive, a faint dotted trail under them, and the dotted route of the
// selected ship. All are flat ribbons that keep a minimum on-screen width.
// ---------------------------------------------------------------------------
import * as THREE from 'three';
import { GOOD } from '../sim/data';
import { portPath } from '../sim/nav';
import type { Vec2, World } from '../sim/types';
import { U } from './env';
import { premultiplied } from './points';
import { clamp, hashStr, rgb, type RGB } from './util';

const VERT = /* glsl */ `
attribute vec3 aDir;     // tangent x, tangent z, side (-1 / +1)
attribute vec4 aColor;   // rgb, alpha
attribute vec2 aUV;      // distance along (world units), half width (world units)
uniform float uPx;
uniform float uPr;
uniform float uMinPx;
uniform float uMaxPx;
uniform float uNight;
varying vec4 vCol;
varying float vSide;
varying float vAlong;
void main() {
  vec3 p = position;
  float d = length(cameraPosition - p);
  // never thinner than uMinPx on screen, and never a band as broad as a pier when the camera comes close
  float px = uPr * d / uPx;
  float w = max(min(aUV.y, uMaxPx * px), uMinPx * px);
  p.xz += vec2(-aDir.y, aDir.x) * aDir.z * w;
  vCol = aColor;
  // up close and after dark the winds are a breath over the water, not the brightest thing in the harbour
  vCol.a *= mix(0.34, 1.0, smoothstep(140.0, 520.0, d)) * (1.0 - uNight * 0.4);
  vSide = aDir.z;
  vAlong = aUV.x;
  gl_Position = projectionMatrix * viewMatrix * vec4(p, 1.0);
}
`;
const FRAG = /* glsl */ `
precision highp float;
varying vec4 vCol;
varying float vSide;
varying float vAlong;
uniform float uDash;     // 0 solid, else dash period in world units
uniform float uTime;
uniform float uFlow;
void main() {
  // vSide is extrapolated past +-1 at multisampled edges; unclamped, alpha went negative there and
  // (premultiplied) drew black dashes along far lanes
  float a = vCol.a * max(0.0, 1.0 - vSide * vSide);
  if (uDash > 0.0) {
    float f = fract(vAlong / uDash - uTime * uFlow);
    a *= smoothstep(0.0, 0.12, f) * smoothstep(0.58, 0.42, f);
  }
  gl_FragColor = vec4(vCol.rgb * a, clamp(a, 0.0, 1.0) * 0.5);
}
`;

class Ribbon {
  mesh: THREE.Mesh;
  private pos: Float32Array; private dir: Float32Array; private col: Float32Array; private uv: Float32Array;
  private geo: THREE.BufferGeometry;
  private idx: Uint16Array | Uint32Array;
  private nv = 0; private ni = 0;
  private maxV: number;
  constructor(maxVerts: number, dash: number, flow: number, minPx: number, maxPx: number, order: number) {
    this.maxV = maxVerts;
    this.pos = new Float32Array(maxVerts * 3);
    this.dir = new Float32Array(maxVerts * 3);
    this.col = new Float32Array(maxVerts * 4);
    this.uv = new Float32Array(maxVerts * 2);
    this.idx = maxVerts > 65000 ? new Uint32Array(maxVerts * 3) : new Uint16Array(maxVerts * 3);
    const g = new THREE.BufferGeometry();
    g.setAttribute('position', new THREE.BufferAttribute(this.pos, 3).setUsage(THREE.DynamicDrawUsage));
    g.setAttribute('aDir', new THREE.BufferAttribute(this.dir, 3).setUsage(THREE.DynamicDrawUsage));
    g.setAttribute('aColor', new THREE.BufferAttribute(this.col, 4).setUsage(THREE.DynamicDrawUsage));
    g.setAttribute('aUV', new THREE.BufferAttribute(this.uv, 2).setUsage(THREE.DynamicDrawUsage));
    g.setIndex(new THREE.BufferAttribute(this.idx, 1).setUsage(THREE.DynamicDrawUsage));
    g.setDrawRange(0, 0);
    this.geo = g;
    const mat = new THREE.ShaderMaterial({
      vertexShader: VERT, fragmentShader: FRAG, side: THREE.DoubleSide,
      uniforms: { uPx: U.uPx, uPr: U.uPr, uTime: U.uTime, uDash: { value: dash }, uFlow: { value: flow }, uMinPx: { value: minPx }, uMaxPx: { value: maxPx }, uNight: U.uNight },
    });
    premultiplied(mat);
    this.mesh = new THREE.Mesh(g, mat);
    this.mesh.frustumCulled = false;
    this.mesh.renderOrder = order;
  }
  begin() { this.nv = 0; this.ni = 0; }
  /** start a strip; returns false if out of room for `n` points */
  room(n: number) { return this.nv + n * 2 <= this.maxV; }
  private stripStart = 0;
  startStrip() { this.stripStart = this.nv; }
  point(x: number, y: number, z: number, tx: number, tz: number, along: number, halfW: number, r: number, g: number, b: number, a: number) {
    const v = this.nv;
    for (let s = 0; s < 2; s++) {
      const o = v + s;
      this.pos[o * 3] = x; this.pos[o * 3 + 1] = y; this.pos[o * 3 + 2] = z;
      this.dir[o * 3] = tx; this.dir[o * 3 + 1] = tz; this.dir[o * 3 + 2] = s ? 1 : -1;
      this.col[o * 4] = r; this.col[o * 4 + 1] = g; this.col[o * 4 + 2] = b; this.col[o * 4 + 3] = a;
      this.uv[o * 2] = along; this.uv[o * 2 + 1] = halfW;
    }
    if (v > this.stripStart) {
      const p = v - 2;
      this.idx[this.ni++] = p; this.idx[this.ni++] = p + 1; this.idx[this.ni++] = v;
      this.idx[this.ni++] = p + 1; this.idx[this.ni++] = v + 1; this.idx[this.ni++] = v;
    }
    this.nv += 2;
  }
  end() {
    const g = this.geo;
    g.setDrawRange(0, this.ni);
    g.attributes.position.needsUpdate = true;
    g.attributes.aDir.needsUpdate = true;
    g.attributes.aColor.needsUpdate = true;
    g.attributes.aUV.needsUpdate = true;
    g.index!.needsUpdate = true;
  }
  dispose() { this.geo.dispose(); (this.mesh.material as THREE.Material).dispose(); }
}

interface Wisp { s: number; speed: number; phase: number; len: number; amp: number }
interface Lane {
  key: string;
  pts: Float32Array;   // x,z pairs resampled every STEP units
  n: number;
  len: number;
  color: RGB;
  strength: number;    // eased 0..1
  goal: number;
  raid: number;
  want: number;
  wisps: Wisp[];
  seen: boolean;
}

const STEP = 9;
const SEG = 14;
const pathCache = new Map<string, { pts: Float32Array; n: number; len: number }>();

function lanePath(from: string, to: string) {
  const key = from + '>' + to;
  let c = pathCache.get(key);
  if (c) return c;
  let pts: Vec2[] = portPath(from, to).pts.map((p) => ({ x: p.x, y: p.y }));
  // Chaikin corner cutting, endpoints kept
  for (let it = 0; it < 3 && pts.length > 2; it++) {
    const out: Vec2[] = [pts[0]];
    for (let i = 0; i < pts.length - 1; i++) {
      const a = pts[i], b = pts[i + 1];
      if (i > 0) out.push({ x: a.x * 0.75 + b.x * 0.25, y: a.y * 0.75 + b.y * 0.25 });
      if (i < pts.length - 2) out.push({ x: a.x * 0.25 + b.x * 0.75, y: a.y * 0.25 + b.y * 0.75 });
    }
    out.push(pts[pts.length - 1]);
    pts = out;
  }
  // resample at a fixed step, shifted to the right of travel so the two directions of a lane run side by side
  const res: number[] = [];
  let carry = 0;
  let total = 0;
  for (let i = 0; i < pts.length - 1; i++) {
    const a = pts[i], b = pts[i + 1];
    const dx = b.x - a.x, dy = b.y - a.y;
    const L = Math.hypot(dx, dy);
    if (L < 1e-6) continue;
    const nx = -dy / L, ny = dx / L;
    let d = carry;
    while (d < L) {
      const t = d / L;
      const endFade = Math.min(1, (total + d) / 60);
      res.push(a.x + dx * t + nx * 5 * endFade, a.y + dy * t + ny * 5 * endFade);
      d += STEP;
    }
    carry = d - L;
    total += L;
  }
  const last = pts[pts.length - 1];
  res.push(last.x, last.y);
  c = { pts: new Float32Array(res), n: res.length / 2, len: (res.length / 2 - 1) * STEP };
  pathCache.set(key, c);
  return c;
}

export class Winds {
  group = new THREE.Group();
  private trails: Ribbon;
  private wisps: Ribbon;
  private route: Ribbon;
  private lanes = new Map<string, Lane>();
  private maxLanes: number;
  private maxWisps: number;
  private visible = 0;
  private goalVisible = 0;
  private trailsDirty = true;

  constructor(quality: 'low' | 'medium' | 'high') {
    this.maxLanes = quality === 'low' ? 12 : quality === 'medium' ? 22 : 30;
    this.maxWisps = quality === 'low' ? 36 : quality === 'medium' ? 90 : 130;
    this.trails = new Ribbon(9000, 15, 0.22, 1.0, 2.0, 8);
    this.wisps = new Ribbon(this.maxWisps * (SEG + 1) * 2 + 8, 0, 0, 1.25, 7.0, 9);
    this.route = new Ribbon(600, 9, 0.9, 1.5, 3.5, 10);
    this.group.add(this.trails.mesh, this.wisps.mesh, this.route.mesh);
  }

  setVisible(on: boolean) { this.goalVisible = on ? 1 : 0; }

  /** re-read lane statistics (about once a second) */
  refresh(world: World) {
    const all = Object.values(world.stats.lanes).filter((l) => l.trips > 0.12);
    all.sort((a, b) => b.trips - a.trips);
    for (const l of this.lanes.values()) l.seen = false;
    const top = all.slice(0, this.maxLanes);
    for (const st of top) {
      let lane = this.lanes.get(st.key);
      if (!lane) {
        let path: { pts: Float32Array; n: number; len: number };
        try { path = lanePath(st.from, st.to); } catch { continue; }
        if (path.n < 3) continue;
        lane = { key: st.key, pts: path.pts, n: path.n, len: path.len, color: [1, 1, 1], strength: 0, goal: 0, raid: 0, want: 1, wisps: [], seen: true };
        this.lanes.set(st.key, lane);
        this.trailsDirty = true;
      }
      lane.seen = true;
      lane.goal = clamp(0.3 + st.trips / 4.5, 0.3, 1);
      lane.raid = clamp(st.raids / Math.max(0.4, st.trips) * 1.6);
      lane.want = clamp(Math.round(st.trips * 1.3 + 1), 2, 6);
      const gc = st.topGood ? rgb(GOOD[st.topGood].color) : ([1, 1, 1] as RGB);
      // mostly moon-white, a breath of the cargo's colour
      lane.color = [0.62 + gc[0] * 0.5, 0.74 + gc[1] * 0.5, 0.78 + gc[2] * 0.5];
    }
    for (const l of this.lanes.values()) if (!l.seen) l.goal = 0;
  }

  private rebuildTrails(time: number) {
    const r = this.trails;
    r.begin();
    for (const lane of this.lanes.values()) {
      if (lane.strength < 0.02 || !r.room(lane.n)) continue;
      r.startStrip();
      const a = 0.3 * lane.strength * this.visible;
      const rr = lane.color[0] * (1 + lane.raid * 0.9), gg = lane.color[1] * (1 - lane.raid * 0.5), bb = lane.color[2] * (1 - lane.raid * 0.6);
      for (let i = 0; i < lane.n; i++) {
        const i0 = Math.max(0, i - 1), i1 = Math.min(lane.n - 1, i + 1);
        let tx = lane.pts[i1 * 2] - lane.pts[i0 * 2], tz = lane.pts[i1 * 2 + 1] - lane.pts[i0 * 2 + 1];
        const tl = Math.hypot(tx, tz) || 1;
        tx /= tl; tz /= tl;
        const ends = Math.min(1, i / 5, (lane.n - 1 - i) / 5);
        r.point(lane.pts[i * 2], 1.0, lane.pts[i * 2 + 1], tx, tz, i * STEP, 0.55, rr, gg, bb, a * ends);
      }
    }
    r.end();
    void time;
  }

  update(dt: number, time: number, selRoute: { pts: Float32Array; n: number } | null) {
    this.visible += (this.goalVisible - this.visible) * Math.min(1, dt * 3);
    const show = this.visible > 0.01;
    this.trails.mesh.visible = show;
    this.wisps.mesh.visible = show;
    if (show) {
      let changing = this.trailsDirty || Math.abs(this.goalVisible - this.visible) > 0.01;
      for (const lane of this.lanes.values()) {
        const before = lane.strength;
        lane.strength += (lane.goal - lane.strength) * Math.min(1, dt * 0.8);
        if (Math.abs(before - lane.strength) > 0.0015) changing = true;
        if (lane.goal === 0 && lane.strength < 0.02) { this.lanes.delete(lane.key); changing = true; }
      }
      if (changing) { this.rebuildTrails(time); this.trailsDirty = false; }

      // wisps
      const w = this.wisps;
      w.begin();
      let budget = this.maxWisps;
      for (const lane of this.lanes.values()) {
        // keep the population near what the lane deserves
        while (lane.wisps.length < lane.want && lane.goal > 0) {
          const h = hashStr(lane.key + lane.wisps.length);
          lane.wisps.push({ s: ((h % 1000) / 1000) * (lane.len + 160), speed: 15 + (h % 7), phase: (h % 628) / 100, len: 62 + (h % 40), amp: 2.4 + (h % 5) * 0.7 });
        }
        if (lane.wisps.length > lane.want) lane.wisps.length = lane.want;
        const flick = lane.raid > 0.05 ? 0.75 + 0.25 * Math.sin(time * 9 + lane.len) * Math.sin(time * 2.3) : 1;
        const cr = lane.color[0] * (1 + lane.raid * 1.3), cg = lane.color[1] * (1 - lane.raid * 0.55), cb = lane.color[2] * (1 - lane.raid * 0.65);
        for (const wp of lane.wisps) {
          wp.s += wp.speed * dt;
          const span = lane.len + wp.len + 30;
          if (wp.s > span) wp.s -= span;
          if (budget <= 0 || !w.room(SEG + 1)) continue;
          budget--;
          w.startStrip();
          const alpha = (0.5 + 0.5 * lane.strength) * this.visible * flick * 1.15;
          for (let k = 0; k <= SEG; k++) {
            const u = k / SEG;                         // 0 head .. 1 tail
            const d = wp.s - u * wp.len;
            const f = clamp(d / STEP, 0, lane.n - 1.001);
            const i = Math.floor(f), fr = f - i;
            const x0 = lane.pts[i * 2], z0 = lane.pts[i * 2 + 1], x1 = lane.pts[i * 2 + 2], z1 = lane.pts[i * 2 + 3];
            let tx = x1 - x0, tz = z1 - z0;
            const tl = Math.hypot(tx, tz) || 1;
            tx /= tl; tz /= tl;
            // a gentle weave across the lane, and a lift like breath
            const weave = Math.sin(d * 0.045 + wp.phase + time * 0.6) * wp.amp + Math.sin(d * 0.11 + wp.phase * 2.0) * wp.amp * 0.35;
            const x = x0 + (x1 - x0) * fr - tz * weave, z = z0 + (z1 - z0) * fr + tx * weave;
            const y = 2.2 + Math.sin(d * 0.06 + wp.phase) * 0.9;
            const inside = d > 0 && d < lane.len ? Math.min(1, d / 30, (lane.len - d) / 30) : 0;
            const shape = Math.pow(1 - u, 1.6) * Math.min(1, u * 9);
            w.point(x, y, z, tx, tz, d, 0.25 + 1.5 * Math.sin(Math.min(1, u * 3.2) * Math.PI * 0.5) * (1 - u * 0.75), cr * 1.5, cg * 1.5, cb * 1.5, alpha * shape * inside);
          }
        }
      }
      w.end();
    }

    // route of the selected ship
    const r = this.route;
    if (selRoute && selRoute.n >= 2) {
      r.mesh.visible = true;
      r.begin();
      r.startStrip();
      let along = 0;
      const n = Math.min(selRoute.n, 280);
      for (let i = 0; i < n; i++) {
        const i0 = Math.max(0, i - 1), i1 = Math.min(n - 1, i + 1);
        let tx = selRoute.pts[i1 * 2] - selRoute.pts[i0 * 2], tz = selRoute.pts[i1 * 2 + 1] - selRoute.pts[i0 * 2 + 1];
        const tl = Math.hypot(tx, tz) || 1;
        tx /= tl; tz /= tl;
        if (i > 0) along += Math.hypot(selRoute.pts[i * 2] - selRoute.pts[i * 2 - 2], selRoute.pts[i * 2 + 1] - selRoute.pts[i * 2 - 1]);
        const fadeIn = Math.min(1, along / 14);
        r.point(selRoute.pts[i * 2], 1.6, selRoute.pts[i * 2 + 1], tx, tz, along, 0.75, 1.3, 1.02, 0.5, 0.95 * fadeIn);
      }
      r.end();
    } else r.mesh.visible = false;
  }

  reset() { this.lanes.clear(); this.trailsDirty = true; }

  dispose() { this.trails.dispose(); this.wisps.dispose(); this.route.dispose(); }
}
