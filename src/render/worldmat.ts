// One soft-shaded, vertex-coloured material for land, buildings, trees and ships.
import * as THREE from 'three';
import { CELLS_GLSL, FOG_GLSL, U } from './env';

const VERT = /* glsl */ `
attribute vec4 aColor;
attribute vec4 aAux;
uniform float uTime;
uniform vec4 uWind;
${CELLS_GLSL}
varying vec3 vColor;
varying float vVeg;
varying vec3 vNormal;
varying vec3 vWorld;
varying vec3 vAux;
varying vec3 vWx;
varying float vShade;
void main() {
  vec4 wp = modelMatrix * vec4(position, 1.0);
  float sway = aAux.y;
  if (sway > 0.0) {
    float ph = wp.x * 0.13 + wp.z * 0.17;
    float gust = 0.55 + 0.45 * sin(uTime * 1.7 + ph);
    float fl = sin(uTime * 5.3 + ph * 3.1 + wp.y * 0.8);
    vec2 w = uWind.xy;
    wp.xz += w * sway * (0.3 + uWind.z) * gust;
    wp.xz += vec2(-w.y, w.x) * sway * 0.2 * fl * (0.4 + uWind.z);
    wp.y += sway * 0.07 * fl;
  }
  vNormal = normalize(mat3(modelMatrix) * normal);
  vWorld = wp.xyz;
  vColor = aColor.rgb;
  vVeg = aColor.a;
  vAux = aAux.xyz;
  vWx = ltwWeather(wp.xz);
  vShade = ltwShade(wp.xz);
  gl_Position = projectionMatrix * viewMatrix * wp;
}
`;

const FRAG = /* glsl */ `
precision highp float;
varying vec3 vColor;
varying float vVeg;
varying vec3 vNormal;
varying vec3 vWorld;
varying vec3 vAux;
varying vec3 vWx;
varying float vShade;
uniform vec3 uSunDir;
uniform vec3 uSunCol;
uniform vec3 uSkyAmb;
uniform vec3 uGroundAmb;
uniform float uNight;
uniform float uTime;
uniform float uOvercast;
uniform vec4 uVegTint;
uniform vec4 uWind;
uniform vec4 uFlash;
uniform sampler2D uNoise;
${FOG_GLSL}
void main() {
  vec3 N = normalize(vNormal);
  if (!gl_FrontFacing) N = -N;
  vec3 V = normalize(cameraPosition - vWorld);
  vec3 albedo = vColor;
  // seasons touch only living things
  vec3 tinted = mix(albedo, uVegTint.rgb * (dot(albedo, vec3(0.4, 0.5, 0.1)) * 2.0 + 0.07), uVegTint.a);
  albedo = mix(albedo, tinted, vVeg);
  // painterly mottling: broad washes plus a finer dry-brush grain
  float wash = texture2D(uNoise, vWorld.xz * 0.019 + vWorld.y * 0.011).g;
  float grain = texture2D(uNoise, vWorld.xz * 0.11 + vec2(vWorld.y * 0.07, -vWorld.y * 0.05)).b;
  albedo *= 0.9 + wash * 0.2 + (grain - 0.5) * 0.09;
  albedo = mix(albedo, albedo * vec3(1.06, 1.0, 0.9), smoothstep(0.45, 0.8, wash) * 0.5);

  float glow = vAux.x;
  float lamp = vAux.z;
  // lit windows look like dark glass by day
  vec3 dayGlass = vec3(0.07, 0.11, 0.18);
  vec3 surf = mix(albedo, mix(dayGlass, albedo * 0.6, uNight), step(0.5, glow));

  float ndl = dot(N, uSunDir);
  // soft two-step ramp: a broad wrapped falloff plus a gentle terminator
  float ramp = smoothstep(-0.45, 0.9, ndl) * 0.55 + smoothstep(-0.02, 0.22, ndl) * 0.45;
  vec3 hemi = mix(uGroundAmb, uSkyAmb, N.y * 0.5 + 0.5);

  // cloud shadows share the sea's drifting pattern
  float cs = texture2D(uNoise, vWorld.xz * 0.00075 - uWind.xy * uTime * 0.0022 + vec2(0.5, 0.2)).r;
  float shadow = smoothstep(0.62 - uOvercast * 0.3, 0.3 - uOvercast * 0.3, cs);
  float sunVis = mix(1.0, 0.45 + 0.55 * shadow, 0.35 + uOvercast * 0.5);
  sunVis *= 1.0 - vWx.x * 0.7 - vWx.y * 0.35;

  vec3 col = surf * (hemi * 0.7 * (1.0 - vWx.x * 0.3) + uSunCol * ramp * sunVis * 0.8);

  // warm rim when the light is low and behind
  float rim = pow(clamp(1.0 - dot(N, V), 0.0, 1.0), 3.0);
  float back = max(dot(-V, uSunDir) * 0.5 + 0.5, 0.0);
  col += uSunCol * surf * rim * back * 0.55 * sunVis;

  // town lights
  float flick = 0.92 + 0.08 * sin(uTime * 7.0 + vWorld.x * 3.7 + vWorld.z * 2.3);
  col += albedo * step(0.5, glow) * glow * uNight * 2.6 * flick;
  col += albedo * (1.0 - step(0.5, glow)) * glow * (0.35 + uNight * 1.6);      // faint always-on glow (lava, pools)
  col += surf * vec3(1.0, 0.62, 0.3) * lamp * uNight * 0.9;

  // weather: first the shadow of the clouds overhead (lamps and lava keep their own light)
  col *= 1.0 - vShade * vec3(1.0, 0.92, 0.84) * (1.0 - clamp(glow, 0.0, 1.0) * uNight);
  col = mix(col, dot(col, vec3(0.33)) * vec3(0.92, 0.98, 1.05), vWx.y * 0.3 + vWx.x * 0.35);
  col = mix(col, uFogCol * 0.95, vWx.z * 0.42 * smoothstep(60.0, 0.0, vWorld.y));
  float fl = smoothstep(uFlash.z * 1.2, 0.0, length(vWorld.xz - uFlash.xy));
  col += surf * vec3(0.8, 0.86, 1.0) * uFlash.w * fl * fl * 1.2;

  col = ltwFog(col, vWorld);
  gl_FragColor = vec4(col, 1.0);
}
`;

export function makeWorldMaterial(): THREE.ShaderMaterial {
  return new THREE.ShaderMaterial({
    vertexShader: VERT,
    fragmentShader: FRAG,
    side: THREE.DoubleSide,
    uniforms: {
      uTime: U.uTime, uWind: U.uWind, uCells: U.uCells, uCellKind: U.uCellKind, uCloudShift: U.uCloudShift,
      uSunDir: U.uSunDir, uSunCol: U.uSunCol, uSkyAmb: U.uSkyAmb, uGroundAmb: U.uGroundAmb,
      uNight: U.uNight, uOvercast: U.uOvercast, uVegTint: U.uVegTint, uFlash: U.uFlash, uNoise: U.uNoise,
      uFogCol: U.uFogCol, uGlowCol: U.uGlowCol, uFog: U.uFog, uSunTrue: U.uSunTrue,
    },
  });
}
