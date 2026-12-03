// ---------------------------------------------------------------------------
// Navigation: a visibility graph around the islands. Ships sail straight lines
// between graph nodes that never cross land, so no lane is hand-authored.
// ---------------------------------------------------------------------------
import { ISLANDS, PORTS, WORLD_BOUNDS, waterAt } from './data';
import type { Vec2 } from './types';

const MARGIN = 26; // clearance kept from every island
const RING = 58; // ring of waypoints this far outside the shore
const RING_N = 10;

interface Node {
  p: Vec2;
  /** island this node belongs to (ring or dock) */
  isl: number;
  dock?: string;
}

const nodes: Node[] = [];
const adj: { to: number; d: number }[][] = [];
let built = false;
const dockNode: Record<string, number> = {};

/** true if the segment a-b stays clear of every island (own island: tighter margin) */
function clear(a: Vec2, b: Vec2, ownA = -1, ownB = -1): boolean {
  const dx = b.x - a.x;
  const dy = b.y - a.y;
  const len2 = dx * dx + dy * dy || 1e-9;
  for (let i = 0; i < ISLANDS.length; i++) {
    const isl = ISLANDS[i];
    const m = i === ownA || i === ownB ? 6 : MARGIN;
    const r = isl.radius + m;
    let t = ((isl.center.x - a.x) * dx + (isl.center.y - a.y) * dy) / len2;
    t = t < 0 ? 0 : t > 1 ? 1 : t;
    const px = a.x + dx * t - isl.center.x;
    const py = a.y + dy * t - isl.center.y;
    if (px * px + py * py < r * r) return false;
  }
  return true;
}

function inside(p: Vec2, skip = -1, margin = MARGIN): boolean {
  for (let i = 0; i < ISLANDS.length; i++) {
    if (i === skip) continue;
    const isl = ISLANDS[i];
    const r = isl.radius + margin;
    const dx = p.x - isl.center.x;
    const dy = p.y - isl.center.y;
    if (dx * dx + dy * dy < r * r) return true;
  }
  return false;
}

function build() {
  if (built) return;
  built = true;
  ISLANDS.forEach((isl, i) => {
    const n = isl.radius > 40 ? RING_N : 7;
    for (let k = 0; k < n; k++) {
      const a = (k / n) * Math.PI * 2 + isl.seed;
      const p = { x: isl.center.x + Math.cos(a) * (isl.radius + RING), y: isl.center.y + Math.sin(a) * (isl.radius + RING) };
      if (inside(p, i)) continue;
      if (p.x < WORLD_BOUNDS.minX + 20 || p.x > WORLD_BOUNDS.maxX - 20 || p.y < WORLD_BOUNDS.minY + 20 || p.y > WORLD_BOUNDS.maxY - 20) continue;
      nodes.push({ p, isl: i });
    }
  });
  for (const port of PORTS) {
    const i = ISLANDS.findIndex((x) => x.id === port.islandId);
    dockNode[port.id] = nodes.length;
    nodes.push({ p: port.dock, isl: i, dock: port.id });
  }
  for (let i = 0; i < nodes.length; i++) adj.push([]);
  for (let i = 0; i < nodes.length; i++) {
    for (let j = i + 1; j < nodes.length; j++) {
      const a = nodes[i];
      const b = nodes[j];
      // docks only connect outward through open water near their own island
      if (!clear(a.p, b.p, a.dock ? a.isl : -1, b.dock ? b.isl : -1)) continue;
      const d = Math.hypot(a.p.x - b.p.x, a.p.y - b.p.y);
      adj[i].push({ to: j, d });
      adj[j].push({ to: i, d });
    }
  }
}

function dijkstra(src: number, dst: number, extra?: { node: number; links: { to: number; d: number }[] }[]): number[] {
  const n = nodes.length + (extra ? extra.length : 0);
  const distTo = new Float64Array(n).fill(Infinity);
  const prev = new Int32Array(n).fill(-1);
  const done = new Uint8Array(n);
  distTo[src] = 0;
  const links = (i: number) => {
    if (i < nodes.length) return adj[i];
    return extra![i - nodes.length].links;
  };
  // extra nodes also need reverse links
  const rev: Record<number, { to: number; d: number }[]> = {};
  if (extra) {
    for (const e of extra) for (const l of e.links) (rev[l.to] ||= []).push({ to: e.node, d: l.d });
  }
  for (;;) {
    let u = -1;
    let best = Infinity;
    for (let i = 0; i < n; i++) {
      if (!done[i] && distTo[i] < best) {
        best = distTo[i];
        u = i;
      }
    }
    if (u < 0 || u === dst) break;
    done[u] = 1;
    const relax = (l: { to: number; d: number }) => {
      const nd = best + l.d;
      if (nd < distTo[l.to]) {
        distTo[l.to] = nd;
        prev[l.to] = u;
      }
    };
    for (const l of links(u)) relax(l);
    const r = rev[u];
    if (r) for (const l of r) relax(l);
  }
  const out: number[] = [];
  if (!isFinite(distTo[dst])) return out;
  for (let u = dst; u >= 0; u = prev[u]) out.push(u);
  return out.reverse();
}

const portPathCache: Record<string, { pts: Vec2[]; len: number }> = {};

/** Sea path between two ports (dock to dock). Cached. */
export function portPath(from: string, to: string): { pts: Vec2[]; len: number } {
  build();
  const key = from + '>' + to;
  let c = portPathCache[key];
  if (!c) {
    const ids = dijkstra(dockNode[from], dockNode[to]);
    const pts = ids.map((i) => nodes[i].p);
    c = { pts, len: pathLength(pts) };
    portPathCache[key] = c;
    portPathCache[to + '>' + from] = { pts: pts.slice().reverse(), len: c.len };
  }
  return c;
}

