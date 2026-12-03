// ---------------------------------------------------------------------------
// Settlements. Every port is assembled from a handful of primitives into the
// island's merged geometry, with a generic harbour-town layout plus landmarks
// that give each of the thirteen places its own character.
// ---------------------------------------------------------------------------
import type { PortDef } from '../sim/types';
import { bush, treeCypress, treePine, treeRound, type Shape } from './islands';
import { Mesher, TAU, clamp, lerp, mix3, mul3, rgb, rng, type RGB } from './util';

export interface Sinks {
  /** static glowing point (lamps, lanterns). night: 1 = only at night, 0 = always */
  light(x: number, y: number, z: number, color: RGB, size: number, flicker?: number, night?: number): void;
  /** ambient stateless particles: type 0 firefly, 1 smoke, 2 steam, 3 ember */
  ambient(type: number, x: number, y: number, z: number, color: RGB, size: number, count?: number, spread?: number): void;
  gulls(x: number, y: number, z: number, radius: number, n: number): void;
  /** permanent mist puff */
  puff(x: number, y: number, z: number, size: number, alpha: number): void;
  beacon(x: number, y: number, z: number): void;
}

export interface PortInfo { labelY: number; x: number; z: number; pickR: number }

const WARM: RGB[] = [mul3(rgb('#ffd27a'), 1.5), mul3(rgb('#ffbe66'), 1.5), mul3(rgb('#ffe3a2'), 1.4)];
const WARM_L = rgb('#ffc36e');
const GLASS = rgb('#27364c');
const WOOD = rgb('#8a6a4c');
const WOOD_D = rgb('#5c4534');
const WOOD_L = rgb('#b8946a');
const STONE = rgb('#b9b3a4');
const STONE_D = rgb('#8d887c');
const WHITE = rgb('#f6f2e8');
const GOLD = mul3(rgb('#f3bd45'), 1.12);
const SMOKE = rgb('#c9c4bd');

interface Style {
  walls: RGB[]; roofs: RGB[]; rows: number; gap: number; half: number; w: [number, number]; h: [number, number];
  quay?: RGB | null; hip?: number; flat?: number; steep?: boolean; density?: number; win?: RGB[]; lampCol?: RGB;
}

class Town {
  m: Mesher; sh: Shape; port: PortDef; rnd: () => number; s: Sinks;
  R: number; fa: number; rF: number; rT: number;
  detail: number;
  constructor(m: Mesher, sh: Shape, s: Sinks, detail: number) {
    this.m = m; this.sh = sh; this.port = sh.port!; this.s = s; this.detail = detail;
    this.rnd = rng(sh.def.seed * 31337 + 5);
    this.R = sh.R; this.fa = this.port.facing;
    this.rF = sh.coastR(this.fa);
    this.rT = sh.R * 0.62;
  }
  /** polar placement: r from the island centre, b = arc length sideways from the harbour axis */
  P(r: number, b: number) {
    const ang = this.fa + b / Math.max(r, 1);
    return { x: this.sh.cx + Math.cos(ang) * r, z: this.sh.cz + Math.sin(ang) * r, ang };
  }
  H(x: number, z: number) { return this.sh.height(x, z); }
  /** yaw so that local +z points along world angle `ang` */
  rot(ang: number) { return Math.atan2(Math.cos(ang), Math.sin(ang)); }
  pick<T>(a: readonly T[]): T { return a[Math.floor(this.rnd() * a.length) % a.length]; }
  rr(a: number, b: number) { return a + (b - a) * this.rnd(); }

  house(x: number, z: number, rot: number, w: number, d: number, h: number, wall: RGB, roof: RGB,
    o: { hip?: boolean; flat?: boolean; steep?: boolean; roofH?: number; win?: RGB[]; baseY?: number; chimney?: boolean; noDoor?: boolean; lit?: number } = {}) {
    const m = this.m;
    const base = o.baseY ?? this.H(x, z) - 0.7;
    const hh = h + (o.baseY !== undefined ? 0 : 0.7);
    m.at(x, base, z, rot).fx({ lamp: 0.3 });
    m.box(0, 0, 0, w, hh, d, wall);
    const alongX = w >= d;
    const span = alongX ? d : w;
    const rh = o.roofH ?? span * (o.steep ? 0.8 : 0.5);
    m.fx({ lamp: 0.12 });
    if (o.hip) m.pyramid(0, hh, 0, w + 0.7, rh, d + 0.7, roof);
    else if (o.flat) { m.box(0, hh, 0, w + 0.3, 0.35, d + 0.3, roof); }
    else m.gable(0, hh, 0, w + (alongX ? 0.3 : 0.8), rh, d + (alongX ? 0.8 : 0.3), roof, alongX ? 'x' : 'z', mul3(wall, 0.92));
    // windows
    const wins = o.win ?? WARM;
    const litP = o.lit ?? 0.66;
    const y0 = hh - h;
    const storeys = Math.max(1, Math.floor(h / 1.7));
    const nx = Math.max(1, Math.floor(w / 1.35));
    const nz = this.detail < 1 ? 0 : Math.max(1, Math.floor(d / 1.5));
    for (let s = 0; s < storeys; s++) {
      const wy = y0 + 1.0 + s * 1.7;
      for (let side = -1; side <= 1; side += 2) {
        for (let i = 0; i < nx; i++) {
          if (s === 0 && side === 1 && !o.noDoor && i === Math.floor(nx / 2)) continue;
          const lit = this.rnd() < litP;
          m.fx({ glow: lit ? 1 : 0 });
          const wx = ((i + 0.5) / nx) * w - w / 2;
          const zz = side * (d / 2 + 0.04);
          m.quad([wx - 0.24, wy - 0.36, zz], [wx + 0.24, wy - 0.36, zz], [wx + 0.24, wy + 0.36, zz], [wx - 0.24, wy + 0.36, zz], lit ? this.pick(wins) : GLASS);
        }
        for (let i = 0; i < nz; i++) {
          const lit = this.rnd() < litP;
          m.fx({ glow: lit ? 1 : 0 });
          const wz = ((i + 0.5) / nz) * d - d / 2;
          const xx = side * (w / 2 + 0.04);
          m.quad([xx, wy - 0.36, wz - 0.24], [xx, wy - 0.36, wz + 0.24], [xx, wy + 0.36, wz + 0.24], [xx, wy + 0.36, wz - 0.24], lit ? this.pick(wins) : GLASS);
        }
      }
    }
    m.fx({ lamp: 0.3 });
    if (!o.noDoor) {
      const dx = ((Math.floor(nx / 2) + 0.5) / nx) * w - w / 2;
      m.quad([dx - 0.32, y0, d / 2 + 0.05], [dx + 0.32, y0, d / 2 + 0.05], [dx + 0.32, y0 + 1.15, d / 2 + 0.05], [dx - 0.32, y0 + 1.15, d / 2 + 0.05], WOOD_D);
    }
    if (o.chimney) {
      m.box(w * 0.26, hh + rh * 0.3, 0, 0.55, rh * 0.75 + 0.6, 0.55, mul3(wall, 0.8));
      const c = Math.cos(rot), s = Math.sin(rot);
      this.s.ambient(1, x + w * 0.26 * c, base + hh + rh * 1.05 + 0.7, z - w * 0.26 * s, SMOKE, 1.5, 3, 0.2);
    }
    m.fx({});
    return base + hh + rh;
  }

  lampPost(x: number, z: number, h = 2.4, col: RGB = WARM_L, size = 2.4, y?: number) {
    const m = this.m;
    const yy = y ?? this.H(x, z);
    m.at(x, yy, z).fx({});
    m.box(0, -0.4, 0, 0.14, h + 0.4, 0.14, WOOD_D);
    m.fx({ glow: 1 });
    m.box(0, h, 0, 0.34, 0.4, 0.34, mul3(col, 1.6));
    m.fx({});
    this.s.light(x, yy + h + 0.2, z, col, size, 0.25);
  }

  /** pole with a streaming pennant */
  flag(x: number, y: number, z: number, poleH: number, len: number, wid: number, col: RGB, pole: RGB = WOOD_D) {
    const m = this.m;
    m.at(x, y, z, x * 0.7 + z * 0.3).fx({});
    m.box(0, 0, 0, 0.14, poleH, 0.14, pole);
    const n = 4;
    const top = poleH - 0.1;
    for (let i = 0; i < n; i++) {
      const u0 = i / n, u1 = (i + 1) / n;
      const x0 = u0 * len * 0.3, x1 = u1 * len * 0.3;
      const w0 = wid * (1 - u0 * 0.85), w1 = wid * (1 - u1 * 0.85);
      const s0 = u0 * len * 0.85, s1 = u1 * len * 0.85;
      const k0 = 1 - u0 * 0.12, k1 = 1 - u1 * 0.12;
      m.tri(x0, top, 0, x1, top - (wid - w1) * 0.5, 0, x0, top - w0, 0, col, col, col, k0, k1, k0, s0, s1, s0);
      m.tri(x1, top - (wid - w1) * 0.5, 0, x1, top - (wid - w1) * 0.5 - w1, 0, x0, top - w0, 0, col, col, col, k1, k1, k0, s1, s1, s0);
    }
  }

  /** deck between two world points */
  seg(x0: number, z0: number, x1: number, z1: number, width: number, col: RGB, y = 0.95, posts = true, thick = 0.35) {
    const m = this.m;
    const dx = x1 - x0, dz = z1 - z0;
    const L = Math.hypot(dx, dz);
    m.at((x0 + x1) / 2, 0, (z0 + z1) / 2, Math.atan2(dx, dz)).fx({ lamp: 0.25 });
    m.box(0, y, 0, width, thick, L, col);
    if (posts) {
      m.fx({});
      for (let t = -L / 2 + 0.6; t <= L / 2; t += 4.4) {
        m.box(-(width / 2 - 0.25), -2.4, t, 0.36, y + 2.9, 0.36, mul3(col, 0.6));
        m.box(width / 2 - 0.25, -2.4, t, 0.36, y + 2.9, 0.36, mul3(col, 0.6));
      }
    }
  }

  pier(b: number, out: number, width: number, col: RGB, lamp: RGB | null = WARM_L, stone = false) {
    const a = this.P(this.rF - 1.5, b), e = this.P(this.R + out, b * (this.R + out) / (this.rF - 1.5));
    this.seg(a.x, a.z, e.x, e.z, width, col, stone ? 0.6 : 0.95, !stone, stone ? 0.8 : 0.35);
    if (stone) { this.m.fx({}); this.m.box(0, -2.5, 0, width - 0.6, 3.2, Math.hypot(e.x - a.x, e.z - a.z), mul3(col, 0.72)); }
    if (lamp) this.lampPost(e.x - Math.cos(a.ang) * 0.8, e.z - Math.sin(a.ang) * 0.8, 2.6, lamp, 2.8, 1.3);
    return e;
  }

  quay(half: number, col: RGB) {
    const m = this.m;
    for (let b = -half; b <= half; b += 5) {
      const p = this.P(this.rF - 1.2, b);
      m.at(p.x, 0, p.z, this.rot(p.ang)).fx({ lamp: 0.3 });
      m.box(0, -1.4, 0, 5.7, 2.75, 5.2, col, mul3(col, 1.08));
    }
    m.fx({});
  }

  /** the last street plan laid down, kept so that later growth can continue in the same style */
  private lastStyle: Style | null = null;
  private lastReserve: (r: number, b: number) => boolean = () => false;

