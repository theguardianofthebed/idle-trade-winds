// ---------------------------------------------------------------------------
// Point-sprite systems:
//   GlowPoints – lamps, lanterns (static or small dynamic sets)
//   Ambient    – stateless shader-animated life: fireflies, smoke, steam, embers
//   Particles  – CPU pool for one-shot effects
// All use premultiplied-alpha blending so additive light and soft smoke can
// live in the same draw call.
// ---------------------------------------------------------------------------
import * as THREE from 'three';
import { U } from './env';
import type { RGB } from './util';

export function premultiplied(mat: THREE.Material) {
  mat.transparent = true;
  mat.depthWrite = false;
  mat.blending = THREE.CustomBlending;
  mat.blendEquation = THREE.AddEquation;
  mat.blendSrc = THREE.OneFactor;
  mat.blendDst = THREE.OneMinusSrcAlphaFactor;
  mat.blendSrcAlpha = THREE.OneFactor;
  mat.blendDstAlpha = THREE.OneMinusSrcAlphaFactor;
}

// --- glow points -----------------------------------------------------------------

const GLOW_VERT = /* glsl */ `
attribute vec4 aColor;   // rgb, night-only amount
attribute vec2 aSize;    // world size, flicker
uniform float uTime;
uniform float uNight;
uniform float uPx;
uniform float uPr;
varying vec3 vCol;
varying float vA;
void main() {
  vec4 mv = modelViewMatrix * vec4(position, 1.0);
  gl_Position = projectionMatrix * mv;
  float d = max(-mv.z, 1.0);
  float px = aSize.x * uPx / d;
  float minPx = 2.2 * uPr;
  float size = clamp(px, minPx, 96.0 * uPr);
  float ph = position.x * 12.9898 + position.z * 78.233;
  float fl = 1.0 - aSize.y * (0.5 + 0.5 * sin(uTime * (5.0 + fract(ph) * 6.0) + ph)) * (0.6 + 0.4 * sin(uTime * 13.7 + ph * 1.7));
  float on = mix(1.0, uNight, aColor.a);
  vA = on * fl * clamp(px / minPx, 0.28, 1.0);
  vCol = aColor.rgb;
  gl_PointSize = size;
  if (vA < 0.004) gl_Position = vec4(2.0, 2.0, 2.0, 1.0);
}
`;
const GLOW_FRAG = /* glsl */ `
precision highp float;
varying vec3 vCol;
varying float vA;
void main() {
  vec2 q = gl_PointCoord - 0.5;
  float r = length(q) * 2.0;
  float halo = exp(-r * r * 4.5) * 0.55;
  float core = smoothstep(0.34, 0.0, r);
  float a = (halo + core * 1.7) * vA * smoothstep(1.0, 0.75, r);
  gl_FragColor = vec4(vCol * a * 1.6, 0.0);
}
`;

export class GlowPoints {
  points: THREE.Points;
  private pos: Float32Array;
  private col: Float32Array;
  private size: Float32Array;
  private geo: THREE.BufferGeometry;
  count = 0;
  capacity: number;

