// The sea: stylised water with depth-tinted shallows, lapping foam, glitter,
// weather response and the danger / blessing overlays.
import * as THREE from 'three';
import { WATERS, WORLD_BOUNDS, waterAt } from '../sim/data';
import type { World } from '../sim/types';
import { CELLS_GLSL, FOG_GLSL, SWELL_GLSL, U, type Env } from './env';
import { SHORE_BOUNDS, SHORE_RANGE } from './islands';

const VERT = /* glsl */ `
uniform float uTime;
uniform vec4 uWind;
${CELLS_GLSL}
${SWELL_GLSL}
varying vec3 vWorld;
varying vec3 vWx;
varying float vShade;
void main() {
  vec4 wp = modelMatrix * vec4(position, 1.0);
  vec3 wx = ltwWeather(wp.xz);
  vShade = ltwShade(wp.xz);
  float fade = 1.0 - smoothstep(1500.0, 2600.0, length(wp.xz));
  wp.y += ltwSwell(wp.xz, wx.x) * fade;
  vWorld = wp.xyz;
  vWx = wx;
  gl_Position = projectionMatrix * viewMatrix * wp;
}
`;

const FRAG = /* glsl */ `
precision highp float;
varying vec3 vWorld;
varying vec3 vWx;
varying float vShade;
uniform float uTime;
uniform vec4 uWind;
uniform vec3 uSunDir;
uniform vec3 uSunCol;
uniform vec3 uSkyAmb;
uniform vec3 uDeep;
uniform vec3 uShallow;
uniform vec3 uZenith;
uniform float uNight;
uniform float uOvercast;
uniform sampler2D uNoise;
uniform sampler2D uShore;
uniform sampler2D uOverlay;
uniform vec4 uShoreRect;   // minX, minZ, 1/w, 1/h
uniform vec4 uOverlayRect;
uniform float uDanger;
uniform vec4 uFlash;
${FOG_GLSL}

float hash2(vec2 p) {
  vec3 p3 = fract(vec3(p.xyx) * 0.1031);
  p3 += dot(p3, p3.yzx + 33.33);
  return fract((p3.x + p3.y) * p3.z);
}

void main() {
  vec2 p = vWorld.xz;
  vec3 V = normalize(cameraPosition - vWorld);
  float dist = length(cameraPosition - vWorld);
  float storm = vWx.x;
  float rain = vWx.y;
  float fogw = vWx.z;
  vec2 wd = uWind.xy;
  float t = uTime;

  // --- shore
  vec2 suv = (p - uShoreRect.xy) * uShoreRect.zw;
  float sd = texture2D(uShore, suv).r;             // 0 coast .. 1 open sea
  float shoreU = sd * ${SHORE_RANGE.toFixed(1)};    // distance in world units

  // --- wave normal from scrolling noise
  float rough = 0.55 + uWind.z * 0.6 + storm * 1.6 + rain * 0.4;
  vec2 q1 = p * 0.0042 - wd * t * 0.011;
  vec2 q2 = p * 0.0125 - wd * t * 0.023 + vec2(0.37, 0.11);
  // the finest ripples are drawn out into long crests lying across the wind, so close water reads as
  // rows of swell rather than as mottled cloth
  vec2 wperp = vec2(-wd.y, wd.x);
  vec2 q3 = vec2(dot(p, wd) * 0.052, dot(p, wperp) * 0.013) - vec2(t * 0.05, t * 0.008);
  vec4 nA = texture2D(uNoise, q1);
  vec4 nB = texture2D(uNoise, q2);
  vec4 nC = texture2D(uNoise, q3);
  float nearK = 1.0 - smoothstep(250.0, 1500.0, dist);
  vec2 slope = (nA.rg - 0.5) * 0.55 + (nB.gb - 0.5) * 0.5 + (nC.ba - 0.5) * 0.55 * nearK;
  slope *= rough * 0.42;
  vec3 N = normalize(vec3(-slope.x, 1.0, -slope.y));

  // --- base colour: deep -> shallow -> pale rim
  float shallow = 1.0 - smoothstep(0.0, 0.5, sd + (nB.r - 0.5) * 0.07);
  shallow = shallow * shallow * (0.6 + 0.4 * shallow);
  vec3 water = mix(uDeep, uShallow, shallow * 0.8);
  vec3 rim = mix(uShallow, vec3(0.8, 0.96, 0.86) * (uSkyAmb * 0.8 + uSunCol * 0.45), 0.5);
  water = mix(water, rim, smoothstep(11.0, 1.0, shoreU + (nC.g - 0.5) * 3.0) * 0.7);
  // large soft colour patches so open water is never flat
  float tone = nA.b * 0.6 + texture2D(uNoise, p * 0.0011 + vec2(0.2, 0.6)).a * 0.4;
  // the patches are for the far view; close up they fade so the water is not blotched
  water *= 1.0 + (tone - 0.5) * mix(0.16, 0.34, smoothstep(200.0, 900.0, dist));
  // backs and troughs of the near swell
  water *= 1.0 + (nC.r - 0.5) * 0.2 * nearK;
  water = mix(water, water * vec3(0.72, 0.95, 1.08), smoothstep(0.55, 0.9, tone) * 0.25);

  // --- sky reflection (fresnel)
  float fres = pow(clamp(1.0 - dot(N, V), 0.0, 1.0), 3.0);
  vec3 R = reflect(-V, N);
  R.y = abs(R.y);
  vec3 skyRef = mix(ltwHaze(normalize(vec3(R.x, 0.05, R.z))), uZenith, pow(R.y, 0.6));
  vec3 col = mix(water, skyRef, clamp(fres * 0.85 + 0.03, 0.0, 0.9));

  // crest light: slopes facing the light catch a little of its colour
  float facing = dot(N, normalize(uSunDir + vec3(0.0, 0.6, 0.0)));
  col += uSunCol * water * smoothstep(0.9, 1.0, facing) * 0.25;

  // --- cloud shadow drifting with the wind
  float cs = texture2D(uNoise, p * 0.00075 - wd * t * 0.0022 + vec2(0.5, 0.2)).r;
  float shadow = smoothstep(0.62 - uOvercast * 0.3, 0.3 - uOvercast * 0.3, cs);
  col *= mix(1.0, 0.72 + 0.28 * shadow, 0.35 + uOvercast * 0.5);

  // --- sun / moon glitter: a soft sheen plus crisp sparkles that live only inside the light's path
  vec3 Hh = normalize(uSunDir + V);
  vec3 Ns = normalize(vec3(-slope.x * 0.3, 1.0, -slope.y * 0.3));
  float nhs = max(dot(Ns, Hh), 0.0);
  float pathMask = pow(nhs, 300.0);
  // dashes of light laid across the path, like dabs from a flat brush; their size follows the
  // viewing distance (two cross-faded octaves) so they stay brush-sized on screen at any zoom
  vec2 sdir = normalize(uSunDir.xz + vec2(1e-4, 0.0));
  vec2 sp = vec2(dot(p, vec2(-sdir.y, sdir.x)) * 0.42, dot(p, sdir) * 1.5);
  float lvl = log2(max(dist, 70.0) / 110.0);
  float l0 = floor(lvl);
  float lf = lvl - l0;
  float s0 = 0.52 * exp2(-l0);
  vec2 drift = vec2(t * 0.013, t * 0.005);
  vec2 warp = (nA.rg - 0.5) * 0.35 + (nB.gb - 0.5) * 0.3;
  vec2 spr = vec2(sp.x * 0.83 - sp.y * 0.56, sp.x * 0.56 + sp.y * 0.83) * 1.37;
  float da = texture2D(uNoise, sp * s0 + drift + warp).r * texture2D(uNoise, spr * s0 - drift + 0.37).g;
  float db = texture2D(uNoise, sp * s0 * 0.5 + drift + warp).r * texture2D(uNoise, spr * s0 * 0.5 - drift + 0.37).g;
  float dash = smoothstep(0.485, 0.545, mix(da, db, lf) + 0.12 * pathMask) * (0.35 + 0.65 * smoothstep(0.35, 0.6, nA.b));
  float clearSky = (1.0 - uOvercast * 0.65) * (1.0 - storm * 0.8) * (1.0 - rain * 0.85);
  col += uSunCol * (pathMask * 0.07 + dash * (0.002 + pathMask * 0.8) + pow(nhs, 400.0) * 0.2) * clearSky;

  // sparse twinkling glints
  vec2 gcell = floor(p / 5.0);
  float gh = hash2(gcell);
  if (gh > 0.972 && dist < 1400.0) {
    vec2 gp = fract(p / 5.0) - 0.5 - (vec2(hash2(gcell + 1.7), hash2(gcell + 5.3)) - 0.5) * 0.6;
    float tw = max(0.0, sin(t * (1.2 + gh * 37.0 - 36.0) * 2.0 + gh * 800.0));
    float g = smoothstep(0.16, 0.0, length(gp)) * pow(tw, 6.0);
    col += (uSunCol * 1.5 + uSkyAmb * 0.4) * g * (1.0 - smoothstep(700.0, 1400.0, dist)) * (1.0 - uOvercast * 0.5) * (1.0 - shallow * 0.5);
  }

  // --- storms darken and green the water. This comes before the foam: breaking crests stay pale on
  // black water (darkened afterwards they turned the whole storm into a flat grey smear)
  col = mix(col, col * vec3(0.22, 0.3, 0.36) + vec3(0.0, 0.01, 0.016), storm * 0.92);
  // the cloud's own shadow, slid down-sun: from high above, the storm is a dark bruise on a bright sea
  col *= 1.0 - vShade * vec3(1.0, 0.9, 0.8);

  // --- foam
  vec3 foamCol = (uSkyAmb * 0.62 + uSunCol * 0.6) * vec3(1.0, 0.99, 0.95) * (1.0 - storm * 0.42);
  float fn = nC.g * 0.6 + nB.r * 0.4;
  float edge = smoothstep(3.4, 0.4, shoreU + (fn - 0.5) * 3.0);
  float lapPhase = shoreU * 0.42 + t * 0.75 + (nB.g - 0.5) * 5.0;
  float lap = smoothstep(0.72, 0.98, sin(lapPhase)) * smoothstep(24.0, 3.0, shoreU) * smoothstep(0.25, 0.6, fn + 0.12);
  float lap2 = smoothstep(0.86, 1.0, sin(lapPhase * 0.53 + 1.7)) * smoothstep(40.0, 8.0, shoreU) * 0.45 * smoothstep(0.35, 0.7, fn);
// whitecaps: short crests lying across the wind
  vec2 cp = vec2(dot(p, wd), dot(p, vec2(-wd.y, wd.x)) * 0.3) * 0.105 - vec2(t * 0.09, 0.0);
  float capN = texture2D(uNoise, cp).r * 0.6 + texture2D(uNoise, cp * 2.3 + 0.41).g * 0.4 + (nB.b - 0.5) * 0.2;
  // they gather in loose drifts rather than peppering the whole sea
  float drift2 = smoothstep(0.38, 0.62, nA.g) * 0.75 + 0.25;
  float caps = smoothstep(0.76 - storm * 0.1 - uWind.z * 0.03, 0.82 - storm * 0.09, capN) * (0.04 + storm * 0.72 + uWind.z * 0.24) * mix(drift2, 0.55 + 0.45 * drift2, storm) * nearK;
  float foam = clamp(edge * 0.95 + lap * 0.8 + lap2 + caps, 0.0, 1.0);
  col = mix(col, foamCol, foam);

  // --- weather: rain greys the water, fog whitens (the storm's dark was laid under the foam, above)
  col = mix(col, dot(col, vec3(0.33)) * vec3(0.9, 0.98, 1.05), rain * 0.4);
  col = mix(col, uFogCol * 0.95 + 0.03, fogw * 0.38);
  // lightning flash
  // (a pool of light under the bolt that dies away fast - falling off evenly, it was a white disc as wide
  // as the storm when seen from high above)
  float fl = smoothstep(uFlash.z * 0.8, 0.0, length(p - uFlash.xy));
  col += vec3(0.75, 0.82, 1.0) * uFlash.w * fl * fl * 0.45;

  // --- overlays (danger haze, fair / ill winds, wardens' ward)
  vec2 ouv = (p - uOverlayRect.xy) * uOverlayRect.zw;
  vec4 ov = texture2D(uOverlay, ouv);
  float inb = step(0.0, ouv.x) * step(ouv.x, 1.0) * step(0.0, ouv.y) * step(ouv.y, 1.0);
  ov *= inb * (1.0 - smoothstep(0.0, 9.0, 9.0 - shoreU) * 0.0);
  float land = smoothstep(0.0, 4.0, shoreU);
  if (uDanger > 0.001) {
    float dz = ov.r;
    float smoke = 0.55 + 0.45 * texture2D(uNoise, p * 0.003 + vec2(t * 0.006, -t * 0.004)).g;
    float pulse = 0.9 + 0.1 * sin(t * 1.3 + p.x * 0.01);
    vec3 ember = mix(vec3(0.9, 0.42, 0.16), vec3(0.95, 0.12, 0.1), smoothstep(0.45, 0.95, dz));
    float a = smoothstep(0.12, 0.8, dz) * smoke * pulse * uDanger * land;
    col = mix(col, col * 0.55 + ember * (0.5 + uNight * 0.2), a * 0.62);
    // faint safe-water tint so the overlay reads as a map
    col = mix(col, col * vec3(0.9, 1.06, 1.1), (1.0 - smoothstep(0.1, 0.3, dz)) * uDanger * 0.25);
  }
  if (ov.g > 0.01) {
    // fair wind: bright streaks running down-wind
    vec2 sp = vec2(dot(p, wd), dot(p, vec2(-wd.y, wd.x)));
    float st = texture2D(uNoise, vec2(sp.x * 0.0035 - t * 0.09, sp.y * 0.03)).r;
    float streak = smoothstep(0.6, 0.85, st);
    col += vec3(0.75, 1.0, 0.92) * (uSkyAmb + uSunCol * 0.5) * (streak * 0.34 + 0.05) * ov.g * land;
  }
  if (ov.b > 0.01) {
    float st = texture2D(uNoise, p * 0.004 + vec2(t * 0.012, t * 0.007)).b;
    vec3 dull = vec3(dot(col, vec3(0.33))) * vec3(0.8, 0.72, 0.95);
    col = mix(col, dull, ov.b * (0.35 + 0.3 * smoothstep(0.4, 0.7, st)) * land);
  }
  if (ov.a > 0.01) {
    vec2 hp = p * 0.02;
    float hex = abs(sin(hp.x * 1.0 + t * 0.2) * sin(hp.y * 1.0 - t * 0.15) * sin((hp.x + hp.y) * 0.7));
    float line = smoothstep(0.06, 0.0, hex);
    col += vec3(0.35, 0.6, 1.0) * (line * 0.35 + 0.035) * ov.a * land * (0.6 + 0.4 * sin(t * 0.8 + p.y * 0.01));
  }

  col = ltwFog(col, vWorld);
  gl_FragColor = vec4(col, 1.0);
}
`;

