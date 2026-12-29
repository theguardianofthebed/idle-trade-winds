// ---------------------------------------------------------------------------
// Ships: procedural hulls & rigs per kind / faction, bobbing, heeling, wakes,
// lanterns, mooring offsets and the sinking animation.
// ---------------------------------------------------------------------------
import * as THREE from 'three';
import { TICK } from '../sim/chronicle';
import { FACTION, PORT } from '../sim/data';
import { flagHouse } from '../sim/flag';
import { wantedOf } from '../sim/infamy';
import type { DesignId, Ship, World } from '../sim/types';
import { isDesign } from '../sim/yard';
import { FOG_GLSL, U, swell, type Env } from './env';
import { BERTH_REACH, BERTH_SLOTS, berthPose, berthWeight, glideLimit, glideStep } from './berth';
import { GlowPoints, premultiplied } from './points';
import { Mesher, angDiff, clamp, hashStr, lerp, mix3, mul3, rgb, smooth, type RGB } from './util';

interface HullSpec { L: number; B: number; D: number; K: number; sheer: number; sternRise: number; transom: number; bowPow: number; rake: number }

function hull(m: Mesher, sp: HullSpec, cKeel: RGB, cHull: RGB, cStripe: RGB, cDeck: RGB) {
  const n = 10;
  const st: { x: number; xt: number; w: number; dk: number; ky: number }[] = [];
  for (let i = 0; i <= n; i++) {
    const u = i / n;
    const x = -sp.L / 2 + u * sp.L;
    let w = u < 0.36 ? lerp(sp.transom, 1, smooth(0, 0.36, u)) : Math.pow(Math.max(0, Math.cos(((u - 0.36) / 0.64) * Math.PI * 0.5)), sp.bowPow);
    w = Math.max(w, 0.015) * sp.B;
    const dk = sp.D + sp.sheer * (2 * u - 1) ** 2 + sp.sternRise * smooth(0.42, 0, u);
    const ky = -sp.K * (1 - smooth(0.7, 1, u) * 0.85);
    st.push({ x, xt: x + sp.rake * smooth(0.55, 1, u), w, dk, ky });
  }
  const rail = 0.42;
  for (let i = 0; i < n; i++) {
    const a = st[i], b = st[i + 1];
    for (const s of [-1, 1]) {
      const a0 = [a.x, a.ky, 0], a1 = [a.x, a.ky * 0.15, s * a.w * 0.88], a2 = [a.xt, a.dk, s * a.w], a3 = [a.xt, a.dk + rail, s * a.w * 1.03];
      const b0 = [b.x, b.ky, 0], b1 = [b.x, b.ky * 0.15, s * b.w * 0.88], b2 = [b.xt, b.dk, s * b.w], b3 = [b.xt, b.dk + rail, s * b.w * 1.03];
      m.quad(a0, b0, b1, a1, cKeel, 0.8, 0.8, 1, 1);
      m.quad(a1, b1, b2, a2, cHull, 0.86, 0.86, 1.04, 1.04);
      m.quad(a2, b2, b3, a3, cStripe);
    }
    m.quad([a.xt, a.dk + 0.02, -a.w], [b.xt, b.dk + 0.02, -b.w], [b.xt, b.dk + 0.02, b.w], [a.xt, a.dk + 0.02, a.w], cDeck);
  }
  const a = st[0];
  m.quad([a.x, a.ky * 0.15, -a.w * 0.88], [a.x, a.ky * 0.15, a.w * 0.88], [a.xt, a.dk + rail, a.w * 1.03], [a.xt, a.dk + rail, -a.w * 1.03], mul3(cHull, 0.9));
  m.tri(a.x, a.ky, 0, a.x, a.ky * 0.15, a.w * 0.88, a.x, a.ky * 0.15, -a.w * 0.88, cKeel);
  return st;
}

/** square sail hung from a yard; bellies forward and lets the wind push it */
function squareSail(m: Mesher, x: number, y0: number, y1: number, hw0: number, hw1: number, belly: number, col: RGB, band: RGB | null, skew = 0.18) {
  const nu = 4, nv = 3;
  const pt = (i: number, j: number) => {
    const a = (i / nu) * 2 - 1, b = j / nv;
    const bulge = (1 - a * a) * Math.sin(Math.PI * clamp(b * 0.85 + 0.1));
    const z = a * lerp(hw0, hw1, b);
    return [x + belly * bulge + z * skew, lerp(y0, y1, b), z, bulge * 0.9] as const;
  };
  for (let j = 0; j < nv; j++) {
    const c = band && j === 1 ? band : col;
    for (let i = 0; i < nu; i++) {
      const p00 = pt(i, j), p10 = pt(i + 1, j), p11 = pt(i + 1, j + 1), p01 = pt(i, j + 1);
      const k0 = 0.9 + 0.1 * (j / nv), k1 = 0.9 + 0.1 * ((j + 1) / nv);
      m.tri(p00[0], p00[1], p00[2], p10[0], p10[1], p10[2], p11[0], p11[1], p11[2], c, c, c, k0, k0, k1, p00[3], p10[3], p11[3]);
      m.tri(p00[0], p00[1], p00[2], p11[0], p11[1], p11[2], p01[0], p01[1], p01[2], c, c, c, k0, k1, k1, p00[3], p11[3], p01[3]);
    }
  }
  // yard
  m.box(x + hw1 * 0 + 0.02, y1 - 0.08, 0, 0.16, 0.16, hw1 * 2.1, rgb('#5c4534'));
}

/** triangular (lateen / gaff / jib) sail between three points, with a soft belly */
function triSail(m: Mesher, A: readonly number[], B: readonly number[], C: readonly number[], belly: number, col: RGB, band: RGB | null) {
  const n = 3;
  const pt = (i: number, j: number) => {
    // i along A->C, j up toward B
    const a = i / n, b = j / n;
    const wa = 1 - a - b * (1 - a) , wc = a * (1 - b), wb = b;
    const bulge = Math.sin(Math.PI * clamp(a * 0.9 + 0.05)) * Math.sin(Math.PI * clamp(b * 0.8 + 0.1)) * (1 - b * 0.4);
    return [A[0] * wa + B[0] * wb + C[0] * wc, A[1] * wa + B[1] * wb + C[1] * wc, A[2] * wa + B[2] * wb + C[2] * wc + belly * bulge, bulge * 0.8] as const;
  };
  for (let j = 0; j < n; j++) {
    const c = band && j === 1 ? band : col;
    for (let i = 0; i < n; i++) {
      const p00 = pt(i, j), p10 = pt(i + 1, j), p11 = pt(i + 1, j + 1), p01 = pt(i, j + 1);
      m.tri(p00[0], p00[1], p00[2], p10[0], p10[1], p10[2], p11[0], p11[1], p11[2], c, c, c, 0.94, 0.94, 1, p00[3], p10[3], p11[3]);
      m.tri(p00[0], p00[1], p00[2], p11[0], p11[1], p11[2], p01[0], p01[1], p01[2], c, c, c, 0.94, 1, 1, p00[3], p11[3], p01[3]);
    }
  }
}

