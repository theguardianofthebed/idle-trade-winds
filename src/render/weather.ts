// ---------------------------------------------------------------------------
// Localised weather: cloud masses over rain / storm cells, fog banks, standing
// mist, rain streaks and lightning.
// ---------------------------------------------------------------------------
import * as THREE from 'three';
import type { World } from '../sim/types';
import { MAX_CELLS, U, type Env } from './env';
import { premultiplied } from './points';
import { clamp, rng } from './util';

const PUFF_VERT = /* glsl */ `
attribute vec4 iPos;    // xyz, size
attribute vec4 iCol;    // darkness, alpha, seed, aspect
varying vec2 vUv;
varying vec4 vCol;
varying vec3 vWorld;
varying float vY;
void main() {
  vec4 mv = viewMatrix * vec4(iPos.xyz, 1.0);
  mv.xy += position.xy * iPos.w * vec2(1.0, iCol.w);
  vUv = position.xy;
  vCol = iCol;
  vWorld = iPos.xyz;
  vY = iPos.y + position.y * iPos.w * iCol.w * viewMatrix[1][1];
  gl_Position = projectionMatrix * mv;
}
`;
const PUFF_FRAG = /* glsl */ `
precision highp float;
varying vec2 vUv;
varying vec4 vCol;
varying vec3 vWorld;
varying float vY;
uniform sampler2D uNoise;
uniform vec3 uLit;
uniform vec3 uShade;
uniform vec3 uSunView;
uniform vec3 uFogCol;
uniform vec4 uFlash;
uniform float uTime;
void main() {
  float r = length(vUv);
  if (r > 1.0) discard;
  vec2 nuv = vUv * 0.22 + vec2(vCol.z * 7.31, vCol.z * 3.17) + uTime * 0.004;
  float n = texture2D(uNoise, nuv).r * 0.65 + texture2D(uNoise, nuv * 2.9).g * 0.35;
  float mask = smoothstep(1.0, 0.15, r + (n - 0.5) * 0.85);
  float nz = sqrt(max(1.0 - r * r, 0.0));
  vec3 N = normalize(vec3(vUv * 0.9, nz + 0.25));
  float l = dot(N, uSunView) * 0.5 + 0.5;
  l = l * 0.75 + n * 0.3;
  vec3 col = mix(uShade, uLit, smoothstep(0.25, 0.95, l));
  // storm bellies sink toward a bruised slate, keeping a pale lit crown. The darkest puffs (the low heart
  // of the storm) go nearly black-blue, so from high above the mass has depth: pale heads over dark gaps
  float deep = smoothstep(0.6, 1.0, vCol.x);
  vec3 slate = (uShade * mix(0.2, 0.07, deep) + vec3(0.016, 0.02, 0.04) * (1.0 - 0.5 * deep)) * (0.65 + mix(0.9, 0.55, deep) * smoothstep(0.4, 1.0, l));
  col = mix(col, slate, vCol.x);
  col = mix(col, uFogCol, 0.1 * (1.0 - vCol.x));
  // lightning lights the cloud from within, brightest near the bolt: the far side of the storm stays dark
  float fl = smoothstep(uFlash.z * 0.8, 0.0, length(vWorld.xz - uFlash.xy));
  col += vec3(0.8, 0.86, 1.0) * uFlash.w * fl * fl * 0.8 * (0.4 + n);
  float a = mask * vCol.y * smoothstep(1.0, 0.82, r) * smoothstep(-1.0, 6.0, vY);
  gl_FragColor = vec4(col * a, a);
}
`;