const OV_W = 96;
const OV_H = 66;
const OV_MARGIN = 140;

function makeSeaGeometry(nx: number, nz: number): THREE.BufferGeometry {
  // dense in the playable area, stretching out to the horizon
  const map = (u: number, inner: number) => {
    const a = Math.abs(u);
    const s = Math.sign(u);
    const split = 0.72;
    if (a < split) return (s * a * inner) / split;
    const k = (a - split) / (1 - split);
    return s * (inner + k * k * k * 16000 + k * 600);
  };
  const pos = new Float32Array((nx + 1) * (nz + 1) * 3);
  let n = 0;
  for (let j = 0; j <= nz; j++) {
    for (let i = 0; i <= nx; i++) {
      pos[n++] = map((i / nx) * 2 - 1, 1500);
      pos[n++] = 0;
      pos[n++] = map((j / nz) * 2 - 1, 1150);
    }
  }
  const idx: number[] = [];
  for (let j = 0; j < nz; j++) {
    for (let i = 0; i < nx; i++) {
      const a = j * (nx + 1) + i;
      idx.push(a, a + nx + 1, a + 1, a + 1, a + nx + 1, a + nx + 2);
    }
  }
  const g = new THREE.BufferGeometry();
  g.setAttribute('position', new THREE.BufferAttribute(pos, 3));
  g.setIndex(idx);
  return g;
}

