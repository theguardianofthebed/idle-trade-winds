// ---------------------------------------------------------------------------
// Atmosphere: time-of-day palette, sun / moon, season, shared shader uniforms.
// Every material in the world reads the same uniform objects from `U`.
// ---------------------------------------------------------------------------
import * as THREE from 'three';
import { daylight, hourOf } from '../sim/chronicle';
import type { World } from '../sim/types';
import { clamp, lerp, smooth } from './util';

export const MAX_CELLS = 8;

interface Key {
  h: number;
  zen: string; hor: string; sun: string; sunI: number; amb: string; gnd: string;
  deep: string; shal: string; cl: string; cs: string; glow: string;
}

// hour, zenith, horizon(=haze), key light colour & strength, hemi sky, hemi ground, sea deep, sea shallow, cloud lit, cloud shade, sun-side glow
const KEYS: Key[] = [
  { h: 0.0, zen: '#070c24', hor: '#1a2a5c', sun: '#9db6ff', sunI: 0.55, amb: '#34448c', gnd: '#161c40', deep: '#0a1a44', shal: '#17506f', cl: '#3b4a84', cs: '#131a3c', glow: '#0a1030' },
  { h: 4.3, zen: '#090f2a', hor: '#22306a', sun: '#9db6ff', sunI: 0.5, amb: '#364690', gnd: '#161c40', deep: '#0b1c48', shal: '#195472', cl: '#3f4d88', cs: '#141b3e', glow: '#141a40' },
  { h: 5.25, zen: '#1c2a62', hor: '#8a5f8c', sun: '#ffa27e', sunI: 0.3, amb: '#4c4f8c', gnd: '#22223f', deep: '#16306a', shal: '#32688a', cl: '#d9929a', cs: '#30305e', glow: '#ff7d4e' },
  { h: 6.0, zen: '#4064ac', hor: '#f9b596', sun: '#ffb483', sunI: 0.85, amb: '#7482ba', gnd: '#43384a', deep: '#24569a', shal: '#5cb4bc', cl: '#ffd6b6', cs: '#806e96', glow: '#ff9c56' },
  { h: 7.4, zen: '#4a90da', hor: '#f4dfc6', sun: '#ffe3b6', sunI: 1.05, amb: '#88aadb', gnd: '#5a554c', deep: '#1a629e', shal: '#56c2be', cl: '#fff5e3', cs: '#aab6ce', glow: '#ffd690' },
  { h: 10.0, zen: '#2f80da', hor: '#c6e6f3', sun: '#fff4de', sunI: 1.15, amb: '#8cb6e8', gnd: '#5f5c52', deep: '#125d9e', shal: '#43c2c2', cl: '#ffffff', cs: '#b6c4d8', glow: '#fff2cc' },
  { h: 13.0, zen: '#2878d8', hor: '#c0e5f5', sun: '#fff7e8', sunI: 1.2, amb: '#90bcec', gnd: '#605e54', deep: '#115a9c', shal: '#40c4c4', cl: '#ffffff', cs: '#b8c6da', glow: '#fff4d6' },
  { h: 17.0, zen: '#3a82d2', hor: '#dbe4de', sun: '#ffeac4', sunI: 1.1, amb: '#8cb0e0', gnd: '#5e574a', deep: '#175d98', shal: '#50c0b6', cl: '#fff3de', cs: '#b0b6ca', glow: '#ffdb9e' },
  { h: 19.1, zen: '#4f7ac4', hor: '#ffcb8e', sun: '#ffc27c', sunI: 1.0, amb: '#8c94c8', gnd: '#5c4a42', deep: '#245a9e', shal: '#70c4b2', cl: '#ffdba4', cs: '#9c88aa', glow: '#ffaa54' },
  { h: 20.15, zen: '#3b4794', hor: '#ff9c6e', sun: '#ff8c5e', sunI: 0.7, amb: '#726cac', gnd: '#44324e', deep: '#283e86', shal: '#5e8cac', cl: '#ffac84', cs: '#5e4c84', glow: '#ff6c3e' },
  { h: 20.85, zen: '#1f2a6c', hor: '#b46284', sun: '#c878a8', sunI: 0.28, amb: '#4c4e90', gnd: '#241e40', deep: '#182c62', shal: '#326086', cl: '#ac6e94', cs: '#2e2c5c', glow: '#c44e56' },
  { h: 21.8, zen: '#0b1232', hor: '#1e2e62', sun: '#9db6ff', sunI: 0.5, amb: '#34448c', gnd: '#161c40', deep: '#0a1a44', shal: '#17506f', cl: '#3b4a84', cs: '#131a3c', glow: '#141a40' },
  { h: 24.0, zen: '#070c24', hor: '#1a2a5c', sun: '#9db6ff', sunI: 0.55, amb: '#34448c', gnd: '#161c40', deep: '#0a1a44', shal: '#17506f', cl: '#3b4a84', cs: '#131a3c', glow: '#0a1030' },
];