function pennant(m: Mesher, x: number, y: number, len: number, wid: number, col: RGB, col2?: RGB) {
  const n = 5;
  for (let i = 0; i < n; i++) {
    const u0 = i / n, u1 = (i + 1) / n;
    const x0 = x - u0 * len * 0.25, x1 = x - u1 * len * 0.25;
    const w0 = wid * (1 - u0 * 0.8), w1 = wid * (1 - u1 * 0.8);
    const s0 = u0 * len * 0.8, s1 = u1 * len * 0.8;
    const c = col2 && i % 2 ? col2 : col;
    m.tri(x0, y, 0, x1, y - (wid - w1) * 0.5, 0, x0, y - w0, 0, c, c, c, 1, 1, 1, s0, s1, s0);
    m.tri(x1, y - (wid - w1) * 0.5, 0, x1, y - (wid - w1) * 0.5 - w1, 0, x0, y - w0, 0, c, c, c, 1, 1, 1, s1, s1, s0);
  }
}

/**
 * A long streamer: it hangs — sagging more the farther from the pole — narrows to a point, and its far end is moved
 * most by the wind. (Drawn as a long `pennant` it stood out stiff as a spar: all of its length was sway, so that
 * every part of it moved as one.)
 */
function streamer(m: Mesher, x: number, y: number, len: number, wid: number, col: RGB, col2?: RGB) {
  const n = 10;
  const at = (u: number) => ({ x: x - u * len * 0.42, top: y - len * 0.2 * u * u, w: Math.max(0.1, wid * Math.pow(1 - u, 0.8)), s: Math.pow(u, 1.4) * len * 0.5 });
  for (let i = 0; i < n; i++) {
    const a = at(i / n), b = at((i + 1) / n);
    const c = col2 && i % 3 === 2 ? col2 : col;
    m.tri(a.x, a.top, 0, b.x, b.top, 0, a.x, a.top - a.w, 0, c, c, c, 1, 1, 1, a.s, b.s, a.s);
    m.tri(b.x, b.top, 0, b.x, b.top - b.w, 0, a.x, a.top - a.w, 0, c, c, c, 1, 1, 1, b.s, b.s, a.s);
  }
}

const MAST = rgb('#6b5240');
const WARMWIN = mul3(rgb('#ffcf7a'), 1.6);

/** the yard's designs that are drawn as ships of their own (the plain trader is the ship every house sails) */
export type Drawn = Exclude<DesignId, 'trader'>;

/**
 * What one ship is drawn as: 'pirate', 'guardian', a merchant by the size of its hold ('merchant0'..'merchant2') —
 * or, for one of the player's ships built to another design than the plain trader's, that design: a broad hauler
 * is a broad ship and a runner a tall-rigged one however far their holds have been widened since (sim/yard.ts).
 * The shape says which design it is, as the shipyard's name for it does; it says no figure.
 * A pirate with a price on the captain's head (sim/infamy.ts) is 'wanted': the same hull under blood-red sails and
 * a long red streamer, from the day the price is cried to the day the tale ends — she is no stronger for it.
 */
export function shipShape(s: Ship): string {
  if (s.kind === 'pirate' && wantedOf(s)) return WANTED_SHAPE;
  if (s.kind !== 'merchant') return s.kind;
  const d = s.own?.design;
  if (d && d !== 'trader' && isDesign(d)) return d;
  return `merchant${s.capacity < 55 ? 0 : s.capacity < 84 ? 1 : 2}`;
}

/** the shape of a pirate ship whose captain has a price on his head */
export const WANTED_SHAPE = 'wanted';
/** the red such a ship wears on her sails, her streamer and her stern lantern */
export const WANTED_RED = '#d6322a';

const WOODS = ['#8a5c3c', '#7a5236', '#96684a'];
const CRATES = ['#b8946a', '#9a7450'];

/** the stern lantern on its post, and where its glow sits */
function sternLantern(m: Mesher, sx: number, sdk: number): [number, number, number] {
  m.box(sx + 0.3, sdk + 1.4, 0, 0.1, 1.0, 0.1, MAST);
  m.fx({ glow: 1 }); m.box(sx + 0.3, sdk + 2.35, 0, 0.36, 0.46, 0.36, WARMWIN); m.fx({});
  return [sx + 0.2, sdk + 2.6, 0];
}

/** lit windows across the stern of a cabin `cw` wide */
function sternWindows(m: Mesher, sx: number, sdk: number, cw: number, n = 2) {
  m.fx({ glow: 1 });
  for (let i = 0; i < n; i++) {
    const z = n === 1 ? 0 : lerp(-cw * 0.28, cw * 0.28, i / (n - 1));
    m.quad([sx + 0.3, sdk + 0.35, z - 0.26], [sx + 0.3, sdk + 0.35, z + 0.26], [sx + 0.3, sdk + 0.95, z + 0.26], [sx + 0.3, sdk + 0.95, z - 0.26], WARMWIN);
  }
  m.fx({});
}

/**
 * One of the player's ships that is not a plain trader. Each is known from far off by its outline:
 *  - hauler: broad and low, bluff-bowed, pale timbers, the deck heaped with cargo under two short masts;
 *  - runner: long and narrow with a sharp raking bow, three tall masts of narrow sails and two jibs;
 *  - stout:  short, high-sided and dark, a castle at either end, a fighting top on a thick mast.
 * The house's colours (stripe, sail, pennant) are worn as on any merchant: whose ship it is reads as before.
 */
