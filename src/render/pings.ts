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
 * ("요한 왜가리호"): where its middle must sit for all `wide` pixels of it to stay `gap` inside a window `w` wide.
 */
export function keepInView(x: number, wide: number, w: number, gap = 6): number {
  const half = wide / 2 + gap;
  if (w <= half * 2) return w / 2;
  return Math.min(Math.max(x, half), w - half);
}

export class Pings {
  layer: HTMLDivElement;
  visible = true;
  /** screen space kept clear of edge markers (the interface sits there) */
  pad = { l: 26, t: 96, r: 26, b: 30 };
  /** so much of the right of the window lies under a panel: no pennant, and no part of one, goes there */
  room = 0;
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
      const p: Ping = { el, tag, wide: 0, alert: false, name, arrow, id: null, label: '', off: false, shown: false, lastX: -1, lastY: -1, lastA: 99 };
      tag.addEventListener('click', (e) => {
        e.stopPropagation();
        if (p.id && this.onClick) this.onClick(p.id, p.off);
      });
      this.pings.push(p);
    }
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
        sx = keepInView(sx, p.wide, w - this.room);
      }
      if (Math.abs(sx - p.lastX) > 0.25 || Math.abs(sy - p.lastY) > 0.25) {
        p.el.style.transform = `translate3d(${sx.toFixed(1)}px, ${sy.toFixed(1)}px, 0)`;
        p.lastX = sx; p.lastY = sy;
      }
      if (off && Math.abs(angle - p.lastA) > 0.02) {
        p.arrow.style.transform = `rotate(${angle.toFixed(2)}rad)`;
        p.lastA = angle;
      }
    }
  }

  dispose() { this.layer.remove(); }
}
