// ---------------------------------------------------------------------------
// One-shot effects driven by world.fx, plus the lingering festival lanterns.
// ---------------------------------------------------------------------------
import { CALAMITY, fireOf } from '../sim/calamity';
import { PORT, PORTS } from '../sim/data';
import type { FxEvent, World } from '../sim/types';
import type { Env } from './env';
import { mastSpot, turnOf } from './garland';
import { DECAL_GLOW, DECAL_RING, DECAL_RIPPLE, type Decals } from './life';
import type { Particles } from './points';
import { TAU, mix3, rgb, type RGB } from './util';

const GOLD = rgb('#ffd27a');
const GOLD_W = rgb('#fff1c8');
const WHITE = rgb('#ffffff');
const SPRAY = rgb('#e8f6ff');
const VIOLET = rgb('#8a5cff');
const DARK_V = rgb('#2a1840');
const SMOKE = rgb('#4a4650');
const SOOT = rgb('#2b272d');
const FIRE = rgb('#ff9a3a');
const BLUE = rgb('#9cc4ff');
const FEST: RGB[] = [rgb('#ffb04a'), rgb('#ff6a8a'), rgb('#7fe3e0'), rgb('#ffe27a'), rgb('#c79aff'), rgb('#ff8a4a')];

interface Ripple { x: number; z: number; y: number; r0: number; r1: number; life: number; max: number; col: RGB; type: number; width: number; k: number }
interface Timer { t: number; fn: () => void }

/**
 * How much of its smoke a burnt town still has, 1 (the day of the fire) to 0 (when the town is no longer spoken of as
 * rebuilding: CALAMITY.days after). 0 for a town that has not burnt. Thins slowly at first.
 */
export function smoulder(now: number, fireT: number | undefined): number {
  if (fireT === undefined || now < fireT) return 0;
  const u = (now - fireT) / (24 * CALAMITY.days);
  return u >= 1 ? 0 : 1 - u * u;
}

/** the seats of fire a burnt town smokes from */
const HEARTHS = 3;

export class Fx {
  private ripples: Ripple[] = [];
  private timers: Timer[] = [];
  private lanternAcc = 0;
  private p: Particles;
  private scale: number;
  private rnd = Math.random;
  heightAt: (x: number, z: number) => number = () => 0;
  shipPos: (id: string) => { x: number; y: number; z: number } | null = () => null;
  strike: (x: number, z: number, power: number) => void = () => {};

  constructor(particles: Particles, scale: number) {
    this.p = particles;
    this.scale = scale;
  }

  private n(count: number) { return Math.max(1, Math.round(count * this.scale)); }
  private ripple(x: number, z: number, r0: number, r1: number, life: number, col: RGB, type = DECAL_RIPPLE, width = 0.1, k = 1, y = 1.1) {
    if (this.ripples.length < 60) this.ripples.push({ x, z, y, r0, r1, life, max: life, col, type, width, k });
  }
  private later(t: number, fn: () => void) { if (this.timers.length < 200) this.timers.push({ t, fn }); }