function buildDesign(m: Mesher, design: Drawn, factionId: string): { L: number; lantern: [number, number, number] } {
  const f = FACTION[factionId];
  const fc = rgb(f.color), fa = rgb(f.accent), fs = rgb(f.sail);
  const wood0 = rgb(WOODS[hashStr(factionId) % 3]);
  const deck = rgb('#c9a878');
  const crate = [rgb(CRATES[0]), fa, rgb(CRATES[1])];
  if (design === 'hauler') {
    const L = 17, B = 3.3, D = 1.35;
    const wood = mix3(wood0, rgb('#c9a878'), 0.4);
    const st = hull(m, { L, B, D, K: 1.3, sheer: 0.3, sternRise: 0.75, transom: 0.9, bowPow: 0.42, rake: 0.45 }, mul3(wood, 0.55), wood, fc, deck);
    const sx = -L / 2, sdk = st[1].dk;
    // a low cabin right across the stern
    const cw = B * 1.65, cl = 2.7;
    m.box(sx + cl / 2 + 0.35, sdk - 0.1, 0, cl, 1.05, cw, mix3(wood, fa, 0.35), fc);
    sternWindows(m, sx, sdk, cw, 3);
    // the long open deck: a row of crates along either rail and a tall heap of bales down the middle
    for (let i = 0; i < 6; i++) {
      const x = -4.3 + i * 1.5;
      for (const sd of [-1, 1]) m.box(x + (sd > 0 ? 0.3 : 0), D + 0.02, sd * B * 0.52, 1.05, 0.75, 1.05, crate[(i + (sd > 0 ? 1 : 0)) % 3]);
      if (i !== 1 && i !== 4) m.box(x + 0.15, D + 0.02, 0, 1.2, i % 2 ? 1.35 : 1.05, 1.3, crate[(i + 2) % 3]);
    }
    // two short masts, one broad sail on each
    const masts: [number, number][] = [[-2.05, 9.4], [3.95, 8.6]];
    for (const [mx, mh] of masts) {
      m.box(mx, D, 0, 0.28, mh, 0.28, MAST);
      squareSail(m, mx + 0.3, D + 2.3, D + mh - 0.9, B * 1.5, B * 1.25, 1.1, fs, fc);
    }
    const bowX = L / 2 + 0.4;
    m.box(bowX - 0.5, st[9].dk + 0.5, 0, 2.0, 0.16, 0.16, MAST);
    triSail(m, [bowX + 0.4, st[9].dk + 0.7, 0], [4.15, D + 7.2, 0], [4.9, D + 2.4, 0.5], 0.5, mix3(fs, fa, 0.3), null);
    pennant(m, masts[0][0], D + masts[0][1] + 0.9, 3.6, 0.9, fc, fa);
    m.box(masts[0][0], D + masts[0][1], 0, 0.1, 1.0, 0.1, MAST);
    return { L, lantern: sternLantern(m, sx, sdk) };
  }
  if (design === 'runner') {
    const L = 18, B = 1.95, D = 1.15;
    const st = hull(m, { L, B, D, K: 1.6, sheer: 0.45, sternRise: 0.55, transom: 0.5, bowPow: 1.0, rake: 1.9 }, mul3(wood0, 0.5), wood0, fc, deck);
    const sx = -L / 2, sdk = st[1].dk;
    // a low deckhouse aft, and little else on a deck kept clear for the hands
    m.box(sx + 2.6, sdk - 0.1, 0, 2.6, 0.8, B * 1.2, mix3(wood0, fa, 0.35), fc);
    sternWindows(m, sx + 1.0, sdk - 0.05, B * 1.2, 1);
    m.box(1.6, D + 0.02, 0, 0.9, 0.6, 0.9, crate[0]);
    // three tall masts, three narrow sails on each of the forward two
    const fore = L * 0.25, main = -0.4, miz = -L * 0.29;
    const tall: [number, number][] = [[main, 14.6], [fore, 12.6]];
    for (const [mx, mh] of tall) {
      m.box(mx, D, 0, 0.24, mh, 0.24, MAST);
      const y0 = D + 1.7, span = mh - 2.4;
      squareSail(m, mx + 0.3, y0, y0 + span * 0.4, B * 1.7, B * 1.45, 0.9, fs, mx === main ? fc : null);
      squareSail(m, mx + 0.3, y0 + span * 0.43, y0 + span * 0.74, B * 1.4, B * 1.1, 0.75, fs, null);
      squareSail(m, mx + 0.3, y0 + span * 0.77, y0 + span, B * 1.05, B * 0.78, 0.6, fs, mx === main ? null : fc);
    }
    m.box(miz, sdk + 0.6, 0, 0.2, 9.6, 0.2, MAST);
    triSail(m, [miz + 0.1, sdk + 1.6, 0], [miz + 0.1, sdk + 9.6, 0], [miz - 4.0, sdk + 2.2, 1.2], 0.7, fs, fc);
    // a long bowsprit and two jibs
    const bowX = L / 2 + 1.9;
    m.box(bowX - 1.6, st[9].dk + 0.5, 0, 4.4, 0.16, 0.16, MAST);
    const jib = mix3(fs, fa, 0.3);
    triSail(m, [bowX + 0.5, st[9].dk + 0.7, 0], [fore + 0.2, D + 11.6, 0], [fore + 1.0, D + 2.2, 0.5], 0.6, jib, null);
    triSail(m, [bowX - 1.6, st[9].dk + 0.7, 0], [fore + 0.2, D + 8.4, 0], [fore + 0.9, D + 2.0, -0.5], 0.5, jib, null);
    pennant(m, main, D + 14.6 + 1.0, 6.0, 0.8, fc, fa);
    m.box(main, D + 14.6, 0, 0.1, 1.1, 0.1, MAST);
    return { L, lantern: sternLantern(m, sx, sdk) };
  }
  // stout
  const L = 13.6, B = 2.9, D = 2.0;
  const oak = mix3(wood0, rgb('#33241b'), 0.55);
  const iron = rgb('#2c2a2e');
  const st = hull(m, { L, B, D, K: 1.8, sheer: 0.7, sternRise: 1.5, transom: 0.82, bowPow: 0.5, rake: 0.6 }, mul3(oak, 0.55), oak, fc, rgb('#a98a62'));
  const sx = -L / 2, sdk = st[1].dk;
  // a tall castle aft with a walk round its top, a lower one over the bow
  const cw = B * 1.62, cl = L * 0.27;
  m.box(sx + cl / 2 + 0.35, sdk - 0.1, 0, cl, 1.9, cw, mix3(oak, fa, 0.3), fc);
  for (const cx of [sx + 0.55, sx + cl + 0.15]) for (const cz of [-cw / 2 + 0.2, cw / 2 - 0.2]) m.box(cx, sdk + 1.8, cz, 0.4, 0.55, 0.4, oak);
  sternWindows(m, sx, sdk + 0.3, cw, 2);
  const fx0 = L * 0.3;
  m.box(fx0, st[8].dk - 0.1, 0, L * 0.17, 1.0, B * 1.05, mix3(oak, fa, 0.3), fc);
  // heavy timbers: a dark wale along either side
  for (const sd of [-1, 1]) m.box(0.2, D - 0.75, sd * (B * 0.985), L * 0.5, 0.3, 0.22, iron);
  m.box(0.6, D + 0.02, 0, 1.0, 0.7, 1.0, crate[0]);
  m.box(1.9, D + 0.02, 0.5, 0.9, 0.7, 0.9, crate[1]);
  // two thick masts, a fighting top on the main
  const mainX = -0.9, mainH = 10.6;
  m.box(mainX, D, 0, 0.38, mainH, 0.38, MAST);
  squareSail(m, mainX + 0.35, D + 1.9, D + 6.3, B * 1.5, B * 1.3, 1.0, fs, fc);
  m.box(mainX, D + 6.75, 0, 1.15, 0.3, 1.15, mul3(MAST, 0.85));
  squareSail(m, mainX + 0.35, D + 7.3, D + mainH - 0.7, B * 1.0, B * 0.8, 0.7, fs, null);
  const foreX = L * 0.24, foreH = 7.6;
  m.box(foreX, st[8].dk + 0.8, 0, 0.3, foreH, 0.3, MAST);
  squareSail(m, foreX + 0.35, st[8].dk + 2.2, st[8].dk + foreH, B * 1.2, B * 1.0, 0.85, fs, null);
  m.box(L / 2 + 0.3, st[9].dk + 0.5, 0, 1.8, 0.2, 0.2, MAST);
  pennant(m, mainX, D + mainH + 0.9, 3.8, 1.0, fc, fa);
  m.box(mainX, D + mainH, 0, 0.1, 1.0, 0.1, MAST);
  return { L, lantern: sternLantern(m, sx, sdk + 0.3) };
}