  constructor(capacity: number, dynamic = false) {
    this.capacity = capacity;
    this.pos = new Float32Array(capacity * 3);
    this.col = new Float32Array(capacity * 4);
    this.size = new Float32Array(capacity * 2);
    this.geo = new THREE.BufferGeometry();
    const usage = dynamic ? THREE.DynamicDrawUsage : THREE.StaticDrawUsage;
    this.geo.setAttribute('position', new THREE.BufferAttribute(this.pos, 3).setUsage(usage));
    this.geo.setAttribute('aColor', new THREE.BufferAttribute(this.col, 4).setUsage(usage));
    this.geo.setAttribute('aSize', new THREE.BufferAttribute(this.size, 2).setUsage(usage));
    const mat = new THREE.ShaderMaterial({
      vertexShader: GLOW_VERT, fragmentShader: GLOW_FRAG,
      uniforms: { uTime: U.uTime, uNight: U.uNight, uPx: U.uPx, uPr: U.uPr },
    });
    premultiplied(mat);
    this.points = new THREE.Points(this.geo, mat);
    this.points.frustumCulled = false;
    this.points.renderOrder = 30;
    this.geo.setDrawRange(0, 0);
  }
  clear() { this.count = 0; }
  add(x: number, y: number, z: number, c: RGB, size: number, flicker = 0.2, night = 1, k = 1) {
    if (this.count >= this.capacity) return;
    const i = this.count++;
    this.pos[i * 3] = x; this.pos[i * 3 + 1] = y; this.pos[i * 3 + 2] = z;
    this.col[i * 4] = c[0] * k; this.col[i * 4 + 1] = c[1] * k; this.col[i * 4 + 2] = c[2] * k; this.col[i * 4 + 3] = night;
    this.size[i * 2] = size; this.size[i * 2 + 1] = flicker;
  }
  commit() {
    this.geo.setDrawRange(0, this.count);
    this.geo.attributes.position.needsUpdate = true;
    this.geo.attributes.aColor.needsUpdate = true;
    this.geo.attributes.aSize.needsUpdate = true;
  }
  dispose() { this.geo.dispose(); (this.points.material as THREE.Material).dispose(); }
}

// --- ambient ---------------------------------------------------------------------

const SPRITE_FRAG = /* glsl */ `
precision highp float;
varying vec4 vCol;     // rgb, alpha
varying float vAdd;
void main() {
  vec2 q = gl_PointCoord - 0.5;
  float r = length(q) * 2.0;
  float soft = smoothstep(1.0, 0.0, r);
  float a = mix(soft * soft, (exp(-r * r * 4.0) + smoothstep(0.35, 0.0, r) * 0.8) * smoothstep(1.0, 0.7, r), vAdd) * vCol.a;
  gl_FragColor = vec4(vCol.rgb * a, a * (1.0 - vAdd));
}
`;

const AMB_VERT = /* glsl */ `
attribute vec4 aColor;   // rgb, type
attribute vec4 aP;       // size, phase, spread, speed
uniform float uTime;
uniform float uNight;
uniform float uPx;
uniform float uPr;
uniform vec4 uWind;
uniform vec3 uSkyAmb;
uniform vec3 uSunCol;
varying vec4 vCol;
varying float vAdd;
void main() {
  float type = aColor.a;
  float ph = aP.y;
  vec3 p = position;
  float size = aP.x;
  float alpha = 1.0;
  vec3 c = aColor.rgb;
  vAdd = 1.0;
  if (type < 0.5) {
    float t = uTime * 0.3 + ph * 40.0;
    p += vec3(sin(t * 1.3 + ph * 7.0), 0.5 * sin(t * 2.1 + ph * 3.0), cos(t * 1.1 + ph * 11.0)) * 2.6;
    alpha = uNight * pow(0.5 + 0.5 * sin(uTime * 1.6 + ph * 90.0), 2.0);
    c *= 1.8;
  } else if (type < 2.5) {
    float life = fract(uTime * 0.06 * aP.w + ph);
    float steam = step(1.5, type);
    p.y += life * mix(20.0, 7.0, steam) * (0.6 + size * 0.2);
    p.xz += uWind.xy * life * life * mix(22.0, 6.0, steam) * (0.3 + uWind.z);
    p.xz += vec2(sin(ph * 50.0 + life * 5.0), cos(ph * 30.0 + life * 4.0)) * (0.4 + life * 1.2) * aP.z * 2.0;
    size *= 0.6 + life * 2.2;
    alpha = smoothstep(0.0, 0.1, life) * (1.0 - life) * mix(0.42, 0.3, steam);
    c *= uSkyAmb * 1.1 + uSunCol * 0.55;
    vAdd = 0.0;
  } else {
    float life = fract(uTime * 0.2 * (0.7 + fract(ph * 7.0) * 0.6) + ph);
    p.y += life * 10.0;
    p.xz += vec2(sin(ph * 50.0 + life * 7.0), cos(ph * 30.0 + life * 6.0)) * aP.z * (0.3 + life) + uWind.xy * life * 4.0;
    alpha = (1.0 - life) * (0.55 + 0.45 * sin(uTime * 9.0 + ph * 70.0)) * (0.5 + 0.5 * uNight);
    c *= 2.4;
  }
  vec4 mv = modelViewMatrix * vec4(p, 1.0);
  gl_Position = projectionMatrix * mv;
  float d = max(-mv.z, 1.0);
  float px = size * uPx / d;
  float minPx = mix(0.0, 1.6 * uPr, vAdd);
  gl_PointSize = clamp(px, max(minPx, 1.0), 160.0 * uPr);
  alpha *= mix(smoothstep(0.6, 2.5, px), clamp(px / max(minPx, 0.001), 0.3, 1.0), vAdd);
  vCol = vec4(c, alpha);
  if (alpha < 0.004) gl_Position = vec4(2.0, 2.0, 2.0, 1.0);
}
`;