  /**
   * More houses for a town that has risen `level` ranks above its founding size:
   * the front streets reach farther along the shore and one new street is laid behind.
   * Built into its own mesh (see buildTown) that the renderer shows when the town has grown.
   */
  grow(level: number) {
    const st = this.lastStyle;
    if (!st) return;
    const place = (r: number, b: number, front: boolean) => {
      if (this.lastReserve(r, b)) return;
      const p = this.P(r + this.rr(-1.2, 1.2), b);
      const hgt = this.H(p.x, p.z);
      if (hgt < 1.25) return; // water or wet sand
      // not on a cliff edge: the ground a few steps inland and seaward must be about level
      const a = this.P(r - 3, b), c = this.P(r + 3, b);
      if (Math.abs(this.H(a.x, a.z) - hgt) > 2.4 || Math.abs(this.H(c.x, c.z) - hgt) > 2.4) return;
      const w = this.rr(st.w[0], st.w[1]);
      const roll = this.rnd();
      this.house(p.x, p.z, this.rot(p.ang) + this.rr(-0.12, 0.12), w, this.rr(3.4, 4.6), this.rr(st.h[0], st.h[1]) * (front ? 0.92 : 1), mul3(this.pick(st.walls), this.rr(0.92, 1.06)), mul3(this.pick(st.roofs), this.rr(0.9, 1.08)), {
        hip: roll < (st.hip ?? 0), flat: roll > 1 - (st.flat ?? 0), steep: st.steep, win: st.win, chimney: this.rnd() < 0.16,
      });
    };
    const step = (st.w[0] + st.w[1]) / 2;
    // wings along the shore
    for (let row = 0; row < Math.min(3, st.rows); row++) {
      const r = this.rF - 6.5 - row * st.gap;
      const half = st.half * (1 - row * 0.09);
      const from = half * (1 + 0.24 * (level - 1)) + 2;
      const to = half * (1 + 0.24 * level);
      for (const side of [-1, 1]) {
        for (let b = from + this.rnd() * 2; b <= to; b += step + this.rr(0.8, 2.4)) place(r, side * (b + step / 2), row === 0);
      }
    }
    // a new street behind the town
    const row = st.rows + level - 1;
    const r = this.rF - 6.5 - row * st.gap;
    if (r > this.R * 0.16) {
      const half = st.half * Math.max(0.42, 1 - row * 0.09);
      for (let b = -half + this.rnd() * 2; b <= half; b += step + this.rr(0.8, 2.4)) place(r, b + step / 2, false);
    }
  }

  rows(st: Style, reserve: (r: number, b: number) => boolean = () => false) {
    const m = this.m;
    void m;
    this.lastStyle = st;
    this.lastReserve = reserve;
    const dens = st.density ?? 1;
    for (let row = 0; row < st.rows; row++) {
      const r = this.rF - 6.5 - row * st.gap;
      const half = st.half * (1 - row * 0.09);
      let b = -half + this.rnd() * 2;
      while (b <= half) {
        const w = this.rr(st.w[0], st.w[1]);
        const bb = b + w / 2;
        b += w + this.rr(0.6, 2.2) / dens;
        if (reserve(r, bb)) continue;
        if (this.rnd() > 0.93 * dens) continue;
        const jr = r + this.rr(-1.2, 1.2);
        const p = this.P(jr, bb);
        const hgt = this.H(p.x, p.z);
        if (hgt < 1.25) continue;
        const d = this.rr(3.4, 4.6);
        const h = this.rr(st.h[0], st.h[1]) * (row === 0 ? 0.92 : 1);
        const roll = this.rnd();
        this.house(p.x, p.z, this.rot(p.ang) + this.rr(-0.12, 0.12), w, d, h, mul3(this.pick(st.walls), this.rr(0.92, 1.06)), mul3(this.pick(st.roofs), this.rr(0.9, 1.08)), {
          hip: roll < (st.hip ?? 0), flat: roll > 1 - (st.flat ?? 0), steep: st.steep, win: st.win, chimney: this.rnd() < 0.16,
        });
      }
    }
    // street lamps along the front
    for (let b = -st.half; b <= st.half; b += 11) {
      const p = this.P(this.rF - 4.6, b + 2);
      if (this.H(p.x, p.z) > 0.6) this.lampPost(p.x, p.z, 2.6, st.lampCol ?? WARM_L, 2.6, Math.max(1.35, this.H(p.x, p.z)));
    }
  }

  boat(x: number, y: number, z: number, rot: number, col: RGB, s = 1) {
    const m = this.m;
    m.at(x, y, z, rot, s).fx({});
    m.box(0, 0, 0, 1.0, 0.45, 2.2, col, WOOD_L);
    m.tri(-0.5, 0, 1.1, 0.5, 0, 1.1, 0, 0.1, 2.0, col);
    m.tri(-0.5, 0.45, 1.1, 0, 0.5, 2.0, 0.5, 0.45, 1.1, WOOD_L);
    m.tri(-0.5, 0, 1.1, 0, 0.1, 2.0, -0.5, 0.45, 1.1, col); m.tri(-0.5, 0.45, 1.1, 0, 0.1, 2.0, 0, 0.5, 2.0, col);
    m.tri(0.5, 0, 1.1, 0.5, 0.45, 1.1, 0, 0.1, 2.0, col); m.tri(0.5, 0.45, 1.1, 0, 0.5, 2.0, 0, 0.1, 2.0, col);
  }

  crane(x: number, z: number, rot: number, h = 7) {
    const m = this.m;
    const y = Math.max(1.3, this.H(x, z));
    m.at(x, y, z, rot).fx({});
    m.box(0, 0, 0, 0.5, h, 0.5, WOOD_D);
    m.box(0, h - 0.5, 1.8, 0.35, 0.35, 5.2, WOOD);
    m.box(0, h - 3.2, 4.1, 0.08, 2.9, 0.08, WOOD_D);
    m.box(0, h - 4.0, 4.1, 0.9, 0.8, 0.9, WOOD_L);
    m.box(0, 0, 0, 1.6, 0.5, 1.6, STONE_D);
  }

  heap(x: number, z: number, r: number, col: RGB, y?: number) {
    const m = this.m;
    m.at(x, y ?? Math.max(1.3, this.H(x, z)), z).fx({});
    m.lathe(0, 0, 0, [[r, -0.1], [r * 0.55, r * 0.55], [0, r * 0.85]], 6, [mul3(col, 0.8), col, mul3(col, 1.12)], x);
  }

  fireflies(n: number, radius: number, col: RGB = rgb('#ffe9a0')) {
    this.s.ambient(0, this.port.town.x, this.H(this.port.town.x, this.port.town.y) + 3, this.port.town.y, col, 1.0, Math.round(n * this.detail), radius);
  }

  // =======================================================================

  build(): PortInfo {
    const id = this.port.id;
    const t = this.port.town;
    const groundY = this.H(t.x, t.y);
    let labelY = 16;
    switch (id) {
      case 'auremar': labelY = this.auremar(); break;
      case 'tidewick': labelY = this.tidewick(); break;
      case 'saffron': labelY = this.saffron(); break;
      case 'corran': labelY = this.corran(); break;
      case 'brinemoor': labelY = this.brinemoor(); break;
      case 'mistral': labelY = this.mistral(); break;
      case 'pellam': labelY = this.pellam(); break;
      case 'greywater': labelY = this.greywater(); break;
      case 'ember': labelY = this.ember(); break;
      case 'lanthe': labelY = this.lanthe(); break;
      case 'wren': labelY = this.wren(); break;
      case 'hook': labelY = this.hook(); break;
      case 'bell': labelY = this.bell(); break;
      case 'cairn': labelY = this.landing({ walls: [rgb('#8f8a80'), rgb('#a39c8e'), rgb('#77736b')], roofs: [rgb('#4d5a66'), rgb('#3e4a54'), rgb('#6a5a4a')], hulls: [rgb('#c8d2dc'), rgb('#8a4a3a')], heap: rgb('#6f7684'), cairn: true }); break;
      case 'gullrock': labelY = this.landing({ walls: [WHITE, rgb('#ece6d8'), rgb('#dcd6c6')], roofs: [rgb('#7fa0b8'), rgb('#9ab4c4'), rgb('#c9b890')], hulls: [WHITE, rgb('#7fa8d9')], heap: rgb('#f4f4f0'), pans: true }); break;
      case 'stillmeadow': labelY = this.landing({ walls: [rgb('#e6d9bc'), rgb('#d4c39c'), WHITE], roofs: [rgb('#8a6a3e'), rgb('#a8843e'), rgb('#6f7a3e')], hulls: [rgb('#6f9a5a'), rgb('#e8c85a')], heap: rgb('#dcc068'), fields: true }); break;
      case 'lampwick': labelY = this.landing({ walls: [rgb('#e8dcc0'), WHITE, rgb('#d9c8a4')], roofs: [rgb('#c96a4a'), rgb('#d9a04a'), rgb('#6a94c8')], hulls: [rgb('#d9694a'), rgb('#e8c85a'), rgb('#7fa8d9')], heap: rgb('#c9b890'), lamps: true }); break;
      default: this.rows({ walls: [WHITE], roofs: [rgb('#a8503a')], rows: 2, gap: 7, half: 16, w: [3.5, 4.5], h: [2.4, 3.2] });
    }
    const dockD = this.R + 22 - this.rT;
    const kindGulls: Record<string, number> = { capital: 12, major: 8, minor: 6, village: 4, haven: 7, lair: 3 };
    const p = this.P(this.rF + 6, 0);
    this.s.gulls(p.x, 16, p.z, 24 + this.R * 0.18, Math.round(kindGulls[this.port.kind] * this.detail));
    return { labelY: groundY + labelY, x: t.x, z: t.y, pickR: Math.max(this.sh.townR * 0.95, dockD * 0.55) };
  }

