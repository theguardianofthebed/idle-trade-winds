// Ping markers for the player's own ships: a pulsing ring and a name pennant that
// stay readable at any zoom, and slide to the edge of the screen (with an arrow)
// when the ship is out of view. Clicking one selects the ship.
//
// A second set of them (index.ts, `{ cls: 'ltw-wanted', edge: false }`) marks the pirates with a price on their
// heads: red, under the name the sea has for the captain — and only while the ship is in view. A pirate is not the
// player's business the way a ship of his own is, and gets no arrow at the edge of the window.
import * as THREE from 'three';

export interface PingShip {
  id: string;
  name: string;
  x: number; y: number; z: number;
  /** waiting for the player's word */
  alert: boolean;
  selected: boolean;
}

interface Ping {
  el: HTMLDivElement;
  tag: HTMLButtonElement;
  /** the pennant's width on screen (0 = to be measured: the name or its mark has changed) */
  wide: number;
  alert: boolean;
  name: HTMLSpanElement;
  arrow: HTMLSpanElement;
  id: string | null;
  /** where it is to be drawn this frame, and which way its arrow points */
  sx: number; sy: number; angle: number;
  label: string;
  off: boolean;
  shown: boolean;
  lastX: number; lastY: number; lastA: number;
}

/** where a point outside the view should sit on the edge of the screen, and which way its arrow points */
export function edgePlace(nx: number, ny: number, behind: boolean, w: number, h: number, pad: { l: number; t: number; r: number; b: number }): { x: number; y: number; angle: number } {
  // normalised device coords; a point behind the eye is mirrored
  let dx = behind ? -nx : nx, dy = behind ? -ny : ny;
  if (behind && Math.abs(dx) < 1e-3 && Math.abs(dy) < 1e-3) dy = -1;
  const cx = (pad.l + (w - pad.r)) / 2, cy = (pad.t + (h - pad.b)) / 2;
  const hw = Math.max(10, (w - pad.l - pad.r) / 2), hh = Math.max(10, (h - pad.t - pad.b) / 2);
  // direction on screen (y grows downward)
  const sx = dx * w * 0.5, sy = -dy * h * 0.5;
  const px = w / 2 + sx - cx, py = h / 2 + sy - cy;
  const k = Math.max(Math.abs(px) / hw, Math.abs(py) / hh, 1e-6);
  return { x: cx + px / k, y: cy + py / k, angle: Math.atan2(py, px) };
}

/**
 * A pennant on the edge of the screen is centred on its point, and a long name would hang half out of the window
 * ("요한 왜가리호"): where its middle must sit for all `wide` pixels of it to stay `gap` inside a window `w` wide
 * (`left`: so much of the left of it lies under the interface — the name keeps clear of that as well).
 */
export function keepInView(x: number, wide: number, w: number, gap = 6, left = 0): number {
  const half = wide / 2 + gap;
  if (w - left <= half * 2) return (left + w) / 2;
  return Math.min(Math.max(x, left + half), w - half);
}

/** a piece of the window, in its own pixels */
export interface Box { x0: number; y0: number; x1: number; y1: number }
/**
 * What of the window lies under the interface just now: so much of each side wholly (`right`: the side panel), and
 * the `blocks` that stand in it besides (the list of the player's ships, the chronicle, a card, the petitions).
 */
export interface EdgeRoom { left?: number; right?: number; top?: number; bottom?: number; blocks?: Box[] }

/** the least that is kept clear of edge markers on each side (the bar over the top of the window is under `t`) */
export const EDGE_PAD = { l: 26, t: 96, r: 26, b: 30 };
/** where the middle of an edge marker may stand, for what is covered (the old pads are the least of it) */
export function edgePads(room: EdgeRoom): { l: number; t: number; r: number; b: number } {
  const n = (v: number | undefined) => Math.max(0, v || 0);
  return {
    l: EDGE_PAD.l + n(room.left),
    r: EDGE_PAD.r + n(room.right),
    t: Math.max(EDGE_PAD.t, n(room.top) + 12),
    b: Math.max(EDGE_PAD.b, n(room.bottom) + 12),
  };
}

/**
 * A pennant that would lie under a block of the interface is moved out from under it, by the shortest way that keeps
 * its middle within `lim` — and, if there is one, a way that does not put it under another block. With nowhere to go
 * it stays where it was (better half read than lost).
 */
