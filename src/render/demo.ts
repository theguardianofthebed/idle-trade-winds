// ---------------------------------------------------------------------------
// Standalone demo of the world renderer:  /render-demo.html
//   ?hour=19 &storm=1 &rain=1 &fog=1 &quality=high &lanes=1 &danger=1 &labels=0
//   &days=20 (pre-run the sim) &speed=0.4 (game hours per second; 0 = paused)
//   &focus=auremar | &ship=3 (index) &dist=300 &yaw=0.5 &tilt=-0.2 &lang=ko
//   &festival=auremar &feast=auremar &feastin=60 (a festival cried, that many hours off) &fire=tidewick &fireago=48 (a great fire there, that many hours ago: 0 = the fire itself; &mended=12 = that many days of its timber gone in) &wanted=1 (a price on the first pirate's head; the view goes to that ship) &own=hauler,runner,stout (the player's ships, one of each design named; pick them with &ship=0&mine=1; &lineup=1 sets them abreast at sea — use with &speed=0) &fx=1 (fire one of every effect) &season=2 &overcast=0.7 &hud=0
// Keys: 1-4 overlays, T +3 hours, P pause, F festival, B bless, L lightning.
// ---------------------------------------------------------------------------
import { PORT, PORTS, WATERS, createWorld, hourOf, stepWorld } from '../sim';
import { burn, dailyMend } from '../sim/calamity';
import { dailyInfamy } from '../sim/infamy';
import { OWN_FACTION } from '../sim/data';
import { issue } from '../sim/command';
import { launchCost } from '../sim/fleet';
import { advance } from '../sim/sim';
import type { DesignId, FxKind, Selection, World } from '../sim/types';
import { spawnCell } from '../sim/weather';
import { createRenderer, type Lang, type Quality } from './index';

const q = new URLSearchParams(location.search);
const num = (k: string, d: number) => (q.has(k) ? Number(q.get(k)) : d);
const flag = (k: string, d = false) => (q.has(k) ? q.get(k) !== '0' && q.get(k) !== 'false' : d);

let world: World = createWorld(num('seed', 20261203));
const days = num('days', 0);
if (days > 0) advance(world, 24 * days);
for (const d of (q.get('own') ?? '').split(',').filter(Boolean)) {
  world.factions[OWN_FACTION].treasury += launchCost(world, d as DesignId).gold;
  issue(world, { do: 'launch', port: q.get('home') ?? 'auremar', pay: 'gold', design: d as DesignId, strategy: 'steady' });
}
if (q.has('ownrun')) advance(world, num('ownrun', 12));
let lineupAt: { x: number; y: number } | null = null;
if (flag('lineup')) {
  // abreast on open water (&at=x,y), alone on the sea, all heading the same way: to tell the designs apart by eye
  const [ax, ay] = (q.get('at') ?? '120,330').split(',').map(Number);
  const at = { x: ax, y: ay };
  world.ships = world.ships.filter((s) => s.own);
  const mine = world.ships.filter((s) => s.alive && s.own);
  mine.forEach((s, i) => { s.pos = { x: at.x + (i - (mine.length - 1) / 2) * num('gap', 26), y: at.y }; s.heading = num('head', 0); s.state = 'sailing'; s.portId = null; });
  lineupAt = { x: at.x, y: at.y };
}
if (q.has('season')) world.t += 24 * 24 * ((num('season', 0) - Math.floor(world.t / 24 / 24)) & 3);

function setHour(h: number) {
  const cur = hourOf(world.t);
  let d = h - cur;
  if (d < 0) d += 24;
  world.t += d;
  for (const s of world.ships) { s.busyUntil += d; s.cooldownUntil += d; s.phaseT += d; }
  for (const c of world.cells) { c.bornT += d; c.dieT += d; }
}
if (q.has('hour')) setHour(num('hour', 12));