const RAIN_VERT = /* glsl */ `
attribute vec4 aP;    // cell slot, phase, end (0 top / 1 bottom of streak), speed
uniform float uTime;
uniform vec4 uWind;
uniform vec4 uCells[${MAX_CELLS}];
uniform float uCellKind[${MAX_CELLS}];
varying float vA;
void main() {
  int slot = int(aP.x + 0.5);
  vec4 c = vec4(0.0);
  float kind = 0.0;
  for (int i = 0; i < ${MAX_CELLS}; i++) if (i == slot) { c = uCells[i]; kind = uCellKind[i]; }
  if (kind < 0.5 || kind > 2.5 || c.w < 0.02) { gl_Position = vec4(2.0, 2.0, 2.0, 1.0); vA = 0.0; return; }
  float storm = step(1.5, kind);
  float top = 150.0;
  float f = fract(uTime * aP.w * (0.55 + storm * 0.35) + aP.y);
  vec3 p = vec3(c.x + position.x * c.z * 0.82, top * (1.0 - f), c.y + position.z * c.z * 0.82);
  float len = mix(9.0, 16.0, storm);
  vec2 slant = uWind.xy * (0.25 + uWind.z * 0.5 + storm * 0.3);
  p.xz += slant * (top - p.y) * 0.35;
  p.y += aP.z * len;
  p.xz -= slant * aP.z * len * 0.35;
  vA = c.w * (0.26 + storm * 0.2) * smoothstep(0.0, 0.1, f) * (1.0 - aP.z * 0.7);
  gl_Position = projectionMatrix * viewMatrix * vec4(p, 1.0);
}
`;
const RAIN_FRAG = /* glsl */ `
precision highp float;
varying float vA;
uniform vec3 uSkyAmb;
uniform vec3 uSunCol;
void main() {
  vec3 c = (uSkyAmb * 1.3 + uSunCol * 0.5) * vec3(0.85, 0.92, 1.0);
  gl_FragColor = vec4(c * vA, vA * 0.6);
}
`;

interface Bolt { mesh: THREE.Mesh; life: number; max: number }

export class Weather {
  group = new THREE.Group();
  private puffGeo: THREE.InstancedBufferGeometry;
  private puffMat: THREE.ShaderMaterial;
  private iPos: Float32Array; private iCol: Float32Array;
  private maxPuffs: number;
  private perCell: number;
  private order: number[] = [];
  private dist: Float32Array;
  private scratch: Float32Array;
  private mist: number[] = []; // x,y,z,size,alpha
  private rain: THREE.LineSegments;
  private bolts: Bolt[] = [];
  private flash = 0;
  private sunView = new THREE.Vector3();
  private tmp = new THREE.Vector3();
  private tmpCol = new THREE.Color();