  // ---- Auremar: the gilded capital ---------------------------------------
  auremar(): number {
    const m = this.m;
    const CREAM = rgb('#f4e8cc');
    const st: Style = {
      walls: [CREAM, rgb('#ecdcb4'), WHITE, rgb('#f0d9a8')], roofs: [rgb('#c8623e'), rgb('#d68a3c'), rgb('#b8553a'), rgb('#3f8a8c'), rgb('#dba54a')],
      rows: 6, gap: 7.4, half: 66, w: [4.2, 6.2], h: [3.6, 6.6], hip: 0.22, density: 1.15,
    };
    this.quay(72, rgb('#d9cdb0'));
    const hallR = this.rT - 5;
    this.rows(st, (r, b) => (Math.abs(r - hallR) < 12 && Math.abs(b) < 15) || (Math.abs(b + 46) < 11 && r > this.rT + 2 && r < this.rT + 20));
    // piers
    this.pier(0, 9, 4.6, rgb('#cfc4aa'), WARM_L, true);
    this.pier(-27, 3, 3, WOOD); this.pier(27, 3, 3, WOOD); this.pier(-50, 0, 2.6, WOOD, null); this.pier(50, 0, 2.6, WOOD, null);
    // the Gilded Exchange
    const g = this.P(hallR, 0);
    const gy = this.H(g.x, g.z) - 0.6;
    m.at(g.x, gy, g.z, this.rot(g.ang)).fx({ lamp: 0.55 });
    m.box(0, 0, 0, 17, 1.2, 12, STONE);
    m.box(0, 1.2, 0, 15, 6.2, 10, CREAM);
    m.box(0, 7.4, 0, 15.8, 0.6, 10.8, GOLD);
    for (let i = -3; i <= 3; i++) m.lathe(i * 2.1, 1.2, 5.7, [[0.36, 0], [0.3, 5.6]], 6, WHITE);
    m.box(0, 6.8, 5.7, 15, 0.6, 1.4, WHITE);
    m.gable(0, 7.4, 5.2, 15.4, 2.2, 2.6, rgb('#c8623e'), 'x', CREAM);
    m.lathe(0, 8, 0, [[4.7, 0], [4.7, 2.4], [5.0, 2.4], [5.0, 2.8]], 12, [CREAM, CREAM, GOLD, GOLD]);
    m.fx({ lamp: 0.9 });
    m.lathe(0, 10.8, 0, [[4.8, 0], [4.55, 1.7], [3.7, 3.2], [2.3, 4.3], [0.7, 4.9], [0.45, 5.4], [0.45, 6.6], [0, 8.2]], 12, [mul3(GOLD, 0.82), GOLD, mul3(GOLD, 1.1), mul3(GOLD, 1.2), GOLD, WHITE, GOLD, mul3(GOLD, 1.3)]);
    for (const [tx, tz] of [[-7.5, -5], [7.5, -5], [-7.5, 5], [7.5, 5]] as const) {
      m.fx({ lamp: 0.5 });
      m.lathe(tx, 0, tz, [[1.35, 0], [1.2, 10.5], [1.5, 10.5], [1.5, 11.2]], 8, [CREAM, CREAM, WHITE, WHITE]);
      m.fx({ lamp: 0.9 });
      m.lathe(tx, 11.2, tz, [[1.45, 0], [0.9, 1.5], [0, 4.4]], 8, [GOLD, mul3(GOLD, 1.1), mul3(GOLD, 1.3)]);
    }
    for (let i = -3; i <= 3; i++) for (let s = 0; s < 2; s++) {
      m.fx({ glow: 1 });
      const wx = i * 2.1 + 1.05;
      if (Math.abs(wx) > 7) continue;
      m.quad([wx - 0.3, 2.4 + s * 2.6, 5.04], [wx + 0.3, 2.4 + s * 2.6, 5.04], [wx + 0.3, 4.0 + s * 2.6, 5.04], [wx - 0.3, 4.0 + s * 2.6, 5.04], WARM[1]);
      m.quad([wx - 0.3, 2.4 + s * 2.6, -5.04], [wx + 0.3, 2.4 + s * 2.6, -5.04], [wx + 0.3, 4.0 + s * 2.6, -5.04], [wx - 0.3, 4.0 + s * 2.6, -5.04], WARM[0]);
    }
    m.fx({});
    this.s.light(g.x, gy + 21, g.z, rgb('#ffe2a0'), 5, 0.1);
    for (let i = 0; i < 8; i++) {
      const a = (i / 8) * TAU;
      const cxp = g.x + Math.cos(a) * 12.5, czp = g.z + Math.sin(a) * 10.5;
      treeCypress(m, cxp, this.H(cxp, czp), czp, 1.2, rgb('#4f7a44'));
    }
    // lighthouse on the eastern cape
    const la = this.fa + 0.64;
    const lr = this.sh.coastR(la) - 6;
    const lx = this.sh.cx + Math.cos(la) * lr, lz = this.sh.cz + Math.sin(la) * lr;
    const ly = this.H(lx, lz) - 0.5;
    const RED = rgb('#c8523a');
    m.at(lx, ly, lz).fx({ lamp: 0.3 });
    m.lathe(0, 0, 0, [[3.4, 0], [3.0, 1.6], [2.2, 1.8], [1.9, 7], [1.75, 7], [1.6, 12], [1.5, 12], [1.35, 17], [2.0, 17.2], [2.0, 17.9], [1.3, 17.9]], 10,
      [STONE, STONE, WHITE, WHITE, RED, RED, WHITE, WHITE, GOLD, GOLD, GOLD]);
    m.fx({ glow: 1 });
    m.lathe(0, 17.9, 0, [[1.15, 0], [1.15, 1.9]], 8, mul3(rgb('#fff0b8'), 2.2));
    m.fx({ lamp: 0.8 });
    m.lathe(0, 19.8, 0, [[1.7, 0], [1.0, 0.9], [0, 2.8]], 8, [GOLD, GOLD, mul3(GOLD, 1.3)]);
    m.fx({});
    this.s.light(lx, ly + 18.9, lz, rgb('#fff1c0'), 9, 0.05);
    this.s.beacon(lx, ly + 18.9, lz);
    // wardens' fort on the western cape
    const wa = this.fa - 0.64;
    const wr = this.sh.coastR(wa) - 7.5;
    const wxp = this.sh.cx + Math.cos(wa) * wr, wzp = this.sh.cz + Math.sin(wa) * wr;
    const wy = this.H(wxp, wzp) - 0.6;
    const FORT = rgb('#e6e6ea');
    m.at(wxp, wy, wzp).fx({ lamp: 0.3 });
    m.lathe(0, 0, 0, [[5.2, 0], [4.6, 5.5], [5.1, 5.5], [5.1, 6.6], [4.3, 6.6]], 10, [mul3(FORT, 0.9), FORT, FORT, WHITE, WHITE]);
    m.lathe(2, 0, -1.5, [[2.2, 5], [2.0, 10.5], [2.4, 10.5], [2.4, 11.4]], 8, FORT);
    m.lathe(2, 11.4, -1.5, [[2.3, 0], [0, 3.2]], 8, rgb('#4f7fd6'));
    this.flag(wxp + 2, wy + 14.4, wzp - 1.5, 3.4, 5, 1.1, rgb('#4f7fd6'));
    this.s.light(wxp, wy + 7.5, wzp, rgb('#bcd4ff'), 3.4, 0.1);
    // lumenglass works
    const gw = this.P(this.rT + 10, -46);
    const gwy = this.H(gw.x, gw.z) - 0.6;
    const LUMEN = mul3(rgb('#7fe3e0'), 1.7);
    m.at(gw.x, gwy, gw.z, this.rot(gw.ang)).fx({ lamp: 0.3 });
    m.box(0, 0, 0, 13, 5, 8, rgb('#ddd2bc'));
    m.gable(0, 5, 0, 13.6, 2.8, 8.8, rgb('#4a6f86'), 'x', rgb('#ddd2bc'));
    m.lathe(-4.2, 0, -2, [[1.0, 4], [0.62, 13.5], [0.8, 13.5], [0.8, 14]], 7, [rgb('#b06a4c'), rgb('#b06a4c'), STONE_D, STONE_D]);
    m.lathe(3.6, 0, -2.6, [[0.9, 4], [0.58, 11.5], [0.75, 11.5], [0.75, 12]], 7, [rgb('#b06a4c'), rgb('#b06a4c'), STONE_D, STONE_D]);
    m.fx({ glow: 1 });
    for (let i = -2; i <= 2; i++) {
      const wx = i * 2.4;
      m.quad([wx - 0.7, 1.0, 4.04], [wx + 0.7, 1.0, 4.04], [wx + 0.7, 3.4, 4.04], [wx - 0.7, 3.4, 4.04], LUMEN);
      m.tri(wx - 0.7, 3.4, 4.04, wx + 0.7, 3.4, 4.04, wx, 4.2, 4.04, LUMEN);
    }
    m.fx({ glow: 0.4 });
    m.lathe(8.4, 0, 1, [[2.6, 0], [2.5, 1.4], [1.8, 2.6], [0.6, 3.2], [0, 3.3]], 8, [mul3(LUMEN, 0.5), mul3(LUMEN, 0.7), LUMEN, mul3(LUMEN, 1.2), LUMEN]);
    m.fx({});
    const rc = Math.cos(this.rot(gw.ang)), rs = Math.sin(this.rot(gw.ang));
    this.s.light(gw.x + 4 * rs, gwy + 3, gw.z + 4 * rc, rgb('#7fe3e0'), 6, 0.2);
    this.s.light(gw.x + 8.4 * rc + rs, gwy + 3.2, gw.z - 8.4 * rs + rc, rgb('#7fe3e0'), 5, 0.3, 0.4);
    this.s.ambient(1, gw.x - 4.2 * rc - 2 * rs, gwy + 14.5, gw.z + 4.2 * rs - 2 * rc, rgb('#d8e6e4'), 2.6, 5, 0.3);
    this.s.ambient(1, gw.x + 3.6 * rc - 2.6 * rs, gwy + 12.5, gw.z - 3.6 * rs - 2.6 * rc, rgb('#d8e6e4'), 2.2, 4, 0.3);
    // bell tower by the quay
    const bt = this.P(this.rF - 12, 19);
    const by = this.H(bt.x, bt.z) - 0.5;
    m.at(bt.x, by, bt.z, this.rot(bt.ang)).fx({ lamp: 0.4 });
    m.box(0, 0, 0, 3.4, 12, 3.4, CREAM);
    m.box(0, 12, 0, 4, 0.5, 4, WHITE);
    for (const [px, pz] of [[-1.4, -1.4], [1.4, -1.4], [-1.4, 1.4], [1.4, 1.4]] as const) m.box(px, 12.5, pz, 0.5, 2.6, 0.5, WHITE);
    m.fx({ lamp: 0.9 });
    m.pyramid(0, 15.1, 0, 4.2, 5.2, 4.2, GOLD);
    m.fx({ glow: 1 });
    m.box(0, 12.7, 0, 1.2, 1.3, 1.2, WARM[0]);
    m.fx({});
    this.s.light(bt.x, by + 13.6, bt.z, WARM_L, 4, 0.15);
    // banners along the quay
    for (let b = -60; b <= 60; b += 15) {
      if (Math.abs(b) < 6) continue;
      const p = this.P(this.rF - 2.4, b);
      this.flag(p.x, 1.35, p.z, 5.2, 4.2, 1.3, b % 30 === 0 ? rgb('#e8b84a') : rgb('#fff3c9'));
    }
    this.s.ambient(1, g.x, gy + 9, g.z, SMOKE, 1.2, 0, 0);
    this.fireflies(46, 70);
    return 31;
  }

  // ---- Tidewick: shipyards & sailcloth -----------------------------------
  tidewick(): number {
    const m = this.m;
    const st: Style = {
      walls: [rgb('#dccbaa'), rgb('#c9b28c'), rgb('#e6dcc4'), rgb('#b89a78')], roofs: [rgb('#3f8f88'), rgb('#56789a'), rgb('#2f7a80'), rgb('#c2a55f')],
      rows: 4, gap: 7.2, half: 34, w: [3.8, 5.4], h: [2.8, 4.8], steep: true,
    };
    this.quay(58, rgb('#a89c88'));
    this.rows(st, (r, b) => b > 26 && r > this.rF - 16);
    this.pier(-6, 8, 3.4, WOOD); this.pier(-28, 3, 2.8, WOOD);
    // shipyard: two slipways with hulls in frame
    for (let k = 0; k < 2; k++) {
      const p = this.P(this.rF - 3.5, 36 + k * 14);
      m.at(p.x, 0, p.z, this.rot(p.ang)).fx({ lamp: 0.2 });
      m.quad([-2.8, 2.3, -8], [2.8, 2.3, -8], [2.8, -0.5, 8], [-2.8, -0.5, 8], WOOD_L);
      m.box(-2.9, -1, 0, 0.4, 2.2, 15, WOOD_D); m.box(2.9, -1, 0, 0.4, 2.2, 15, WOOD_D);
      const done = k === 0 ? 0.55 : 0.2;
      for (let i = -4; i <= 4; i++) {
        const z = i * 1.5 - 0.5;
        const y = 2.3 - ((z + 8) / 16) * 2.8 + 0.25;
        const wdt = 2.1 * Math.cos((i / 4.6) * 1.35);
        const hh = 2.6 + Math.abs(i) * 0.12;
        m.box(0, y, z, wdt * 2, 0.3, 0.3, WOOD);
        m.box(-wdt, y, z, 0.26, hh, 0.26, WOOD_L); m.box(wdt, y, z, 0.26, hh, 0.26, WOOD_L);
        if ((i + 4) / 8 < done) {
          m.box(-wdt - 0.1, y + 0.2, z + 0.75, 0.16, hh * 0.8, 1.5, rgb('#9a7450'));
          m.box(wdt + 0.1, y + 0.2, z + 0.75, 0.16, hh * 0.8, 1.5, rgb('#9a7450'));
        }
      }
      m.box(0, 1.1, 0, 0.4, 0.4, 14.5, WOOD_D);
    }
    const cr = this.P(this.rF - 6, 43);
    this.crane(cr.x, cr.z, this.rot(cr.ang) + 0.5, 8.5);
    // timber stacks
    for (let i = 0; i < 5; i++) {
      const p = this.P(this.rF - 12 - (i % 2) * 4, 32 + i * 6);
      m.at(p.x, Math.max(1.3, this.H(p.x, p.z)), p.z, this.rot(p.ang) + 0.3 * i).fx({});
      m.box(0, 0, 0, 4.6, 0.6, 1.8, rgb('#a8794f'), rgb('#c79a6a'));
      m.box(0, 0.6, 0, 4.6, 0.6, 1.2, rgb('#b78658'), rgb('#c79a6a'));
    }
    // sail loft with cloth drying in the wind
    const lf = this.P(this.rF - 19, 46);
    const top = this.house(lf.x, lf.z, this.rot(lf.ang), 15, 5.4, 4.6, rgb('#e2d8c0'), rgb('#3f8f88'), { steep: true });
    void top;
    const cloths = [WHITE, rgb('#d9c9e8'), rgb('#bfe9e2'), rgb('#f4e3b0')];
    for (let line = 0; line < 3; line++) {
      const r = this.rF - 9 - line * 3.2;
      const a0 = this.P(r, -44), a1 = this.P(r, -24);
      const y0 = Math.max(1.3, this.H(a0.x, a0.z)), y1 = Math.max(1.3, this.H(a1.x, a1.z));
      m.at(a0.x, y0, a0.z).fx({}); m.box(0, 0, 0, 0.16, 4.2, 0.16, WOOD_D);
      m.at(a1.x, y1, a1.z).fx({}); m.box(0, 0, 0, 0.16, 4.2, 0.16, WOOD_D);
      const n = 8;
      for (let i = 0; i < n; i++) {
        const u = (i + 0.5) / n;
        const px = lerp(a0.x, a1.x, u), pz = lerp(a0.z, a1.z, u), py = lerp(y0, y1, u) + 4.0 - Math.sin(u * Math.PI) * 0.4;
        const hw = 0.95;
        const dx = (a1.x - a0.x) / 20, dz = (a1.z - a0.z) / 20;
        const col = cloths[(i + line) % cloths.length];
        m.at(0, 0, 0).fx({});
        m.tri(px - dx * hw, py, pz - dz * hw, px + dx * hw, py, pz + dz * hw, px + dx * hw, py - 2.6, pz + dz * hw, col, col, col, 1, 1, 0.9, 0, 0, 0.9);
        m.tri(px - dx * hw, py, pz - dz * hw, px + dx * hw, py - 2.6, pz + dz * hw, px - dx * hw, py - 2.6, pz - dz * hw, col, col, col, 1, 0.9, 0.9, 0, 0.9, 0.9);
      }
    }
    for (let b = -52; b <= 52; b += 26) { const p = this.P(this.rF - 2.4, b + 4); this.flag(p.x, 1.35, p.z, 5, 4, 1.2, rgb('#3fb8a9')); }
    this.fireflies(26, 48);
    return 21;
  }

