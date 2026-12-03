// Sky dome: gradient, sun & moon, stars, two layers of soft painterly cloud.
import * as THREE from 'three';
import { FOG_GLSL, U, type Env } from './env';

const VERT = /* glsl */ `
varying vec3 vDir;
void main() {
  vDir = position;
  vec4 p = modelViewMatrix * vec4(position, 1.0);
  gl_Position = projectionMatrix * p;
  gl_Position.z = gl_Position.w; // pin to the far plane
}
`;

const FRAG = /* glsl */ `
precision highp float;
varying vec3 vDir;
uniform vec3 uZenith;
uniform vec3 uCloudLit;
uniform vec3 uCloudShade;
uniform vec3 uMoonDir;
uniform vec3 uSunDiscCol;
uniform float uStars;
uniform float uTime;
uniform float uOvercast;
uniform vec4 uWind;
uniform vec2 uCloudOff;
uniform sampler2D uNoise;
${FOG_GLSL}

float hash3(vec3 p) {
  p = fract(p * vec3(443.897, 441.423, 437.195));
  p += dot(p, p.yzx + 19.19);
  return fract((p.x + p.y) * p.z);
}

float cloudLayer(vec2 uv, float cover, out float soft) {
  float a = texture2D(uNoise, uv).r;
  float b = texture2D(uNoise, uv * 2.7 + vec2(0.31, 0.17)).g;
  float c = texture2D(uNoise, uv * 6.1 + vec2(0.7, 0.4)).b;
  float n = a * 0.62 + b * 0.27 + c * 0.11;
  soft = smoothstep(1.0 - cover - 0.05, 1.0 - cover + 0.3, n);
  return smoothstep(1.0 - cover, 1.0 - cover + 0.16, n);
}

void main() {
  vec3 d = normalize(vDir);
  float up = max(d.y, 0.0);
  vec3 haze = ltwHaze(normalize(vec3(d.x, max(d.y, 0.0), d.z)));
  vec3 col = mix(haze, uZenith, pow(up, 0.52));
  // a soft second band just above the horizon (painterly banding)
  col = mix(col, haze, 0.35 * exp(-up * 9.0));

  // --- stars
  if (uStars > 0.01 && d.y > -0.05) {
    vec3 p = d * 190.0;
    vec3 ip = floor(p);
    vec3 fp = fract(p) - 0.5;
    float h = hash3(ip);
    if (h > 0.985) {
      vec3 o = (vec3(hash3(ip + 3.1), hash3(ip + 7.7), hash3(ip + 11.3)) - 0.5) * 0.6;
      float r = length(fp - o);
      float tw = 0.65 + 0.35 * sin(uTime * (1.5 + h * 40.0) + h * 600.0);
      float big = step(0.9965, h);
      float s = smoothstep(0.16 + big * 0.1, 0.0, r) * tw * (0.7 + big * 1.6);
      vec3 sc = mix(vec3(0.75, 0.85, 1.0), vec3(1.0, 0.9, 0.75), fract(h * 91.0));
      col += sc * s * uStars * smoothstep(-0.02, 0.2, d.y) * 1.6;
    }
  }

  // --- sun
  float sd = dot(d, uSunTrue);
  float disc = smoothstep(0.99925, 0.99965, sd);
  col += uSunDiscCol * (disc * 6.0 + pow(max(sd, 0.0), 900.0) * 1.2 + pow(max(sd, 0.0), 90.0) * 0.22) * smoothstep(-0.06, 0.02, uSunTrue.y + d.y * 0.2);

  // --- moon (soft crescent)
  float md = dot(d, uMoonDir);
  if (md > 0.995) {
    vec3 mx = normalize(cross(uMoonDir, vec3(0.0, 1.0, 0.0)));
    vec3 my = cross(mx, uMoonDir);
    vec2 q = vec2(dot(d, mx), dot(d, my)) / 0.034;
    float r = length(q);
    float moon = smoothstep(1.0, 0.92, r);
    float bite = smoothstep(0.86, 0.98, length(q - vec2(0.42, 0.18)));
    float m = moon * mix(0.12, 1.0, bite);
    col = mix(col, vec3(1.0, 0.97, 0.88) * 2.4, m * uStars);
  }
  col += vec3(0.55, 0.65, 1.0) * pow(max(md, 0.0), 220.0) * 0.5 * uStars;

  // --- clouds
  if (d.y > 0.004) {
    vec2 base = d.xz / (d.y + 0.12);
    float cover = 0.22 + uOvercast * 0.62;
    float s1, s2;
    float c1 = cloudLayer(base * 0.11 + uCloudOff, cover, s1);
    float c2 = cloudLayer(base * 0.19 + uCloudOff * 1.6 + vec2(0.4, 0.1), cover * 0.85, s2);
    float fade = smoothstep(0.004, 0.16, d.y);
    float sunSide = pow(max(sd, 0.0), 5.0);
    vec3 lit = uCloudLit + uGlowCol * sunSide * 0.9;
    vec3 cc1 = mix(uCloudShade, lit, clamp(s1 * 1.25 - c1 * 0.55, 0.0, 1.0));
    vec3 cc2 = mix(uCloudShade, lit, clamp(s2 * 1.3 - c2 * 0.45, 0.0, 1.0));
    col = mix(col, mix(cc2, haze, 0.25), c2 * fade * 0.55);
    col = mix(col, cc1, c1 * fade * 0.9);
    // veil
    col = mix(col, mix(uCloudShade, lit, 0.5), s1 * fade * 0.25 * uOvercast);
  }
  gl_FragColor = vec4(col, 1.0);
}
`;

export class Sky {
  mesh: THREE.Mesh;
  private mat: THREE.ShaderMaterial;
  private off = new THREE.Vector2(0.13, 0.57);

  constructor() {
    this.mat = new THREE.ShaderMaterial({
      vertexShader: VERT,
      fragmentShader: FRAG,
      uniforms: {
        uZenith: { value: new THREE.Color() },
        uCloudLit: { value: new THREE.Color() },
        uCloudShade: { value: new THREE.Color() },
        uSunDiscCol: { value: new THREE.Color() },
        uStars: { value: 0 },
        uCloudOff: { value: this.off },
        uMoonDir: U.uMoonDir,
        uTime: U.uTime,
        uOvercast: U.uOvercast,
        uWind: U.uWind,
        uNoise: U.uNoise,
        uFogCol: U.uFogCol,
        uGlowCol: U.uGlowCol,
        uFog: U.uFog,
        uSunTrue: U.uSunTrue,
      },
      side: THREE.BackSide,
      depthTest: false,
      depthWrite: false,
      fog: false,
    });
    this.mesh = new THREE.Mesh(new THREE.SphereGeometry(1, 40, 20), this.mat);
    this.mesh.frustumCulled = false;
    this.mesh.renderOrder = -100;
  }

  update(env: Env, camera: THREE.PerspectiveCamera, animDt: number) {
    const u = this.mat.uniforms;
    u.uZenith.value.copy(env.zen);
    u.uCloudLit.value.copy(env.cl);
    u.uCloudShade.value.copy(env.cs);
    u.uSunDiscCol.value.copy(env.sunCol);
    u.uStars.value = env.stars * (1 - env.overcast * 0.7);
    // clouds drift down-wind
    const k = animDt * (0.0016 + env.windSpeed * 0.004);
    this.off.x -= env.windX * k;
    this.off.y -= env.windZ * k;
    this.mesh.position.copy(camera.position);
    this.mesh.scale.setScalar(camera.far * 0.9);
  }

  dispose() {
    this.mesh.geometry.dispose();
    this.mat.dispose();
  }
}
