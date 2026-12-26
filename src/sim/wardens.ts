// Harbour Wardens: too few cutters for too much sea, so they follow the alarm.
import { emit } from './chronicle';
import { resolveArrest } from './combat';
import { PORT, WATER, WATERS, waterAt } from './data';
import { INFAMY, spotOf, trailIn } from './infamy';
import { pushToSea, seaPath } from './nav';
import { clamp, dist, lerp, range, weighted } from './rng';
import { fighting, followPath, keepAtSea, setPath, steerToward, visibility } from './sailing';
import type { DecisionOption, Ship, World } from './types';

function patrolPoint(w: World, waterId: string) {
  const c = WATER[waterId].center;
  return pushToSea({ x: c.x + range(w, -160, 160), y: c.y + range(w, -140, 140) });
}

export function wardenPlan(w: World, s: Ship) {
  const mem = s.warden!;
  const port = w.ports[s.portId ?? s.homePortId];
  // listen to the harbour: alarm follows the danger talk of the docks
  for (const wd of WATERS) {
    const talk = Math.max(port.news.danger[wd.id] ?? 0, w.waters[wd.id].danger * 0.6);
    mem.alarm[wd.id] = lerp(mem.alarm[wd.id] ?? 0.2, talk, 0.5);
  }
  const home = PORT[s.homePortId].dock;
  const opts: (DecisionOption & { water: string; u: number })[] = [];
  for (const wd of WATERS) {
    const alarm = mem.alarm[wd.id];
    const others = w.ships.filter((o) => o !== s && o.alive && o.kind === 'warden' && o.destWaterId === wd.id).length;
    const ward = w.waters[wd.id].wardUntil > w.t ? 1.5 : 0;
    const far = dist(home, wd.center);
    // (a pirate with a price on his head struck here not long ago: infamy.ts)
    const trail = trailIn(w, wd.id) ? INFAMY.pull : 0;
    const u = alarm * 3 + ward + trail - others * 0.9 - far / 1400;
    opts.push({
      key: 'opt.patrol', params: { water: wd.id }, score: Math.round(u * 100) / 100, chosen: false, water: wd.id, u,
      parts: { alarm: Math.round(alarm * 100), others, dist: Math.round(far), ward: ward > 0 ? 1 : 0, ...(trail ? { trail: 1 } : {}) },
    });
  }
  const pickI = weighted(w, opts.map((o) => Math.exp(o.u / 0.4)));
  const chosen = opts[pickI];
  chosen.chosen = true;
  opts.sort((a, b) => b.u - a.u);
  // the water chosen is always among the choices shown, even when the dice sent the cutter somewhere unlikely
  const shown = opts.slice(0, 5);
  if (!shown.includes(chosen)) shown[shown.length - 1] = chosen;
  s.destWaterId = chosen.water;
  s.destPortId = null;
  s.portId = null;
  s.state = 'sailing';
  s.phaseT = w.t;
  setPath(s, seaPath(s.pos, patrolPoint(w, chosen.water)));
  s.decision = {
    t: w.t, key: 'goal.patrol', params: { water: chosen.water },
    reasons: [
      chosen.parts.ward ? { key: 'why.wardOrder', params: { water: chosen.water }, weight: 0.8 } : { key: 'why.alarm', params: { water: chosen.water, pct: chosen.parts.alarm }, weight: 0.6 },
      ...(chosen.parts.trail ? [{ key: 'why.trail', params: { water: chosen.water }, weight: 0.5 }] : []),
      ...(chosen.parts.others === 0 ? [{ key: 'why.uncovered', params: { water: chosen.water }, weight: 0.3 }] : []),
    ],
    options: shown.map(({ key, params, score, parts, chosen }) => ({ key, params, score, parts, chosen })),
  };
}

function wardenDock(w: World, s: Ship) {
  const best = s.homePortId;
  s.state = 'docked';
  s.portId = best;
  s.destPortId = null;
  s.speed = 0;
  s.path = [];
  s.hull = Math.min(100, s.hull + 60);
  s.crew = s.maxCrew;
  s.morale = clamp(s.morale + 0.15, 0, 1);
  s.busyUntil = w.t + range(w, 6, 12);
  s.decision = { t: w.t, key: 'goal.resupply', params: { port: best }, reasons: [{ key: 'why.resupply', weight: 0.2 }], options: [] };
}