export function clearOf(x: number, y: number, wide: number, blocks: Box[], lim: Box, tall = TAG_TALL, gap = 6): { x: number; y: number } {
  const hw = wide / 2 + gap, hh = tall / 2 + gap / 2;
  const hit = (px: number, py: number): Box | null => {
    for (let i = 0; i < blocks.length; i++) {
      const b = blocks[i];
      if (px + hw > b.x0 && px - hw < b.x1 && py + hh > b.y0 && py - hh < b.y1) return b;
    }
    return null;
  };
  // (no lists are made here: this runs for every pennant on the edge, every frame)
  for (let pass = 0; pass < 3; pass++) {
    const b = hit(x, y);
    if (!b) break;
    let bx = x, by = y, far = Infinity, free = false, found = false;
    for (let way = 0; way < 4; way++) {
      const ox = way === 0 ? b.x0 - hw : way === 1 ? b.x1 + hw : x;
      const oy = way === 2 ? b.y0 - hh : way === 3 ? b.y1 + hh : y;
      if (ox < lim.x0 || ox > lim.x1 || oy < lim.y0 || oy > lim.y1) continue;
      const f = !hit(ox, oy), d = Math.abs(ox - x) + Math.abs(oy - y);
      if (!found || (f && !free) || (f === free && d < far)) { bx = ox; by = oy; far = d; free = f; found = true; }
    }
    if (!found) break;
    x = bx; y = by;
    if (free) break;
  }
  return { x, y };
}

/**
 * How low a pennant may be pushed by those above it (apart) before it lies on a block of the interface that stands
 * under it: the chronicle under the pennants on the left edge, the petitions under those on the right.
 */
export function footOf(x: number, y: number, wide: number, blocks: Box[], bottom: number, tall = TAG_TALL, gap = 6): number {
  const hw = wide / 2 + gap, hh = tall / 2 + gap / 2;
  let foot = bottom;
  for (const b of blocks) if (x + hw > b.x0 && x - hw < b.x1 && b.y0 >= y && b.y0 - hh < foot) foot = b.y0 - hh;
  return Math.max(y, foot);
}

/**
 * Where the pennants on the edge are drawn: moved apart up and down (apart), none pushed down onto a block (footOf) —
 * and one that the others have pushed UP under a block (four ships out of view the same way, and room for two
 * between the list of ships and the chronicle) is taken out to the nearest place that is clear of the blocks and of
 * the other pennants: beside the block, as a rule. `frame`: where a pennant's edges may reach (its middle from
 * `y0` to `y1`).
 */
export function spread(tags: { x: number; y: number; wide: number }[], blocks: Box[], frame: Box, tall = TAG_TALL, gap = 6): { x: number; y: number }[] {
  const ys = apart(tags.map((t) => ({ ...t, foot: footOf(t.x, t.y, t.wide, blocks, frame.y1, tall, gap) })), frame.y0, frame.y1, tall);
  const out = tags.map((t, i) => ({ x: t.x, y: ys[i] }));
  if (!blocks.length) return out;
  const hh = tall / 2 + gap / 2;
  for (let i = 0; i < tags.length; i++) {
    const hw = tags[i].wide / 2 + gap;
    const p = out[i];
    if (!blocks.some((b) => p.x + hw > b.x0 && p.x - hw < b.x1 && p.y + hh > b.y0 && p.y - hh < b.y1)) continue;
    const others = out.flatMap((o, j) => (j === i ? [] : [{ x0: o.x - tags[j].wide / 2, x1: o.x + tags[j].wide / 2, y0: o.y - tall / 2, y1: o.y + tall / 2 }]));
    out[i] = clearOf(p.x, p.y, tags[i].wide, [...blocks, ...others], { x0: frame.x0 + hw, x1: frame.x1 - hw, y0: frame.y0, y1: frame.y1 }, tall, gap);
  }
  return out;
}

/** the least sea worth steering a ship into the middle of (smaller than this, and the view is left as it always was) */
export const SEA_LEAST = { wide: 220, tall: 160 };
/**
 * The largest piece of the window that nothing of the interface lies over — the sea a player can see just now.
 * null: there is none worth the name. (A handful of blocks: every pair of their edges is tried.)
 */