  // ---- Saffron Quay: domes, awnings, spice ---------------------------------
  saffron(): number {
    const m = this.m;
    const ORANGE = rgb('#e2703a');
    const st: Style = {
      walls: [rgb('#f6ead2'), rgb('#ecc890'), rgb('#f3dcb4'), rgb('#e9b87a')], roofs: [ORANGE, rgb('#c44f2e'), rgb('#e39a3a'), rgb('#d8843a')],
      rows: 4, gap: 7.2, half: 44, w: [4, 5.6], h: [3, 5.2], hip: 0.35, flat: 0.35, win: [mul3(rgb('#ffcf7a'), 1.5), mul3(rgb('#ffa85a'), 1.5)],
    };
    this.quay(50, rgb('#e2cfa6'));
    const hr = this.rT - 2;
    this.rows(st, (r, b) => Math.abs(r - hr) < 9 && Math.abs(b) < 10);
    this.pier(0, 8, 3.8, rgb('#d8c8a4'), WARM_L, true); this.pier(26, 3, 2.8, WOOD); this.pier(-26, 3, 2.8, WOOD);
    // counting house
    const g = this.P(hr, 0);
    const gy = this.H(g.x, g.z) - 0.6;
    const WALL = rgb('#f7ecd6');
    m.at(g.x, gy, g.z, this.rot(g.ang)).fx({ lamp: 0.5 });
    m.box(0, 0, 0, 11, 5.6, 9, WALL);
    m.box(0, 5.6, 0, 11.6, 0.5, 9.6, ORANGE);
    m.lathe(0, 6.1, 0, [[3.6, 0], [3.6, 1.4]], 10, WALL);
    m.fx({ lamp: 0.85 });
    m.lathe(0, 7.5, 0, [[3.8, 0], [3.7, 1.2], [3.0, 2.6], [1.6, 3.6], [0.4, 4.0], [0.25, 5.2], [0, 6]], 10, [mul3(ORANGE, 0.85), ORANGE, mul3(ORANGE, 1.1), rgb('#eea24a'), GOLD, GOLD, GOLD]);
    for (const [tx, tz] of [[-4.6, -3.6], [4.6, -3.6], [-4.6, 3.6], [4.6, 3.6]] as const)
      m.lathe(tx, 6.1, tz, [[1.2, 0], [1.15, 0.5], [0.8, 1.2], [0, 1.9]], 7, [GOLD, GOLD, mul3(GOLD, 1.1), mul3(GOLD, 1.25)]);
    m.fx({ glow: 1 });
    for (let i = -2; i <= 2; i++) {
      if (i === 0) continue;
      m.quad([i * 2 - 0.4, 1.4, 4.54], [i * 2 + 0.4, 1.4, 4.54], [i * 2 + 0.4, 3.8, 4.54], [i * 2 - 0.4, 3.8, 4.54], WARM[1]);
      m.tri(i * 2 - 0.4, 3.8, 4.54, i * 2 + 0.4, 3.8, 4.54, i * 2, 4.4, 4.54, WARM[1]);
    }
    m.fx({});
    this.s.light(g.x, gy + 14, g.z, rgb('#ffcf8a'), 4, 0.1);
    // scent tower
    const tw = this.P(this.rF - 13, -22);
    const ty = this.H(tw.x, tw.z) - 0.5;
    m.at(tw.x, ty, tw.z).fx({ lamp: 0.4 });
    m.lathe(0, 0, 0, [[1.5, 0], [1.1, 11], [1.6, 11.4], [1.6, 12], [1.0, 12]], 8, [WALL, WALL, ORANGE, ORANGE, WALL]);
    m.fx({ glow: 1 }); m.lathe(0, 12, 0, [[0.9, 0], [0.9, 1.5]], 8, WARM[0]);
    m.fx({ lamp: 0.85 }); m.lathe(0, 13.5, 0, [[1.3, 0], [1.2, 0.8], [0.5, 1.9], [0, 3.6]], 8, [ORANGE, ORANGE, rgb('#eea24a'), GOLD]);
    m.fx({});
    this.s.light(tw.x, ty + 12.8, tw.z, rgb('#ffb45a'), 5, 0.2);
    // market: striped awnings and spice heaps on the quay
    const spice = [rgb('#e08a2a'), rgb('#c4372a'), rgb('#e8c53a'), rgb('#8a3a5a'), rgb('#d9632a')];
    for (let b = -42; b <= 42; b += 7) {
      if (Math.abs(b) < 5) continue;
      const p = this.P(this.rF - 3.4, b);
      m.at(p.x, 1.35, p.z, this.rot(p.ang)).fx({ lamp: 0.4 });
      m.box(-1.8, 0, 1, 0.12, 2.3, 0.12, WOOD_D); m.box(1.8, 0, 1, 0.12, 2.3, 0.12, WOOD_D);
      const stripe = Math.round(b / 7) % 2 === 0 ? ORANGE : rgb('#fff0d0');
      m.fx({ lamp: 0.4, sway: 0.06 });
      m.quad([-2.1, 2.9, -1.2], [2.1, 2.9, -1.2], [2.1, 2.2, 1.3], [-2.1, 2.2, 1.3], stripe);
      m.fx({});
      this.heap(p.x + Math.cos(p.ang) * 0.4 - Math.sin(p.ang) * 0.9, p.z + Math.sin(p.ang) * 0.4 + Math.cos(p.ang) * 0.9, 0.7, this.pick(spice), 1.35);
      this.heap(p.x + Math.cos(p.ang) * 0.4 + Math.sin(p.ang) * 0.9, p.z + Math.sin(p.ang) * 0.4 - Math.cos(p.ang) * 0.9, 0.6, this.pick(spice), 1.35);
    }
    for (let b = -40; b <= 40; b += 20) { const p = this.P(this.rF - 2.2, b + 3.5); this.flag(p.x, 1.35, p.z, 5, 4, 1.2, ORANGE); }
    this.fireflies(28, 50, rgb('#ffd890'));
    return 23;
  }

  // ---- Corran Hollow: the ringing mountain -----------------------------------
  corran(): number {
    const m = this.m;
    const st: Style = {
      walls: [rgb('#aeaca8'), rgb('#96969e'), rgb('#bdb8ae'), rgb('#8a8892')], roofs: [rgb('#4f5870'), rgb('#8a5a44'), rgb('#3f4a60'), rgb('#6a4a40')],
      rows: 4, gap: 7, half: 38, w: [3.8, 5.2], h: [3, 5.4], steep: true, lampCol: rgb('#ffb45a'),
    };
    this.quay(46, rgb('#8f8e94'));
    this.rows(st, (r, b) => b < -22 && r > this.rF - 15);
    this.pier(4, 8, 3.6, rgb('#8a8a92'), rgb('#ffb45a'), true); this.pier(-22, 3, 2.8, WOOD_D);
    // ore wharf
    const ORE = rgb('#737c96');
    for (let i = 0; i < 6; i++) { const p = this.P(this.rF - 7 - (i % 2) * 3.5, -26 - i * 3.6); this.heap(p.x, p.z, 1.3 + this.rnd() * 0.8, mul3(ORE, 0.9 + this.rnd() * 0.2)); }
    const cr = this.P(this.rF - 4.5, -30); this.crane(cr.x, cr.z, this.rot(cr.ang) + 0.2, 8);
    // smelter
    const sm = this.P(this.rF - 17, -34);
    this.house(sm.x, sm.z, this.rot(sm.ang), 9, 6, 4.4, rgb('#8c8a90'), rgb('#4a4650'), { win: [mul3(rgb('#ff8a3a'), 1.8)], lit: 1 });
    const sy = this.H(sm.x, sm.z);
    m.at(sm.x, sy, sm.z).fx({});
    m.lathe(2.5, 0, 0, [[1.0, 3], [0.65, 12], [0.85, 12], [0.85, 12.6]], 7, [rgb('#7a5a50'), rgb('#7a5a50'), STONE_D, STONE_D]);
    this.s.ambient(1, sm.x + 2.5, sy + 13.2, sm.z, rgb('#a8a4a8'), 2.8, 6, 0.3);
    this.s.light(sm.x, sy + 2.5, sm.z, rgb('#ff8a3a'), 4.5, 0.35);
    // adits and the miners' lamps climbing the cliff
    const tx = this.port.town.x, tz = this.port.town.y;
    const px = this.sh.peakX, pz = this.sh.peakZ;
    const dx = px - tx, dz = pz - tz;
    const dl = Math.hypot(dx, dz);
    const nx = -dz / dl, nz = dx / dl;
    const LAMP = rgb('#ffb04e');
    const N = Math.round(34 * Math.max(0.6, this.detail));
    let prev: [number, number, number] | null = null;
    for (let i = 0; i < N; i++) {
      const t = 0.16 + (i / (N - 1)) * 0.74;
      const zig = (Math.abs(((i / (N - 1)) * 5) % 2 - 1) * 2 - 1) * (11 + 9 * (1 - t));
      const x = tx + dx * t + nx * zig, z = tz + dz * t + nz * zig;
      const y = this.H(x, z);
      if (prev) {
        // path plank between lamps
        const mx = (x + prev[0]) / 2, mz = (z + prev[2]) / 2;
        m.at(mx, (y + prev[1]) / 2 - 0.1, mz, Math.atan2(x - prev[0], z - prev[2])).fx({ lamp: 0.5 });
        m.box(0, 0, 0, 1.0, 0.3, Math.hypot(x - prev[0], z - prev[2]) * 0.9, rgb('#b9b0a0'));
      }
      this.lampPost(x, z, 1.8, LAMP, 2.3, y);
      prev = [x, y, z];
    }
    for (const t of [0.38, 0.58, 0.76]) {
      const x = tx + dx * t - nx * 15 * (t - 0.5) * 2, z = tz + dz * t - nz * 15 * (t - 0.5) * 2;
      const y = this.H(x, z) - 0.4;
      m.at(x, y, z, Math.atan2(-dx, -dz)).fx({ lamp: 0.6 });
      m.box(0, 0, -1.6, 3.4, 3.2, 3.4, rgb('#17141c'));
      m.box(-1.7, 0, 0.2, 0.45, 3.4, 0.45, WOOD); m.box(1.7, 0, 0.2, 0.45, 3.4, 0.45, WOOD); m.box(0, 3.2, 0.2, 4.2, 0.5, 0.5, WOOD);
      m.box(0, -0.2, 2.6, 2.8, 0.4, 4.6, rgb('#a09a90'));
      this.s.light(x - (dx / dl) * 0.6, y + 2.2, z - (dz / dl) * 0.6, rgb('#ff9a3e'), 3.6, 0.3);
    }
    // headframe
    const hf = this.P(this.rT - 6, 14);
    const hy = this.H(hf.x, hf.z);
    m.at(hf.x, hy - 0.4, hf.z, this.rot(hf.ang)).fx({ lamp: 0.4 });
    for (const [ax, az] of [[-1.6, -1.6], [1.6, -1.6], [-1.6, 1.6], [1.6, 1.6]] as const) m.box(ax, 0, az, 0.4, 9, 0.4, WOOD_D);
    m.box(0, 4.4, 0, 3.8, 0.3, 3.8, WOOD); m.box(0, 9, 0, 4.2, 2.2, 4.2, rgb('#7a7480'));
    m.gable(0, 11.2, 0, 4.8, 1.8, 4.8, rgb('#4f5870'));
    m.fx({ glow: 1 }); m.box(0, 9.6, 2.12, 1.0, 0.9, 0.06, WARM[1]); m.fx({});
    this.fireflies(18, 42, rgb('#ffcf90'));
    return 24;
  }

