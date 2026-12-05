// ---------------------------------------------------------------------------
// Camera: a gentle orbit controller over the sea plane.
//   left-drag pan · right/middle-drag orbit · wheel zoom toward the cursor
//   WASD / arrows pan · Q / E rotate · damping and a little inertia
// ---------------------------------------------------------------------------
import * as THREE from 'three';
import { WORLD_BOUNDS } from '../sim/data';
import { clamp, lerp, smooth } from './util';

export const MIN_DIST = 78;
export const MAX_DIST = 2750;

export interface CameraHooks {
  onClick(x: number, y: number): void;
  onMove(x: number, y: number, inside: boolean): void;
  onUserPan(): void;
}

export class CameraRig {
  camera: THREE.PerspectiveCamera;
  // current
  tx = 0; tz = 20; dist = 1980; yaw = 0; pitchOff = 0;
  // goals
  gx = 0; gz = 20; gdist = 1980; gyaw = 0; gpitchOff = 0;
  private el: HTMLElement;
  private hooks: CameraHooks;
  private keys = new Set<string>();
  private drag: null | { mode: 'pan' | 'orbit'; id: number; sx: number; sy: number; lx: number; ly: number; moved: boolean; t: number; gx: number; gz: number; has: boolean } = null;
  private px = 0; private py = 0; private hasPointer = false;
  private vx = 0; private vz = 0;
  private fly: null | { t: number; dur: number; fx: number; fz: number; fd: number; tx: number; tz: number; td: number } = null;
  private ray = new THREE.Raycaster();
  private ndc = new THREE.Vector2();
  private plane = new THREE.Plane(new THREE.Vector3(0, 1, 0), 0);
  private hit = new THREE.Vector3();
  private disposers: (() => void)[] = [];

  constructor(el: HTMLElement, hooks: CameraHooks) {
    this.el = el;
    this.hooks = hooks;
    this.camera = new THREE.PerspectiveCamera(36, 1, 2, 20000);
    const on = <K extends keyof HTMLElementEventMap>(t: EventTarget, type: K | string, fn: (e: never) => void, opts?: AddEventListenerOptions) => {
      t.addEventListener(type, fn as EventListener, opts);
      this.disposers.push(() => t.removeEventListener(type, fn as EventListener, opts));
    };
    on(el, 'pointerdown', (e: PointerEvent) => this.down(e));
    on(el, 'pointermove', (e: PointerEvent) => this.move(e));
    on(el, 'pointerup', (e: PointerEvent) => this.up(e));
    on(el, 'pointercancel', (e: PointerEvent) => this.up(e));
    on(el, 'pointerleave', () => { this.hasPointer = false; this.hooks.onMove(0, 0, false); });
    on(el, 'wheel', (e: WheelEvent) => this.wheel(e), { passive: false });
    on(el, 'contextmenu', (e: Event) => e.preventDefault());
    on(window, 'keydown', (e: KeyboardEvent) => this.key(e, true));
    on(window, 'keyup', (e: KeyboardEvent) => this.key(e, false));
    on(window, 'blur', () => this.keys.clear());
    this.apply();
  }

  private local(e: MouseEvent): [number, number] {
    const r = this.el.getBoundingClientRect();
    return [e.clientX - r.left, e.clientY - r.top];
  }

  /** sea-plane point under a container-relative pixel, or null if the ray misses */
  ground(x: number, y: number, out: THREE.Vector3): THREE.Vector3 | null {
    const w = this.el.clientWidth || 1, h = this.el.clientHeight || 1;
    this.ndc.set((x / w) * 2 - 1, -(y / h) * 2 + 1);
    this.ray.setFromCamera(this.ndc, this.camera);
    const hit = this.ray.ray.intersectPlane(this.plane, out);
    if (!hit) return null;
    if (out.distanceTo(this.camera.position) > 9000) return null;
    return out;
  }
  rayAt(x: number, y: number): THREE.Ray {
    const w = this.el.clientWidth || 1, h = this.el.clientHeight || 1;
    this.ndc.set((x / w) * 2 - 1, -(y / h) * 2 + 1);
    this.ray.setFromCamera(this.ndc, this.camera);
    return this.ray.ray;
  }