export class Ambient {
  points: THREE.Points | null = null;
  private pos: number[] = [];
  private col: number[] = [];
  private p: number[] = [];
  private seed = 1;
  private rnd() { this.seed = (this.seed * 16807) % 2147483647; return this.seed / 2147483647; }

  /** type 0 firefly (count spread over `spread`), 1 smoke, 2 steam, 3 ember */
  add(type: number, x: number, y: number, z: number, c: RGB, size: number, count = 1, spread = 0) {
    for (let i = 0; i < count; i++) {
      let px = x, py = y, pz = z;
      if (type === 0) {
        const a = this.rnd() * Math.PI * 2, r = Math.sqrt(this.rnd()) * spread;
        px += Math.cos(a) * r; pz += Math.sin(a) * r; py += this.rnd() * 7;
      } else if (type === 3) {
        const a = this.rnd() * Math.PI * 2, r = Math.sqrt(this.rnd()) * spread;
        px += Math.cos(a) * r; pz += Math.sin(a) * r;
      }
      this.pos.push(px, py, pz);
      this.col.push(c[0], c[1], c[2], type);
      this.p.push(size * (0.8 + this.rnd() * 0.4), (i + this.rnd()) / Math.max(1, count), type === 0 ? 1 : Math.max(0.15, spread), 0.8 + this.rnd() * 0.5);
    }
  }
  build(): THREE.Points {
    const g = new THREE.BufferGeometry();
    g.setAttribute('position', new THREE.Float32BufferAttribute(this.pos, 3));
    g.setAttribute('aColor', new THREE.Float32BufferAttribute(this.col, 4));
    g.setAttribute('aP', new THREE.Float32BufferAttribute(this.p, 4));
    const mat = new THREE.ShaderMaterial({
      vertexShader: AMB_VERT, fragmentShader: SPRITE_FRAG,
      uniforms: { uTime: U.uTime, uNight: U.uNight, uPx: U.uPx, uPr: U.uPr, uWind: U.uWind, uSkyAmb: U.uSkyAmb, uSunCol: U.uSunCol },
    });
    premultiplied(mat);
    this.points = new THREE.Points(g, mat);
    this.points.frustumCulled = false;
    this.points.renderOrder = 28;
    return this.points;
  }
  dispose() { if (this.points) { this.points.geometry.dispose(); (this.points.material as THREE.Material).dispose(); } }
}

// --- particles -------------------------------------------------------------------

const PART_VERT = /* glsl */ `
attribute vec4 aColor;   // rgb, alpha
attribute vec3 aP;       // size, additive, lit
uniform float uPx;
uniform float uPr;
uniform vec3 uSkyAmb;
uniform vec3 uSunCol;
varying vec4 vCol;
varying float vAdd;
void main() {
  vec4 mv = modelViewMatrix * vec4(position, 1.0);
  gl_Position = projectionMatrix * mv;
  float d = max(-mv.z, 1.0);
  float px = aP.x * uPx / d;
  float minPx = mix(1.0, 1.8 * uPr, aP.y);
  gl_PointSize = clamp(px, minPx, 420.0 * uPr);
  vAdd = aP.y;
  vec3 c = aColor.rgb * mix(vec3(1.0), uSkyAmb * 1.1 + uSunCol * 0.6, aP.z);
  vCol = vec4(c, aColor.a * clamp(px / minPx, 0.35, 1.0));
  if (aColor.a < 0.003) gl_Position = vec4(2.0, 2.0, 2.0, 1.0);
}
`;