type ColKey = 'zen' | 'hor' | 'sun' | 'amb' | 'gnd' | 'deep' | 'shal' | 'cl' | 'cs' | 'glow';
const COL_KEYS: ColKey[] = ['zen', 'hor', 'sun', 'amb', 'gnd', 'deep', 'shal', 'cl', 'cs', 'glow'];
const KEY_COLS: Record<ColKey, THREE.Color>[] = KEYS.map((k) => {
  const o = {} as Record<ColKey, THREE.Color>;
  for (const c of COL_KEYS) o[c] = new THREE.Color(k[c]);
  return o;
});

const SEASON_LIGHT = [new THREE.Color(1.0, 1.01, 1.0), new THREE.Color(1.04, 1.0, 0.95), new THREE.Color(1.07, 0.97, 0.88), new THREE.Color(0.93, 0.98, 1.07)];
const SEASON_VEG = [new THREE.Color('#a6dc6c'), new THREE.Color('#9fbf58'), new THREE.Color('#d98a36'), new THREE.Color('#d4e2e6')];
const SEASON_VEG_AMT = [0.16, 0.05, 0.66, 0.5];

/** uniforms shared (by reference) between all world materials */
export const U = {
  uTime: { value: 0 },
  uSunDir: { value: new THREE.Vector3(0.3, 0.8, -0.5).normalize() }, // key light (sun by day, moon by night)
  uSunTrue: { value: new THREE.Vector3(0.3, 0.8, -0.5).normalize() }, // actual sun position (sky, glow)
  uMoonDir: { value: new THREE.Vector3(-0.3, 0.5, -0.5).normalize() },
  uSunCol: { value: new THREE.Color(1, 1, 1) },
  uSkyAmb: { value: new THREE.Color(0.5, 0.6, 0.8) },
  uGroundAmb: { value: new THREE.Color(0.2, 0.2, 0.2) },
  uFogCol: { value: new THREE.Color(0.7, 0.8, 0.9) },
  uGlowCol: { value: new THREE.Color(1, 0.8, 0.5) },
  uFog: { value: new THREE.Vector2(1500, 1 / 7000) }, // start distance, density
  uNight: { value: 0 }, // 0 day .. 1 night (lamps on)
  uWind: { value: new THREE.Vector4(1, 0, 0.5, 0) }, // dir x, dir z, speed, unused
  uCells: { value: Array.from({ length: MAX_CELLS }, () => new THREE.Vector4(0, 0, 1, 0)) }, // x, z, radius, strength
  uCellKind: { value: new Array<number>(MAX_CELLS).fill(0) }, // 0 none 1 rain 2 storm 3 fog
  uCloudShift: { value: new THREE.Vector3(0, 0, 0) }, // where a cloud's shadow falls: xz offset from under the cloud, z = how dark
  uOvercast: { value: 0.2 },
  uVegTint: { value: new THREE.Vector4(1, 1, 1, 0) },
  uNoise: { value: null as THREE.Texture | null },
  uFlash: { value: new THREE.Vector4(0, 0, 1, 0) }, // lightning: x, z, radius, intensity
  uScorch: { value: [new THREE.Vector4(0, 0, 1, 0), new THREE.Vector4(0, 0, 1, 0)] }, // towns a great fire has charred: x, z, reach, how black (ruins.ts)
  uPx: { value: 1000 }, // pixels per world unit at distance 1 (drawing-buffer height / (2 tan(fov/2)))
  uPr: { value: 1 }, // device pixel ratio in use
};