export interface ShipGeo { geo: THREE.BufferGeometry; lantern: [number, number, number]; lanternCol: RGB; len: number; /** how high the tallest thing aboard stands over the water, in the model's own measure (the name pennant floats over it: pings.ts) */ top: number }

function buildShip(kind: Ship['kind'], factionId: string, cls: number, design: Drawn | null = null, wanted = false): ShipGeo {
  const f = FACTION[factionId];
  const m = new Mesher();
  m.grad = 0.6;
  const fc = rgb(f.color), fa = rgb(f.accent), fs = rgb(f.sail);
  let lantern: [number, number, number] = [0, 3, 0];
  let lanternCol: RGB = rgb('#ffcf7a');
  let L = 14;
  if (kind === 'merchant' && design) {
    ({ L, lantern } = buildDesign(m, design, factionId));
  } else if (kind === 'merchant') {
    const big = cls === 2, small = cls === 0;
    L = small ? 11.5 : big ? 16.5 : 14;
    const B = small ? 2.0 : big ? 3.0 : 2.55;
    const D = small ? 1.25 : 1.6;
    const woods = [rgb('#8a5c3c'), rgb('#7a5236'), rgb('#96684a')];
    const wood = woods[hashStr(factionId) % 3];
    const st = hull(m, { L, B, D, K: 1.5, sheer: 0.55, sternRise: small ? 0.5 : 1.3, transom: 0.72, bowPow: 0.62, rake: 0.9 }, mul3(wood, 0.55), wood, fc, rgb('#c9a878'));
    const sx = -L / 2;
    const sdk = st[1].dk;
    // stern castle
    const cw = B * 1.55, cl = L * 0.2;
    m.box(sx + cl / 2 + 0.35, sdk - 0.1, 0, cl, small ? 1.0 : 1.5, cw, mix3(wood, fa, 0.35), fc);
    m.fx({ glow: 1 });
    for (const z of [-cw * 0.25, cw * 0.25]) m.quad([sx + 0.3, sdk + 0.35, z - 0.28], [sx + 0.3, sdk + 0.35, z + 0.28], [sx + 0.3, sdk + 1.0, z + 0.28], [sx + 0.3, sdk + 1.0, z - 0.28], WARMWIN);
    for (const s of [-1, 1]) m.quad([sx + cl * 0.5, sdk + 0.4, s * (cw / 2 + 0.03)], [sx + cl * 0.5 + 0.5, sdk + 0.4, s * (cw / 2 + 0.03)], [sx + cl * 0.5 + 0.5, sdk + 0.95, s * (cw / 2 + 0.03)], [sx + cl * 0.5, sdk + 0.95, s * (cw / 2 + 0.03)], WARMWIN);
    m.fx({});
    // deck cargo
    const crate = [rgb('#b8946a'), fa, rgb('#9a7450')];
    for (let i = 0; i < (small ? 2 : 4); i++) m.box(-0.8 + i * 1.25 - (small ? 0 : 1), D + 0.02, (i % 2 ? 0.55 : -0.55) * (B * 0.5), 0.9, 0.7, 0.9, crate[i % 3]);
    // rig
    const mainX = small ? 0.4 : -0.3;
    const mainH = small ? 9.6 : big ? 13 : 11.6;
    m.box(mainX, D, 0, 0.26, mainH, 0.26, MAST);
    squareSail(m, mainX + 0.3, D + 1.5, D + (small ? 6.6 : 6.4), B * 1.55, B * 1.35, 1.0, fs, fc);
    if (!small) squareSail(m, mainX + 0.3, D + 6.9, D + mainH - 1.1, B * 1.25, B * 0.95, 0.8, fs, null);
    if (!small) {
      const foreX = L * 0.27, foreH = big ? 10.6 : 9.2;
      m.box(foreX, D + 0.2, 0, 0.22, foreH, 0.22, MAST);
      squareSail(m, foreX + 0.3, D + 1.8, D + (big ? 5.8 : foreH - 1.2), B * 1.3, B * 1.1, 0.9, fs, big ? fc : null);
      if (big) squareSail(m, foreX + 0.3, D + 6.2, D + foreH - 0.9, B * 1.05, B * 0.8, 0.7, fs, null);
    }
    if (big) {
      const mzX = -L * 0.3;
      m.box(mzX, sdk + 1.3, 0, 0.2, 7.2, 0.2, MAST);
      triSail(m, [mzX + 0.1, sdk + 2.2, 0], [mzX + 0.1, sdk + 8.2, 0], [mzX - 3.6, sdk + 2.8, 1.2], 0.7, fs, fc);
    }
    // jib to the bowsprit
    const bowX = L / 2 + 0.9;
    m.box(bowX - 0.6, st[9].dk + 0.5, 0, 2.6, 0.16, 0.16, MAST);
    const jx = small ? mainX : L * 0.27;
    const jh = small ? mainH : big ? 10.6 : 9.2;
    triSail(m, [bowX + 0.6, st[9].dk + 0.7, 0], [jx + 0.2, D + jh - 1.4, 0], [jx + 1.0, D + 2.2, 0.5], 0.6, mix3(fs, fa, 0.3), null);
    pennant(m, mainX, D + mainH + 0.9, 4.2, 0.9, fc, fa);
    m.box(mainX, D + mainH, 0, 0.1, 1.0, 0.1, MAST);
    lantern = [sx + 0.2, sdk + 2.6, 0];
    m.box(sx + 0.3, sdk + 1.4, 0, 0.1, 1.0, 0.1, MAST);
    m.fx({ glow: 1 }); m.box(sx + 0.3, sdk + 2.35, 0, 0.36, 0.46, 0.36, WARMWIN); m.fx({});
  } else if (kind === 'pirate') {
    L = 16;
    const B = 1.9, D = 1.0;
    const dark = rgb('#2b2327');
    const st = hull(m, { L, B, D, K: 1.25, sheer: 0.5, sternRise: 0.5, transom: 0.5, bowPow: 1.05, rake: 1.9 }, rgb('#17131a'), dark, fc, rgb('#4f4038'));
    const sx = -L / 2;
    m.box(sx + 1.9, st[1].dk - 0.1, 0, 2.6, 0.9, B * 1.3, rgb('#3a2e30'), mul3(fc, 0.7));
    const red = rgb(WANTED_RED);
    // (a wanted captain's sails are a scarlet no band's cloth is — the Ember Gulls' own sails are a dark red, and
    //  a red that was only a little redder could not be told from theirs: seen in the browser, 2026-12-27)
    const sail = wanted ? red : mix3(fs, rgb('#000000'), 0.05);
    const masts: [number, number][] = [[-2.6, 10.2], [2.9, 9.0]];
    for (const [mx, mh] of masts) {
      // raked mast: stacked segments leaning aft
      for (let i = 0; i < 4; i++) m.box(mx - i * 0.22, D + i * (mh / 4), 0, 0.24, mh / 4 + 0.05, 0.24, rgb('#3a2c28'));
      const top = mx - 0.9;
      triSail(m, [mx + 2.3, D + 1.3, -0.3], [top, D + mh - 0.2, 0], [mx - 4.4, D + 2.6, 1.5], 1.0, sail, wanted ? mul3(red, 0.8) : fc);
    }
    m.box(L / 2 + 1.2, st[9].dk + 0.45, 0, 3.6, 0.16, 0.16, rgb('#3a2c28'));
    triSail(m, [L / 2 + 2.8, st[9].dk + 0.6, 0], [2.9 - 0.7, D + 8.2, 0], [3.6, D + 1.9, 0.6], 0.6, sail, null);
    if (wanted) {
      // a streamer three times the length of a band's black pennant, on a taller pole: it is what is seen from far off
      m.box(-3.5, D + 11.6, 0, 0.12, 2.6, 0.12, rgb('#3a2c28'));
      streamer(m, -3.5, D + 12.9, 13, 1.7, mul3(red, 1.15), rgb('#141016'));
    } else pennant(m, -3.5, D + 10.9, 3.4, 1.0, rgb('#141016'), fc);
    lantern = [sx + 0.4, st[0].dk + 2.0, 0];
    lanternCol = wanted ? rgb('#ff5a48') : mix3(fc, rgb('#ffffff'), 0.1);
    m.box(sx + 0.5, st[0].dk + 0.4, 0, 0.1, 1.3, 0.1, rgb('#3a2c28'));
    m.fx({ glow: 1 }); m.box(sx + 0.5, st[0].dk + 1.7, 0, 0.36, 0.46, 0.36, mul3(lanternCol, 2)); m.fx({});
  } else {
    L = 15;
    const B = 1.8, D = 1.2;
    const white = rgb('#f1f4f9');
    const blue = rgb('#3f6fd0'), gold = rgb('#ecc45a');
    const st = hull(m, { L, B, D, K: 1.3, sheer: 0.4, sternRise: 0.45, transom: 0.55, bowPow: 0.95, rake: 1.5 }, blue, white, gold, rgb('#d9c8a8'));
    const sx = -L / 2;
    m.box(sx + 2.2, st[1].dk - 0.1, 0, 2.4, 0.95, B * 1.25, white, blue);
    m.box(-0.6, D, 0, 2.2, 0.8, 1.5, rgb('#e2e6ee'), blue);
    const mx = 1.0, mh = 13.2;
    m.box(mx, D, 0, 0.26, mh, 0.26, rgb('#d8cdb8'));
    // gaff mainsail + jib
    const sail = rgb('#ffffff');
    m.box(mx - 3.2, D + 1.75, 0.5, 6.4, 0.16, 0.16, rgb('#d8cdb8'));
    triSail(m, [mx - 0.1, D + 1.9, 0], [mx - 0.1, D + mh - 0.6, 0], [mx - 6.3, D + 2.1, 1.0], 0.9, sail, rgb('#8fb8ff'));
    m.box(L / 2 + 1.0, st[9].dk + 0.45, 0, 3.2, 0.16, 0.16, rgb('#d8cdb8'));
    triSail(m, [L / 2 + 2.4, st[9].dk + 0.6, 0], [mx + 0.2, D + mh - 1.6, 0], [mx + 1.0, D + 2.0, 0.6], 0.7, sail, null);
    pennant(m, mx, D + mh + 1.1, 6.2, 1.1, blue, gold);
    m.box(mx, D + mh, 0, 0.1, 1.2, 0.1, rgb('#d8cdb8'));
    lantern = [sx + 0.4, st[0].dk + 2.1, 0];
    lanternCol = rgb('#cfe2ff');
    m.box(sx + 0.5, st[0].dk + 0.4, 0, 0.1, 1.4, 0.1, gold);
    m.fx({ glow: 1 }); m.box(sx + 0.5, st[0].dk + 1.8, 0, 0.36, 0.46, 0.36, mul3(lanternCol, 1.8)); m.fx({});
  }
  const geo = m.build();
  geo.computeBoundingBox();
  const top = geo.boundingBox ? Math.max(0, geo.boundingBox.max.y) : L;
  return { geo, lantern, lanternCol, len: L, top };
}