export class Sea {
  mesh: THREE.Mesh;
  private mat: THREE.ShaderMaterial;
  private ovData = new Uint8Array(OV_W * OV_H * 4);
  private ovTex: THREE.DataTexture;
  private ovWater: Uint8Array;
  private ovScratch = new Float32Array(OV_W * OV_H * 4);
  private dangerGoal = 0;

  constructor(shore: THREE.Texture, quality: 'low' | 'medium' | 'high') {
    this.ovTex = new THREE.DataTexture(this.ovData, OV_W, OV_H, THREE.RGBAFormat);
    this.ovTex.magFilter = this.ovTex.minFilter = THREE.LinearFilter;
    this.ovTex.needsUpdate = true;
    // which water each overlay texel belongs to
    this.ovWater = new Uint8Array(OV_W * OV_H);
    const rect = this.overlayRect();
    for (let j = 0; j < OV_H; j++) {
      for (let i = 0; i < OV_W; i++) {
        const x = rect.x + ((i + 0.5) / OV_W) * rect.w;
        const z = rect.z + ((j + 0.5) / OV_H) * rect.h;
        const id = waterAt(x, z);
        this.ovWater[j * OV_W + i] = WATERS.findIndex((w) => w.id === id);
      }
    }
    this.mat = new THREE.ShaderMaterial({
      vertexShader: VERT,
      fragmentShader: FRAG,
      uniforms: {
        uDeep: { value: new THREE.Color() },
        uShallow: { value: new THREE.Color() },
        uZenith: { value: new THREE.Color() },
        uShore: { value: shore },
        uOverlay: { value: this.ovTex },
        uShoreRect: { value: new THREE.Vector4(SHORE_BOUNDS.minX, SHORE_BOUNDS.minZ, 1 / SHORE_BOUNDS.w, 1 / SHORE_BOUNDS.h) },
        uOverlayRect: { value: new THREE.Vector4(rect.x, rect.z, 1 / rect.w, 1 / rect.h) },
        uDanger: { value: 0 },
        uTime: U.uTime, uWind: U.uWind, uSunDir: U.uSunDir, uSunCol: U.uSunCol, uSkyAmb: U.uSkyAmb,
        uNight: U.uNight, uOvercast: U.uOvercast, uNoise: U.uNoise, uCells: U.uCells, uCellKind: U.uCellKind, uCloudShift: U.uCloudShift,
        uFogCol: U.uFogCol, uGlowCol: U.uGlowCol, uFog: U.uFog, uSunTrue: U.uSunTrue, uFlash: U.uFlash,
      },
    });
    const n = quality === 'low' ? 0.6 : 1;
    this.mesh = new THREE.Mesh(makeSeaGeometry(Math.round(190 * n), Math.round(150 * n)), this.mat);
    this.mesh.frustumCulled = false;
    this.mesh.renderOrder = 0;
  }