  constructor(quality: 'low' | 'medium' | 'high') {
    this.perCell = quality === 'low' ? 22 : quality === 'medium' ? 40 : 56;
    this.maxPuffs = this.perCell * MAX_CELLS + 64;
    this.iPos = new Float32Array(this.maxPuffs * 4);
    this.iCol = new Float32Array(this.maxPuffs * 4);
    this.scratch = new Float32Array(this.maxPuffs * 8);
    this.dist = new Float32Array(this.maxPuffs);
    const g = new THREE.InstancedBufferGeometry();
    g.setAttribute('position', new THREE.Float32BufferAttribute([-1, -1, 0, 1, -1, 0, 1, 1, 0, -1, 1, 0], 3));
    g.setIndex([0, 1, 2, 0, 2, 3]);
    g.setAttribute('iPos', new THREE.InstancedBufferAttribute(this.iPos, 4).setUsage(THREE.DynamicDrawUsage));
    g.setAttribute('iCol', new THREE.InstancedBufferAttribute(this.iCol, 4).setUsage(THREE.DynamicDrawUsage));
    g.instanceCount = 0;
    this.puffGeo = g;
    this.puffMat = new THREE.ShaderMaterial({
      vertexShader: PUFF_VERT, fragmentShader: PUFF_FRAG,
      uniforms: {
        uNoise: U.uNoise, uLit: { value: new THREE.Color() }, uShade: { value: new THREE.Color() }, uSunView: { value: this.sunView },
        uFogCol: U.uFogCol, uFlash: U.uFlash, uTime: U.uTime,
      },
    });
    premultiplied(this.puffMat);
    const puffs = new THREE.Mesh(g, this.puffMat);
    puffs.frustumCulled = false;
    puffs.renderOrder = 20;
    this.group.add(puffs);

    // rain streaks
    const n = quality === 'low' ? 700 : quality === 'medium' ? 1800 : 3200;
    const pos = new Float32Array(n * 2 * 3);
    const ap = new Float32Array(n * 2 * 4);
    const rnd = rng(77);
    for (let i = 0; i < n; i++) {
      const a = rnd() * Math.PI * 2, r = Math.sqrt(rnd());
      const x = Math.cos(a) * r, z = Math.sin(a) * r;
      const ph = rnd(), sp = 0.8 + rnd() * 0.5;
      for (let e = 0; e < 2; e++) {
        pos[(i * 2 + e) * 3] = x; pos[(i * 2 + e) * 3 + 2] = z;
        ap[(i * 2 + e) * 4] = i % MAX_CELLS; ap[(i * 2 + e) * 4 + 1] = ph; ap[(i * 2 + e) * 4 + 2] = e; ap[(i * 2 + e) * 4 + 3] = sp;
      }
    }
    const rg = new THREE.BufferGeometry();
    rg.setAttribute('position', new THREE.BufferAttribute(pos, 3));
    rg.setAttribute('aP', new THREE.BufferAttribute(ap, 4));
    const rm = new THREE.ShaderMaterial({
      vertexShader: RAIN_VERT, fragmentShader: RAIN_FRAG,
      uniforms: { uTime: U.uTime, uWind: U.uWind, uCells: U.uCells, uCellKind: U.uCellKind, uSkyAmb: U.uSkyAmb, uSunCol: U.uSunCol },
    });
    premultiplied(rm);
    this.rain = new THREE.LineSegments(rg, rm);
    this.rain.frustumCulled = false;
    this.rain.renderOrder = 18;
    this.group.add(this.rain);

    for (let i = 0; i < 3; i++) {
      const bg = new THREE.BufferGeometry();
      bg.setAttribute('position', new THREE.BufferAttribute(new Float32Array(40 * 2 * 3), 3).setUsage(THREE.DynamicDrawUsage));
      const idx: number[] = [];
      for (let s = 0; s < 39; s++) { const a = s * 2; idx.push(a, a + 1, a + 2, a + 1, a + 3, a + 2); }
      bg.setIndex(idx);
      const bm = new THREE.MeshBasicMaterial({ color: new THREE.Color(2.6, 2.9, 3.6), transparent: true, blending: THREE.AdditiveBlending, depthWrite: false, side: THREE.DoubleSide, fog: false, toneMapped: false });
      const mesh = new THREE.Mesh(bg, bm);
      mesh.frustumCulled = false;
      mesh.visible = false;
      mesh.renderOrder = 24;
      this.group.add(mesh);
      this.bolts.push({ mesh, life: 0, max: 1 });
    }
  }

  addMist(x: number, y: number, z: number, size: number, alpha: number) {
    this.mist.push(x, y, z, size, alpha);
  }