function spawnStorm(x = 240, y = 120, intensity = 0.95) { return spawnCell(world, 'storm', { x, y }, intensity); }
function spawnRain(x = -420, y = -200, intensity = 0.8) { return spawnCell(world, 'rain', { x, y }, intensity); }
function spawnFog(x = -640, y = 380, intensity = 0.85) { return spawnCell(world, 'fog', { x, y }, intensity); }
if (flag('storm')) { const c = spawnStorm(num('sx', 240), num('sy', 120)); c.bornT -= 6; c.dieT += 500; c.vel.x *= 0.1; c.vel.y *= 0.1; }
if (flag('rain')) { const c = spawnRain(); c.bornT -= 6; c.dieT += 500; }
if (flag('fog')) { const c = spawnFog(); c.bornT -= 6; c.dieT += 500; }
if (q.has('overcast')) world.overcast = num('overcast', 0.3);
if (q.has('festival')) world.ports[q.get('festival')!].festivalUntil = world.t + 72;
if (q.has('feast')) world.ports[q.get('feast')!].feastAt = world.t + num('feastin', 60);
if (q.has('fire')) {
  const ago = num('fireago', 0); world.t -= ago; burn(world, world.ports[q.get('fire')!]); world.t += ago;
  // &mended=12: that many days of building with a full timber shelf (the scaffolds go up as the timber goes in)
  const town = world.ports[q.get('fire')!];
  for (let d = 0; d < num('mended', 0); d++) { town.stock.timber = Math.max(town.stock.timber, 40); dailyMend(world, town); }
}
if (q.has('wind')) world.wind.dir = world.wind.targetDir = num('wind', 0.6);

let speed = num('speed', 0.4);
let selection: Selection = null;
const renderer = createRenderer({
  container: document.getElementById('view')!,
  world,
  lang: (q.get('lang') as Lang) || 'en',
  quality: (q.get('quality') as Quality) || 'medium',
  onPick: (sel) => {
    console.log('[pick]', sel);
    selection = sel;
    renderer.setSelection(sel);
  },
  onHover: (sel) => renderer.setHover(sel),
});
renderer.setOverlays({ lanes: flag('lanes'), danger: flag('danger'), labels: flag('labels', true), weather: flag('weather', true) });
if (flag('badges')) renderer.setPortBadges({ auremar: { text: 'ore ↑', tone: 'warn' }, pellam: { text: 'grain ↓', tone: 'good' }, hook: { text: 'unrest', tone: 'bad' } });

const focus = q.get('focus');
if (focus) {
  if (PORT[focus]) renderer.focusOn({ kind: 'port', id: focus }, { distance: num('dist', 300), instant: true });
  else if (focus.includes(',')) { const [x, y] = focus.split(',').map(Number); renderer.focusOn({ x, y }, { distance: num('dist', 600), instant: true }); }
} else if (q.has('dist')) renderer.focusOn({ x: 0, y: 20 }, { distance: num('dist', 1980), instant: true });
if (q.has('sel')) {
  const id = q.get('sel')!;
  selection = PORT[id] ? { kind: 'port', id } : { kind: 'water', id };
  renderer.setSelection(selection);
}
if (lineupAt) renderer.focusOn(lineupAt, { distance: num('dist', 130), instant: true });
let shipFocus = q.has('ship') ? num('ship', 0) : -1;
// &wanted=1: a price on the head of the first pirate captain (red sails and the long streamer), and the view on that ship
if (flag('wanted')) {
  const i = world.ships.findIndex((s) => s.alive && s.kind === 'pirate');
  if (i >= 0) { world.ships[i].stats.raidsWon = 30; world.factions.wardens.treasury = Math.max(world.factions.wardens.treasury, 6000); dailyInfamy(world); shipFocus = i; }
}

function fire(kind: FxKind, x: number, y: number, extra: Partial<{ shipId: string; portId: string; power: number }> = {}) {
  world.fx.push({ kind, pos: { x, y }, ...extra });
}
function fireAll() {
  const a = PORT.auremar;
  fire('trade', a.dock.x, a.dock.y); fire('coins', a.dock.x + 10, a.dock.y, { power: 1.2 });
  fire('invest', a.town.x, a.town.y); fire('festival', a.town.x, a.town.y);
  fire('bless', a.dock.x - 40, a.dock.y + 30, { power: 2 }); fire('curse', a.dock.x + 50, a.dock.y + 30, { power: 2 });
  fire('combat', a.dock.x, a.dock.y + 60, { power: 1.2 }); fire('sink', a.dock.x - 30, a.dock.y + 70);
  fire('spawn', a.dock.x + 30, a.dock.y + 20); fire('flee', a.dock.x + 70, a.dock.y + 70); fire('capture', a.dock.x - 70, a.dock.y + 60);
}

