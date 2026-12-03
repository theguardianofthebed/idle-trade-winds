// ---------------------------------------------------------------------------
// Small living things and markers: gulls, the lighthouse beam, water decals
// (rings / halos / ripples) and the soft pillar of light over a chosen port.
// ---------------------------------------------------------------------------
import * as THREE from 'three';
import { U } from './env';
import { premultiplied } from './points';
import type { RGB } from './util';

// --- gulls -------------------------------------------------------------------------

const GULL_VERT = /* glsl */ `
attribute vec4 iC;   // centre xyz, radius
attribute vec4 iP;   // phase, speed, height amp, size
uniform float uTime;
uniform vec3 uSkyAmb;
uniform vec3 uSunCol;
varying vec3 vCol;
void main() {
  float ang = uTime * iP.y + iP.x;
  float rad = iC.w * (0.65 + 0.35 * sin(ang * 0.37 + iP.x * 3.0));
  vec3 c = iC.xyz + vec3(cos(ang) * rad, iP.z * sin(ang * 0.71 + iP.x * 5.0), sin(ang) * rad);
  float dir = sign(iP.y);
  vec2 fwd = vec2(-sin(ang), cos(ang)) * dir;
  vec2 right = vec2(fwd.y, -fwd.x);
  vec3 p = position * iP.w;
  float tip = step(0.5, abs(position.x));
  float flap = sin(uTime * (7.0 + fract(iP.x) * 3.0) + iP.x * 9.0);
  float glide = smoothstep(-0.2, 0.6, sin(uTime * 0.6 + iP.x * 4.0));
  p.y += tip * iP.w * (flap * 0.55 * (1.0 - glide * 0.8) + 0.18);
  vec3 w = c + vec3(right.x * p.x + fwd.x * p.z, p.y, right.y * p.x + fwd.y * p.z);
  vCol = (uSkyAmb * 1.0 + uSunCol * 0.8) * mix(0.95, 0.7, tip);
  gl_Position = projectionMatrix * viewMatrix * vec4(w, 1.0);
}
`;
const GULL_FRAG = /* glsl */ `
precision highp float;
varying vec3 vCol;
void main() { gl_FragColor = vec4(vCol, 1.0); }
`;

export class Gulls {
  mesh: THREE.Mesh | null = null;
  private c: number[] = [];
  private p: number[] = [];
  private seed = 7;
  private rnd() { this.seed = (this.seed * 16807) % 2147483647; return this.seed / 2147483647; }
  add(x: number, y: number, z: number, radius: number, n: number) {
    for (let i = 0; i < n; i++) {
      this.c.push(x + (this.rnd() - 0.5) * radius * 0.6, y + this.rnd() * 14, z + (this.rnd() - 0.5) * radius * 0.6, radius * (0.5 + this.rnd() * 0.7));
      this.p.push(this.rnd() * 6.28, (0.22 + this.rnd() * 0.2) * (this.rnd() < 0.5 ? -1 : 1), 2 + this.rnd() * 3, 0.9 + this.rnd() * 0.5);
    }
  }
  build(): THREE.Mesh {
    const g = new THREE.InstancedBufferGeometry();
    g.setAttribute('position', new THREE.Float32BufferAttribute([
      0, 0, 0.45, -1.25, 0, -0.05, 0, 0, -0.3,
      0, 0, 0.45, 0, 0, -0.3, 1.25, 0, -0.05,
    ], 3));
    g.setAttribute('iC', new THREE.InstancedBufferAttribute(new Float32Array(this.c), 4));
    g.setAttribute('iP', new THREE.InstancedBufferAttribute(new Float32Array(this.p), 4));
    g.instanceCount = this.c.length / 4;
    const mat = new THREE.ShaderMaterial({
      vertexShader: GULL_VERT, fragmentShader: GULL_FRAG, side: THREE.DoubleSide,
      uniforms: { uTime: U.uTime, uSkyAmb: U.uSkyAmb, uSunCol: U.uSunCol },
    });
    this.mesh = new THREE.Mesh(g, mat);
    this.mesh.frustumCulled = false;
    return this.mesh;
  }
  dispose() { if (this.mesh) { this.mesh.geometry.dispose(); (this.mesh.material as THREE.Material).dispose(); } }
}

// --- lighthouse beam -------------------------------------------------------------------

const BEAM_VERT = /* glsl */ `
varying float vU;
varying float vEdge;
uniform float uAngle;
void main() {
  vU = position.x;
  vEdge = uv.x;
  float c = cos(uAngle), s = sin(uAngle);
  vec3 p = position;
  p.xz = vec2(p.x * c - p.z * s, p.x * s + p.z * c);
  vec4 wp = modelMatrix * vec4(p, 1.0);
  gl_Position = projectionMatrix * viewMatrix * wp;
}
`;
const BEAM_FRAG = /* glsl */ `
precision highp float;
varying float vU;
varying float vEdge;
uniform float uNight;
uniform float uLen;
void main() {
  float u = abs(vU) / uLen;
  float a = (1.0 - u) * (1.0 - u) * (1.0 - vEdge * vEdge) * uNight * 0.2;
  gl_FragColor = vec4(vec3(1.0, 0.9, 0.62) * a, 0.0);
}
`;

