// Post-processing: soft bloom, then a gentle filmic grade with vignette and dither.
import * as THREE from 'three';
import { EffectComposer } from 'three/examples/jsm/postprocessing/EffectComposer.js';
import { RenderPass } from 'three/examples/jsm/postprocessing/RenderPass.js';
import { ShaderPass } from 'three/examples/jsm/postprocessing/ShaderPass.js';
import { UnrealBloomPass } from 'three/examples/jsm/postprocessing/UnrealBloomPass.js';

const GradeShader = {
  uniforms: {
    tDiffuse: { value: null as THREE.Texture | null },
    uVignette: { value: 0.3 },
    uNight: { value: 0 },
    uWarm: { value: 0 },
    uTime: { value: 0 },
    uExposure: { value: 1 },
    uGloom: { value: 0 },
  },
  vertexShader: /* glsl */ `
    varying vec2 vUv;
    void main() { vUv = uv; gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0); }
  `,
  fragmentShader: /* glsl */ `
    precision highp float;
    uniform sampler2D tDiffuse;
    uniform float uVignette;
    uniform float uNight;
    uniform float uWarm;
    uniform float uTime;
    uniform float uExposure;
    uniform float uGloom;
    varying vec2 vUv;
    vec3 shoulder(vec3 x) {
      // linear up to the knee, then a soft roll-off toward 1
      const float k = 0.72;
      vec3 over = max(x - k, 0.0);
      return min(x, vec3(k)) + (1.0 - k) * (1.0 - exp(-over / (1.0 - k)));
    }
    void main() {
      vec3 c = texture2D(tDiffuse, vUv).rgb * uExposure;
      // split tone: cool shadows, warm lights
      float l = dot(c, vec3(0.2126, 0.7152, 0.0722));
      c += vec3(-0.006, 0.0, 0.014) * (1.0 - smoothstep(0.0, 0.35, l)) * (1.0 + uNight);
      c *= mix(vec3(1.0), vec3(1.035, 1.0, 0.955), smoothstep(0.3, 1.0, l) * (0.5 + uWarm));
      // a touch of saturation
      c = mix(vec3(l), c, 1.08 - uGloom * 0.3);
      // under a storm the light goes cold and flat
      c *= mix(vec3(1.0), vec3(0.86, 0.95, 1.04), uGloom);
      c = shoulder(max(c, 0.0));
      // vignette
      vec2 q = vUv - 0.5;
      float v = smoothstep(0.25, 0.95, length(q * vec2(1.0, 0.9)) * 1.25);
      c *= 1.0 - v * uVignette;
      c = mix(c, c * vec3(0.9, 0.94, 1.06), v * 0.3);
      // sRGB
      c = mix(c * 12.92, 1.055 * pow(max(c, vec3(0.0031308)), vec3(1.0 / 2.4)) - 0.055, step(0.0031308, c));
      // dither away banding in the sky gradients
      float n = fract(sin(dot(gl_FragCoord.xy + fract(uTime) * 61.0, vec2(12.9898, 78.233))) * 43758.5453);
      c += (n - 0.5) / 255.0;
      gl_FragColor = vec4(c, 1.0);
    }
  `,
};

export class Post {
  composer: EffectComposer;
  private bloom: UnrealBloomPass | null = null;
  private grade: ShaderPass;
  private renderer: THREE.WebGLRenderer;
  private target: THREE.WebGLRenderTarget;

  constructor(renderer: THREE.WebGLRenderer, scene: THREE.Scene, camera: THREE.Camera, quality: 'low' | 'medium' | 'high') {
    this.renderer = renderer;
    const size = renderer.getDrawingBufferSize(new THREE.Vector2());
    this.target = new THREE.WebGLRenderTarget(Math.max(1, size.x), Math.max(1, size.y), {
      type: THREE.HalfFloatType,
      samples: quality === 'high' ? 4 : quality === 'medium' ? 2 : 0,
      depthBuffer: true,
    });
    this.composer = new EffectComposer(renderer, this.target);
    this.composer.addPass(new RenderPass(scene, camera));
    if (quality !== 'low') {
      this.bloom = new UnrealBloomPass(new THREE.Vector2(size.x, size.y), 0.4, quality === 'high' ? 0.6 : 0.5, 1.0);
      this.composer.addPass(this.bloom);
    }
    this.grade = new ShaderPass(GradeShader);
    this.composer.addPass(this.grade);
  }

  setSize(w: number, h: number, pixelRatio: number) {
    this.composer.setPixelRatio(pixelRatio);
    this.composer.setSize(w, h);
  }

  private gloom = 0;

  /** `storm` = how deep under a storm the camera is looking (0..1); the whole picture dims and cools with it */
  render(dt: number, night: number, warm: number, time: number, storm = 0) {
    const u = this.grade.uniforms;
    u.uNight.value = night;
    u.uWarm.value = warm;
    u.uTime.value = time;
    u.uVignette.value = 0.26 + night * 0.12;
    this.gloom += (storm - this.gloom) * Math.min(1, dt * 1.5);
    u.uGloom.value = this.gloom;
    u.uExposure.value = (1.0 + night * 0.12) * (1.0 - this.gloom * 0.3);
    if (this.bloom) this.bloom.strength = 0.3 + night * 0.55;
    this.composer.render(dt);
  }

  dispose() {
    this.composer.dispose();
    this.target.dispose();
    this.bloom?.dispose();
  }
}