/** the mesh of one shape (shipShape) in one house's colours */
export function shipGeo(kind: Ship['kind'], look: string, shape: string): ShipGeo {
  const cls = /^merchant[0-2]$/.test(shape) ? Number(shape.slice(-1)) : 0;
  return buildShip(kind, look, cls, shape === 'hauler' || shape === 'runner' || shape === 'stout' ? shape : null, shape === WANTED_SHAPE);
}

// --- wakes -------------------------------------------------------------------------

const WAKE_VERT = /* glsl */ `
attribute vec4 iA;   // x, z, heading, length
attribute vec4 iB;   // strength, half width, phase, hull half-length
varying vec2 vUv;
varying vec4 vB;
varying float vLen;
varying vec3 vWorld;
void main() {
  float c = cos(iA.z), s = sin(iA.z);
  vec2 l = vec2(position.x * iA.w, position.z * iB.y);
  vec2 w = iA.xy + vec2(l.x * c - l.y * s, l.x * s + l.y * c);
  vUv = position.xz;
  vB = iB;
  vLen = iA.w;
  vWorld = vec3(w.x, 0.75, w.y);
  gl_Position = projectionMatrix * viewMatrix * vec4(vWorld, 1.0);
}
`;
const WAKE_FRAG = /* glsl */ `
precision highp float;
varying vec2 vUv;
varying vec4 vB;
varying float vLen;
varying vec3 vWorld;
uniform float uTime;
uniform sampler2D uNoise;
uniform vec3 uSkyAmb;
uniform vec3 uSunCol;
${FOG_GLSL}
void main() {
  float u = -vUv.x;          // 0 at the ship, 1 at the end of the wake
  float v = vUv.y;
  float along = u * vLen;
  float side = v * vB.y;
  // soft contact shadow under the hull
  float e = length(vec2(along / (vB.w * 1.05), side / 3.4));
  float shadow = smoothstep(1.25, 0.45, e) * 0.34;
  float foam = 0.0;
  if (vB.x > 0.01) {
    float n = texture2D(uNoise, vec2(along * 0.035 - uTime * 0.22, side * 0.07 + vB.z)).r;
    float n2 = texture2D(uNoise, vec2(along * 0.09 - uTime * 0.4, side * 0.16 + vB.z * 2.0)).g;
    float uu = max(u, 0.0);
    float spread = (0.1 + 0.8 * sqrt(uu)) * vB.y;
    float arm = smoothstep(0.9 + vB.y * 0.16, 0.0, abs(abs(side) - spread)) * smoothstep(0.0, 0.05, uu);
    float inner = smoothstep(spread, spread * 0.2, abs(side)) * exp(-uu * 4.0);
    float fade = (1.0 - uu) * (1.0 - uu);
    foam = (arm * (0.4 + 0.6 * smoothstep(0.35, 0.65, n)) * 0.75 + inner * (0.35 + 0.65 * smoothstep(0.2, 0.8, n2)) * 0.7) * fade * vB.x;
    // bow wave
    float bow = smoothstep(1.5, 0.3, length(vec2((along + vB.w * 0.9) / 3.0, side / 2.6)));
    foam += bow * 0.65 * vB.x * smoothstep(0.2, 0.6, n2 + 0.2);
    foam *= smoothstep(1.0, 0.8, abs(v));
  }
  foam = clamp(foam, 0.0, 0.9);
  vec3 fc = (uSkyAmb * 0.9 + uSunCol * 0.75);
  vec3 col = ltwFog(fc, vWorld) * foam;
  float a = foam + shadow * (1.0 - foam);
  gl_FragColor = vec4(col, a);
}
`;