export class Beam {
  mesh: THREE.Mesh;
  private mat: THREE.ShaderMaterial;
  constructor(x: number, y: number, z: number) {
    const len = 190;
    const pos: number[] = [];
    const uv: number[] = [];
    // two opposite fans, each a flat triangle pair in two crossed planes
    for (const dir of [-1, 1]) {
      for (const plane of [0, 1]) {
        const w = 15;
        const a = plane === 0 ? [0, w, 0] : [0, 0, w];
        pos.push(0, 0, 0, dir * len, a[1] * 0.42, a[2], dir * len, -a[1] * 0.42, -a[2]);
        uv.push(0, 0, 1, 0, -1, 0);
        // fill the middle so the centre is brighter
        pos.push(0, 0, 0, dir * len, a[1] * 0.14, a[2] * 0.33, dir * len, -a[1] * 0.14, -a[2] * 0.33);
        uv.push(0, 0, 0.3, 0, -0.3, 0);
      }
    }
    const g = new THREE.BufferGeometry();
    g.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3));
    g.setAttribute('uv', new THREE.Float32BufferAttribute(uv, 2));
    this.mat = new THREE.ShaderMaterial({
      vertexShader: BEAM_VERT, fragmentShader: BEAM_FRAG, side: THREE.DoubleSide,
      uniforms: { uAngle: { value: 0 }, uNight: U.uNight, uLen: { value: len } },
    });
    premultiplied(this.mat);
    this.mesh = new THREE.Mesh(g, this.mat);
    this.mesh.position.set(x, y, z);
    this.mesh.frustumCulled = false;
    this.mesh.renderOrder = 26;
  }
  update(time: number) {
    this.mat.uniforms.uAngle.value = time * 0.5;
    this.mesh.visible = U.uNight.value > 0.02;
  }
  dispose() { this.mesh.geometry.dispose(); this.mat.dispose(); }
}

// --- decals ---------------------------------------------------------------------------

const DECAL_VERT = /* glsl */ `
attribute vec4 iA;   // x, y, z, radius
attribute vec4 iB;   // rgb, alpha
attribute vec4 iC;   // type, phase, width, unused
varying vec2 vUv;
varying vec4 vB;
varying vec4 vC;
void main() {
  vUv = position.xz;
  vB = iB;
  vC = iC;
  vec3 p = iA.xyz + vec3(position.x, 0.0, position.z) * iA.w;
  gl_Position = projectionMatrix * viewMatrix * vec4(p, 1.0);
}
`;
const DECAL_FRAG = /* glsl */ `
precision highp float;
varying vec2 vUv;
varying vec4 vB;
varying vec4 vC;
uniform float uTime;
void main() {
  float r = length(vUv);
  if (r > 1.0) discard;
  float a = 0.0;
  float w = vC.z;
  if (vC.x < 0.5) {
    a = smoothstep(w, 0.0, abs(r - (1.0 - w)));
  } else if (vC.x < 1.5) {
    float ang = atan(vUv.y, vUv.x) / 6.2831853;
    float dash = smoothstep(0.0, 0.08, abs(fract(ang * 10.0 + uTime * 0.05 + vC.y) - 0.5) - 0.17);
    float pulse = 0.82 + 0.18 * sin(uTime * 2.4);
    a = smoothstep(w, 0.0, abs(r - (0.9 - w))) * dash * pulse;
    a += smoothstep(w * 0.6, 0.0, abs(r - 0.66)) * 0.35;
    a += smoothstep(1.0, 0.2, r) * 0.12;
  } else if (vC.x < 2.5) {
    float s = smoothstep(1.0, 0.0, r);
    a = s * s;
  } else {
    a = smoothstep(w, 0.0, abs(r - (1.0 - w))) * (0.6 + 0.4 * sin(atan(vUv.y, vUv.x) * 7.0 + vC.y * 20.0));
  }
  a *= vB.a;
  // part glow, part paint: keeps its hue even over bright water
  gl_FragColor = vec4(vB.rgb * a, clamp(a, 0.0, 1.0) * 0.6);
}
`;

export const DECAL_RING = 0, DECAL_SELECT = 1, DECAL_GLOW = 2, DECAL_RIPPLE = 3;

