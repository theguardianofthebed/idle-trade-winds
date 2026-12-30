// ---------------------------------------------------------------------------
// Idle Trade Wind — 3D world renderer.
// Reads a `World` every frame and draws the Lantern Reach. Never mutates the
// simulation (apart from draining the transient `world.fx` queue).
// ---------------------------------------------------------------------------
import { ResGovernor } from './governor';
import * as THREE from 'three';
import { FACTION, PORT, PORTS, WATER, waterAt } from '../sim/data';
import { OWN_MAX, awaitsWord } from '../sim/fleet';
import { INFAMY, wantedOf } from '../sim/infamy';
import type { LText, Selection, Ship, Vec2, World } from '../sim/types';
import { CameraRig } from './camera';
import { U, createEnv, updateEnv, type Env } from './env';
import { Fx } from './fx';
import { Garlands } from './garland';
import { Ruins } from './ruins';
import { buildTerrain, makeShapes, makeShoreTexture, type Shape } from './islands';
import './labels.css';
import { Pings, seaAim, type Box, type EdgeRoom, type PingShip } from './pings';
import { Labels } from './labels';
import { Beam, DECAL_GLOW, DECAL_RING, DECAL_SELECT, Decals, Gulls, Pillar } from './life';
import { Ambient, GlowPoints, Particles } from './points';
import { Post } from './post';
import { Sea } from './sea';
import { Ships } from './ships';
import { Sky } from './sky';
import { buildTown, type PortInfo, type Sinks } from './towns';
import { Mesher, clamp, makeNoiseTexture, rgb, smooth, type RGB } from './util';
import { Weather } from './weather';
import { Winds } from './winds';
import { makeWorldMaterial } from './worldmat';

export type Lang = 'en' | 'ko';
export type Quality = 'low' | 'medium' | 'high';
export interface Overlays { lanes: boolean; danger: boolean; weather: boolean; labels: boolean; /** ping markers on the player's own ships */ mine: boolean }
export interface RendererOptions {
  container: HTMLElement;
  world: World;
  lang: Lang;
  quality?: Quality;
  onPick?: (sel: Selection) => void;
  onHover?: (sel: Selection) => void;
  /** small name tag over the selected / hovered ship (default true) */
  shipLabels?: boolean;
  /** the name a wanted pirate captain is known by, in the language of the interface (sim/infamy.ts keeps a number
   *  for the name the sea gave him — or none, for a captain known by the name he had; the words are the
   *  interface's). Without it the red marker over such a ship bears the ship's name. */
  wantedName?: (byname: number | undefined, captain: LText) => string;
}
export interface RenderStats { calls: number; triangles: number; points: number; lines: number; geometries: number; textures: number; pixelRatio: number; /** 1 = full sharpness; lower while the renderer is keeping pace on a slow machine */ resScale?: number }
export interface WorldRenderer {
  /** call once per animation frame; `world` may be a different object than last time (load / new game) */
  /** `ahead`: hours the window is into the world's next step (src/pace.ts) — ships and the sun are drawn that far along */
  frame(world: World, realDt: number, timeScale: number, ahead?: number): void;
  resize(): void;
  setSelection(sel: Selection): void;
  setHover(sel: Selection): void;
  focusOn(target: Vec2 | Selection, opts?: { distance?: number; instant?: boolean }): void;
  follow(shipId: string | null): void;
  setOverlays(o: Partial<Overlays>): void;
  /**
   * What of the window lies under the interface (a bare number: so many pixels on the right, under the side panel):
   * the pennants of ships out of view keep clear of it, and the NEXT flight or follow sets its thing in the middle
   * of the sea that is left (tell of the room before flying). Telling of it moves nothing — not even a followed ship.
   */
  setEdgeRoom(room: number | EdgeRoom): void;
  setLang(lang: Lang): void;
  setPortBadges(b: Record<string, { text: string; tone?: 'good' | 'warn' | 'bad' | 'info' }>): void;
  screenOf(pos: Vec2, height?: number): { x: number; y: number; visible: boolean };
  setQuality(q: Quality): void;
  dispose(): void;
  /** draw calls / triangles of the last frame (all passes) */
  stats(): RenderStats;
  /** where the camera is looking and from how far */
  view(): { x: number; y: number; dist: number };
  /** the frame-rate keeper (exposed for checks) */
  governor: ResGovernor;
}