  play(e: FxEvent) {
    const p = this.p;
    const R = this.rnd;
    let x = e.pos.x, z = e.pos.y;
    if (e.shipId && (e.kind === 'bless' || e.kind === 'curse' || e.kind === 'flee' || e.kind === 'sink' || e.kind === 'capture')) {
      const sp = this.shipPos(e.shipId);
      if (sp) { x = sp.x; z = sp.z; }
    }
    const power = e.power ?? 1;
    switch (e.kind) {
      case 'trade':
      case 'coins': {
        const k = e.kind === 'coins' ? Math.min(1.6, 0.6 + power) : 0.6;
        for (let i = 0; i < this.n(7 * k); i++) {
          p.emit({ x: x + (R() - 0.5) * 9, y: 2 + R() * 2, z: z + (R() - 0.5) * 9, vx: (R() - 0.5) * 1.2, vy: 3 + R() * 3, vz: (R() - 0.5) * 1.2, life: 1.6 + R() * 1.4, size: 1.1 + R() * 0.8, color: e.kind === 'coins' ? GOLD : GOLD_W, k: 2.2, drag: 0.6, twinkle: 0.6, wind: 1.5 });
        }
        if (e.kind === 'coins') this.ripple(x, z, 3, 13, 1.2, GOLD, DECAL_RING, 0.1, 0.9);
        break;
      }
      case 'combat': {
        const s = 0.6 + power * 0.5;
        p.emit({ x, y: 10, z, life: 0.32, size: 30 * s, color: mix3(FIRE, WHITE, 0.5), k: 1.25, fadeIn: 0.15 });
        for (let b = 0; b < 3; b++) {
          this.later(b * 0.22 + R() * 0.1, () => {
            const ox = x + (R() - 0.5) * 14, oz = z + (R() - 0.5) * 14;
            p.emit({ x: ox, y: 6 + R() * 3, z: oz, life: 0.25, size: 16 * s, color: mix3(FIRE, WHITE, 0.4), k: 1.6, fadeIn: 0.1 });
            for (let i = 0; i < this.n(7); i++) {
              const a = R() * TAU, v = 6 + R() * 12;
              p.emit({ x: ox, y: 4, z: oz, vx: Math.cos(a) * v, vy: 4 + R() * 9, vz: Math.sin(a) * v, life: 0.5 + R() * 0.6, size: 0.8 + R() * 0.6, color: FIRE, k: 3, gravity: 16, drag: 0.8 });
            }
            for (let i = 0; i < this.n(3); i++) {
              p.emit({ x: ox + (R() - 0.5) * 3, y: 4 + R() * 2, z: oz + (R() - 0.5) * 3, vx: (R() - 0.5) * 2, vy: 2.5 + R() * 2, vz: (R() - 0.5) * 2, life: 2.6 + R() * 1.6, size: 5 + R() * 4, grow: 2.6, color: SMOKE, alpha: 0.55, additive: 0, lit: 1, drag: 0.5, wind: 4, fadeIn: 0.15 });
            }
          });
        }
        this.ripple(x, z, 4, 24 * s, 1.4, SPRAY, DECAL_RIPPLE, 0.09, 0.7);
        break;
      }
      case 'sink': {
        for (let i = 0; i < this.n(26); i++) {
          const a = R() * TAU, v = 3 + R() * 8;
          p.emit({ x: x + Math.cos(a) * 2, y: 1, z: z + Math.sin(a) * 2, vx: Math.cos(a) * v, vy: 8 + R() * 9, vz: Math.sin(a) * v, life: 0.9 + R() * 0.7, size: 1.4 + R() * 1.4, color: SPRAY, k: 1.1, additive: 0.2, lit: 1, gravity: 20, alpha: 0.9 });
        }
        for (let b = 0; b < 12; b++) {
          this.later(0.3 + b * 0.28, () => {
            for (let i = 0; i < this.n(4); i++) {
              p.emit({ x: x + (R() - 0.5) * 9, y: 0.6, z: z + (R() - 0.5) * 9, vx: (R() - 0.5) * 0.6, vy: 0.9 + R() * 1.2, vz: (R() - 0.5) * 0.6, life: 1.2 + R() * 1.2, size: 0.9 + R() * 1.1, color: SPRAY, k: 1.2, alpha: 0.75, additive: 0.5, lit: 1, twinkle: 0.3 });
            }
            if (b % 3 === 0) this.ripple(x, z, 3, 20 + b, 2.2, SPRAY, DECAL_RIPPLE, 0.08, 0.7);
          });
        }
        this.ripple(x, z, 2, 26, 1.8, WHITE, DECAL_RIPPLE, 0.1, 0.9);
        break;
      }
      case 'bless': {
        const rad = 7 + 9 * Math.min(3, power);
        const n = this.n(26 + 14 * Math.min(3, power));
        for (let i = 0; i < n; i++) {
          const a = (i / n) * TAU * 3;
          this.later((i / n) * 0.9, () => {
            p.emit({ x, y: 1.5 + R() * 2, z, vy: 3.5 + R() * 4, life: 2.4 + R() * 1.4, size: 1.3 + R() * 1.1, color: mix3(GOLD, WHITE, R() * 0.8), k: 2.4, spin: 1.5 + R() * 0.8, radius: rad * (0.3 + 0.7 * R()), angle: a, radiusGrow: -rad * 0.12, twinkle: 0.5, drag: 0.2 });
          });
        }
        this.ripple(x, z, rad * 0.4, rad * 1.7, 2.2, GOLD_W, DECAL_RING, 0.07, 1.0);
        this.ripple(x, z, rad * 1.2, rad * 1.5, 2.4, GOLD, DECAL_GLOW, 0.1, 0.35);
        break;
      }
      case 'curse': {
        const rad = 6 + 8 * Math.min(3, power);
        for (let i = 0; i < this.n(16 + 8 * Math.min(3, power)); i++) {
          const a = R() * TAU;
          p.emit({ x, y: 2 + R() * 5, z, vy: 0.8 + R() * 1.4, life: 3 + R() * 2, size: 5 + R() * 5, grow: 1.8, color: DARK_V, alpha: 0.55, additive: 0, lit: 0.3, spin: -(0.6 + R() * 0.7), radius: rad * (0.3 + 0.7 * R()), angle: a, radiusGrow: rad * 0.1, fadeIn: 0.25 });
        }
        for (let i = 0; i < this.n(14); i++) {
          const a = R() * TAU;
          p.emit({ x, y: 2 + R() * 6, z, vy: 1 + R() * 2, life: 2 + R() * 1.6, size: 1 + R() * 0.8, color: VIOLET, k: 2.2, spin: -(1 + R()), radius: rad * (0.2 + 0.8 * R()), angle: a, twinkle: 0.7 });
        }
        this.ripple(x, z, rad * 1.5, rad * 0.5, 2.4, VIOLET, DECAL_RING, 0.08, 0.8);
        break;
      }
      case 'invest': {
        const y0 = this.heightAt(x, z) + 6;
        p.emit({ x, y: y0 + 13, z, life: 0.7, size: 46, color: GOLD, k: 1.0, fadeIn: 0.2 });
        for (let i = 0; i < this.n(60); i++) {
          const a = R() * TAU, v = 5 + R() * 12, up = 9 + R() * 14;
          p.emit({ x, y: y0, z, vx: Math.cos(a) * v, vy: up, vz: Math.sin(a) * v, life: 1.8 + R() * 1.6, size: 1.2 + R() * 1.2, color: mix3(GOLD, WHITE, R() * 0.5), k: 2.6, gravity: 9, drag: 0.9, twinkle: 0.6 });
        }
        break;
      }
      case 'fire': {
        // a town takes fire: a glow over the roofs, sparks thrown up, and the first of the smoke (the weeks of smoke
        // that follow are `smoulder`, below). Over the middle of the town, not the point the harbour is named at
        // (that is its back row: garland.ts)
        const def = e.portId ? PORT[e.portId] : undefined;
        const mid = def ? mastSpot(def.town, def.dock, this.heightAt) : { x, z };
        const y0 = this.heightAt(mid.x, mid.z) + 4;
        p.emit({ x: mid.x, y: y0 + 8, z: mid.z, life: 2.6, size: 70, color: FIRE, k: 0.9, fadeIn: 0.3 });
        for (let b = 0; b < 12; b++) {
          this.later(b * 0.3 + R() * 0.2, () => {
            for (let i = 0; i < this.n(9); i++) {
              const a = R() * TAU, rr = Math.sqrt(R()) * 16;
              p.emit({ x: mid.x + Math.cos(a) * rr, y: y0 + R() * 3, z: mid.z + Math.sin(a) * rr, vx: (R() - 0.5) * 2, vy: 5 + R() * 7, vz: (R() - 0.5) * 2, life: 1.6 + R() * 1.8, size: 0.9 + R() * 0.9, color: mix3(FIRE, GOLD_W, R() * 0.5), k: 2.4, drag: 0.5, twinkle: 0.7, wind: 2 });
            }
            if (def) for (let c = 0; c < HEARTHS; c++) this.smoke(def, c, 1);
          });
        }
        break;
      }
      case 'festival': {
        const y0 = this.heightAt(x, z);
        for (let b = 0; b < 7; b++) {
          this.later(b * 0.55 + R() * 0.3, () => this.firework(x + (R() - 0.5) * 50, y0 + 38 + R() * 28, z + (R() - 0.5) * 50, FEST[Math.floor(R() * FEST.length)]));
        }
        break;
      }
      case 'lightning':
        this.strike(x, z, power);
        p.emit({ x, y: 110, z, life: 0.3, size: 300, color: rgb('#bcd0ff'), k: 0.5, fadeIn: 0.1 });
        this.ripple(x, z, 5, 46, 0.7, rgb('#dfe9ff'), DECAL_GLOW, 0.1, 1.4);
        break;
      case 'spawn': {
        for (let i = 0; i < this.n(18); i++) {
          const a = R() * TAU;
          p.emit({ x, y: 1.5, z, vy: 2 + R() * 3, life: 1.8 + R(), size: 1 + R() * 0.8, color: mix3(BLUE, WHITE, 0.5), k: 2, spin: 1.2, radius: 5 + R() * 5, angle: a, twinkle: 0.5 });
        }
        this.ripple(x, z, 3, 20, 1.8, rgb('#dff0ff'), DECAL_RING, 0.08, 0.8);
        break;
      }
      case 'flee': {
        for (let i = 0; i < this.n(12); i++) {
          const a = R() * TAU;
          p.emit({ x: x + Math.cos(a) * 4, y: 1.2 + R() * 2, z: z + Math.sin(a) * 4, vx: Math.cos(a) * 5, vy: 1.5 + R() * 2, vz: Math.sin(a) * 5, life: 1.0 + R() * 0.8, size: 2 + R() * 2, grow: 1.8, color: SPRAY, alpha: 0.6, additive: 0.3, lit: 1, drag: 1.5 });
        }
        this.ripple(x, z, 4, 15, 0.9, WHITE, DECAL_RIPPLE, 0.1, 0.6);
        break;
      }
      case 'capture': {
        for (let i = 0; i < this.n(28); i++) {
          const a = R() * TAU, v = 4 + R() * 7;
          p.emit({ x, y: 3, z, vx: Math.cos(a) * v, vy: 5 + R() * 6, vz: Math.sin(a) * v, life: 1.4 + R() * 1.2, size: 1.2 + R(), color: i % 3 ? BLUE : GOLD, k: 2.4, gravity: 5, drag: 0.8, twinkle: 0.5 });
        }
        this.ripple(x, z, 4, 24, 1.6, BLUE, DECAL_RING, 0.08, 1.2);
        this.ripple(x, z, 2, 16, 2.0, GOLD_W, DECAL_RING, 0.06, 0.8);
        break;
      }
    }
  }