export class Decals {
  mesh: THREE.Mesh;
  private a: Float32Array; private b: Float32Array; private c: Float32Array;
  private geo: THREE.InstancedBufferGeometry;
  private n = 0;
  private cap: number;
  constructor(capacity = 160) {
    this.cap = capacity;
    this.a = new Float32Array(capacity * 4);
    this.b = new Float32Array(capacity * 4);
    this.c = new Float32Array(capacity * 4);
    const g = new THREE.InstancedBufferGeometry();
    g.setAttribute('position', new THREE.Float32BufferAttribute([-1, 0, -1, 1, 0, -1, 1, 0, 1, -1, 0, 1], 3));
    g.setIndex([0, 2, 1, 0, 3, 2]);
    g.setAttribute('iA', new THREE.InstancedBufferAttribute(this.a, 4).setUsage(THREE.DynamicDrawUsage));
    g.setAttribute('iB', new THREE.InstancedBufferAttribute(this.b, 4).setUsage(THREE.DynamicDrawUsage));
    g.setAttribute('iC', new THREE.InstancedBufferAttribute(this.c, 4).setUsage(THREE.DynamicDrawUsage));
    g.instanceCount = 0;
    this.geo = g;
    const mat = new THREE.ShaderMaterial({ vertexShader: DECAL_VERT, fragmentShader: DECAL_FRAG, side: THREE.DoubleSide, uniforms: { uTime: U.uTime } });
    premultiplied(mat);
    this.mesh = new THREE.Mesh(g, mat);
    this.mesh.frustumCulled = false;
    this.mesh.renderOrder = 12;
  }
  begin() { this.n = 0; }
  add(x: number, y: number, z: number, radius: number, col: RGB, alpha: number, type = DECAL_RING, width = 0.08, phase = 0, k = 1) {
    if (this.n >= this.cap || alpha <= 0.003) return;
    const o = this.n * 4;
    this.a[o] = x; this.a[o + 1] = y; this.a[o + 2] = z; this.a[o + 3] = radius;
    this.b[o] = col[0] * k; this.b[o + 1] = col[1] * k; this.b[o + 2] = col[2] * k; this.b[o + 3] = alpha;
    this.c[o] = type; this.c[o + 1] = phase; this.c[o + 2] = width; this.c[o + 3] = 0;
    this.n++;
  }
  end() {
    this.geo.instanceCount = this.n;
    this.geo.attributes.iA.needsUpdate = true;
    this.geo.attributes.iB.needsUpdate = true;
    this.geo.attributes.iC.needsUpdate = true;
  }
  dispose() { this.geo.dispose(); (this.mesh.material as THREE.Material).dispose(); }
}

// --- pillar of light over a selected port --------------------------------------------------

const PILLAR_VERT = /* glsl */ `
varying float vY;
varying float vFacing;
void main() {
  vY = position.y;
  vec4 wp = modelMatrix * vec4(position, 1.0);
  vec3 n = normalize(mat3(modelMatrix) * vec3(position.x, 0.0, position.z));
  vec3 v = normalize(cameraPosition - wp.xyz);
  vFacing = abs(dot(n, normalize(vec3(v.x, 0.0, v.z))));
  gl_Position = projectionMatrix * viewMatrix * wp;
}
`;
const PILLAR_FRAG = /* glsl */ `
precision highp float;
varying float vY;
varying float vFacing;
uniform vec3 uColor;
uniform float uAlpha;
uniform float uTime;
void main() {
  float a = pow(clamp(1.0 - vY, 0.0, 1.0), 2.2) * (0.25 + 0.75 * vFacing * vFacing) * uAlpha;
  a *= 0.85 + 0.15 * sin(uTime * 2.0 - vY * 9.0);
  gl_FragColor = vec4(uColor * a, 0.0);
}
`;

export class Pillar {
  mesh: THREE.Mesh;
  private mat: THREE.ShaderMaterial;
  alpha = 0;
  goal = 0;
  constructor(color: RGB) {
    const g = new THREE.CylinderGeometry(1, 1, 1, 28, 1, true);
    g.translate(0, 0.5, 0);
    this.mat = new THREE.ShaderMaterial({
      vertexShader: PILLAR_VERT, fragmentShader: PILLAR_FRAG, side: THREE.DoubleSide,
      uniforms: { uColor: { value: new THREE.Color(color[0], color[1], color[2]) }, uAlpha: { value: 0 }, uTime: U.uTime },
    });
    premultiplied(this.mat);
    this.mesh = new THREE.Mesh(g, this.mat);
    this.mesh.frustumCulled = false;
    this.mesh.visible = false;
    this.mesh.renderOrder = 14;
  }
  place(x: number, y: number, z: number, radius: number, height: number) {
    this.mesh.position.set(x, y, z);
    this.mesh.scale.set(radius, height, radius);
  }
  update(dt: number, strength: number) {
    this.alpha += (this.goal - this.alpha) * Math.min(1, dt * 6);
    this.mat.uniforms.uAlpha.value = this.alpha * strength;
    this.mesh.visible = this.alpha > 0.01;
  }
  dispose() { this.mesh.geometry.dispose(); this.mat.dispose(); }
}