const MAX_WAKES = 80;

// --- views ---------------------------------------------------------------------------

interface View {
  id: string;
  /** the house whose ship she was when last drawn (a ship sold to another house is drawn anew) */
  house: string;
  mesh: THREE.Mesh;
  info: ShipGeo;
  x: number; z: number; y: number;
  heading: number;
  slot: number;
  slotPort: string | null;
  sink: number;         // <0 not sinking, else progress 0..1
  gone: boolean;
  seen: number;
  phase: number;
  baseScale: number;
  scale: number;
  spawn: number;        // 0..1 fade-in
  // the last two places the simulation put it, and the hour of the later: the world moves in steps, the picture between them
  fromX: number; fromZ: number; atX: number; atZ: number; atT: number;
  roll: number;
  wakeK: number;
}

export interface ShipPose { x: number; y: number; z: number; r: number; heading: number; /** the masthead: so far over `y` */ top: number }

export class Ships {
  group = new THREE.Group();
  wake: THREE.Mesh;
  lanterns: GlowPoints;
  private views = new Map<string, View>();
  private geos = new Map<string, ShipGeo>();
  private mat: THREE.ShaderMaterial;
  private frame = 0;
  private slots = new Map<string, Set<number>>();
  private wakeA = new Float32Array(MAX_WAKES * 4);
  private wakeB = new Float32Array(MAX_WAKES * 4);
  private wakeGeo: THREE.InstancedBufferGeometry;
  /** exaggeration with camera distance (set by the renderer) */
  zoomScale = 1;