export function clearSea(w: number, h: number, room: EdgeRoom, least = SEA_LEAST): Box | null {
  const n = (v: number | undefined) => Math.max(0, v || 0);
  const f: Box = { x0: n(room.left), y0: n(room.top), x1: w - n(room.right), y1: h - n(room.bottom) };
  // (more covered than there is window: no sea — and never a piece of it at a place that is not in the window)
  if (f.x1 - f.x0 < least.wide || f.y1 - f.y0 < least.tall) return null;
  const blocks = (room.blocks ?? []).filter((b) => b.x1 > f.x0 && b.x0 < f.x1 && b.y1 > f.y0 && b.y0 < f.y1);
  const cuts = (lo: number, hi: number, at: (b: Box) => number[]) =>
    [...new Set([lo, hi, ...blocks.flatMap(at).filter((v) => v > lo && v < hi)])].sort((a, b) => a - b);
  const xs = cuts(f.x0, f.x1, (b) => [b.x0, b.x1]), ys = cuts(f.y0, f.y1, (b) => [b.y0, b.y1]);
  let best: Box | null = null, most = 0;
  for (let i = 0; i < xs.length; i++) for (let j = i + 1; j < xs.length; j++) {
    const x0 = xs[i], x1 = xs[j];
    if (x1 - x0 < least.wide) continue;
    for (let k = 0; k < ys.length; k++) for (let l = k + 1; l < ys.length; l++) {
      const y0 = ys[k], y1 = ys[l];
      if (y1 - y0 < least.tall) continue;
      const area = (x1 - x0) * (y1 - y0);
      if (area <= most) continue;
      if (blocks.some((b) => b.x1 > x0 && b.x0 < x1 && b.y1 > y0 && b.y0 < y1)) continue;
      most = area; best = { x0, y0, x1, y1 };
    }
  }
  return best;
}
/**
 * Where a thing the view flies to should stand: so many pixels right of and below the middle of the window — the
 * middle of the sea that can be seen (0, 0 when there is no such sea: the middle of the window, as it always was).
 */
export function seaAim(w: number, h: number, room: EdgeRoom): { x: number; y: number } {
  const sea = clearSea(w, h, room);
  if (!sea) return { x: 0, y: 0 };
  return { x: (sea.x0 + sea.x1) / 2 - w / 2, y: (sea.y0 + sea.y1) / 2 - h / 2 };
}

/** how tall a pennant stands with a little air (labels.css) */
export const TAG_TALL = 26;
/**
 * Pennants on the edge of the window that would overlap are moved apart, up and down: the heights to draw them at,
 * in the order given. Those that do not touch stay where they are; a pile at the bottom is pushed back up, and none
 * goes above `top` unless there are more than the edge can hold. (`foot`: this one may go no lower than that — footOf.)
 */
export function apart(tags: { x: number; y: number; wide: number; foot?: number }[], top: number, bottom: number, tall = TAG_TALL): number[] {
  const ys = tags.map((t) => t.y);
  const order = tags.map((_, i) => i).sort((a, b) => tags[a].y - tags[b].y || a - b);
  const touch = (a: number, b: number) => Math.abs(tags[a].x - tags[b].x) < (tags[a].wide + tags[b].wide) / 2 + 6;
  // downwards: each one clear of those above it
  for (let i = 1; i < order.length; i++) {
    for (let j = 0; j < i; j++) if (touch(order[i], order[j]) && ys[order[i]] < ys[order[j]] + tall) ys[order[i]] = ys[order[j]] + tall;
  }
  // and what that pushed past the foot comes back up, taking those in its way with it
  for (let i = order.length - 1; i >= 0; i--) {
    const foot = Math.min(bottom, tags[order[i]].foot ?? bottom); // (`foot`: a block of the interface lies under this one)
    if (ys[order[i]] > foot) ys[order[i]] = foot;
    for (let j = i + 1; j < order.length; j++) if (touch(order[i], order[j]) && ys[order[i]] > ys[order[j]] - tall) ys[order[i]] = ys[order[j]] - tall;
  }
  return ys.map((y) => Math.max(Math.min(top, bottom), y));
}

export class Pings {
  layer: HTMLDivElement;
  visible = true;
  /** screen space kept clear of edge markers (the interface sits there) */
  pad = { ...EDGE_PAD };
  /** so much of the right (and of the left) of the window lies under the interface: no pennant, and no part of one, goes there */
  room = 0;
  roomLeft = 0;
  /** and these pieces of it besides: a pennant on the edge is moved out from under them */
  blocks: Box[] = [];
  onClick: ((id: string, offscreen: boolean) => void) | null = null;
  private pings: Ping[] = [];
  private v = new THREE.Vector3();

  /** a ship out of view is marked on the edge of the window (false: it is not marked at all) */
  private edge: boolean;