const QUALITY: Record<Quality, { pr: number; detail: number; particles: number; pscale: number }> = {
  low: { pr: 1, detail: 0.7, particles: 1400, pscale: 0.5 },
  medium: { pr: 1.25, detail: 1, particles: 3200, pscale: 1 },
  high: { pr: 2, detail: 1.15, particles: 5200, pscale: 1.35 },
};

const SEL_GOLD = rgb('#ffe6a6');
const SEL_COL: Record<string, RGB> = { merchant: rgb('#ffe2a0'), pirate: rgb('#ff8a72'), warden: rgb('#a9ccff') };
const BLESS = rgb('#ffe9a8');
const OMEN = rgb('#9a6cff');
const MINE = rgb('#cfa9ff');
/** the ring on the water under a pirate with a price on the captain's head */
const WANTED = rgb('#ff5a48');
const MINE_ALERT = rgb('#ffc46b');

/** everything that depends on the quality setting */
class Stage {
  scene = new THREE.Scene();
  noise: THREE.DataTexture;
  shore: THREE.DataTexture;
  shapes: Shape[];
  worldMat: THREE.ShaderMaterial;
  /** the land and its towns: the same, but a great fire can char it (worldmat.ts) */
  landMat: THREE.ShaderMaterial;
  islands: THREE.Mesh[] = [];
  /** per harbour: the extra quarters shown at 1, 2, 3 ranks above its founding size */
  growth: Record<string, (THREE.Mesh | null)[]> = {};
  /** the whole first landing of a shore that starts empty (hidden until it is settled) */
  landing: Record<string, THREE.Mesh | null> = {};
  sky: Sky; sea: Sea; ships: Ships; weather: Weather; winds: Winds;
  lights: GlowPoints; ambient: Ambient; gulls: Gulls; particles: Particles; decals: Decals;
  beam: Beam | null = null;
  pillar: Pillar; pillarHover: Pillar;
  fx: Fx;
  garlands: Garlands;
  ruins: Ruins;
  info: Record<string, PortInfo> = {};
  post: Post;

  constructor(renderer: THREE.WebGLRenderer, camera: THREE.Camera, public quality: Quality) {
    const q = QUALITY[quality];
    this.noise = makeNoiseTexture(256);
    U.uNoise.value = this.noise;
    this.shapes = makeShapes();
    this.shore = makeShoreTexture(this.shapes, quality === 'low' ? 1024 : 1536);
    this.worldMat = makeWorldMaterial();
    this.landMat = makeWorldMaterial(true);
    this.sky = new Sky();
    this.sea = new Sea(this.shore, quality);
    this.weather = new Weather(quality);
    this.lights = new GlowPoints(3200);
    this.ambient = new Ambient();
    this.gulls = new Gulls();
    let beacon: [number, number, number] | null = null;
    const sinks: Sinks = {
      light: (x, y, z, c, size, flicker = 0.2, night = 1) => this.lights.add(x, y, z, c, size, flicker, night),
      ambient: (type, x, y, z, c, size, count = 1, spread = 0) => this.ambient.add(type, x, y, z, c, size, count, spread),
      gulls: (x, y, z, r, n) => this.gulls.add(x, y, z, r, n),
      puff: (x, y, z, size, alpha) => this.weather.addMist(x, y, z, size, alpha),
      beacon: (x, y, z) => { beacon = [x, y, z]; },
    };
    for (const sh of this.shapes) {
      const m = new Mesher();
      buildTerrain(m, sh, q.detail);
      if (sh.port) {
        // the quarters a town gains as it rises in rank are built now and kept hidden,
        // so that showing them later costs nothing and nothing pops in while the view moves
        const quarters = [new Mesher(), new Mesher(), new Mesher()];
        // a shore that starts empty keeps its whole landing in a mesh of its own, shown once settlers arrive
        const tm = sh.port.frontier ? new Mesher() : m;
        this.info[sh.port.id] = buildTown(tm, sh, sinks, q.detail, quarters);
        const hidden = (g: Mesher) => {
          if (!g.count) return null;
          const gm = new THREE.Mesh(g.build(), this.landMat);
          gm.matrixAutoUpdate = false;
          gm.visible = false;
          this.islands.push(gm);
          this.scene.add(gm);
          return gm;
        };
        this.growth[sh.port.id] = quarters.map(hidden);
        if (sh.port.frontier) {
          this.landing[sh.port.id] = hidden(tm);
          this.gulls.add(sh.cx, sh.def.height * 0.8 + 6, sh.cz, sh.R * 0.9, quality === 'low' ? 1 : 3);
        }
      }
      else if (sh.R > 22) this.gulls.add(sh.cx, sh.def.height * 0.8 + 6, sh.cz, sh.R * 0.9, quality === 'low' ? 1 : 3);
      const mesh = new THREE.Mesh(m.build(), this.landMat);
      mesh.matrixAutoUpdate = false;
      this.islands.push(mesh);
      this.scene.add(mesh);
    }
    this.lights.commit();
    this.ships = new Ships(this.worldMat);
    this.winds = new Winds(quality);
    this.particles = new Particles(q.particles);
    this.decals = new Decals(200);
    this.pillar = new Pillar(rgb('#ffe2a0'));
    this.pillarHover = new Pillar(rgb('#d8ecff'));
    this.fx = new Fx(this.particles, q.pscale);
    this.fx.heightAt = (x, z) => this.heightAt(x, z);
    this.garlands = new Garlands(this.worldMat);
    this.garlands.heightAt = (x, z) => this.heightAt(x, z);
    this.ruins = new Ruins(this.worldMat);
    this.ruins.heightAt = (x, z) => this.heightAt(x, z);
    this.scene.add(this.sky.mesh, this.sea.mesh, this.ships.group, this.ships.wake, this.decals.mesh, this.winds.group, this.weather.group);
    this.scene.add(this.garlands.group, this.ruins.group, this.lights.points, this.garlands.glow.points, this.ships.lanterns.points, this.ambient.build(), this.gulls.build(), this.particles.points, this.pillar.mesh, this.pillarHover.mesh);
    if (beacon) {
      const b = beacon as [number, number, number];
      this.beam = new Beam(b[0], b[1], b[2]);
      this.scene.add(this.beam.mesh);
    }
    this.post = new Post(renderer, this.scene, camera, quality);
  }