  private down(e: PointerEvent) {
    if (e.button > 2) return;
    const [x, y] = this.local(e);
    const mode = e.button === 0 && !e.shiftKey ? 'pan' : 'orbit';
    const g = this.ground(x, y, this.hit);
    this.drag = { mode, id: e.pointerId, sx: x, sy: y, lx: x, ly: y, moved: false, t: performance.now(), gx: g ? g.x : 0, gz: g ? g.z : 0, has: !!g };
    try { this.el.setPointerCapture(e.pointerId); } catch { /* not capturable */ }
    this.vx = this.vz = 0;
  }
  private move(e: PointerEvent) {
    const [x, y] = this.local(e);
    this.px = x; this.py = y; this.hasPointer = true;
    const d = this.drag;
    if (d && d.id === e.pointerId) {
      if (!d.moved && Math.hypot(x - d.sx, y - d.sy) > 5) {
        d.moved = true;
        if (d.mode === 'pan') { this.fly = null; this.hooks.onUserPan(); }
      }
      if (d.moved && d.mode === 'orbit') {
        this.gyaw -= (x - d.lx) * 0.0055;
        this.gpitchOff = clamp(this.gpitchOff + (y - d.ly) * 0.004, -1.2, 1.2);
      }
      d.lx = x; d.ly = y;
    } else this.hooks.onMove(x, y, true);
  }
  private up(e: PointerEvent) {
    const d = this.drag;
    if (!d || d.id !== e.pointerId) return;
    this.drag = null;
    try { this.el.releasePointerCapture(e.pointerId); } catch { /* already released */ }
    if (!d.moved && e.type === 'pointerup' && e.button === 0 && performance.now() - d.t < 1200) {
      const [x, y] = this.local(e);
      this.hooks.onClick(x, y);
    }
  }
  private wheel(e: WheelEvent) {
    e.preventDefault();
    const [x, y] = this.local(e);
    const unit = e.deltaMode === 1 ? 32 : e.deltaMode === 2 ? 400 : 1;
    const f = Math.exp(clamp(e.deltaY * unit, -400, 400) * 0.0011);
    const nd = clamp(this.gdist * f, MIN_DIST, MAX_DIST);
    const k = nd / this.gdist;
    const g = this.ground(x, y, this.hit);
    if (g && !this.following) {
      // keep the point under the cursor fixed
      this.gx = g.x + (this.gx - g.x) * k;
      this.gz = g.z + (this.gz - g.z) * k;
    }
    this.gdist = nd;
    if (this.fly) { this.fly = null; }
  }
  private key(e: KeyboardEvent, down: boolean) {
    const t = e.target as HTMLElement | null;
    const a = document.activeElement as HTMLElement | null;
    // (a slider is not typing: it takes the arrow keys for itself, and leaves the letters to the camera)
    const slider = (n: HTMLElement | null) => (n as HTMLInputElement | null)?.type === 'range';
    const typing = (n: HTMLElement | null) => !!n && ((n.tagName === 'INPUT' && !(slider(n) && e.key.length === 1)) || n.tagName === 'TEXTAREA' || n.tagName === 'SELECT' || n.isContentEditable);
    if (down && (typing(t) || typing(a) || e.ctrlKey || e.metaKey || e.altKey)) return;
    const k = e.key.length === 1 ? e.key.toLowerCase() : e.key;
    if (!['w', 'a', 's', 'd', 'q', 'e', 'ArrowUp', 'ArrowDown', 'ArrowLeft', 'ArrowRight'].includes(k)) return;
    if (down) this.keys.add(k); else this.keys.delete(k);
  }

  following = false;

  flyTo(x: number, z: number, dist?: number, instant = false) {
    const td = clamp(dist ?? this.gdist, MIN_DIST, MAX_DIST);
    x = clamp(x, WORLD_BOUNDS.minX - 60, WORLD_BOUNDS.maxX + 60);
    z = clamp(z, WORLD_BOUNDS.minY - 60, WORLD_BOUNDS.maxY + 60);
    if (instant) {
      this.tx = this.gx = x; this.tz = this.gz = z; this.dist = this.gdist = td;
      this.fly = null;
      this.apply();
      return;
    }
    this.fly = { t: 0, dur: 1.2, fx: this.tx, fz: this.tz, fd: this.dist, tx: x, tz: z, td };
  }

  /** follow target (set every frame by the renderer while following) */
  track(x: number, z: number) {
    if (this.fly) { this.fly.tx = x; this.fly.tz = z; return; }
    this.gx = x; this.gz = z;
  }

  get pitch(): number {
    const base = lerp(0.4, 0.99, smooth(70, 1700, this.dist));
    return clamp(base + this.pitchOff, 0.13, 1.5);
  }