  private overlayRect() {
    return {
      x: WORLD_BOUNDS.minX - OV_MARGIN, z: WORLD_BOUNDS.minY - OV_MARGIN,
      w: WORLD_BOUNDS.maxX - WORLD_BOUNDS.minX + OV_MARGIN * 2, h: WORLD_BOUNDS.maxY - WORLD_BOUNDS.minY + OV_MARGIN * 2,
    };
  }

  setDanger(on: boolean) { this.dangerGoal = on ? 1 : 0; }

  /** rebuild the low-res overlay texture (call about once a second) */
  refreshOverlay(world: World) {
    const n = WATERS.length;
    const vals = new Float32Array(n * 4);
    for (let i = 0; i < n; i++) {
      const w = world.waters[WATERS[i].id];
      if (!w) continue;
      vals[i * 4] = Math.min(1, Math.pow(Math.max(0, w.danger), 0.6) * 1.1);
      vals[i * 4 + 1] = w.fairWindUntil > world.t ? 1 : 0;
      vals[i * 4 + 2] = w.illWindUntil > world.t ? 1 : 0;
      vals[i * 4 + 3] = w.wardUntil > world.t ? 1 : 0;
    }
    const s = this.ovScratch;
    for (let k = 0; k < OV_W * OV_H; k++) {
      const wi = this.ovWater[k] * 4;
      s[k * 4] = vals[wi]; s[k * 4 + 1] = vals[wi + 1]; s[k * 4 + 2] = vals[wi + 2]; s[k * 4 + 3] = vals[wi + 3];
    }
    // soften the Voronoi borders: two box-blur passes
    const tmp = new Float32Array(s.length);
    for (let pass = 0; pass < 2; pass++) {
      for (let j = 0; j < OV_H; j++) for (let i = 0; i < OV_W; i++) for (let c = 0; c < 4; c++) {
        let sum = 0;
        for (let d = -2; d <= 2; d++) sum += s[(j * OV_W + Math.min(OV_W - 1, Math.max(0, i + d))) * 4 + c];
        tmp[(j * OV_W + i) * 4 + c] = sum / 5;
      }
      for (let j = 0; j < OV_H; j++) for (let i = 0; i < OV_W; i++) for (let c = 0; c < 4; c++) {
        let sum = 0;
        for (let d = -2; d <= 2; d++) sum += tmp[(Math.min(OV_H - 1, Math.max(0, j + d)) * OV_W + i) * 4 + c];
        s[(j * OV_W + i) * 4 + c] = sum / 5;
      }
    }
    for (let k = 0; k < s.length; k++) this.ovData[k] = Math.round(s[k] * 255);
    this.ovTex.needsUpdate = true;
  }

  update(env: Env, dt: number) {
    const u = this.mat.uniforms;
    u.uDeep.value.copy(env.deep);
    u.uShallow.value.copy(env.shal);
    u.uZenith.value.copy(env.zen);
    u.uDanger.value += (this.dangerGoal - u.uDanger.value) * Math.min(1, dt * 4);
  }

  dispose() {
    this.mesh.geometry.dispose();
    this.mat.dispose();
    this.ovTex.dispose();
  }
}
