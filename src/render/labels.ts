// HTML labels floating over the 3D world (ports, waters, the chosen ship).
import * as THREE from 'three';
import { PORTS, WATERS } from '../sim/data';
import type { World } from '../sim/types';
import type { PortInfo } from './towns';
import { clamp } from './util';

export type Lang = 'en' | 'ko';

interface Item {
  el: HTMLDivElement;
  x: number; y: number; z: number;
  lastX: number; lastY: number; lastO: number;
  fadeNear: number; fadeFar: number;
  shown: boolean;
}

const KIND_FAR: Record<string, number> = { capital: 5200, major: 4200, minor: 3400, village: 2500, haven: 3000, lair: 2100 };

export class Labels {
  layer: HTMLDivElement;
  private ports = new Map<string, Item & { name: HTMLSpanElement; badge: HTMLSpanElement }>();
  private waters = new Map<string, Item & { name: HTMLSpanElement; bar: HTMLSpanElement }>();
  private ships: (Item & { id: string | null })[] = [];
  private v = new THREE.Vector3();
  private lang: Lang;
  showPorts = true;
  showWaters = false;
  selectedPort: string | null = null;
  hoverPort: string | null = null;
  selectedWater: string | null = null;
  /** optional: is this world point hidden behind land as seen from the camera? */
  occluded: ((x: number, y: number, z: number, camera: THREE.Camera) => boolean) | null = null;
  private hidden = new Set<string>();
  private portIds: string[] = PORTS.map((p) => p.id);
  private turn = 0;

  constructor(container: HTMLElement, lang: Lang, info: Record<string, PortInfo>) {
    this.lang = lang;
    this.layer = document.createElement('div');
    this.layer.className = 'ltw-labels';
    container.appendChild(this.layer);
    const mk = (cls: string): Item => {
      const el = document.createElement('div');
      el.className = 'ltw-label ' + cls;
      el.style.opacity = '0';
      this.layer.appendChild(el);
      return { el, x: 0, y: 0, z: 0, lastX: -9999, lastY: -9999, lastO: -1, fadeNear: 0, fadeFar: 1e9, shown: false };
    };
    for (const w of WATERS) {
      const it = mk('ltw-water-label') as Item & { name: HTMLSpanElement; bar: HTMLSpanElement };
      it.name = document.createElement('span');
      it.bar = document.createElement('span');
      it.bar.className = 'ltw-water-danger';
      it.el.append(it.name, it.bar);
      it.x = w.center.x; it.y = 2; it.z = w.center.y;
      it.fadeFar = 5200;
      this.waters.set(w.id, it);
    }
    for (const p of PORTS) {
      const it = mk('ltw-port-label') as Item & { name: HTMLSpanElement; badge: HTMLSpanElement };
      it.el.dataset.kind = p.kind;
      it.name = document.createElement('span');
      it.name.className = 'ltw-port-name';
      it.badge = document.createElement('span');
      it.badge.className = 'ltw-port-badge';
      it.el.append(it.name, it.badge);
      const pi = info[p.id];
      it.x = p.town.x; it.y = pi ? pi.labelY : 20; it.z = p.town.y;
      it.fadeFar = KIND_FAR[p.kind] ?? 3000;
      this.ports.set(p.id, it);
    }
    for (let i = 0; i < 2; i++) {
      const it = mk('ltw-ship-label') as Item & { id: string | null };
      it.id = null;
      this.ships.push(it);
    }
    this.setLang(lang);
  }

  setLang(lang: Lang) {
    this.lang = lang;
    for (const p of PORTS) this.ports.get(p.id)!.name.textContent = p.name[lang];
    for (const w of WATERS) this.waters.get(w.id)!.name.textContent = w.name[lang];
    for (const s of this.ships) s.id = null;
  }

  setBadges(b: Record<string, { text: string; tone?: string }>) {
    for (const [id, it] of this.ports) {
      const v = b[id];
      const text = v ? v.text : '';
      if (it.badge.textContent !== text) it.badge.textContent = text;
      const tone = v?.tone ?? '';
      if (it.badge.dataset.tone !== tone) it.badge.dataset.tone = tone;
    }
  }

  private place(it: Item, camera: THREE.Camera, w: number, h: number, visible: boolean, dy: number, centre = true) {
    let o = 0;
    let sx = 0, sy = 0;
    if (visible) {
      const v = this.v.set(it.x, it.y, it.z);
      const d = v.distanceTo(camera.position);
      v.project(camera);
      if (v.z < 1 && v.z > -1 && v.x > -1.15 && v.x < 1.15 && v.y > -1.15 && v.y < 1.15) {
        sx = (v.x * 0.5 + 0.5) * w;
        sy = (-v.y * 0.5 + 0.5) * h + dy;
        o = clamp((it.fadeFar - d) / (it.fadeFar * 0.25)) * clamp((d - it.fadeNear) / 40 + 1);
      }
    }
    if (o <= 0.01) {
      if (it.shown) { it.el.style.opacity = '0'; it.shown = false; it.lastO = 0; }
      return;
    }
    if (Math.abs(sx - it.lastX) > 0.25 || Math.abs(sy - it.lastY) > 0.25) {
      it.el.style.transform = `translate3d(${sx.toFixed(1)}px, ${sy.toFixed(1)}px, 0) translate(${centre ? '-50%' : '0'}, -100%)`;
      it.lastX = sx; it.lastY = sy;
    }
    if (Math.abs(o - it.lastO) > 0.02) { it.el.style.opacity = o.toFixed(2); it.lastO = o; }
    it.shown = true;
  }

  update(camera: THREE.Camera, w: number, h: number, world: World, ships: { id: string; name: string; kind: string; x: number; y: number; z: number }[]) {
    // one occlusion test per frame, round-robin: names should not float in front of a mountain
    if (this.occluded && this.showPorts) {
      const id = this.portIds[this.turn++ % this.portIds.length];
      const it = this.ports.get(id)!;
      if (this.occluded(it.x, it.y, it.z, camera)) this.hidden.add(id); else this.hidden.delete(id);
    }
    for (const [id, it] of this.ports) {
      const sel = id === this.selectedPort, hov = id === this.hoverPort;
      it.el.classList.toggle('ltw-selected', sel);
      it.el.classList.toggle('ltw-hover', hov && !sel);
      // an empty shore has no name on the sea until someone lives there (unless you are looking right at it)
      const vacant = !!world.ports[id]?.vacant;
      it.el.classList.toggle('ltw-vacant', vacant);
      this.place(it, camera, w, h, this.showPorts && (vacant ? sel || hov : sel || !this.hidden.has(id)), -4);
    }
    for (const [id, it] of this.waters) {
      const show = this.showWaters || id === this.selectedWater;
      if (show) {
        const d = world.waters[id]?.danger ?? 0;
        it.bar.style.transform = `scaleX(${clamp(Math.pow(Math.max(0, d), 0.6) * 1.1).toFixed(2)})`;
      }
      this.place(it, camera, w, h, show, 0);
    }
    for (let i = 0; i < this.ships.length; i++) {
      const it = this.ships[i];
      const s = ships[i];
      if (s) {
        if (it.id !== s.id) { it.id = s.id; it.el.textContent = s.name; it.el.dataset.kind = s.kind; }
        it.x = s.x; it.y = s.y; it.z = s.z;
      }
      this.place(it, camera, w, h, !!s, -6);
    }
  }

  dispose() { this.layer.remove(); }
}