const hud = document.getElementById('hud')!;
if (!flag('hud', true)) hud.style.display = 'none';
let last = performance.now();
let frames = 0, fpsT = 0, fps = 0;
let fxPending = flag('fx') ? 30 : -1;
function loop(now: number) {
  const realDt = Math.min(0.25, (now - last) / 1000);
  last = now;
  let dt = realDt * speed;
  while (dt > 1e-6) { const step = Math.min(0.1, dt); stepWorld(world, step); dt -= step; }
  if (shipFocus >= 0 && frames > 2) {
    const s = world.ships.filter((x) => x.alive && (flag('mine') ? !!x.own : true) && (q.get('kind') ? x.kind === q.get('kind') : true) && (flag('sailing') ? x.state !== 'docked' : true))[shipFocus];
    if (s) {
      selection = { kind: 'ship', id: s.id };
      if (!flag('nosel')) renderer.setSelection(selection);
      renderer.focusOn(selection, { distance: num('dist', 120), instant: true });
      renderer.follow(s.id);
    }
    shipFocus = -1;
  }
  if (fxPending >= 0 && --fxPending < 0) fireAll();
  renderer.frame(world, realDt, speed);
  frames++; fpsT += realDt;
  if (fpsT > 0.5) {
    fps = frames / fpsT; frames = 0; fpsT = 0;
    const st = renderer.stats();
    hud.textContent = `day ${Math.floor(world.t / 24)}  ${hourOf(world.t).toFixed(1)}h   ${fps.toFixed(0)} fps   calls ${st.calls}  tris ${(st.triangles / 1000).toFixed(0)}k  pr ${st.pixelRatio}`;
  }
  requestAnimationFrame(loop);
}
requestAnimationFrame(loop);

const yaw = num('yaw', 0), tilt = num('tilt', 0);
if (yaw || tilt) {
  // nudge the orbit with synthetic right-drags so captures can vary the angle
  const cv = document.querySelector('canvas')!;
  const ev = (type: string, x: number, y: number) => cv.dispatchEvent(new PointerEvent(type, { clientX: x, clientY: y, button: 2, pointerId: 77, bubbles: true }));
  ev('pointerdown', 400, 400); ev('pointermove', 400 - yaw / 0.0055 / 2, 400 + tilt / 0.004 / 2); ev('pointermove', 400 - yaw / 0.0055, 400 + tilt / 0.004); ev('pointerup', 400 - yaw / 0.0055, 400 + tilt / 0.004);
}

window.addEventListener('keydown', (e) => {
  const o = overlayState;
  if (e.key === '1') { o.lanes = !o.lanes; renderer.setOverlays(o); }
  if (e.key === '2') { o.danger = !o.danger; renderer.setOverlays(o); }
  if (e.key === '3') { o.weather = !o.weather; renderer.setOverlays(o); }
  if (e.key === '4') { o.labels = !o.labels; renderer.setOverlays(o); }
  if (e.key === 't') setHour((hourOf(world.t) + 3) % 24);
  if (e.key === 'p') speed = speed ? 0 : 0.4;
  if (e.key === 'f') { world.ports.auremar.festivalUntil = world.t + 48; fire('festival', PORT.auremar.town.x, PORT.auremar.town.y); }
  if (e.key === 'b') fire('bless', PORT.auremar.dock.x, PORT.auremar.dock.y + 30, { power: 2 });
  if (e.key === 'l') { const c = world.cells.find((x) => x.kind === 'storm'); if (c) fire('lightning', c.pos.x, c.pos.y, { power: 1 }); }
  if (e.key === 'x') fireAll();
});
const overlayState = { lanes: flag('lanes'), danger: flag('danger'), labels: flag('labels', true), weather: flag('weather', true) };

declare global { interface Window { __ltw: unknown } }
window.__ltw = {
  get world() { return world; },
  set world(w: World) { world = w; },
  renderer, setHour, spawnStorm, spawnRain, spawnFog, fire, fireAll,
  setSpeed: (hps: number) => { speed = hps; },
  newWorld: (seed?: number) => { world = createWorld(seed); },
  ports: PORTS, waters: WATERS,
  get selection() { return selection; },
};