  constructor(material: THREE.ShaderMaterial) {
    this.mat = material;
    this.lanterns = new GlowPoints(160, true);
    const g = new THREE.InstancedBufferGeometry();
    g.setAttribute('position', new THREE.Float32BufferAttribute([-1, 0, -1, 0.6, 0, -1, 0.6, 0, 1, -1, 0, 1], 3));
    g.setIndex([0, 2, 1, 0, 3, 2]);
    g.setAttribute('iA', new THREE.InstancedBufferAttribute(this.wakeA, 4).setUsage(THREE.DynamicDrawUsage));
    g.setAttribute('iB', new THREE.InstancedBufferAttribute(this.wakeB, 4).setUsage(THREE.DynamicDrawUsage));
    g.instanceCount = 0;
    this.wakeGeo = g;
    const wm = new THREE.ShaderMaterial({
      vertexShader: WAKE_VERT, fragmentShader: WAKE_FRAG, side: THREE.DoubleSide,
      uniforms: { uTime: U.uTime, uNoise: U.uNoise, uSkyAmb: U.uSkyAmb, uSunCol: U.uSunCol, uFogCol: U.uFogCol, uGlowCol: U.uGlowCol, uFog: U.uFog, uSunTrue: U.uSunTrue },
    });
    premultiplied(wm);
    this.wake = new THREE.Mesh(g, wm);
    this.wake.frustumCulled = false;
    this.wake.renderOrder = 5;
  }

  /** `look`: the house whose colours the ship wears (its own; for the player's, the house whose flag it flies) */
  private geoFor(s: Ship, look: string = s.factionId): ShipGeo {
    const shape = shipShape(s);
    const key = `${look}|${shape}`;
    let g = this.geos.get(key);
    if (!g) { g = shipGeo(s.kind, look, shape); this.geos.set(key, g); }
    return g;
  }

  reset() {
    for (const v of this.views.values()) this.group.remove(v.mesh);
    this.views.clear();
    this.slots.clear();
  }

  private takeSlot(portId: string, want: number): number {
    let set = this.slots.get(portId);
    if (!set) { set = new Set(); this.slots.set(portId, set); }
    for (let k = 0; k < BERTH_SLOTS; k++) {
      const s = (want + k) % BERTH_SLOTS;
      if (!set.has(s)) { set.add(s); return s; }
    }
    return want;
  }
  private freeSlot(v: View) {
    if (v.slotPort) this.slots.get(v.slotPort)?.delete(v.slot);
    v.slotPort = null;
  }

  pose(id: string): ShipPose | null {
    const v = this.views.get(id);
    if (!v || v.gone) return null;
    return { x: v.x, y: v.y, z: v.z, r: v.info.len * 0.5 * v.scale, heading: v.heading, top: v.info.top * v.scale };
  }
  forEachPose(fn: (id: string, x: number, y: number, z: number, r: number) => void) {
    for (const v of this.views.values()) if (!v.gone && v.sink < 0) fn(v.id, v.x, v.y, v.z, v.info.len * 0.5 * v.scale);
  }