  /**
   * One puff of dark smoke from one of a burnt town's seats of fire (`thick` 0..1: how much is left of it). The seats
   * are the town's own — from its name, like the turn of its festival strings — so that the smoke stands in columns
   * over the same roofs from one look to the next.
   */
  private smoke(def: { id: string; town: { x: number; y: number }; dock: { x: number; y: number } }, seat: number, thick: number) {
    const R = this.rnd;
    const mid = mastSpot(def.town, def.dock, this.heightAt);
    const a = turnOf(def.id) + (seat * TAU) / HEARTHS, rr = seat === 0 ? 0 : 11;
    const px = mid.x + Math.cos(a) * rr + (R() - 0.5) * 3, pz = mid.z + Math.sin(a) * rr + (R() - 0.5) * 3;
    this.p.emit({ x: px, y: this.heightAt(px, pz) + 5 + R() * 2, z: pz, vx: (R() - 0.5) * 0.6, vy: 4.2 + R() * 2, vz: (R() - 0.5) * 0.6, life: 9 + R() * 5, size: 6 + R() * 4, grow: 3.2, color: mix3(SMOKE, SOOT, thick * 0.7), alpha: 0.4 + 0.3 * thick, additive: 0, lit: 1, drag: 0.07, wind: 2.4, fadeIn: 0.12 });
  }