function scan(w: World, s: Ship) {
  if (w.t < s.cooldownUntil || s.state === 'hunting') return;
  const R = 150 * (0.5 + 0.5 * visibility(w, s.pos));
  let best: Ship | null = null;
  let bd = R;
  for (const o of w.ships) {
    if (!o.alive || o.kind !== 'pirate' || o.state === 'docked') continue;
    const d = dist(o.pos, s.pos);
    // pirates in the act are easier to spot — and so is one whose sails every lookout has been told of (infamy.ts)
    const eff = (o.state === 'hunting' ? d * 0.7 : d) * spotOf(o);
    if (eff < bd) { bd = eff; best = o; }
  }
  if (best) {
    s.state = 'hunting';
    s.targetShipId = best.id;
    s.phaseT = w.t;
    const wid = waterAt(best.pos.x, best.pos.y);
    s.warden!.alarm[wid] = clamp((s.warden!.alarm[wid] ?? 0) + 0.3, 0, 1);
    s.decision = { t: w.t, key: 'goal.pursue', params: { ship: best.id }, reasons: [{ key: 'why.sighted', params: { ship: best.id, water: wid }, weight: 0.8 }], options: [] };
  }
}

export function stepWarden(w: World, s: Ship, dt: number) {
  switch (s.state) {
    case 'docked':
      s.speed = 0;
      if (w.t >= s.busyUntil) wardenPlan(w, s);
      return;
    case 'sailing':
      if (followPath(w, s, dt)) { s.state = 'patrolling'; s.phaseT = w.t; s.path = []; s.pathIdx = 0; }
      scan(w, s);
      return;
    case 'patrolling': {
      const water = s.destWaterId ?? 'glasswater';
      if (s.pathIdx >= s.path.length) setPath(s, [patrolPoint(w, water)]);
      if (steerToward(w, s, s.path[s.pathIdx], dt, 0.7) < 12) s.pathIdx = s.path.length;
      keepAtSea(s);
      scan(w, s);
      if (s.state !== 'patrolling') return;
      const days = (w.t - s.phaseT) / 24;
      if (days > 3.2 || s.hull < 55) {
        // a quiet patrol lowers the alarm for that water
        if (days > 3) s.warden!.alarm[water] *= 0.6;
        s.state = 'returning';
        s.destPortId = s.homePortId;
        setPath(s, seaPath(s.pos, s.homePortId));
        s.decision = { t: w.t, key: 'goal.returnPatrol', params: { port: s.homePortId, water }, reasons: [{ key: s.hull < 55 ? 'why.licking' : 'why.patrolDone', params: { water }, weight: 0.2 }], options: [] };
      }
      return;
    }
    case 'hunting': {
      const t = w.ships.find((x) => x.id === s.targetShipId);
      const lose = () => {
        if (t && t.pursuerId === s.id) t.pursuerId = null;
        s.targetShipId = null;
        s.state = 'patrolling';
        s.path = [];
        s.pathIdx = 0;
        s.decision = { t: w.t, key: 'goal.patrol', params: { water: s.destWaterId ?? '' }, reasons: [{ key: 'why.lostPrey', weight: -0.2 }], options: [] };
      };
      if (!t || !t.alive || t.state === 'docked' || t.kind !== 'pirate') return lose();
      const d = dist(t.pos, s.pos);
      if (w.t - s.phaseT > 7 || d > 300) return lose();
      const lead = clamp(d / s.baseSpeed, 0, 6) * 0.7;
      steerToward(w, s, { x: t.pos.x + Math.cos(t.heading) * t.speed * lead, y: t.pos.y + Math.sin(t.heading) * t.speed * lead }, dt, 1.05);
      keepAtSea(s);
      if (d < 120 && t.pursuerId !== s.id && t.state !== 'fleeing' && t.state !== 'returning') {
        // the pirate sees the cutter coming and runs (handled in its own perceive), mark it
        t.pursuerId = s.id;
      }
      if (d < 13) {
        resolveArrest(w, s, t);
        if (s.alive && s.state === 'hunting') lose();
      }
      return;
    }
    case 'returning':
    case 'fleeing':
      if (followPath(w, s, dt)) wardenDock(w, s);
      return;
  }
}
void emit; void fighting;