export interface Emit {
  x: number; y: number; z: number;
  vx?: number; vy?: number; vz?: number;
  life: number;
  size: number;
  /** size multiplier at end of life */
  grow?: number;
  color: RGB;
  /** brightness multiplier */
  k?: number;
  alpha?: number;
  additive?: number;
  lit?: number;
  drag?: number;
  gravity?: number;
  /** spiral: angular velocity & radius around (x,z) */
  spin?: number; radius?: number; angle?: number; radiusGrow?: number;
  /** fade-in fraction */
  fadeIn?: number;
  twinkle?: number;
  wind?: number;
}

export class Particles {
  points: THREE.Points;
  private n: number;
  private geo: THREE.BufferGeometry;
  private pos: Float32Array; private col: Float32Array; private ap: Float32Array;
  // simulation state
  private vel: Float32Array; private life: Float32Array; private max: Float32Array; private base: Float32Array; // r,g,b,alpha
  private misc: Float32Array; // size, grow, drag, gravity
  private spiral: Float32Array; // cx, cz, angle, spin, radius, radiusGrow
  private extra: Float32Array; // fadeIn, twinkle, wind
  private cursor = 0;
  alive = 0;

  constructor(capacity: number) {
    this.n = capacity;
    this.pos = new Float32Array(capacity * 3);
    this.col = new Float32Array(capacity * 4);
    this.ap = new Float32Array(capacity * 3);
    this.vel = new Float32Array(capacity * 3);
    this.life = new Float32Array(capacity);
    this.max = new Float32Array(capacity);
    this.base = new Float32Array(capacity * 4);
    this.misc = new Float32Array(capacity * 4);
    this.spiral = new Float32Array(capacity * 6);
    this.extra = new Float32Array(capacity * 3);
    this.geo = new THREE.BufferGeometry();
    this.geo.setAttribute('position', new THREE.BufferAttribute(this.pos, 3).setUsage(THREE.DynamicDrawUsage));
    this.geo.setAttribute('aColor', new THREE.BufferAttribute(this.col, 4).setUsage(THREE.DynamicDrawUsage));
    this.geo.setAttribute('aP', new THREE.BufferAttribute(this.ap, 3).setUsage(THREE.DynamicDrawUsage));
    const mat = new THREE.ShaderMaterial({
      vertexShader: PART_VERT, fragmentShader: SPRITE_FRAG,
      uniforms: { uPx: U.uPx, uPr: U.uPr, uSkyAmb: U.uSkyAmb, uSunCol: U.uSunCol },
    });
    premultiplied(mat);
    this.points = new THREE.Points(this.geo, mat);
    this.points.frustumCulled = false;
    this.points.renderOrder = 32;
  }