  // ---- Brinemoor: the white flats ------------------------------------------
  brinemoor(): number {
    const m = this.m;
    const st: Style = {
      walls: [WHITE, rgb('#eeeade'), rgb('#e4e2d8')], roofs: [rgb('#9fb2c0'), rgb('#b8c4c8'), rgb('#c9b890'), rgb('#8aa0b4')],
      rows: 3, gap: 6.6, half: 20, w: [3.8, 5.2], h: [2.3, 3.2],
    };
    this.quay(24, rgb('#d8d4c6'));
    this.rows(st);
    this.pier(0, 7, 3, rgb('#b9a88c')); this.pier(15, 2, 2.4, rgb('#b9a88c'), null);
    // salt pans: shallow mirrors behind low dykes
    const pans = [rgb('#e8f6f8'), rgb('#d2ecf2'), rgb('#f7f3ea'), rgb('#f3e2e2'), rgb('#dff1ee'), rgb('#c6e4ee')];
    for (let side = -1; side <= 1; side += 2) {
      for (let row = 0; row < 5; row++) {
        for (let i = 0; i < 7; i++) {
          const r = this.rF - 6.5 - row * 6.3;
          const b = side * (27 + i * 6.4);
          const p = this.P(r, b);
          const y = this.H(p.x, p.z);
          if (y < 0.9 || y > 5.5) continue;
          m.at(p.x, y - 0.5, p.z, this.rot(p.ang)).fx({});
          m.box(0, 0, 0, 6.2, 0.75, 6.1, rgb('#d6cfba'));
          const c = mul3(pans[(row * 3 + i * 5 + (side + 1)) % pans.length], 1.08);
          m.quad([-2.75, 0.78, -2.7], [2.75, 0.78, -2.7], [2.75, 0.78, 2.7], [-2.75, 0.78, 2.7], c);
          if ((row + i) % 3 === 0) this.heap(p.x, p.z, 0.9, WHITE, y + 0.2);
        }
      }
    }
    // salt heaps on the quay
    for (let b = -18; b <= 18; b += 4.5) { if (Math.abs(b) < 4) continue; const p = this.P(this.rF - 3.6, b); this.heap(p.x, p.z, 1.0 + this.rnd() * 0.5, WHITE, 1.35); }
    // wind pump
    const wp = this.P(this.rF - 18, 31);
    const wy = this.H(wp.x, wp.z);
    m.at(wp.x, wy - 0.4, wp.z, this.rot(wp.ang)).fx({ lamp: 0.2 });
    m.lathe(0, 0, 0, [[1.5, 0], [0.9, 7]], 6, [WHITE, rgb('#e6e2d6')]);
    m.lathe(0, 7, 0, [[1.1, 0], [0, 1.6]], 6, rgb('#9fb2c0'));
    for (let k = 0; k < 4; k++) {
      const a = k * (Math.PI / 2) + 0.4;
      const c = Math.cos(a), s = Math.sin(a);
      m.fx({ sway: 0.12 });
      m.quad([c * 0.4 - s * 0.45, 6.2 + s * 0.4 + c * 0.45, 1.3], [c * 4.2 - s * 0.45, 6.2 + s * 4.2 + c * 0.45, 1.3], [c * 4.2 + s * 0.45, 6.2 + s * 4.2 - c * 0.45, 1.3], [c * 0.4 + s * 0.45, 6.2 + s * 0.4 - c * 0.45, 1.3], rgb('#f2ead6'));
    }
    m.fx({});
    this.fireflies(10, 30);
    return 14;
  }

  // ---- Mistral's Rest: tea terraces in cloud ----------------------------------
  mistral(): number {
    const m = this.m;
    const JADE = rgb('#2f6f6a'), INDIGO = rgb('#3d4f86');
    const st: Style = {
      walls: [rgb('#ebe6d8'), rgb('#dfd8c6'), rgb('#f2eee2')], roofs: [JADE, INDIGO, rgb('#3a7f74'), rgb('#4a5c96')],
      rows: 3, gap: 6.8, half: 21, w: [3.6, 4.8], h: [2.6, 4], hip: 1, lampCol: rgb('#ffe2b0'),
    };
    this.quay(24, rgb('#b4b8b0'));
    const hr = this.rT - 3;
    this.rows(st, (r, b) => Math.abs(r - hr) < 6 && Math.abs(b) < 6);
    this.pier(0, 7, 3, WOOD); this.pier(-15, 2, 2.4, WOOD, null);
    // the tea tower
    const g = this.P(hr, 0);
    const gy = this.H(g.x, g.z) - 0.6;
    m.at(g.x, gy, g.z, this.rot(g.ang));
    let y = 0;
    for (let i = 0; i < 4; i++) {
      const w = 6.4 - i * 1.25;
      m.fx({ lamp: 0.5 });
      m.box(0, y, 0, w, 2.7, w, rgb('#f0eadc'));
      m.fx({ glow: 1 });
      for (const s of [-1, 1]) {
        m.quad([-w * 0.22, y + 1.0, s * (w / 2 + 0.04)], [w * 0.22, y + 1.0, s * (w / 2 + 0.04)], [w * 0.22, y + 2.0, s * (w / 2 + 0.04)], [-w * 0.22, y + 2.0, s * (w / 2 + 0.04)], WARM[2]);
        m.quad([s * (w / 2 + 0.04), y + 1.0, -w * 0.22], [s * (w / 2 + 0.04), y + 1.0, w * 0.22], [s * (w / 2 + 0.04), y + 2.0, w * 0.22], [s * (w / 2 + 0.04), y + 2.0, -w * 0.22], WARM[0]);
      }
      m.fx({ lamp: 0.7 });
      y += 2.7;
      m.pyramid(0, y, 0, w + 2.8, 1.25, w + 2.8, i % 2 ? INDIGO : JADE);
      y += 0.55;
    }
    m.lathe(0, y + 0.3, 0, [[0.3, 0], [0.12, 2.6], [0, 3]], 5, GOLD);
    m.fx({});
    this.s.light(g.x, gy + y + 1, g.z, rgb('#dff6ff'), 4.5, 0.1);
    // wind shrine at the summit
    const px = this.sh.peakX, pz = this.sh.peakZ;
    const py = this.H(px, pz);
    for (let i = 0; i < 7; i++) {
      const a = (i / 7) * TAU;
      const x = px + Math.cos(a) * 5.5, z = pz + Math.sin(a) * 5.5;
      m.at(x, this.H(x, z) - 0.5, z, -a).fx({});
      m.box(0, 0, 0, 1.1, 3.4 + (i % 3) * 0.7, 0.7, rgb('#aab6b8'));
    }
    const PALE = rgb('#eaf6f4');
    this.flag(px, py - 0.3, pz, 10, 9, 1.3, PALE, rgb('#8a9a9c'));
    this.flag(px + 1.2, py - 0.3, pz + 0.8, 7.5, 7, 1.0, rgb('#bfe9e2'), rgb('#8a9a9c'));
    this.flag(px - 1.0, py - 0.3, pz + 1.1, 6, 6, 0.9, rgb('#cfe0f4'), rgb('#8a9a9c'));
    this.s.light(px, py + 3, pz, rgb('#c8f4ff'), 5, 0.4, 0.5);
    // the cloud the old wind sleeps in
    const Hh = this.sh.def.height;
    const kx = this.sh.peakX, kz = this.sh.peakZ;
    for (let i = 0; i < 9; i++) {
      const a = (i / 9) * TAU + 0.3;
      const rr = this.R * (0.2 + 0.16 * this.rnd());
      this.s.puff(kx + Math.cos(a) * rr, Hh * (0.5 + 0.3 * this.rnd()), kz + Math.sin(a) * rr, this.R * (0.3 + this.rnd() * 0.16), 0.22 + this.rnd() * 0.12);
    }
    this.s.puff(kx, Hh * 0.98, kz, this.R * 0.36, 0.26);
    this.fireflies(18, 34, rgb('#d8fff0'));
    return 19;
  }

  // ---- Pellam Stair: the green steps -------------------------------------------
  pellam(): number {
    const m = this.m;
    const st: Style = {
      walls: [rgb('#efe2c2'), rgb('#e6d4ac'), WHITE], roofs: [rgb('#a8503a'), rgb('#b9643e'), rgb('#8f4636'), rgb('#c2a55f')],
      rows: 3, gap: 6.8, half: 22, w: [3.8, 5.2], h: [2.6, 3.8],
    };
    this.quay(24, rgb('#cfc6ae'));
    this.rows(st);
    this.pier(0, 7, 3, WOOD); this.pier(16, 2, 2.4, WOOD, null);
    // the Stair: white steps climbing through the terraces
    const tx = this.port.town.x, tz = this.port.town.y;
    const px = this.sh.peakX, pz = this.sh.peakZ;
    const N = 46;
    const rot = Math.atan2(tx - px, tz - pz);
    for (let i = 0; i < N; i++) {
      const t = 0.14 + (i / N) * 0.82;
      const x = lerp(tx, px, t), z = lerp(tz, pz, t);
      const y = this.H(x, z);
      m.at(x, y - 1.0, z, rot).fx({ lamp: 0.5 });
      m.box(0, 0, 0, 2.8, 1.25, 1.5, rgb('#f2ecdc'));
      if (i % 6 === 3) { this.lampPost(x + Math.cos(rot) * 1.8, z - Math.sin(rot) * 1.8, 2, WARM_L, 2.2, y); }
    }
    // summit pavilion
    const py = this.H(px, pz) - 0.4;
    m.at(px, py, pz, rot).fx({ lamp: 0.5 });
    m.lathe(0, 0, 0, [[3.4, 0], [3.4, 0.6]], 8, rgb('#f2ecdc'));
    for (let i = 0; i < 6; i++) { const a = (i / 6) * TAU; m.lathe(Math.cos(a) * 2.6, 0.6, Math.sin(a) * 2.6, [[0.25, 0], [0.22, 3.2]], 5, WHITE); }
    m.lathe(0, 3.8, 0, [[3.3, 0], [2.2, 1.2], [0.4, 2.2], [0, 3.2]], 8, [rgb('#a8503a'), rgb('#b9643e'), rgb('#c8743e'), GOLD]);
    m.fx({});
    this.s.light(px, py + 2.6, pz, WARM_L, 4, 0.2);
    // windmill
    const nx = -(pz - tz), nz = px - tx;
    const nl = Math.hypot(nx, nz);
    const wx = lerp(tx, px, 0.42) + (nx / nl) * 24, wz = lerp(tz, pz, 0.42) + (nz / nl) * 24;
    const wy = this.H(wx, wz) - 0.5;
    m.at(wx, wy, wz, this.rot(this.fa)).fx({ lamp: 0.3 });
    m.lathe(0, 0, 0, [[2.3, 0], [1.6, 7.5]], 7, [rgb('#efe2c2'), WHITE]);
    m.lathe(0, 7.5, 0, [[1.9, 0], [0, 2.4]], 7, rgb('#a8503a'));
    for (let k = 0; k < 4; k++) {
      const a = k * (Math.PI / 2) + 0.5;
      const c = Math.cos(a), s = Math.sin(a);
      m.fx({ sway: 0.14 });
      m.quad([c * 0.5 - s * 0.55, 6.6 + s * 0.5 + c * 0.55, 2.0], [c * 5.6 - s * 0.55, 6.6 + s * 5.6 + c * 0.55, 2.0], [c * 5.6 + s * 0.55, 6.6 + s * 5.6 - c * 0.55, 2.0], [c * 0.5 + s * 0.55, 6.6 + s * 0.5 - c * 0.55, 2.0], rgb('#f6efdc'));
    }
    m.fx({});
    // barns and haystacks on the steps
    const rnd = this.rnd;
    for (let i = 0; i < 9; i++) {
      const t = 0.3 + rnd() * 0.5;
      const side = (rnd() < 0.5 ? -1 : 1) * (9 + rnd() * 26);
      const x = lerp(tx, px, t) + (nx / nl) * side, z = lerp(tz, pz, t) + (nz / nl) * side;
      const y = this.H(x, z);
      if (y < 4 || this.sh.band(x, z) < 0) continue;
      if (i % 3 === 0) this.house(x, z, rot + rnd() * 0.4, 4.6, 3.6, 2.6, rgb('#b05a40'), rgb('#6a4034'), { noDoor: true, lit: 0.3 });
      else { m.at(x, y, z).fx({ veg: 0.2 }); m.lathe(0, 0, 0, [[1.0, -0.2], [1.0, 0.7], [0.55, 1.5], [0, 1.8]], 6, [rgb('#c9a84a'), rgb('#dcc060'), rgb('#e8cf74'), rgb('#f0da84')]); m.fx({}); }
    }
    this.fireflies(16, 36);
    return 15;
  }