export function pathLength(pts: Vec2[]): number {
  let s = 0;
  for (let i = 1; i < pts.length; i++) s += Math.hypot(pts[i].x - pts[i - 1].x, pts[i].y - pts[i - 1].y);
  return s;
}

/** push a point out of any island it is inside of */
export function pushToSea(p: Vec2, margin = MARGIN + 4): Vec2 {
  let { x, y } = p;
  for (let k = 0; k < 3; k++) {
    for (const isl of ISLANDS) {
      const dx = x - isl.center.x;
      const dy = y - isl.center.y;
      const r = isl.radius + margin;
      const d = Math.hypot(dx, dy);
      if (d < r) {
        const s = r / (d || 1);
        x = isl.center.x + (dx || 1) * s;
        y = isl.center.y + dy * s;
      }
    }
  }
  x = Math.max(WORLD_BOUNDS.minX + 30, Math.min(WORLD_BOUNDS.maxX - 30, x));
  y = Math.max(WORLD_BOUNDS.minY + 30, Math.min(WORLD_BOUNDS.maxY - 30, y));
  return { x, y };
}

/** Path between two arbitrary sea points (or a port id as destination). */
export function seaPath(from: Vec2, to: Vec2 | string): Vec2[] {
  build();
  const a = pushToSea(from, 8);
  const toPort = typeof to === 'string' ? to : null;
  const b = toPort ? nodes[dockNode[toPort]].p : pushToSea(to as Vec2);
  if (!toPort && clear(a, b)) return [a, b];
  const mk = (p: Vec2, idx: number) => {
    const links: { to: number; d: number }[] = [];
    for (let i = 0; i < nodes.length; i++) {
      const n = nodes[i];
      // a ship leaving a dock area may be inside the margin of its nearest island
      if (clear(p, n.p, nearIsland(p), n.dock ? n.isl : -1)) links.push({ to: i, d: Math.hypot(p.x - n.p.x, p.y - n.p.y) });
    }
    return { node: idx, links };
  };
  const extra = [mk(a, nodes.length)];
  let dst: number;
  if (toPort) dst = dockNode[toPort];
  else {
    extra.push(mk(b, nodes.length + 1));
    dst = nodes.length + 1;
  }
  const ids = dijkstra(nodes.length, dst, extra);
  if (!ids.length) return [a, b];
  return ids.map((i) => (i === nodes.length ? a : i === nodes.length + 1 ? b : nodes[i].p));
}

function nearIsland(p: Vec2): number {
  for (let i = 0; i < ISLANDS.length; i++) {
    const isl = ISLANDS[i];
    const r = isl.radius + MARGIN + 2;
    const dx = p.x - isl.center.x;
    const dy = p.y - isl.center.y;
    if (dx * dx + dy * dy < r * r) return i;
  }
  return -1;
}

/** Which waters does a path cross, and for what share of its length? */
export function pathWaters(pts: Vec2[]): Record<string, number> {
  const out: Record<string, number> = {};
  let total = 0;
  for (let i = 1; i < pts.length; i++) {
    const a = pts[i - 1];
    const b = pts[i];
    const len = Math.hypot(b.x - a.x, b.y - a.y);
    const steps = Math.max(1, Math.round(len / 40));
    for (let s = 0; s < steps; s++) {
      const k = (s + 0.5) / steps;
      const w = waterAt(a.x + (b.x - a.x) * k, a.y + (b.y - a.y) * k);
      out[w] = (out[w] || 0) + len / steps;
      total += len / steps;
    }
  }
  for (const k in out) out[k] /= total || 1;
  return out;
}

const portWatersCache: Record<string, Record<string, number>> = {};
export function portPathWaters(from: string, to: string): Record<string, number> {
  const key = from + '>' + to;
  return (portWatersCache[key] ||= pathWaters(portPath(from, to).pts));
}

let lanePts: Record<string, { p: Vec2; key: string }[]> | null = null;
/** points on the natural port-to-port sea roads, grouped by water (where pirates wait) */
export function lanePointsIn(waterId: string): { p: Vec2; key: string }[] {
  if (!lanePts) {
    lanePts = {};
    const market = PORTS.filter((p) => !p.hidden && !p.frontier);
    for (const a of market) for (const b of market) {
      if (a.id >= b.id) continue;
      const pts = portPath(a.id, b.id).pts;
      for (let i = 1; i < pts.length; i++) {
        const len = Math.hypot(pts[i].x - pts[i - 1].x, pts[i].y - pts[i - 1].y);
        const n = Math.max(1, Math.round(len / 45));
        for (let k = 0; k < n; k++) {
          const t = (k + 0.5) / n;
          const p = { x: pts[i - 1].x + (pts[i].x - pts[i - 1].x) * t, y: pts[i - 1].y + (pts[i].y - pts[i - 1].y) * t };
          // not under a harbour's guns
          if (market.some((m) => m.kind !== 'haven' && Math.hypot(m.dock.x - p.x, m.dock.y - p.y) < 120)) continue;
          (lanePts[waterAt(p.x, p.y)] ||= []).push({ p, key: a.id + '|' + b.id });
        }
      }
    }
  }
  return lanePts[waterId] ?? [];
}

export function isLand(p: Vec2, margin = 0): boolean {
  return inside(p, -1, margin);
}

/** debug / tests */
export function navStats() {
  build();
  return { nodes: nodes.length, edges: adj.reduce((s, a) => s + a.length, 0) / 2 };
}