  /** lightning strike at a point on the sea */
  strike(x: number, z: number, power: number, camera: THREE.Camera) {
    const b = this.bolts.find((q) => q.life <= 0) ?? this.bolts[0];
    const pos = b.mesh.geometry.attributes.position as THREE.BufferAttribute;
    const arr = pos.array as Float32Array;
    const top = 150;
    let px = x + (Math.random() - 0.5) * 50, pz = z + (Math.random() - 0.5) * 50;
    const d = this.tmp.set(x, 60, z).distanceTo(camera.position);
    const width = Math.max(0.9, d * 0.0022);
    // ribbon side vector: perpendicular to the view direction, horizontal
    const vx = x - camera.position.x, vz = z - camera.position.z;
    const vl = Math.hypot(vx, vz) || 1;
    const sx = -vz / vl, sz = vx / vl;
    const n = 20;
    for (let i = 0; i < 40; i++) {
      const k = Math.min(i, n - 1);
      const t = k / (n - 1);
      if (i < n) {
        px += (x - px) * 0.14 + (Math.random() - 0.5) * 16 * (1 - t * 0.5);
        pz += (z - pz) * 0.14 + (Math.random() - 0.5) * 16 * (1 - t * 0.5);
      }
      const y = top * (1 - t);
      const w = width * (1.2 - t * 0.6) * (i < n ? 1 : 0);
      arr[i * 6] = px - sx * w; arr[i * 6 + 1] = y; arr[i * 6 + 2] = pz - sz * w;
      arr[i * 6 + 3] = px + sx * w; arr[i * 6 + 4] = y; arr[i * 6 + 5] = pz + sz * w;
    }
    pos.needsUpdate = true;
    b.life = b.max = 0.38;
    b.mesh.visible = true;
    this.flash = Math.max(this.flash, 0.65 + 0.5 * clamp(power));
    U.uFlash.value.set(x, z, 420, this.flash);
  }