  // ---- Greywater: the pinewall ---------------------------------------------------
  greywater(): number {
    const m = this.m;
    const st: Style = {
      walls: [rgb('#7a6450'), rgb('#6a5646'), rgb('#8a745c'), rgb('#5e5048')], roofs: [rgb('#3a4a44'), rgb('#44544a'), rgb('#4a4640'), rgb('#2f4440')],
      rows: 3, gap: 6.8, half: 20, w: [3.8, 5.2], h: [2.6, 3.8], steep: true, win: [mul3(rgb('#ffc66e'), 1.6), mul3(rgb('#ffae52'), 1.6)],
    };
    this.quay(20, rgb('#7c7a74'));
    this.rows(st, (r, b) => b > 10 && r > this.rF - 14);
    this.pier(-2, 7, 3.2, WOOD_D); this.pier(-16, 2, 2.4, WOOD_D, null);
    // sawmill
    const sm = this.P(this.rF - 9.5, 19);
    this.house(sm.x, sm.z, this.rot(sm.ang), 12.5, 5.6, 3.8, rgb('#6f5a48'), rgb('#3a4a44'), { steep: true, noDoor: true, lit: 0.9 });
    const sy = Math.max(1.3, this.H(sm.x, sm.z));
    m.at(sm.x, sy, sm.z, this.rot(sm.ang)).fx({});
    // water wheel (a cross of spokes and a rim of paddles)
    for (let k = 0; k < 4; k++) {
      const a = k * (Math.PI / 4);
      const c = Math.cos(a), s = Math.sin(a);
      m.quad([6.6, 2 + s * 2.6 - c * 0.18, 3.4 + c * 2.6 + s * 0.18], [6.6, 2 + s * 2.6 + c * 0.18, 3.4 + c * 2.6 - s * 0.18], [6.6, 2 - s * 2.6 + c * 0.18, 3.4 - c * 2.6 - s * 0.18], [6.6, 2 - s * 2.6 - c * 0.18, 3.4 - c * 2.6 + s * 0.18], WOOD_L);
    }
    m.box(6.6, 1.7, 3.4, 0.9, 0.6, 0.6, WOOD_D);
    // log piles and floating rafts
    const LOG = rgb('#a8794f'), LOG_END = rgb('#d8b888');
    for (let i = 0; i < 7; i++) {
      const p = this.P(this.rF - 6 - (i % 3) * 3.8, 12 + i * 4.6);
      const y = Math.max(1.3, this.H(p.x, p.z));
      m.at(p.x, y, p.z, this.rot(p.ang) + (i % 2) * 1.57).fx({});
      m.box(0, 0, 0, 2.6, 0.7, 5.4, LOG, mul3(LOG, 1.1)); m.box(0, 0.7, 0, 1.8, 0.65, 5.4, mul3(LOG, 0.92), mul3(LOG, 1.1)); m.box(0, 1.35, 0, 0.9, 0.6, 5.4, LOG);
      m.box(0, 0.1, 2.72, 2.4, 1.2, 0.05, LOG_END);
    }
    for (let i = 0; i < 4; i++) {
      const p = this.P(this.rF + 4.5 + (i % 2) * 3.2, 9 + i * 6.5);
      m.at(p.x, -0.12, p.z, this.rot(p.ang) + 0.4 * i).fx({});
      m.box(0, 0, 0, 4.4, 0.42, 6.2, mul3(LOG, 0.85), LOG);
    }
    // pines pressing right down to the tideline
    const PINE = [rgb('#27584f'), rgb('#1f4a44'), rgb('#2f6558')];
    for (let i = 0; i < Math.round(70 * this.detail); i++) {
      const a = this.fa + (this.rnd() < 0.5 ? -1 : 1) * (0.5 + this.rnd() * 1.6);
      const rc = this.sh.coastR(a);
      const r = rc * (0.8 + this.rnd() * 0.17);
      const x = this.sh.cx + Math.cos(a) * r, z = this.sh.cz + Math.sin(a) * r;
      const y = this.H(x, z);
      if (y < 0.5) continue;
      treePine(m, x, y, z, 1.3 + this.rnd() * 0.9, this.pick(PINE), this.rnd() * 6);
    }
    this.fireflies(14, 34, rgb('#e6ffc0'));
    return 14;
  }

  // ---- Ember Shoal: the warm stones -----------------------------------------------
  ember(): number {
    const m = this.m;
    const BASALT = rgb('#514a50');
    const roofs = [rgb('#8f3f2c'), rgb('#a8552e'), rgb('#b8763a')];
    this.pier(0, 7, 2.8, rgb('#6a5a50'), rgb('#ff9a4a'));
    // round stone huts
    for (let i = 0; i < 12; i++) {
      const row = i % 2;
      const p = this.P(this.rF - 5.5 - row * 6.2, (Math.floor(i / 2) - 2.5) * 6.4 + this.rr(-1, 1));
      const y = this.H(p.x, p.z);
      if (y < 1.2) continue;
      const r = this.rr(1.7, 2.3);
      m.at(p.x, y - 0.6, p.z, this.rnd() * 6).fx({ lamp: 0.35 });
      m.lathe(0, 0, 0, [[r + 0.15, 0], [r, 2.8]], 8, [mul3(BASALT, 0.9), mul3(BASALT, 1.1)]);
      m.fx({ lamp: 0.15 });
      m.lathe(0, 2.8, 0, [[r + 0.5, 0], [r * 0.5, 1.3], [0, 2.5]], 8, this.pick(roofs));
      m.fx({ glow: this.rnd() < 0.75 ? 1 : 0 });
      const ang = this.rot(p.ang) - m.rs * 0;
      void ang;
      for (let k = 0; k < 3; k++) {
        const a = k * 2.1 + i;
        const c = Math.cos(a) * (r + 0.05), s = Math.sin(a) * (r + 0.05);
        const tx = -Math.sin(a) * 0.26, tz = Math.cos(a) * 0.26;
        m.quad([c - tx, 1.4, s - tz], [c + tx, 1.4, s + tz], [c + tx, 2.1, s + tz], [c - tx, 2.1, s - tz], m.glow ? WARM[1] : GLASS);
      }
      m.fx({});
    }
    // hot springs
    const POOL = mul3(rgb('#6fe6d6'), 1.25);
    for (let i = 0; i < 4; i++) {
      const p = this.P(this.rT - 7 - (i % 2) * 5, -13 + i * 8.5);
      const y = this.H(p.x, p.z);
      const r = 2.2 + (i % 3) * 0.6;
      m.at(p.x, y, p.z).fx({});
      m.lathe(0, 0, 0, [[r + 0.9, -0.4], [r + 0.5, 0.45], [r, 0.3]], 8, [mul3(BASALT, 0.8), BASALT, BASALT]);
      m.fx({ glow: 0.3 });
      m.lathe(0, 0.28, 0, [[0, 0], [r, 0]], 8, POOL);
      m.fx({});
      this.s.ambient(2, p.x, y + 0.6, p.z, rgb('#eefaf8'), 2.4, 3, r * 0.5);
      this.s.light(p.x, y + 0.5, p.z, rgb('#6fe6d6'), 3.2, 0.1, 0.6);
    }
    // the sleeping fire
    const px = this.sh.peakX, pz = this.sh.peakZ;
    const py = this.H(px, pz);
    m.at(px, py + 0.25, pz).fx({ glow: 0.45 });
    m.lathe(0, 0, 0, [[0, 0.3], [4.5, 0.15], [8, 0]], 10, [mul3(rgb('#ffb04a'), 3.2), mul3(rgb('#ff6a22'), 2.6), mul3(rgb('#c8321a'), 1.2)]);
    m.fx({});
    this.s.light(px, py + 2.5, pz, rgb('#ff7a2a'), 15, 0.5, 0.35);
    this.s.ambient(3, px, py + 1, pz, rgb('#ff9a3a'), 1.1, Math.round(16 * this.detail), 6);
    this.s.ambient(1, px, py + 3, pz, rgb('#5a4c50'), 7, 7, 3);
    // glass kiln
    const k = this.P(this.rF - 12, 15);
    const ky = this.H(k.x, k.z) - 0.4;
    m.at(k.x, ky, k.z).fx({ glow: 0.4 });
    m.lathe(0, 0, 0, [[1.9, 0], [1.8, 1.1], [1.2, 2.1], [0.4, 2.6]], 7, [mul3(rgb('#7fe3e0'), 0.6), mul3(rgb('#7fe3e0'), 1.0), mul3(rgb('#7fe3e0'), 1.5), mul3(rgb('#7fe3e0'), 1.8)]);
    m.fx({});
    this.s.light(k.x, ky + 2, k.z, rgb('#7fe3e0'), 3.6, 0.3, 0.5);
    for (let b = -12; b <= 12; b += 12) { const p = this.P(this.rF - 3, b + 3); this.lampPost(p.x, p.z, 2.4, rgb('#ff9a4a'), 2.6); }
    this.fireflies(12, 30, rgb('#ffb060'));
    return 14;
  }

  // ---- Low Lanthe: the net-menders ---------------------------------------------------
  lanthe(): number {
    const m = this.m;
    const walls = [rgb('#e8dcc0'), rgb('#d9c8a4'), WHITE];
    const roofs = [rgb('#c9b072'), rgb('#7fa8d9'), rgb('#b89c5c'), rgb('#6a94c8')];
    // stilt houses over the water with a boardwalk
    let prev: { x: number; z: number } | null = null;
    for (let i = 0; i < 6; i++) {
      const b = (i - 2.5) * 7.6;
      const p = this.P(this.rF + 3.4 + (i % 2) * 1.6, b);
      const rot = this.rot(p.ang) + this.rr(-0.15, 0.15);
      m.at(p.x, 0, p.z, rot).fx({ lamp: 0.35 });
      m.box(0, 1.15, 0, 5.4, 0.3, 5.2, WOOD);
      for (const [ax, az] of [[-2.3, -2.2], [2.3, -2.2], [-2.3, 2.2], [2.3, 2.2]] as const) m.box(ax, -2.6, az, 0.3, 3.8, 0.3, WOOD_D);
      this.house(p.x, p.z, rot, this.rr(3.4, 4.2), 3.4, this.rr(2.1, 2.7), this.pick(walls), this.pick(roofs), { baseY: 1.45, steep: true, chimney: i % 3 === 0 });
      if (prev) this.seg(prev.x, prev.z, p.x, p.z, 1.5, WOOD_L, 1.1);
      const back = this.P(this.rF - 3, b);
      this.seg(p.x, p.z, back.x, back.z, 1.4, WOOD_L, 1.1);
      if (i % 2 === 0) this.lampPost(p.x + Math.cos(p.ang) * 2.4, p.z + Math.sin(p.ang) * 2.4, 2.2, rgb('#ffd890'), 2.4, 1.45);
      prev = p;
    }
    this.pier(0, 7, 2.6, WOOD_L);
    // a few cottages on dry land
    this.rows({ walls, roofs, rows: 2, gap: 6.4, half: 17, w: [3.4, 4.4], h: [2.2, 2.9], steep: true, density: 0.8 });
    // nets drying, boats pulled up
    const NET = rgb('#d8dccb');
    for (let i = 0; i < 6; i++) {
      const p = this.P(this.rF - 3.6, (i - 2.5) * 6.4 + 3.2);
      const y = Math.max(0.5, this.H(p.x, p.z));
      m.at(p.x, y, p.z, this.rot(p.ang) + 1.57 + this.rr(-0.3, 0.3)).fx({});
      m.box(-1.7, 0, 0, 0.12, 2.2, 0.12, WOOD_D); m.box(1.7, 0, 0, 0.12, 2.2, 0.12, WOOD_D);
      m.fx({ sway: 0.12 });
      m.quad([-1.7, 2.1, 0], [1.7, 2.1, 0], [1.5, 0.5, 0.5], [-1.5, 0.5, 0.5], NET, 1, 1, 0.85, 0.85);
      m.fx({});
    }
    const hulls = [rgb('#7fa8d9'), WHITE, rgb('#d9694a'), rgb('#e8c85a')];
    for (let i = 0; i < 7; i++) {
      const a = this.fa + (i - 3) * 0.2 + 0.1;
      const rc = this.sh.coastR(a);
      const beached = i % 2 === 0;
      const r = beached ? rc - 1.6 : rc + 5 + this.rnd() * 7;
      const x = this.sh.cx + Math.cos(a) * r, z = this.sh.cz + Math.sin(a) * r;
      if (!beached && Math.abs(i - 3) < 2) continue;
      this.boat(x, beached ? this.H(x, z) + 0.05 : -0.05, z, this.rot(a) + this.rr(-0.6, 0.6), this.pick(hulls), 1.15);
      if (!beached) this.s.light(x, 1.3, z, rgb('#ffd890'), 1.8, 0.4);
    }
    this.fireflies(14, 30);
    return 11;
  }