  /**
   * `dt` drives the animation (bobbing, heeling); `realDt` and `simRate` (game hours per real
   * second) say how far a ship can really have sailed since the last frame.
   */
  update(world: World, env: Env, dt: number, stormAt: (x: number, z: number) => number, realDt = dt, simRate = 0.4, ahead = 0) {
    this.frame++;
    const between = clamp(ahead / TICK);
    const ships = world.ships;
    const flag = flagHouse(world);
    let wn = 0;
    this.lanterns.clear();
    for (let i = 0; i < ships.length; i++) {
      const s = ships[i];
      let v = this.views.get(s.id);
      const fresh = !v;
      if (!v) {
        if (!s.alive) continue;
        const info = this.geoFor(s, s.own && flag ? flag : s.factionId);
        const mesh = new THREE.Mesh(info.geo, this.mat);
        mesh.frustumCulled = false;
        mesh.rotation.order = 'YXZ';
        this.group.add(mesh);
        const hs = hashStr(s.id);
        const baseScale = s.kind === 'merchant' ? 0.9 + (clamp(s.capacity, 36, 104) - 36) / 68 * 0.22 : 1;
        v = {
          id: s.id, house: s.factionId, mesh, info, x: s.pos.x, z: s.pos.y, y: 0, heading: s.heading,
          slot: hs % BERTH_SLOTS, slotPort: null, sink: -1, gone: false, seen: 0, phase: (hs % 1000) / 1000 * 6.28, baseScale, scale: baseScale,
          spawn: world.t - s.bornT < 1 ? 0 : 1, roll: 0, wakeK: 0,
          fromX: s.pos.x, fromZ: s.pos.y, atX: s.pos.x, atZ: s.pos.y, atT: world.t,
        };
        this.views.set(s.id, v);
      }
      v.seen = this.frame;
      if (v.gone) continue;
      // one of the player's ships changes its colours when the flag over the fleet changes (sim/flag.ts)
      // … and a pirate hoists red on the day a price is put on the captain's head, and strikes it when a mutiny
      // puts another at the helm (sim/infamy.ts)
      // … and a merchantman sold with her charter to another house wears that house's colours from that day (sim/master.ts)
      if ((s.own || s.kind === 'pirate' || s.factionId !== v.house) && s.alive) {
        const info = this.geoFor(s, s.own ? flag ?? s.factionId : s.factionId);
        if (info !== v.info) { v.info = info; v.mesh.geometry = info.geo; }
        v.house = s.factionId;
      }

      // --- where should it appear?
      // At sea: where the simulation says. Near the harbour it is leaving or making for: eased
      // toward a berth of its own by its distance from the dock (see berth.ts), so that it glides
      // in and out at sailing pace. A sinking ship stays where it went down.
      const docked = s.state === 'docked' && s.portId !== null && s.alive;
      // Between two steps of the world it is drawn on the way from where it was to where it is (one step behind, a
      // quarter of a second at the slowest speed) — or it would lurch four times a second. A leap is not eased.
      if (world.t !== v.atT) {
        // (a frame at the fast speeds brings several steps: only the last of them is drawn across, or the pace would
        // waver with the number of steps a frame happens to bring)
        const k = Math.max(1, Math.round((world.t - v.atT) / TICK));
        const mx = s.pos.x - v.atX, mz = s.pos.y - v.atZ;
        const leapt = Math.hypot(mx, mz) > 60 || world.t < v.atT;
        v.fromX = leapt ? s.pos.x : s.pos.x - mx / k; v.fromZ = leapt ? s.pos.y : s.pos.y - mz / k;
        v.atX = s.pos.x; v.atZ = s.pos.y; v.atT = world.t;
      }
      let tx = lerp(v.fromX, v.atX, between), tz = lerp(v.fromZ, v.atZ, between), th = s.heading;
      let berthW = 0;
      if (s.alive) {
        const near = (portId: string | null) => {
          const p = portId ? PORT[portId] : undefined;
          return p ? Math.hypot(tx - p.dock.x, tz - p.dock.y) : Infinity; // (from where it is drawn, not where the last step put it)
        };
        let berthPort: string | null = null;
        let d = Infinity;
        if (docked) { berthPort = s.portId; d = 0; }
        else if ((d = near(s.destPortId)) < BERTH_REACH) berthPort = s.destPortId; // coming in
        else if ((d = near(v.slotPort)) < BERTH_REACH) berthPort = v.slotPort; // putting out
        if (berthPort !== v.slotPort) {
          this.freeSlot(v);
          if (berthPort && PORT[berthPort]) { v.slot = this.takeSlot(berthPort, v.slot); v.slotPort = berthPort; }
        }
        if (v.slotPort) {
          berthW = docked ? 1 : berthWeight(d);
          const b = berthPose(PORT[v.slotPort], v.slot);
          tx = lerp(tx, b.x, berthW); tz = lerp(tz, b.z, berthW);
          if (docked) th = b.heading;
        }
      } else { tx = v.x; tz = v.z; th = v.heading; }
      if (fresh) { v.x = tx; v.z = tz; v.heading = th; }
      const jump = Math.hypot(tx - v.x, tz - v.z);
      if (jump > 160) { v.x = tx; v.z = tz; }
      else if (jump > 0) {
        const g = glideStep(v.x, v.z, tx, tz, dt * 9, glideLimit(s.speed, s.baseSpeed, simRate, realDt));
        // easing between road and berth, the bow points where the ship is actually going
        if (!docked && berthW > 0.03 && jump > 0.6) th = Math.atan2(g.z - v.z, g.x - v.x);
        v.x = g.x; v.z = g.z;
      }
      // a moored ship swings to lie along the quay unhurriedly; at sea the helm is followed closely
      v.heading += angDiff(th, v.heading) * Math.min(1, docked ? realDt * (1.1 + 2.2 * simRate) : dt * 6);
      v.spawn = Math.min(1, v.spawn + dt * 0.7);

      // --- float
      const storm = stormAt(v.x, v.z);
      const laden = s.capacity > 0 ? clamp(cargoOf(s) / s.capacity) : 0;
      const sw = swell(v.x, v.z, env, storm);
      const moving = clamp(s.speed / 12);
      v.wakeK += ((docked ? 0 : moving) - v.wakeK) * Math.min(1, dt * 2);
      let y = sw * 0.8 - laden * 0.55 + Math.sin(env.time * 1.3 + v.phase) * 0.12;
      const rel = Math.sin(v.heading - Math.atan2(env.windZ, env.windX));
      const heel = rel * 0.1 * env.windSpeed * (0.3 + moving) + Math.sin(env.time * 1.1 + v.phase * 2) * (0.035 + storm * 0.12);
      v.roll += (heel - v.roll) * Math.min(1, dt * 3);
      let pitch = Math.sin(env.time * 0.9 + v.phase) * (0.025 + storm * 0.08) + (swell(v.x + Math.cos(v.heading) * 4, v.z + Math.sin(v.heading) * 4, env, storm) - sw) * 0.06;
      let roll = v.roll;
      let scale = v.baseScale * this.zoomScale * (0.4 + 0.6 * smooth(0, 1, v.spawn));

      // --- sinking
      if (!s.alive && v.sink < 0) { v.sink = 0; this.freeSlot(v); }
      if (v.sink >= 0) {
        v.sink += dt / 3.0;
        const p = v.sink;
        y -= p * p * 10.5;
        pitch += smooth(0, 0.6, p) * 0.6;
        roll += smooth(0, 1, p) * 0.75;
        scale *= 1 - smooth(0.85, 1, p) * 0.5;
        if (p >= 1) { v.gone = true; v.mesh.visible = false; continue; }
      }
      v.y = y; v.scale = scale;
      const mesh = v.mesh;
      mesh.position.set(v.x, y, v.z);
      mesh.rotation.set(roll, -v.heading, pitch);
      mesh.scale.setScalar(scale);

      // --- lantern
      const lp = v.info.lantern;
      const ch = Math.cos(v.heading), sh = Math.sin(v.heading);
      const lit = s.kind === 'pirate' && s.state === 'lurking' ? 0.35 : 1;
      if (v.sink < 0.5) this.lanterns.add(v.x + ch * lp[0] * scale, y + lp[1] * scale, v.z + sh * lp[0] * scale, v.info.lanternCol, 2.6 * scale, 0.25, 1, lit);

      // --- wake + contact shadow
      if (wn < MAX_WAKES && v.sink < 0.3) {
        const wk = v.wakeK * (1 - Math.max(0, v.sink) * 3);
        const o = wn * 4;
        this.wakeA[o] = v.x; this.wakeA[o + 1] = v.z; this.wakeA[o + 2] = v.heading; this.wakeA[o + 3] = (16 + 44 * wk) * Math.sqrt(scale);
        this.wakeB[o] = Math.min(1, wk * 1.3); this.wakeB[o + 1] = (5 + 5 * wk) * scale; this.wakeB[o + 2] = v.phase; this.wakeB[o + 3] = v.info.len * 0.5 * scale;
        wn++;
      }
    }
    // ships that left the array
    for (const v of this.views.values()) {
      if (v.seen !== this.frame) {
        this.freeSlot(v);
        this.group.remove(v.mesh);
        this.views.delete(v.id);
      }
    }
    this.lanterns.commit();
    this.wakeGeo.instanceCount = wn;
    this.wakeGeo.attributes.iA.needsUpdate = true;
    this.wakeGeo.attributes.iB.needsUpdate = true;
  }

  dispose() {
    for (const g of this.geos.values()) g.geo.dispose();
    this.wakeGeo.dispose();
    (this.wake.material as THREE.Material).dispose();
    this.lanterns.dispose();
  }
}

function cargoOf(s: Ship): number {
  let n = 0;
  for (const k in s.cargo) n += (s.cargo as Record<string, number>)[k] || 0;
  return n;
}