export interface Env {
  hour: number;
  daylight: number;
  night: number;
  sunH: number;
  zen: THREE.Color; hor: THREE.Color; deep: THREE.Color; shal: THREE.Color; cl: THREE.Color; cs: THREE.Color; glow: THREE.Color;
  sunCol: THREE.Color;
  stars: number;
  windX: number; windZ: number; windSpeed: number;
  overcast: number;
  time: number;
}

export function createEnv(): Env {
  return {
    hour: 12, daylight: 1, night: 0, sunH: 1,
    zen: new THREE.Color(), hor: new THREE.Color(), deep: new THREE.Color(), shal: new THREE.Color(), cl: new THREE.Color(), cs: new THREE.Color(), glow: new THREE.Color(),
    sunCol: new THREE.Color(),
    stars: 0, windX: 1, windZ: 0, windSpeed: 0.5, overcast: 0.2, time: 0,
  };
}

const SUNRISE = 5.43;
const SUNSET = 20.57;
const _grey = new THREE.Color();
const _tmp = new THREE.Color();
const _amb = new THREE.Color();
const _gnd = new THREE.Color();

export function updateEnv(env: Env, world: World, animDt: number, ahead = 0) {
  // the world's clock goes in steps; the sun does not (`ahead`: hours into the next step — src/pace.ts)
  const t = world.t + ahead;
  const h = hourOf(t);
  env.hour = h;
  env.daylight = daylight(t);
  env.time += animDt;

  // --- palette
  let i = 0;
  while (i < KEYS.length - 2 && KEYS[i + 1].h <= h) i++;
  const a = KEYS[i], b = KEYS[i + 1];
  const f = smooth(0, 1, clamp((h - a.h) / (b.h - a.h)));
  const ca = KEY_COLS[i], cb = KEY_COLS[i + 1];
  env.zen.lerpColors(ca.zen, cb.zen, f);
  env.hor.lerpColors(ca.hor, cb.hor, f);
  env.deep.lerpColors(ca.deep, cb.deep, f);
  env.shal.lerpColors(ca.shal, cb.shal, f);
  env.cl.lerpColors(ca.cl, cb.cl, f);
  env.cs.lerpColors(ca.cs, cb.cs, f);
  env.glow.lerpColors(ca.glow, cb.glow, f);
  env.sunCol.lerpColors(ca.sun, cb.sun, f);
  _amb.lerpColors(ca.amb, cb.amb, f);
  _gnd.lerpColors(ca.gnd, cb.gnd, f);
  let sunI = lerp(a.sunI, b.sunI, f);

  // --- sun & moon
  const sunH = (Math.cos(((h - 13) / 24) * Math.PI * 2) + 0.4) / 1.4; // 1 at 13h, 0 at ~5.4h / 20.6h
  env.sunH = sunH;
  const az = -((h - SUNRISE) / (SUNSET - SUNRISE)) * Math.PI;
  const sinEl = clamp(sunH * 0.9, -0.6, 0.95);
  const cosEl = Math.sqrt(1 - sinEl * sinEl);
  U.uSunTrue.value.set(Math.cos(az) * cosEl, sinEl, Math.sin(az) * cosEl + 0.22).normalize();
  const hm = h < SUNRISE ? h + 24 : h;
  const maz = -((hm - SUNSET) / (24 - (SUNSET - SUNRISE))) * Math.PI * 0.8 - 0.25;
  const mSin = clamp(-sunH * 1.5 + 0.12, -0.3, 0.72);
  const mCos = Math.sqrt(1 - mSin * mSin);
  U.uMoonDir.value.set(Math.cos(maz) * mCos, mSin, Math.sin(maz) * mCos - 0.3).normalize();
  const useSun = sunH > -0.035;
  if (useSun) {
    U.uSunDir.value.copy(U.uSunTrue.value);
    if (U.uSunDir.value.y < 0.1) { U.uSunDir.value.y = 0.1; U.uSunDir.value.normalize(); }
  } else {
    U.uSunDir.value.copy(U.uMoonDir.value);
    if (U.uSunDir.value.y < 0.3) { U.uSunDir.value.y = 0.3; U.uSunDir.value.normalize(); }
  }

  env.night = 1 - smooth(-0.06, 0.2, sunH);
  env.stars = 1 - smooth(-0.2, 0.02, sunH);

  // --- weather & season
  const oc = clamp(world.overcast);
  env.overcast = oc;
  const dayK = env.daylight;
  _grey.setRGB(lerp(0.035, 0.42, dayK), lerp(0.045, 0.46, dayK), lerp(0.09, 0.52, dayK));
  const greyAmt = oc * 0.6;
  env.zen.lerp(_grey, greyAmt);
  env.hor.lerp(_tmp.copy(_grey).multiplyScalar(1.25), greyAmt * 0.7);
  env.deep.lerp(_tmp.copy(_grey).multiplyScalar(0.5), greyAmt * 0.45);
  env.shal.lerp(_tmp.copy(_grey).multiplyScalar(0.9), greyAmt * 0.3);
  env.glow.multiplyScalar(1 - oc * 0.6);
  sunI *= 1 - oc * 0.45;
  _amb.lerp(_tmp.copy(_grey).multiplyScalar(1.1), greyAmt * 0.5);

  const sf = (t / 24 / 24) % 4;
  const s0 = Math.floor(sf) % 4;
  const s1 = (s0 + 1) % 4;
  const sk = smooth(0.85, 1, sf - Math.floor(sf));
  _tmp.lerpColors(SEASON_LIGHT[s0], SEASON_LIGHT[s1], sk);
  env.sunCol.multiply(_tmp);
  U.uVegTint.value.set(
    lerp(SEASON_VEG[s0].r, SEASON_VEG[s1].r, sk), lerp(SEASON_VEG[s0].g, SEASON_VEG[s1].g, sk), lerp(SEASON_VEG[s0].b, SEASON_VEG[s1].b, sk),
    lerp(SEASON_VEG_AMT[s0], SEASON_VEG_AMT[s1], sk),
  );

  env.windX = Math.cos(world.wind.dir);
  env.windZ = Math.sin(world.wind.dir);
  env.windSpeed = world.wind.speed;

  // --- push to shared uniforms
  U.uTime.value = env.time;
  U.uSunCol.value.copy(env.sunCol).multiplyScalar(sunI);
  U.uSkyAmb.value.copy(_amb);
  U.uGroundAmb.value.copy(_gnd);
  U.uFogCol.value.copy(env.hor);
  U.uGlowCol.value.copy(env.glow);
  U.uNight.value = env.night;
  U.uWind.value.set(env.windX, env.windZ, env.windSpeed, 0);
  U.uOvercast.value = oc;

  // the weather's clouds throw their shadow down-sun (the key light never sits lower than 0.1, so the
  // shadow never runs further than a cloud's own width); under the moon it is fainter
  const sd = U.uSunDir.value;
  const shift = cloudShift(sd.x, sd.y, sd.z, env.night);
  U.uCloudShift.value.set(shift.x, shift.z, shift.dark);

  const cells = world.cells;
  let n = 0;
  for (let c = 0; c < cells.length && n < MAX_CELLS; c++) {
    const cell = cells[c];
    const age = clamp((t - cell.bornT) / 3) * clamp((cell.dieT - t) / 3);
    // (a storm drifts in a straight line: drawn as far along as the sun, it does not shiver with the world's steps)
    U.uCells.value[n].set(cell.pos.x + cell.vel.x * ahead, cell.pos.y + cell.vel.y * ahead, cell.radius, cell.intensity * age);
    U.uCellKind.value[n] = cell.kind === 'rain' ? 1 : cell.kind === 'storm' ? 2 : 3;
    n++;
  }
  for (; n < MAX_CELLS; n++) {
    U.uCells.value[n].set(0, 0, 1, 0);
    U.uCellKind.value[n] = 0;
  }
}