  update(world: World, env: Env, camera: THREE.PerspectiveCamera, dt: number) {
    // lightning decay (a quick double flicker)
    this.flash = Math.max(0, this.flash - dt * 2.6);
    U.uFlash.value.w = this.flash * (0.6 + 0.4 * Math.sin(env.time * 60));
    for (const b of this.bolts) {
      if (b.life <= 0) continue;
      b.life -= dt;
      const k = Math.max(0, b.life / b.max);
      (b.mesh.material as THREE.MeshBasicMaterial).opacity = k * (0.55 + 0.45 * Math.sin(k * 40));
      if (b.life <= 0) b.mesh.visible = false;
    }

    const u = this.puffMat.uniforms;
    u.uLit.value.copy(env.cl).lerp(U.uSunCol.value, 0.25).multiplyScalar(0.55).add(this.tmpCol.copy(U.uSkyAmb.value).multiplyScalar(0.55));
    u.uShade.value.copy(env.cs).multiplyScalar(0.8);
    this.sunView.copy(U.uSunDir.value).transformDirection(camera.matrixWorldInverse);

    // gather puffs: x,y,z,size,dark,alpha,seed,aspect
    const s = this.scratch;
    let n = 0;
    const put = (x: number, y: number, z: number, size: number, dark: number, alpha: number, seed: number, aspect: number) => {
      if (n >= this.maxPuffs || alpha < 0.01) return;
      const o = n * 8;
      s[o] = x; s[o + 1] = y; s[o + 2] = z; s[o + 3] = size; s[o + 4] = dark; s[o + 5] = alpha; s[o + 6] = seed; s[o + 7] = aspect;
      n++;
    };
    const cells = world.cells;
    for (let c = 0; c < cells.length && c < MAX_CELLS; c++) {
      const cell = cells[c];
      const age = clamp((world.t - cell.bornT) / 3) * clamp((cell.dieT - world.t) / 3);
      if (age <= 0) continue;
      const fog = cell.kind === 'fog';
      const storm = cell.kind === 'storm';
      const count = fog ? Math.round(this.perCell * 0.85) : this.perCell;
      const R = cell.radius;
      for (let i = 0; i < count; i++) {
        // stable per-puff pseudo-randoms
        const h1 = fract(Math.sin((cell.id * 131 + i * 17.13) * 12.9898) * 43758.5453);
        const h2 = fract(Math.sin((cell.id * 71 + i * 29.71) * 78.233) * 24634.6345);
        const h3 = fract(Math.sin((cell.id * 13 + i * 5.37) * 39.425) * 31415.9265);
        const a = h1 * Math.PI * 2 + env.time * 0.004 * (h3 - 0.5);
        const rr = Math.sqrt(h2) * R * (fog ? 0.9 : 0.86);
        const edge = 1 - rr / R;
        const breathe = 0.85 + 0.15 * Math.sin(env.time * 0.12 + h3 * 20);
        const x = cell.pos.x + Math.cos(a) * rr, z = cell.pos.y + Math.sin(a) * rr;
        if (fog) {
          put(x, 9 + h3 * 16, z, (46 + h1 * 50) * breathe, 0, (0.3 + 0.34 * edge) * cell.intensity * age, h1 + h2, 0.42);
        } else {
          const tall = storm ? 1 : 0.6;
          const y = 118 + h3 * 46 * tall + edge * 26 * tall;
          const size = (54 + h1 * 56 + edge * 32) * (storm ? 1.12 : 1) * breathe;
          const alpha = (storm ? 0.86 : 0.54) * (0.4 + 0.6 * smoothstep(0, 0.35, edge)) * (0.45 + 0.55 * cell.intensity) * age;
          put(x, y, z, size, storm ? stormDark(edge, h3, cell.intensity) : 0.1 + 0.12 * edge, alpha, h1 + h2, 0.62);
        }
      }
    }
    for (let i = 0; i < this.mist.length; i += 5) {
      const br = 0.9 + 0.1 * Math.sin(env.time * 0.15 + i);
      put(this.mist[i] + Math.sin(env.time * 0.05 + i) * 4, this.mist[i + 1], this.mist[i + 2] + Math.cos(env.time * 0.04 + i * 2) * 4, this.mist[i + 3] * br, 0, this.mist[i + 4] * (0.75 + 0.25 * (1 - env.daylight)), i * 0.37, 0.5);
    }
    // back-to-front
    const cx = camera.position.x, cy = camera.position.y, cz = camera.position.z;
    this.order.length = n;
    for (let i = 0; i < n; i++) {
      const o = i * 8;
      const dx = s[o] - cx, dy = s[o + 1] - cy, dz = s[o + 2] - cz;
      this.dist[i] = dx * dx + dy * dy + dz * dz;
      this.order[i] = i;
    }
    const dist = this.dist;
    this.order.sort((a, b) => dist[b] - dist[a]);
    for (let k = 0; k < n; k++) {
      const o = this.order[k] * 8;
      this.iPos[k * 4] = s[o]; this.iPos[k * 4 + 1] = s[o + 1]; this.iPos[k * 4 + 2] = s[o + 2]; this.iPos[k * 4 + 3] = s[o + 3];
      this.iCol[k * 4] = s[o + 4]; this.iCol[k * 4 + 1] = s[o + 5]; this.iCol[k * 4 + 2] = s[o + 6]; this.iCol[k * 4 + 3] = s[o + 7];
    }
    this.puffGeo.instanceCount = n;
    this.puffGeo.attributes.iPos.needsUpdate = true;
    this.puffGeo.attributes.iCol.needsUpdate = true;
  }

  dispose() {
    this.puffGeo.dispose();
    this.puffMat.dispose();
    this.rain.geometry.dispose();
    (this.rain.material as THREE.Material).dispose();
    for (const b of this.bolts) { b.mesh.geometry.dispose(); (b.mesh.material as THREE.Material).dispose(); }
  }
}

/** how dark one puff of a storm is (0 = an ordinary lit cloud, 1 = the black-blue heart): darkest low in the
 *  middle of the storm, paler toward the rim and at the heads that stand highest - the camera looks down on
 *  the storm, so it is the high puffs it sees whole, and the low ones show as the dark between them */
export function stormDark(edge: number, height: number, intensity: number): number {
  const heart = smoothstep(0.05, 0.55, edge) * (0.55 + 0.45 * clamp(intensity));
  const head = smoothstep(0.45, 1, height);
  return clamp(0.56 + 0.44 * heart - 0.24 * head);
}

function fract(x: number) { return x - Math.floor(x); }
function smoothstep(a: number, b: number, x: number) { const t = clamp((x - a) / (b - a)); return t * t * (3 - 2 * t); }