  // ---- Wren's Nook: the honeyed cove -----------------------------------------------------
  wren(): number {
    const m = this.m;
    const st: Style = {
      walls: [WHITE, rgb('#f2ead6'), rgb('#ecdcb8')], roofs: [rgb('#d9b24a'), rgb('#c9a040'), rgb('#e0bf5c')],
      rows: 2, gap: 6.6, half: 15, w: [3.6, 4.6], h: [2.2, 3], steep: true, density: 0.9,
    };
    this.rows(st);
    // one crooked pier
    let p0 = this.P(this.rF - 2, 2);
    let ang = this.fa;
    for (let i = 0; i < 3; i++) {
      ang += [0.28, -0.5, 0.34][i];
      const L = [9, 8, 7.5][i];
      const p1 = { x: p0.x + Math.cos(ang) * L, z: p0.z + Math.sin(ang) * L, ang };
      this.seg(p0.x, p0.z, p1.x, p1.z, 2.3, WOOD_L, 0.95 - i * 0.06);
      p0 = p1;
    }
    this.lampPost(p0.x, p0.z, 2.4, rgb('#ffd27a'), 2.6, 1.1);
    // beehives
    const HONEY = rgb('#e2bf68');
    const bh = this.P(this.rT - 9, -15);
    for (let i = 0; i < 12; i++) {
      const x = bh.x + ((i % 4) - 1.5) * 2.3 + this.rr(-0.3, 0.3), z = bh.z + (Math.floor(i / 4) - 1) * 2.5;
      const y = this.H(x, z);
      if (y < 1) continue;
      m.at(x, y, z).fx({});
      m.box(0, 0, 0, 0.9, 0.4, 0.9, WOOD);
      m.lathe(0, 0.4, 0, [[0.62, 0], [0.66, 0.5], [0.42, 0.98], [0, 1.2]], 6, [mul3(HONEY, 0.85), HONEY, mul3(HONEY, 1.1), mul3(HONEY, 1.2)]);
    }
    // barley
    const BARLEY = [rgb('#e2c460'), rgb('#d8b850'), rgb('#ecd070')];
    for (const [fr, fb] of [[this.rT - 11, 14], [this.rT - 20, -2], [this.rT - 2, 22]] as const) {
      for (let i = 0; i < 5; i++) for (let j = 0; j < 4; j++) {
        const p = this.P(fr + (j - 1.5) * 3.1, fb + (i - 2) * 3.1);
        const y = this.H(p.x, p.z);
        if (y < 1.4 || Math.hypot(p.x - this.port.town.x, p.z - this.port.town.y) < 9) continue;
        m.at(p.x, y + 0.1, p.z, this.rot(p.ang)).fx({ veg: 0.25, sway: 0.05 });
        m.box(0, 0, 0, 3.0, 0.55, 3.0, BARLEY[(i + j) % 3]);
      }
    }
    // bee-meadow flowers
    const FLOWERS = [rgb('#f08ab0'), rgb('#f6d54e'), WHITE, rgb('#b79ae0'), rgb('#ff9e6a')];
    m.fx({});
    for (let i = 0; i < Math.round(240 * this.detail); i++) {
      const a = this.rnd() * TAU, r = Math.sqrt(this.rnd()) * this.R * 0.82;
      const x = this.sh.cx + Math.cos(a) * r, z = this.sh.cz + Math.sin(a) * r;
      const y = this.H(x, z);
      if (y < 1.6 || Math.hypot(x - this.port.town.x, z - this.port.town.y) < 10) continue;
      m.at(x, y, z, a).fx({ sway: 0.05 });
      m.pyramid(0, 0.05, 0, 0.5, 0.42, 0.5, mul3(this.pick(FLOWERS), 1.1));
    }
    m.fx({});
    this.fireflies(20, 34, rgb('#fff0a0'));
    return 11;
  }

  // ---- Skerry Hook: the free anchorage -----------------------------------------------------
  hook(): number {
    const m = this.m;
    const walls = [rgb('#5e4e46'), rgb('#6e584a'), rgb('#4c4248'), rgb('#7a6450')];
    const roofs = [rgb('#3a3236'), rgb('#7a3a2e'), rgb('#4a3a34'), rgb('#2e2a30')];
    const RED = rgb('#ff4032');
    const lantern = (x: number, y: number, z: number, size = 2.4) => {
      m.at(x, y, z).fx({ glow: 1 });
      m.box(0, -0.25, 0, 0.36, 0.5, 0.36, mul3(RED, 2.2));
      m.fx({});
      this.s.light(x, y, z, RED, size, 0.35);
    };
    const poles: [number, number, number][] = [];
    for (let i = 0; i < 17; i++) {
      const over = i % 3 === 0;
      const b = (i - 8) * 4.6 + this.rr(-1, 1);
      const r = over ? this.rF + 2.6 + this.rnd() * 3 : this.rF - 5 - (i % 2) * 5.6 - this.rnd() * 2;
      const p = this.P(r, b);
      const rot = this.rot(p.ang) + this.rr(-0.5, 0.5);
      const w = this.rr(3, 4.8), d = this.rr(2.8, 4), h = this.rr(2, 3.6);
      if (over) {
        m.at(p.x, 0, p.z, rot).fx({ lamp: 0.3 });
        m.box(0, 1.2, 0, w + 1.2, 0.28, d + 1.2, WOOD_D);
        for (const [ax, az] of [[-1, -1], [1, -1], [-1, 1], [1, 1]] as const) m.box(ax * (w / 2 + 0.2), -2.6, az * (d / 2 + 0.2), 0.28, 3.8, 0.28, mul3(WOOD_D, 0.8));
        this.house(p.x, p.z, rot, w, d, h, this.pick(walls), this.pick(roofs), { baseY: 1.48, flat: this.rnd() < 0.4, win: [mul3(rgb('#ff9a52'), 1.5)], lit: 0.6 });
        const back = this.P(this.rF - 2.5, b);
        this.seg(p.x, p.z, back.x, back.z, 1.4, WOOD_D, 1.12);
      } else {
        if (this.H(p.x, p.z) < 1.2) continue;
        this.house(p.x, p.z, rot, w, d, h, this.pick(walls), this.pick(roofs), { flat: this.rnd() < 0.35, win: [mul3(rgb('#ff9a52'), 1.5)], lit: 0.6, chimney: i % 4 === 1 });
      }
      if (i % 2 === 0) {
        const lx = p.x + Math.cos(p.ang) * (d / 2 + 0.8), lz = p.z + Math.sin(p.ang) * (d / 2 + 0.8);
        const ly = (over ? 1.48 : this.H(lx, lz)) + 3.4;
        m.at(lx, ly - 3.4, lz).fx({}); m.box(0, -0.5, 0, 0.14, 4.2, 0.14, WOOD_D);
        poles.push([lx, ly, lz]);
      }
    }
    // strings of red lanterns between the poles
    for (let i = 0; i < poles.length - 1; i++) {
      const a = poles[i], b = poles[i + 1];
      if (Math.hypot(a[0] - b[0], a[2] - b[2]) > 16) continue;
      for (let k = 0; k <= 3; k++) {
        const u = k / 3;
        const sag = Math.sin(u * Math.PI) * 0.9;
        lantern(lerp(a[0], b[0], u), lerp(a[1], b[1], u) - sag + 0.2, lerp(a[2], b[2], u), k === 0 || k === 3 ? 2.6 : 2.0);
      }
      m.at(0, 0, 0).fx({});
      m.quad([a[0], a[1] + 0.25, a[2]], [b[0], b[1] + 0.25, b[2]], [b[0], b[1] + 0.18, b[2]], [a[0], a[1] + 0.18, a[2]], rgb('#2a2226'));
    }
    // the wreck that became a tavern
    const wk = this.P(this.rF - 9, -19);
    const wy = this.H(wk.x, wk.z) - 0.8;
    const HULL = rgb('#4a3a34');
    m.at(wk.x, wy, wk.z, this.rot(wk.ang) + 1.1).fx({ lamp: 0.4 });
    m.box(0, 0, 0, 5.4, 3.6, 12, HULL);
    m.quad([-2.7, 0, 6], [0, 0.6, 10.5], [0, 4.6, 11.4], [-2.7, 3.6, 6], HULL); m.quad([2.7, 0, 6], [2.7, 3.6, 6], [0, 4.6, 11.4], [0, 0.6, 10.5], mul3(HULL, 0.9));
    m.tri(-2.7, 3.6, 6, 0, 4.6, 11.4, 2.7, 3.6, 6, WOOD);
    m.box(0, 3.6, -2, 5.8, 0.3, 8.4, WOOD); m.box(0, 3.9, -3.4, 4.4, 2.3, 4.6, rgb('#6e584a'));
    m.gable(0, 6.2, -3.4, 5, 1.4, 5.2, rgb('#7a3a2e'), 'z');
    m.box(0.3, 3.9, 2.4, 0.4, 8.5, 0.4, WOOD_D); m.box(0.3, 9.4, 2.4, 4.4, 0.25, 0.25, WOOD_D);
    m.fx({ glow: 1 });
    for (let i = -2; i <= 2; i++) { m.quad([2.74, 1.7, i * 2], [2.74, 1.7, i * 2 + 0.6], [2.74, 2.4, i * 2 + 0.6], [2.74, 2.4, i * 2], mul3(rgb('#ff9a52'), 1.6)); m.quad([-2.74, 1.7, i * 2], [-2.74, 1.7, i * 2 + 0.6], [-2.74, 2.4, i * 2 + 0.6], [-2.74, 2.4, i * 2], mul3(rgb('#ff9a52'), 1.6)); }
    m.fx({});
    lantern(wk.x, wy + 9, wk.z, 3.2);
    this.flag(wk.x + 1, wy + 9, wk.z + 1, 4.6, 5, 1.6, rgb('#7a1f1f'));
    // watchtower with a brazier
    const wt = this.P(this.rF - 3, 26);
    const ty = Math.max(1, this.H(wt.x, wt.z));
    m.at(wt.x, ty - 0.5, wt.z, 0.4).fx({});
    for (const [ax, az] of [[-1.3, -1.3], [1.3, -1.3], [-1.3, 1.3], [1.3, 1.3]] as const) m.box(ax, 0, az, 0.34, 10.5, 0.34, WOOD_D);
    m.box(0, 5, 0, 3, 0.2, 0.2, WOOD_D); m.box(0, 5, 1.3, 3, 0.2, 0.2, WOOD_D); m.box(0, 10.3, 0, 4, 0.3, 4, WOOD);
    m.pyramid(0, 12.6, 0, 4.6, 1.6, 4.6, rgb('#3a3236'));
    for (const [ax, az] of [[-1.7, -1.7], [1.7, -1.7], [-1.7, 1.7], [1.7, 1.7]] as const) m.box(ax, 10.6, az, 0.2, 2, 0.2, WOOD_D);
    m.fx({ glow: 0.45 }); m.box(0, 10.7, 0, 0.9, 0.7, 0.9, mul3(rgb('#ff7a2a'), 3)); m.fx({});
    this.s.light(wt.x, ty + 11.2, wt.z, rgb('#ff8a3a'), 5.5, 0.6);
    this.s.ambient(3, wt.x, ty + 11.4, wt.z, rgb('#ffa040'), 0.8, 5, 0.5);
    // two crooked piers
    for (const b0 of [-6, 11]) {
      let p0 = this.P(this.rF - 2, b0);
      let ang = this.fa + b0 / this.rF;
      for (let i = 0; i < 2; i++) {
        ang += (i ? -0.4 : 0.22) * (b0 < 0 ? 1 : -1);
        const L = 9.5 - i * 1.5;
        const p1 = { x: p0.x + Math.cos(ang) * L, z: p0.z + Math.sin(ang) * L, ang };
        this.seg(p0.x, p0.z, p1.x, p1.z, 2.3, WOOD_D, 1.0);
        p0 = p1;
      }
      m.at(p0.x, 0, p0.z).fx({}); m.box(0, 0.9, 0, 0.16, 3.4, 0.16, WOOD_D);
      lantern(p0.x, 4.2, p0.z, 2.8);
    }
    for (let i = 0; i < 4; i++) { const p = this.P(this.rF - 12 - i * 2, -30 + i * 20); this.flag(p.x, this.H(p.x, p.z), p.z, 6, 4.4, 1.5, i % 2 ? rgb('#7a1f1f') : rgb('#2a2226')); }
    this.s.ambient(1, wk.x, wy + 8, wk.z, rgb('#8a8088'), 2, 3, 0.4);
    this.fireflies(8, 28, rgb('#ff9a70'));
    return 16;
  }