/** swell height used by both the sea shader and floating things (keep in sync with SEA_SWELL_GLSL) */
export function swell(x: number, z: number, env: Env, storm = 0): number {
  const amp = (0.22 + 0.4 * env.windSpeed) * (1 + storm * 2.2);
  const d = x * env.windX + z * env.windZ;
  const c = -x * env.windZ + z * env.windX;
  return amp * (Math.sin(d * 0.045 - env.time * 0.9) + 0.6 * Math.sin(d * 0.021 + c * 0.06 - env.time * 0.62 + 1.3));
}

export const SWELL_GLSL = /* glsl */ `
float ltwSwell(vec2 p, float storm) {
  float amp = (0.22 + 0.4 * uWind.z) * (1.0 + storm * 2.2);
  float d = dot(p, uWind.xy);
  float c = dot(p, vec2(-uWind.y, uWind.x));
  return amp * (sin(d * 0.045 - uTime * 0.9) + 0.6 * sin(d * 0.021 + c * 0.06 - uTime * 0.62 + 1.3));
}
`;

/** the shadow the weather's clouds throw on sea and land: how high the clouds ride, how far the shadow may
 *  slide from under them when the sun is low, and how dark it is under a full storm (0 = no shadow at all) */
export const CLOUD = { height: 130, reach: 150, shade: 0.58 };