  emit(e: Emit) {
    // find a free slot (or overwrite the oldest in ring order)
    let i = this.cursor;
    for (let tries = 0; tries < 24; tries++) {
      if (this.life[i] <= 0) break;
      i = (i + 1) % this.n;
    }
    this.cursor = (i + 1) % this.n;
    this.pos[i * 3] = e.x; this.pos[i * 3 + 1] = e.y; this.pos[i * 3 + 2] = e.z;
    this.vel[i * 3] = e.vx ?? 0; this.vel[i * 3 + 1] = e.vy ?? 0; this.vel[i * 3 + 2] = e.vz ?? 0;
    this.life[i] = e.life; this.max[i] = e.life;
    const k = e.k ?? 1;
    this.base[i * 4] = e.color[0] * k; this.base[i * 4 + 1] = e.color[1] * k; this.base[i * 4 + 2] = e.color[2] * k; this.base[i * 4 + 3] = e.alpha ?? 1;
    this.misc[i * 4] = e.size; this.misc[i * 4 + 1] = e.grow ?? 1; this.misc[i * 4 + 2] = e.drag ?? 0; this.misc[i * 4 + 3] = e.gravity ?? 0;
    this.ap[i * 3 + 1] = e.additive ?? 1; this.ap[i * 3 + 2] = e.lit ?? 0;
    this.spiral[i * 6] = e.x; this.spiral[i * 6 + 1] = e.z; this.spiral[i * 6 + 2] = e.angle ?? 0; this.spiral[i * 6 + 3] = e.spin ?? 0;
    this.spiral[i * 6 + 4] = e.radius ?? 0; this.spiral[i * 6 + 5] = e.radiusGrow ?? 0;
    this.extra[i * 3] = e.fadeIn ?? 0.08; this.extra[i * 3 + 1] = e.twinkle ?? 0; this.extra[i * 3 + 2] = e.wind ?? 0;
  }

  update(dt: number, windX: number, windZ: number, time: number) {
    let alive = 0;
    const { pos, vel, life, max, base, misc, spiral, extra, col, ap } = this;
    for (let i = 0; i < this.n; i++) {
      if (life[i] <= 0) continue;
      life[i] -= dt;
      if (life[i] <= 0) { col[i * 4 + 3] = 0; continue; }
      alive++;
      const t = 1 - life[i] / max[i];
      const drag = misc[i * 4 + 2];
      if (drag > 0) {
        const f = Math.exp(-drag * dt);
        vel[i * 3] *= f; vel[i * 3 + 1] *= f; vel[i * 3 + 2] *= f;
      }
      vel[i * 3 + 1] -= misc[i * 4 + 3] * dt;
      const w = extra[i * 3 + 2];
      const spin = spiral[i * 6 + 3];
      if (spin !== 0) {
        spiral[i * 6] += (vel[i * 3] + windX * w) * dt; spiral[i * 6 + 1] += (vel[i * 3 + 2] + windZ * w) * dt;
        spiral[i * 6 + 2] += spin * dt;
        spiral[i * 6 + 4] += spiral[i * 6 + 5] * dt;
        const r = spiral[i * 6 + 4];
        pos[i * 3] = spiral[i * 6] + Math.cos(spiral[i * 6 + 2]) * r;
        pos[i * 3 + 2] = spiral[i * 6 + 1] + Math.sin(spiral[i * 6 + 2]) * r;
        pos[i * 3 + 1] += vel[i * 3 + 1] * dt;
      } else {
        pos[i * 3] += (vel[i * 3] + windX * w) * dt;
        pos[i * 3 + 1] += vel[i * 3 + 1] * dt;
        pos[i * 3 + 2] += (vel[i * 3 + 2] + windZ * w) * dt;
      }
      const fin = extra[i * 3];
      let a = base[i * 4 + 3] * (t < fin ? t / fin : 1) * (1 - t) * (1 - t * t * 0.3);
      const tw = extra[i * 3 + 1];
      if (tw > 0) a *= 1 - tw * (0.5 + 0.5 * Math.sin(time * 17 + i * 1.7));
      col[i * 4] = base[i * 4]; col[i * 4 + 1] = base[i * 4 + 1]; col[i * 4 + 2] = base[i * 4 + 2]; col[i * 4 + 3] = a;
      ap[i * 3] = misc[i * 4] * (1 + (misc[i * 4 + 1] - 1) * t);
    }
    this.alive = alive;
    this.geo.attributes.position.needsUpdate = true;
    this.geo.attributes.aColor.needsUpdate = true;
    this.geo.attributes.aP.needsUpdate = true;
  }

  clear() { this.life.fill(0); this.col.fill(0); }
  dispose() { this.geo.dispose(); (this.points.material as THREE.Material).dispose(); }
}