  update(dt: number) {
    // keyboard
    let mx = 0, mz = 0, rot = 0;
    const K = this.keys;
    if (K.has('w') || K.has('ArrowUp')) mz -= 1;
    if (K.has('s') || K.has('ArrowDown')) mz += 1;
    if (K.has('a') || K.has('ArrowLeft')) mx -= 1;
    if (K.has('d') || K.has('ArrowRight')) mx += 1;
    if (K.has('q')) rot += 1;
    if (K.has('e')) rot -= 1;
    if (mx || mz) {
      const sp = this.gdist * 0.85 * dt;
      const c = Math.cos(this.yaw), s = Math.sin(this.yaw);
      this.gx += (mx * c + mz * s) * sp;
      this.gz += (-mx * s + mz * c) * sp;
      this.fly = null;
      this.hooks.onUserPan();
    }
    if (rot) this.gyaw += rot * 1.3 * dt;

    if (this.fly) {
      const f = this.fly;
      f.t += dt / f.dur;
      const u = f.t >= 1 ? 1 : f.t < 0.5 ? 4 * f.t * f.t * f.t : 1 - Math.pow(-2 * f.t + 2, 3) / 2;
      // rise a little in the middle of long flights
      const far = Math.hypot(f.tx - f.fx, f.tz - f.fz);
      const arc = Math.sin(u * Math.PI) * Math.min(0.35, far / 4000);
      this.tx = this.gx = lerp(f.fx, f.tx, u);
      this.tz = this.gz = lerp(f.fz, f.tz, u);
      this.dist = this.gdist = Math.min(MAX_DIST, Math.exp(lerp(Math.log(f.fd), Math.log(f.td), u)) * (1 + arc));
      if (f.t >= 1) { this.gdist = this.dist = f.td; this.fly = null; }
    }

    // grab-pan: keep the grabbed sea point under the cursor
    const d = this.drag;
    if (d && d.moved && d.mode === 'pan' && d.has) {
      this.apply();
      const g = this.ground(d.lx, d.ly, this.hit);
      if (g) {
        const dx = d.gx - g.x, dz = d.gz - g.z;
        const lim = this.dist * 2;
        if (Math.abs(dx) < lim && Math.abs(dz) < lim) {
          this.tx += dx; this.tz += dz;
          this.gx = this.tx; this.gz = this.tz;
          if (dt > 0) {
            this.vx = lerp(this.vx, dx / dt, 0.35);
            this.vz = lerp(this.vz, dz / dt, 0.35);
          }
        }
      }
    } else if (Math.abs(this.vx) + Math.abs(this.vz) > 0.5) {
      this.gx += this.vx * dt; this.gz += this.vz * dt;
      const fr = Math.exp(-dt * 5);
      this.vx *= fr; this.vz *= fr;
    }

    this.gx = clamp(this.gx, WORLD_BOUNDS.minX - 60, WORLD_BOUNDS.maxX + 60);
    this.gz = clamp(this.gz, WORLD_BOUNDS.minY - 60, WORLD_BOUNDS.maxY + 60);
    const k = 1 - Math.exp(-dt * 11);
    this.tx += (this.gx - this.tx) * k;
    this.tz += (this.gz - this.tz) * k;
    this.dist = Math.exp(Math.log(this.dist) + (Math.log(this.gdist) - Math.log(this.dist)) * k);
    this.yaw += (this.gyaw - this.yaw) * k;
    this.pitchOff += (this.gpitchOff - this.pitchOff) * k;
    this.apply();
  }

  private apply() {
    const p = this.pitch;
    const cp = Math.cos(p), sp = Math.sin(p);
    const cam = this.camera;
    cam.position.set(this.tx + Math.sin(this.yaw) * cp * this.dist, sp * this.dist + 3, this.tz + Math.cos(this.yaw) * cp * this.dist);
    cam.near = Math.max(1.5, this.dist * 0.03);
    cam.far = this.dist + 16000;
    cam.lookAt(this.tx, 3 + this.dist * 0.01, this.tz);
    cam.updateProjectionMatrix();
    cam.updateMatrixWorld(true);
  }

  setAspect(a: number) {
    this.camera.aspect = a;
    this.apply();
  }
  pointer(): { x: number; y: number; inside: boolean } { return { x: this.px, y: this.py, inside: this.hasPointer && !this.drag }; }
  dragging() { return !!this.drag && this.drag.moved; }

  dispose() { for (const d of this.disposers) d(); this.disposers.length = 0; }
}