/** where the shadow of a cloud falls, from the key light's direction (a unit vector toward the sun or moon):
 *  the xz slide from straight under the cloud, and how dark the shadow is */
export function cloudShift(sunX: number, sunY: number, sunZ: number, night: number): { x: number; z: number; dark: number } {
  const flat = Math.hypot(sunX, sunZ);
  const reach = flat < 1e-6 ? 0 : Math.min(CLOUD.reach, (CLOUD.height * flat) / Math.max(sunY, 0.1)) / flat;
  return { x: -sunX * reach, z: -sunZ * reach, dark: CLOUD.shade * (1 - 0.45 * clamp(night)) };
}

/** weather influence at a world xz: x = storm, y = rain, z = fog  (vertex-stage friendly) */
export const CELLS_GLSL = /* glsl */ `
uniform vec4 uCells[${MAX_CELLS}];
uniform float uCellKind[${MAX_CELLS}];
uniform vec3 uCloudShift;
// how deep in a cloud's shadow this point lies (0..1, already times how dark the shadow is)
float ltwShade(vec2 p) {
  float s = 0.0;
  for (int i = 0; i < ${MAX_CELLS}; i++) {
    float k = uCellKind[i];
    if (k < 0.5 || k > 2.5) continue;
    vec4 c = uCells[i];
    float d = length(p - c.xy - uCloudShift.xy) / c.z;
    s = max(s, smoothstep(1.08, 0.5, d) * c.w * (k < 1.5 ? 0.5 : 1.0));
  }
  return s * uCloudShift.z;
}
vec3 ltwWeather(vec2 p) {
  vec3 w = vec3(0.0);
  for (int i = 0; i < ${MAX_CELLS}; i++) {
    float k = uCellKind[i];
    if (k < 0.5) continue;
    vec4 c = uCells[i];
    float d = length(p - c.xy) / c.z;
    float a = smoothstep(1.05, 0.35, d) * c.w;
    if (k < 1.5) w.y = max(w.y, a);
    else if (k < 2.5) w.x = max(w.x, a);
    else w.z = max(w.z, a);
  }
  return w;
}
`;

export const FOG_GLSL = /* glsl */ `
uniform vec3 uFogCol;
uniform vec3 uGlowCol;
uniform vec2 uFog;
uniform vec3 uSunTrue;
vec3 ltwHaze(vec3 dir) {
  float s = max(dot(dir, uSunTrue), 0.0);
  return uFogCol + uGlowCol * (pow(s, 6.0) * 0.55 + pow(s, 48.0) * 0.5);
}
vec3 ltwFog(vec3 col, vec3 wpos) {
  vec3 v = wpos - cameraPosition;
  float d = length(v);
  float x = max(d - uFog.x, 0.0) * uFog.y;
  float f = 1.0 - exp(-x * x);
  return mix(col, ltwHaze(v / d), f);
}
`;