  /**
   * `max`: as many pennants as the player may have ships (index.ts passes OWN_MAX).
   * `look.cls`: a class of their own for these markers (labels.css); `look.edge` = false: no marker for a ship out of view.
   */
  constructor(container: HTMLElement, max: number, look: { cls?: string; edge?: boolean } = {}) {
    this.edge = look.edge !== false;
    this.layer = document.createElement('div');
    this.layer.className = 'ltw-pings';
    container.appendChild(this.layer);
    for (let i = 0; i < max; i++) {
      const el = document.createElement('div');
      el.className = look.cls ? `ltw-ping ${look.cls}` : 'ltw-ping';
      el.style.display = 'none';
      const ring = document.createElement('i');
      ring.className = 'ltw-ping-ring';
      const tag = document.createElement('button');
      tag.className = 'ltw-ping-tag';
      tag.type = 'button';
      const arrow = document.createElement('span');
      arrow.className = 'ltw-ping-arrow';
      const name = document.createElement('span');
      name.className = 'ltw-ping-name';
      tag.append(arrow, name);
      el.append(ring, tag);
      this.layer.appendChild(el);
      const p: Ping = { el, tag, wide: 0, alert: false, name, arrow, id: null, label: '', off: false, shown: false, lastX: -1, lastY: -1, lastA: 99, sx: 0, sy: 0, angle: 0 };
      tag.addEventListener('click', (e) => {
        e.stopPropagation();
        if (p.id && this.onClick) this.onClick(p.id, p.off);
      });
      this.pings.push(p);
    }
  }

  /** what the interface covers just now (index.ts: setEdgeRoom) */
  setRoom(room: EdgeRoom) {
    this.pad = edgePads(room);
    this.room = Math.max(0, room.right || 0);
    this.roomLeft = Math.max(0, room.left || 0);
    this.blocks = room.blocks ?? [];
  }

  update(camera: THREE.Camera, w: number, h: number, ships: PingShip[]) {
    for (let i = 0; i < this.pings.length; i++) {
      const p = this.pings[i];
      const s = this.visible ? ships[i] : undefined;
      if (!s) {
        if (p.shown) { p.el.style.display = 'none'; p.shown = false; }
        p.id = null;
        continue;
      }
      p.id = s.id;
      if (p.label !== s.name) { p.label = s.name; p.name.textContent = s.name; p.wide = 0; }
      if (p.alert !== s.alert) { p.alert = s.alert; p.wide = 0; } // (a waiting ship's name carries a mark: labels.css)
      const v = this.v.set(s.x, s.y, s.z).project(camera);
      const behind = v.z > 1 || v.z < -1;
      let sx = (v.x * 0.5 + 0.5) * w, sy = (-v.y * 0.5 + 0.5) * h;
      const off = behind || sx < this.pad.l || sx > w - this.pad.r || sy < this.pad.t - 30 || sy > h - this.pad.b;
      if (off && !this.edge) {
        if (p.shown) { p.el.style.display = 'none'; p.shown = false; }
        continue;
      }
      let angle = 0;
      if (off) {
        const e = edgePlace(v.x, v.y, behind, w, h, this.pad);
        sx = e.x; sy = e.y; angle = e.angle;
      }
      if (!p.shown) { p.el.style.display = ''; p.shown = true; }
      if (p.off !== off) { p.off = off; p.el.classList.toggle('ltw-off', off); p.lastA = 99; }
      p.el.classList.toggle('ltw-alert', s.alert);
      p.el.classList.toggle('ltw-sel', s.selected);
      if (off) {
        // the whole name stays in the window (measured once for each name: reading a width makes the page lay itself out)
        if (!p.wide) p.wide = p.tag.offsetWidth || 96;
        sx = keepInView(sx, p.wide, w - this.room, 6, this.roomLeft);
        if (this.blocks.length) {
          const half = p.wide / 2 + 6;
          const at = clearOf(sx, sy, p.wide, this.blocks, { x0: this.roomLeft + half, x1: w - this.room - half, y0: this.pad.t, y1: h - this.pad.b });
          sx = at.x; sy = at.y;
        }
      }
      p.sx = sx; p.sy = sy; p.angle = angle;
    }
    // (pennants on the edge that would lie on one another are set one under the other: two ships out of view the same
    //  way used to be one unreadable pennant)
    const edge = this.pings.filter((p) => p.shown && p.off);
    if (edge.length > 1) {
      const at = spread(edge.map((p) => ({ x: p.sx, y: p.sy, wide: p.wide })), this.blocks, { x0: this.roomLeft, x1: w - this.room, y0: this.pad.t, y1: h - this.pad.b });
      edge.forEach((p, i) => { p.sx = at[i].x; p.sy = at[i].y; });
    }
    for (const p of this.pings) {
      if (!p.shown) continue;
      if (Math.abs(p.sx - p.lastX) > 0.25 || Math.abs(p.sy - p.lastY) > 0.25) {
        p.el.style.transform = `translate3d(${p.sx.toFixed(1)}px, ${p.sy.toFixed(1)}px, 0)`;
        p.lastX = p.sx; p.lastY = p.sy;
      }
      if (p.off && Math.abs(p.angle - p.lastA) > 0.02) {
        p.arrow.style.transform = `rotate(${p.angle.toFixed(2)}rad)`;
        p.lastA = p.angle;
      }
    }
  }

  dispose() { this.layer.remove(); }
}