  private firework(x: number, y: number, z: number, col: RGB) {
    const p = this.p, R = this.rnd;
    // a little trail going up
    for (let i = 0; i < 6; i++) p.emit({ x, y: y - 26 + i * 4, z, vy: 6, life: 0.5 + i * 0.05, size: 1.3, color: GOLD_W, k: 2 });
    this.later(0.35, () => {
      p.emit({ x, y, z, life: 0.5, size: 40, color: col, k: 1.0, fadeIn: 0.1 });
      const n = this.n(42);
      for (let i = 0; i < n; i++) {
        const a = R() * TAU, el = Math.acos(2 * R() - 1), v = 9 + R() * 5;
        p.emit({
          x, y, z, vx: Math.sin(el) * Math.cos(a) * v, vy: Math.cos(el) * v * 0.8 + 2, vz: Math.sin(el) * Math.sin(a) * v,
          life: 2.4 + R() * 1.6, size: 1.6 + R() * 0.9, color: mix3(col, WHITE, R() * 0.3), k: 2.6, drag: 1.7, gravity: 1.6, twinkle: 0.35, wind: 2,
        });
      }
    });
  }

  update(dt: number, world: World, env: Env, decals: Decals) {
    // timers
    for (let i = this.timers.length - 1; i >= 0; i--) {
      const t = this.timers[i];
      t.t -= dt;
      if (t.t <= 0) { this.timers.splice(i, 1); t.fn(); }
    }
    // ripples
    for (let i = this.ripples.length - 1; i >= 0; i--) {
      const r = this.ripples[i];
      r.life -= dt;
      if (r.life <= 0) { this.ripples.splice(i, 1); continue; }
      const u = 1 - r.life / r.max;
      const e = 1 - (1 - u) * (1 - u);
      decals.add(r.x, r.y, r.z, r.r0 + (r.r1 - r.r0) * e, r.col, (1 - u) * (1 - u), r.type, r.width, r.x * 0.1, r.k);
    }
    // festival lanterns drifting up over celebrating towns
    this.lanternAcc += dt;
    if (this.lanternAcc > 0.22) {
      this.lanternAcc = 0;
      for (const port of PORTS) {
        const st = world.ports[port.id];
        if (!st || st.festivalUntil <= world.t) continue;
        const R = this.rnd;
        const a = R() * TAU, rr = Math.sqrt(R()) * 26;
        const x = port.town.x + Math.cos(a) * rr, z = port.town.y + Math.sin(a) * rr;
        const y = this.heightAt(x, z) + 3;
        this.p.emit({ x, y, z, vx: (R() - 0.5) * 0.6, vy: 1.6 + R() * 1.2, vz: (R() - 0.5) * 0.6, life: 9 + R() * 6, size: 1.9 + R() * 0.9, color: FEST[Math.floor(R() * 3) * 3 % FEST.length], k: 1.6 + env.night * 1.2, wind: 2.2, twinkle: 0.18, fadeIn: 0.1 });
        if (R() < 0.012 * (0.3 + env.night)) this.firework(port.town.x + (R() - 0.5) * 40, y + 40 + R() * 20, port.town.y + (R() - 0.5) * 40, FEST[Math.floor(R() * FEST.length)]);
      }
      // smoke over a town a great fire has burnt: thick columns for the first days, thinning to nothing as it
      // builds again (reads the world and throws no die of the world's: calamity.ts says when a town burnt)
      for (const port of PORTS) {
        const st = world.ports[port.id];
        const left = st ? smoulder(world.t, fireOf(st)?.t) : 0;
        if (left <= 0) continue;
        const R = this.rnd;
        // (the columns go out one by one: three while the ruins are fresh, one at the last)
        const seats = Math.max(1, Math.ceil(HEARTHS * left));
        for (let c = 0; c < seats; c++) if (R() < 0.35 + 0.65 * left) this.smoke(port, c, left);
        // embers still glow in the ruins for the first few nights
        if (left > 0.97 && R() < 0.5) {
          const mid = mastSpot(port.town, port.dock, this.heightAt);
          const a = R() * TAU, rr = Math.sqrt(R()) * 14;
          const x = mid.x + Math.cos(a) * rr, z = mid.z + Math.sin(a) * rr;
          this.p.emit({ x, y: this.heightAt(x, z) + 2, z, vx: (R() - 0.5) * 0.8, vy: 1.5 + R() * 2.5, vz: (R() - 0.5) * 0.8, life: 2 + R() * 2, size: 0.8 + R() * 0.6, color: FIRE, k: 1.6 + env.night, drag: 0.4, twinkle: 0.8, wind: 1.5 });
        }
      }
    }
  }

  reset() { this.ripples.length = 0; this.timers.length = 0; }
}

export { PORT };