  heightAt(x: number, z: number): number {
    for (const sh of this.shapes) {
      const dx = x - sh.cx, dz = z - sh.cz;
      if (dx * dx + dz * dz < sh.R * sh.R) return Math.max(0, sh.height(x, z));
    }
    return 0;
  }

  dispose() {
    for (const m of this.islands) m.geometry.dispose();
    this.worldMat.dispose();
    this.landMat.dispose();
    this.sky.dispose(); this.sea.dispose(); this.ships.dispose(); this.weather.dispose(); this.winds.dispose();
    this.lights.dispose(); this.garlands.dispose(); this.ruins.dispose(); this.ambient.dispose(); this.gulls.dispose(); this.particles.dispose(); this.decals.dispose();
    this.beam?.dispose(); this.pillar.dispose(); this.pillarHover.dispose();
    this.noise.dispose(); this.shore.dispose();
    this.post.dispose();
  }
}

export function createRenderer(opts: RendererOptions): WorldRenderer {
  const container = opts.container;
  if (getComputedStyle(container).position === 'static') container.style.position = 'relative';
  const canvas = document.createElement('canvas');
  canvas.className = 'ltw-canvas';
  container.appendChild(canvas);
  const renderer = new THREE.WebGLRenderer({ canvas, antialias: false, alpha: false, powerPreference: 'high-performance', stencil: false });
  renderer.setClearColor(0x0a1630, 1);
  renderer.info.autoReset = false;
  renderer.toneMapping = THREE.NoToneMapping;

  let quality: Quality = opts.quality ?? 'medium';
  let lang: Lang = opts.lang;
  let world = opts.world;
  let disposed = false;
  const overlays: Overlays = { lanes: false, danger: false, weather: true, labels: true, mine: true };
  let selection: Selection = null;
  let hover: Selection = null;
  let followId: string | null = null;
  let cssW = 1, cssH = 1, pixelRatio = 1;
  let lastStats: RenderStats = { calls: 0, triangles: 0, points: 0, lines: 0, geometries: 0, textures: 0, pixelRatio: 1 };
  let slowTimer = 10;
  let hoverDirty = false;
  const env: Env = createEnv();
  const v3 = new THREE.Vector3();
  const routeBuf = new Float32Array(2 * 300);
  const route = { pts: routeBuf, n: 0 };
  const labelShips: { id: string; name: string; kind: string; x: number; y: number; z: number }[] = [];
  const pingShips: PingShip[] = [];
  let edgeRoom: EdgeRoom = {};
  const wantedShips: PingShip[] = [];
  const keepClear: Box[] = [];
  /** where over the water the pennant of one of the player's ships is pinned, and what is left over the masthead for the swell */
  const PING_DECK = 4, PING_SWELL = 1.2;

  const rig = new CameraRig(canvas, {
    onClick: (x, y) => { if (opts.onPick) opts.onPick(pick(x, y, false)); },
    onMove: () => { hoverDirty = true; },
    onUserPan: () => { if (followId) { followId = null; rig.following = false; } },
  });
  let stage = new Stage(renderer, rig.camera, quality);
  let labels = new Labels(container, lang, stage.info);
  // (a pennant for every ship the player may have: there were three, from the days of three ships, and the fourth
  //  and fifth sailed with a ring on the water but no name over them and no arrow at the edge of the screen)
  const pings = new Pings(container, OWN_MAX);
  // (and a red one for each price that can stand at once — a few to spare, for a build that raises the number)
  const wantedPings = new Pings(container, Math.max(4, INFAMY.atOnce), { cls: 'ltw-wanted', edge: false, lift: 8, hang: false });
  wantedPings.onClick = (id) => { if (opts.onPick) opts.onPick({ kind: 'ship', id }); };
  pings.onClick = (id, offscreen) => {
    const sel: Selection = { kind: 'ship', id };
    // (the choice first: it opens the side panel, and the flight is aimed at the sea that is left beside it)
    if (opts.onPick) opts.onPick(sel);
    if (offscreen) focusOn(sel);
  };
  let badges: Record<string, { text: string; tone?: string }> = {};
  wire();

  function wire() {
    stage.fx.shipPos = (id) => stage.ships.pose(id);
    stage.fx.strike = (x, z, power) => stage.weather.strike(x, z, power, rig.camera);
    stage.sea.setDanger(overlays.danger);
    stage.winds.setVisible(overlays.lanes);
    stage.weather.group.visible = overlays.weather;
    slowTimer = 10;
    // a port's name hides while a hill stands between it and the eye
    labels.occluded = (x, y, z, cam) => {
      const cx = cam.position.x - x, cy = cam.position.y - y, cz = cam.position.z - z;
      const len = Math.hypot(cx, cy, cz);
      if (len < 1) return false;
      const dx = cx / len, dy = cy / len, dz = cz / len;
      const far = Math.min(len, 900);
      for (let d = 14; d < far; d += 11) {
        const py = y + dy * d;
        if (py > 240) break;
        if (stage.heightAt(x + dx * d, z + dz * d) > py + 1.5) return true;
      }
      return false;
    };
  }

  function findShip(id: string): Ship | undefined {
    const ships = world.ships;
    for (let i = 0; i < ships.length; i++) if (ships[i].id === id) return ships[i];
    return undefined;
  }

  // --- picking -----------------------------------------------------------------
  function raySphere(ray: THREE.Ray, cx: number, cy: number, cz: number, r: number): number {
    const ox = cx - ray.origin.x, oy = cy - ray.origin.y, oz = cz - ray.origin.z;
    const tca = ox * ray.direction.x + oy * ray.direction.y + oz * ray.direction.z;
    if (tca < 0 && ox * ox + oy * oy + oz * oz > r * r) return -1;
    const d2 = ox * ox + oy * oy + oz * oz - tca * tca;
    if (d2 > r * r) return -1;
    return Math.max(0, tca - Math.sqrt(r * r - d2));
  }
  function pick(x: number, y: number, entitiesOnly: boolean): Selection {
    const ray = rig.rayAt(x, y);
    const pxPerUnit = cssH / (2 * Math.tan((rig.camera.fov * Math.PI) / 360));
    let best: Selection = null;
    let bestT = Infinity;
    stage.ships.forEachPose((id, sx, sy, sz, r) => {
      const d = Math.hypot(sx - ray.origin.x, sy - ray.origin.y, sz - ray.origin.z);
      const rad = Math.max(r * 1.2, (15 * d) / pxPerUnit);
      const t = raySphere(ray, sx, sy + r * 0.45, sz, rad);
      if (t >= 0 && t < bestT) { bestT = t; best = { kind: 'ship', id }; }
    });
    if (best) return best;
    for (const p of PORTS) {
      const info = stage.info[p.id];
      if (!info) continue;
      const gy = stage.heightAt(p.town.x, p.town.y);
      const d = Math.hypot(p.town.x - ray.origin.x, gy - ray.origin.y, p.town.y - ray.origin.z);
      let t = raySphere(ray, p.town.x, gy + 4, p.town.y, Math.max(info.pickR, (20 * d) / pxPerUnit));
      const t2 = raySphere(ray, p.dock.x, 1, p.dock.y, 15);
      if (t < 0 || (t2 >= 0 && t2 < t)) t = t2;
      if (t >= 0 && t < bestT) { bestT = t; best = { kind: 'port', id: p.id }; }
    }
    if (best || entitiesOnly) return best;
    const g = rig.ground(x, y, v3);
    if (!g) return null;
    return { kind: 'water', id: waterAt(g.x, g.z) };
  }

  function sameSel(a: Selection, b: Selection) {
    return a === b || (!!a && !!b && a.kind === b.kind && a.id === b.id);
  }

  // --- keeping pace ------------------------------------------------------------
  // draws at a slightly lower resolution when frames run long (see governor.ts)
  const governor = new ResGovernor();

  // --- layout ------------------------------------------------------------------
  /**
   * Where a thing flown to is to stand: the middle of the sea the interface leaves to be seen (pings.ts: seaAim).
   * Taken when a flight or a follow begins (focusOn · follow) from the room known then — so whoever opens a panel
   * and flies tells of the room first. Not taken again while a ship is followed: a card opening must not slide the view.
   */
  function aim() {
    const a = seaAim(cssW, cssH, edgeRoom);
    rig.aimX = a.x; rig.aimY = a.y; rig.viewH = cssH;
  }
  function resize() {
    cssW = Math.max(1, container.clientWidth);
    cssH = Math.max(1, container.clientHeight);
    pixelRatio = Math.min(window.devicePixelRatio || 1, QUALITY[quality].pr) * governor.scale;
    renderer.setPixelRatio(pixelRatio);
    renderer.setSize(cssW, cssH, false);
    stage.post.setSize(cssW, cssH, pixelRatio);
    rig.setAspect(cssW / cssH);
    rig.viewH = cssH;
  }
  const ro = typeof ResizeObserver !== 'undefined' ? new ResizeObserver(() => { if (!disposed) resize(); }) : null;
  ro?.observe(container);
  resize();

  // --- frame -------------------------------------------------------------------
  function frame(w: World, realDt: number, timeScale: number, ahead = 0) {
    if (disposed) return;
    if (governor.frame(performance.now(), typeof document !== 'undefined' && document.hidden)) resize();
    const dt = clamp(realDt, 0, 0.1);
    if (w !== world) {
      world = w;
      stage.ships.reset();
      stage.winds.reset();
      stage.fx.reset();
      stage.garlands.reset();
      stage.ruins.reset();
      stage.particles.clear();
      slowTimer = 10;
    }
    const animDt = dt * (timeScale <= 0 ? 0.25 : clamp(0.75 + timeScale * 0.6, 0.8, 2.2));
    updateEnv(env, world, animDt, ahead);

    // camera
    if (followId) {
      const pose = stage.ships.pose(followId);
      if (pose) rig.track(pose.x, pose.z);
      else { followId = null; rig.following = false; }
    }
    rig.update(dt);
    const cam = rig.camera;
    const tanHalf = Math.tan((cam.fov * Math.PI) / 360);
    U.uPx.value = (cssH * pixelRatio) / (2 * tanHalf);
    U.uPr.value = pixelRatio;
    U.uFog.value.set(rig.dist * 1.15 + 250, 1 / (2200 + rig.dist * 2.2));

    // world
    stage.sky.update(env, cam, animDt);
    stage.sea.update(env, dt);
    const ships = stage.ships;
    ships.zoomScale = 1 + 0.85 * smooth(350, 2000, rig.dist);
    ships.update(world, env, animDt, stormAt, dt, Math.max(0, timeScale), ahead);
    if (overlays.weather) stage.weather.update(world, env, cam, animDt);
    stage.beam?.update(env.time);

    // slow refresh (lanes, overlay texture)
    slowTimer += dt;
    if (slowTimer > 1) {
      slowTimer = 0;
      // towns that have risen in rank show their new quarters
      for (const id in stage.growth) {
        const port = world.ports[id];
        const lvl = port ? port.rank - port.rank0 : 0;
        stage.growth[id].forEach((gm, i) => { if (gm) gm.visible = i < lvl && !port?.vacant; });
      }
      for (const id in stage.landing) {
        const lm = stage.landing[id];
        if (lm) lm.visible = !!world.ports[id] && !world.ports[id].vacant;
      }
      stage.winds.refresh(world);
      stage.sea.refreshOverlay(world);
    }

    // effects
    const decals = stage.decals;
    decals.begin();
    const fxq = world.fx;
    for (let i = 0; i < fxq.length; i++) stage.fx.play(fxq[i]);
    fxq.length = 0;
    stage.fx.update(animDt, world, env, decals);
    stage.garlands.update(world);
    stage.ruins.update(world);
    stage.particles.update(animDt, env.windX * env.windSpeed, env.windZ * env.windSpeed, env.time);

    // hover from the pointer
    if (hoverDirty) {
      hoverDirty = false;
      const p = rig.pointer();
      const h = p.inside ? pick(p.x, p.y, true) : null;
      if (!sameSel(h, hover)) {
        hover = h;
        if (opts.onHover) opts.onHover(h);
      }
      canvas.style.cursor = rig.dragging() ? 'grabbing' : h ? 'pointer' : '';
    }

    // selection & hover markers
    const zoomK = 1 + rig.dist / 900;
    labelShips.length = 0;
    route.n = 0;
    stage.pillar.goal = 0;
    stage.pillarHover.goal = 0;
    labels.selectedPort = null;
    labels.hoverPort = null;
    labels.selectedWater = null;
    for (let i = 0; i < world.ships.length; i++) {
      const s = world.ships[i];
      if (!s.alive) continue;
      const blessed = s.blessedUntil > world.t, omen = s.omenUntil > world.t;
      if (!blessed && !omen) continue;
      const pose = ships.pose(s.id);
      if (pose) decals.add(pose.x, 1.0, pose.z, pose.r * 2.1, blessed ? BLESS : OMEN, 0.5 + 0.15 * Math.sin(env.time * 2 + i), DECAL_GLOW, 0.1, 0, blessed ? 0.8 : 0.7);
    }
    // the player's own ships: a soft ring on the water, and a ping pennant over it
    pingShips.length = 0;
    if (overlays.mine) {
      for (let i = 0; i < world.ships.length; i++) {
        const s = world.ships[i];
        if (!s.alive || !s.own) continue;
        const pose = ships.pose(s.id);
        if (!pose) continue;
        const alert = awaitsWord(s);
        const beat = 0.5 + 0.5 * Math.sin(env.time * 2.4 + i * 2.1);
        decals.add(pose.x, 1.1, pose.z, pose.r * 1.3 + 2.6 * zoomK + beat * 1.2, alert ? MINE_ALERT : MINE, 0.5 + 0.25 * beat, DECAL_RING, 0.08, 0, 1.2);
        const chosen = !!selection && selection.kind === 'ship' && selection.id === s.id;
        // (the pennant does not ride the swell with its ship: one that rose and fell beside a harbour's name stepped
        //  over the name and back with every wave — it stands at a height of its own, the masthead's with room for the swell)
        pingShips.push({ id: s.id, name: s.name[lang], x: pose.x, y: PING_DECK, z: pose.z, alert, selected: chosen, top: pose.top + PING_SWELL });
      }
    }
    // a pirate with a price on the captain's head: a red ring on the water and the name the sea knows him by.
    // Not one of the map's switches: there are two of them at most, and the chronicle has just told of them.
    wantedShips.length = 0;
    for (let i = 0; i < world.ships.length; i++) {
      const s = world.ships[i];
      if (!s.alive || s.kind !== 'pirate') continue;
      const price = wantedOf(s);
      if (!price) continue;
      const pose = ships.pose(s.id);
      if (!pose) continue;
      const beat = 0.5 + 0.5 * Math.sin(env.time * 1.7 + i * 1.3);
      decals.add(pose.x, 1.1, pose.z, pose.r * 1.3 + 2.6 * zoomK + beat * 1.0, WANTED, 0.45 + 0.25 * beat, DECAL_RING, 0.08, 0, 1.2);
      const chosen = !!selection && selection.kind === 'ship' && selection.id === s.id;
      wantedShips.push({ id: s.id, name: opts.wantedName?.(price.byname, s.captain.name) || s.name[lang], x: pose.x, y: pose.r * 2.1, z: pose.z, alert: false, selected: chosen });
    }
    const mark = (sel: Selection, strong: boolean) => {
      if (!sel) return;
      if (sel.kind === 'ship') {
        const pose = ships.pose(sel.id);
        const s = findShip(sel.id);
        if (!pose || !s) return;
        const col = SEL_COL[s.kind] ?? SEL_GOLD;
        const r = pose.r * 1.25 + 3.2 * zoomK;
        if (strong) {
          decals.add(pose.x, 1.15, pose.z, r, col, 1, DECAL_SELECT, 0.075, 0, 1.15);
          decals.add(pose.x, 1.05, pose.z, r * 1.5, col, 0.28, DECAL_GLOW, 0.1, 0, 1);
          // remaining route
          let n = 0;
          routeBuf[n++] = pose.x; routeBuf[n++] = pose.z;
          if (s.state !== 'docked' && s.path) {
            for (let k = Math.max(0, s.pathIdx); k < s.path.length && n < routeBuf.length - 2; k++) { routeBuf[n++] = s.path[k].x; routeBuf[n++] = s.path[k].y; }
            if (s.path.length === 0 && s.destPortId && PORT[s.destPortId]) { routeBuf[n++] = PORT[s.destPortId].dock.x; routeBuf[n++] = PORT[s.destPortId].dock.y; }
          }
          route.n = n / 2;
          if (route.n >= 2) {
            const ex = routeBuf[n - 2], ez = routeBuf[n - 1];
            decals.add(ex, 1.2, ez, 5 + 2.4 * zoomK, col, 0.8, DECAL_RING, 0.14, 0, 1.3);
            decals.add(ex, 1.2, ez, (5 + 2.4 * zoomK) * (0.4 + 0.3 * Math.sin(env.time * 3)), col, 0.5, DECAL_GLOW, 0.1, 0, 1.2);
          }
        } else decals.add(pose.x, 1.15, pose.z, r, col, 0.6, DECAL_RING, 0.06, 0, 1.1);
        if (opts.shipLabels !== false && !(overlays.mine && s.own) && !wantedOf(s)) labelShips.push({ id: s.id + lang, name: s.name[lang], kind: s.kind, x: pose.x, y: pose.y + 15 * (pose.r / 7), z: pose.z });
      } else if (sel.kind === 'port') {
        const p = PORT[sel.id];
        const info = stage.info[sel.id];
        if (!p || !info) return;
        const gy = stage.heightAt(p.town.x, p.town.y);
        const pil = strong ? stage.pillar : stage.pillarHover;
        pil.goal = 1;
        pil.place(p.town.x, gy - 1, p.town.y, info.pickR * 0.55, 55 + info.pickR);
        const col = strong ? SEL_GOLD : rgb('#e4f0ff');
        decals.add(p.dock.x, 1.15, p.dock.y, 13 + 2.5 * zoomK, col, strong ? 0.9 : 0.5, strong ? DECAL_SELECT : DECAL_RING, 0.07, 0, 1.3);
        decals.add(p.town.x, info.labelY - 2, p.town.y, info.pickR * 0.75, col, strong ? 0.75 : 0.4, DECAL_RING, 0.045, 0, 1.2);
        if (strong) labels.selectedPort = sel.id; else labels.hoverPort = sel.id;
      } else if (sel.kind === 'water') {
        if (strong) labels.selectedWater = sel.id;
      } else if (sel.kind === 'faction') {
        // a faction: softly ring every ship that sails for it
        const f = FACTION[sel.id];
        if (!f) return;
        const col = rgb(f.color);
        for (let i = 0; i < world.ships.length; i++) {
          const s = world.ships[i];
          if (s.factionId !== sel.id || !s.alive) continue;
          const pose = ships.pose(s.id);
          if (pose) decals.add(pose.x, 1.15, pose.z, pose.r * 1.25 + 3 * zoomK, col, strong ? 0.85 : 0.5, DECAL_RING, 0.07, 0, 1.4);
        }
      }
    };
    if (hover && !sameSel(hover, selection)) mark(hover, false);
    mark(selection, true);
    stage.pillar.update(dt, 0.34 + env.night * 0.2);
    stage.pillarHover.update(dt, 0.18 + env.night * 0.1);
    decals.end();
    stage.winds.update(animDt, env.time, route.n >= 2 ? route : null);

    // labels
    labels.showPorts = overlays.labels;
    labels.showWaters = overlays.danger;
    labels.update(cam, cssW, cssH, world, labelShips);
    // (the pennants keep clear of the harbours' names, and those of the player's ships of the red ones besides)
    keepClear.length = 0;
    if (overlays.labels) labels.portBoxes(keepClear);
    wantedPings.update(cam, cssW, cssH, wantedShips, keepClear);
    wantedPings.boxes(keepClear);
    pings.visible = overlays.mine;
    pings.update(cam, cssW, cssH, pingShips, keepClear);

    // draw
    renderer.info.reset();
    const warm = smooth(0.45, 0.0, Math.abs(env.sunH - 0.12));
    // how much of the view lies under a storm: full when the camera is down inside it, nothing from far above
    const gloom = stormAt(rig.tx, rig.tz) * smooth(1100, 350, rig.dist);
    stage.post.render(dt, env.night, warm, env.time, gloom);
    const r = renderer.info.render;
    lastStats = { calls: r.calls, triangles: r.triangles, points: r.points, lines: r.lines, geometries: renderer.info.memory.geometries, textures: renderer.info.memory.textures, pixelRatio, resScale: governor.scale };
  }

  function stormAt(x: number, z: number): number {
    let s = 0;
    const cells = world.cells;
    for (let i = 0; i < cells.length; i++) {
      const c = cells[i];
      if (c.kind !== 'storm') continue;
      const d = Math.hypot(x - c.pos.x, z - c.pos.y) / c.radius;
      if (d < 1.05) s = Math.max(s, smooth(1.05, 0.35, d) * c.intensity);
    }
    return s;
  }

  function focusOn(target: Vec2 | Selection, o: { distance?: number; instant?: boolean } = {}) {
    if (!target) return;
    let x: number, z: number, dist = o.distance;
    if ('kind' in target) {
      if (target.kind === 'ship') {
        const pose = stage.ships.pose(target.id);
        const s = findShip(target.id);
        if (pose) { x = pose.x; z = pose.z; } else if (s) { x = s.pos.x; z = s.pos.y; } else return;
        dist ??= Math.min(rig.gdist, 320);
      } else if (target.kind === 'port') {
        const p = PORT[target.id];
        if (!p) return;
        x = (p.town.x * 2 + p.dock.x) / 3; z = (p.town.y * 2 + p.dock.y) / 3;
        dist ??= Math.min(rig.gdist, p.kind === 'capital' ? 400 : p.kind === 'major' ? 330 : 260);
      } else if (target.kind === 'water') {
        const wd = WATER[target.id];
        if (!wd) return;
        x = wd.center.x; z = wd.center.y;
        dist ??= Math.max(rig.gdist, 800);
      } else {
        const f = FACTION[target.id];
        const p = f ? PORT[f.homePortId] : undefined;
        if (!p) return;
        x = p.town.x; z = p.town.y;
        dist ??= Math.min(rig.gdist, 420);
      }
    } else { x = target.x; z = target.y; }
    if (followId && !('kind' in target && target.kind === 'ship' && target.id === followId)) { followId = null; rig.following = false; }
    aim();
    rig.flyTo(x, z, dist, !!o.instant);
  }

  return {
    frame,
    resize,
    setSelection(sel) { selection = sel; },
    setHover(sel) { hover = sel; },
    focusOn,
    follow(id) {
      followId = id;
      rig.following = !!id;
      if (id) {
        const pose = stage.ships.pose(id);
        aim();
        if (pose) rig.flyTo(pose.x, pose.z, Math.min(rig.gdist, 360));
      }
    },
    setOverlays(o) {
      Object.assign(overlays, o);
      stage.sea.setDanger(overlays.danger);
      stage.winds.setVisible(overlays.lanes);
      stage.weather.group.visible = overlays.weather;
    },
    setEdgeRoom(room) {
      edgeRoom = typeof room === 'number' ? { right: room } : room;
      pings.setRoom(edgeRoom);
      wantedPings.setRoom(edgeRoom);
      // (the aim of the view is not touched here: focusOn and follow take it when they begin)
    },
    setLang(l) { lang = l; labels.setLang(l); },
    setPortBadges(b) { badges = b; labels.setBadges(b); },
    screenOf(pos, height = 0) {
      v3.set(pos.x, height, pos.y).project(rig.camera);
      return { x: (v3.x * 0.5 + 0.5) * cssW, y: (-v3.y * 0.5 + 0.5) * cssH, visible: v3.z > -1 && v3.z < 1 && Math.abs(v3.x) <= 1 && Math.abs(v3.y) <= 1 };
    },
    setQuality(q) {
      if (q === quality || disposed) return;
      quality = q;
      governor.reset();
      stage.dispose();
      labels.dispose();
      stage = new Stage(renderer, rig.camera, quality);
      labels = new Labels(container, lang, stage.info);
      labels.setBadges(badges);
      wire();
      resize();
    },
    dispose() {
      if (disposed) return;
      disposed = true;
      ro?.disconnect();
      rig.dispose();
      stage.dispose();
      labels.dispose();
      pings.dispose();
      wantedPings.dispose();
      renderer.dispose();
      canvas.remove();
    },
    stats: () => lastStats,
    view: () => ({ x: rig.tx, y: rig.tz, dist: rig.dist }),
    governor,
  };
}