  // ---- The Sunken Bell: a lair in the mist --------------------------------------------------
  bell(): number {
    const m = this.m;
    const STONEG = rgb('#71827c'), STONEG_D = rgb('#56665f');
    const GREEN = rgb('#6dffc0');
    const GLOW = mul3(GREEN, 1.8);
    // drowned chapel in the cove
    const ch = this.P(this.rF + 7.5, -5);
    const rot = this.rot(ch.ang) + 0.5;
    m.at(ch.x, 0, ch.z, rot).fx({});
    m.box(0, -3, 0, 6.4, 6.6, 12, STONEG);
    m.gable(0, 3.6, -3.2, 7, 3.4, 5.6, rgb('#34454a'), 'z', STONEG);
    m.tri(-3.2, 3.6, 6, 3.2, 3.6, 6, 0, 6.8, 6, STONEG_D);       // surviving east gable
    m.box(-3.0, 3.6, 2.5, 0.5, 1.6, 5, STONEG_D);                  // ragged wall tops
    m.box(3.0, 3.6, 1.2, 0.5, 0.9, 3, STONEG_D);
    m.fx({ glow: 1 });
    for (let i = -2; i <= 2; i++) {
      for (const s of [-1, 1]) {
        if ((i + s + 5) % 3 === 0) continue;
        m.quad([s * 3.24, 0.5, i * 2.2 - 0.3], [s * 3.24, 0.5, i * 2.2 + 0.3], [s * 3.24, 2.5, i * 2.2 + 0.3], [s * 3.24, 2.5, i * 2.2 - 0.3], GLOW);
        m.tri(s * 3.24, 2.5, i * 2.2 - 0.3, s * 3.24, 2.5, i * 2.2 + 0.3, s * 3.24, 3.1, i * 2.2, GLOW);
      }
    }
    m.fx({});
    // leaning bell tower
    let lean = 0;
    for (let i = 0; i < 5; i++) {
      m.box(lean, -3 + i * 3.2, 8.2, 3.6 - i * 0.12, 3.2, 3.6 - i * 0.12, i % 2 ? STONEG : mul3(STONEG, 0.92));
      lean += 0.3;
    }
    const ty = 13;
    for (const [ax, az] of [[-1.3, -1.3], [1.3, -1.3], [-1.3, 1.3], [1.3, 1.3]] as const) m.box(lean + ax, ty, 8.2 + az, 0.5, 3, 0.5, STONEG_D);
    m.pyramid(lean + 0.2, ty + 3, 8.2, 4.2, 4.4, 4.2, rgb('#2c4a4c'));
    m.lathe(lean, ty + 0.9, 8.2, [[1.0, 0], [0.9, 0.7], [0.45, 1.4], [0, 1.6]], 7, [rgb('#7a9a6a'), rgb('#8aa878'), rgb('#6a8a60'), rgb('#6a8a60')]);
    m.fx({ glow: 0.45 }); m.box(lean, ty + 0.2, 8.2, 0.7, 0.7, 0.7, mul3(GREEN, 3)); m.fx({});
    const c = Math.cos(rot), s = Math.sin(rot);
    const bx = ch.x + lean * c + 8.2 * s, bz = ch.z - lean * s + 8.2 * c;
    this.s.light(bx, ty + 1.2, bz, GREEN, 9, 0.5, 0.35);
    this.s.light(ch.x, 2, ch.z, GREEN, 6, 0.4, 0.5);
    // broken colonnade and the lanterns that mark the way in
    for (let i = 0; i < 6; i++) {
      const p = this.P(this.rF + 4 + i * 2.2, 9 + i * 1.4);
      const h = 2.2 + ((i * 7) % 4) * 0.9;
      m.at(p.x, 0, p.z).fx({});
      m.lathe(0, -2.5, 0, [[0.7, 0], [0.55, h + 2.5], [0.8, h + 2.5], [0.8, h + 2.9]], 6, [STONEG_D, STONEG, STONEG, STONEG]);
      if (i % 2 === 0) { m.fx({ glow: 1 }); m.box(0, h + 3.0, 0, 0.4, 0.5, 0.4, GLOW); m.fx({}); this.s.light(p.x, h + 3.3, p.z, GREEN, 3, 0.5); }
    }
    for (let i = 0; i < 4; i++) {
      const p = this.P(this.R - 6 + i * 4.2, -9 + i * 2.5 + (i % 2) * 4);
      m.at(p.x, 0, p.z).fx({});
      m.box(0, -2.5, 0, 0.2, 5.6, 0.2, WOOD_D);
      m.fx({ glow: 1 }); m.box(0, 3.1, 0, 0.36, 0.46, 0.36, GLOW); m.fx({});
      this.s.light(p.x, 3.4, p.z, GREEN, 2.8, 0.5);
    }
    // hidden huts
    for (let i = 0; i < 4; i++) {
      const p = this.P(this.rF - 5 - (i % 2) * 5, (i - 1.5) * 6);
      if (this.H(p.x, p.z) < 1.2) continue;
      this.house(p.x, p.z, this.rot(p.ang) + this.rr(-0.4, 0.4), 3.6, 3.2, 2.3, rgb('#3e4a4a'), rgb('#26343a'), { win: [mul3(GREEN, 1.2)], lit: 0.5, steep: true });
    }
    this.pier(4, -2, 2.2, rgb('#4a4a44'), null);
    // mist that never quite lifts
    for (let i = 0; i < 9; i++) {
      const a = this.fa + (i - 4) * 0.42;
      const r = this.R * (0.8 + this.rnd() * 0.6);
      this.s.puff(this.sh.cx + Math.cos(a) * r, 5 + this.rnd() * 9, this.sh.cz + Math.sin(a) * r, 34 + this.rnd() * 22, 0.3 + this.rnd() * 0.12);
    }
    this.s.ambient(0, ch.x, 3, ch.z, GREEN, 1.1, Math.round(16 * this.detail), 22);
    return 21;
  }
  // ---- a new landing on a shore that was empty when the chronicle opened ---------------------
  // A handful of huts, one pier and whatever the settlers came for. It grows like any town (grow()).
  landing(o: { walls: RGB[]; roofs: RGB[]; hulls: RGB[]; heap: RGB; cairn?: boolean; pans?: boolean; fields?: boolean; lamps?: boolean }): number {
    const m = this.m;
    const st: Style = { walls: o.walls, roofs: o.roofs, rows: 2, gap: 6.2, half: 10.5, w: [3.2, 4.1], h: [2.0, 2.7], steep: true, density: 0.85 };
    this.rows(st);
    this.pier(1.5, 6, 2.2, WOOD_L);
    // crates and sacks by the pier head, and what the place sells heaped beside them
    const q = this.P(this.rF - 3.2, -3.5);
    const qy = Math.max(0.6, this.H(q.x, q.z));
    m.at(q.x, qy, q.z, this.rot(q.ang) + 0.3).fx({});
    m.box(0, 0, 0, 1.1, 0.9, 1.1, WOOD); m.box(1.3, 0, 0.2, 0.9, 0.7, 0.9, WOOD_L); m.box(0.5, 0.9, 0.1, 0.8, 0.6, 0.8, WOOD_D);
    this.heap(q.x + Math.cos(q.ang + 1.57) * 3.2, q.z + Math.sin(q.ang + 1.57) * 3.2, 1.5, o.heap);
    // boats: one pulled up, two at anchor
    for (let i = 0; i < 3; i++) {
      const a = this.fa + (i - 1) * 0.34 + 0.12;
      const rc = this.sh.coastR(a);
      const beached = i === 0;
      const r = beached ? rc - 1.4 : rc + 5 + this.rnd() * 5;
      const x = this.sh.cx + Math.cos(a) * r, z = this.sh.cz + Math.sin(a) * r;
      this.boat(x, beached ? this.H(x, z) + 0.05 : -0.05, z, this.rot(a) + this.rr(-0.6, 0.6), this.pick(o.hulls), 1.05);
    }
    if (o.cairn) {
      // the old luck-cairn the place is named for, with a tin lamp on top
      const c = this.P(this.rT - 7, 9);
      const y = this.H(c.x, c.z);
      m.at(c.x, y - 0.3, c.z).fx({});
      m.lathe(0, 0, 0, [[1.9, 0], [1.5, 1.6], [1.0, 3.0], [0.55, 4.2], [0.3, 4.6]], 6, [STONE_D, STONE, STONE_D, STONE, STONE]);
      m.fx({ glow: 1 }); m.box(0, 4.6, 0, 0.45, 0.55, 0.45, mul3(WARM_L, 1.6)); m.fx({});
      // smokehouse
      const h = this.P(this.rF - 12, -9);
      if (this.H(h.x, h.z) > 1.3) this.house(h.x, h.z, this.rot(h.ang), 3.0, 3.0, 3.4, rgb('#5c5650'), rgb('#3a3632'), { steep: true, chimney: true, lit: 0.3 });
    }
    if (o.pans) {
      // salt pans on the flat by the water, with white heaps along their edges
      for (let i = 0; i < 6; i++) {
        const p = this.P(this.rF - 4 - (i % 2) * 4.6, -15 - Math.floor(i / 2) * 5.2);
        const y = this.H(p.x, p.z);
        if (y < 0.5 || y > 3.2) continue;
        m.at(p.x, y + 0.06, p.z, this.rot(p.ang)).fx({});
        m.box(0, 0, 0, 4.2, 0.12, 4.4, rgb('#cfe4ea'), rgb('#eef6f8'));
        m.box(0, 0, 2.3, 4.4, 0.3, 0.3, STONE);
        if (i % 2 === 0) this.heap(p.x + Math.cos(p.ang) * 2.6, p.z + Math.sin(p.ang) * 2.6, 0.9, rgb('#f6f6f2'));
      }
    }
    if (o.fields) {
      // the first ploughed strips behind the huts
      const cols = [rgb('#b89a52'), rgb('#8fa85a'), rgb('#d2bc64'), rgb('#7a9a50')];
      for (let i = 0; i < 4; i++) for (let j = 0; j < 3; j++) {
        const p = this.P(this.rT - 6 - j * 3.6, (i - 1.5) * 4.4 + 15);
        const y = this.H(p.x, p.z);
        if (y < 1.4 || Math.hypot(p.x - this.port.town.x, p.z - this.port.town.y) < 7) continue;
        m.at(p.x, y + 0.1, p.z, this.rot(p.ang)).fx({ veg: 0.25, sway: 0.05 });
        m.box(0, 0, 0, 3.9, 0.45, 3.2, cols[(i + j) % cols.length]);
      }
    }
    if (o.lamps) {
      // lamp poles for the night fishery, out on the bar
      for (let i = 0; i < 5; i++) {
        const a = this.fa + (i - 2) * 0.3 - 0.9;
        const r = this.sh.coastR(a) + 3 + (i % 2) * 3;
        const x = this.sh.cx + Math.cos(a) * r, z = this.sh.cz + Math.sin(a) * r;
        m.at(x, 0, z).fx({});
        m.box(0, -2, 0, 0.18, 5.2, 0.18, WOOD_D);
        m.fx({ glow: 1 }); m.box(0, 3.2, 0, 0.4, 0.5, 0.4, mul3(rgb('#ffd890'), 1.7)); m.fx({});
      }
    }
    return 10;
  }
}

const QUIET: Sinks = { light() {}, ambient() {}, gulls() {}, puff() {}, beacon() {} };

/**
 * Builds a harbour town into `m`. If `growth` meshers are given, the extra quarters the town
 * gains at one, two, three... ranks above its founding size are built into them (one each),
 * to be shown later when the simulation says the town has grown.
 */
export function buildTown(m: Mesher, sh: Shape, sinks: Sinks, detail: number, growth: Mesher[] = []): PortInfo {
  // a shore that starts empty gets no fixed lights or smoke: those cannot be hidden while nobody lives there
  const t = new Town(m, sh, sh.port?.frontier ? QUIET : sinks, detail);
  const info = t.build();
  m.at(0, 0, 0).fx({});
  t.s = QUIET;
  growth.forEach((gm, i) => {
    t.m = gm;
    t.grow(i + 1);
    gm.at(0, 0, 0).fx({});
  });
  return info;
}

// keep tree helpers reachable for other modules that decorate islands
export { bush, treeRound, clamp, mix3 };
