// ---------------------------------------------------------------------------
// Pirate crews: pick a hunting ground, lie in wait, weigh each prey, go home
// to fence the loot — and learn which waters pay and which bite back.
// ---------------------------------------------------------------------------
import { TICK, dayOf, emit, fx } from './chronicle';
import { cargoValue, resolveRaid } from './combat';
import { GOOD, GOOD_IDS, PORT, WATER, WATERS, waterAt } from './data';
import { sellValue } from './economy';
import { knownAs } from './flag';
import { merchantShookOff, merchantThreat } from './merchants';
import { lanePointsIn, pushToSea, seaPath } from './nav';
import { nerve } from './nerve';
import { relation } from './relations';
import { clamp, dist, gauss, lerp, rand, range, weighted } from './rng';
import { fighting, followPath, keepAtSea, setPath, steerToward, visibility } from './sailing';
import { cargoUnits } from './world';
import type { DecisionOption, Ship, World } from './types';

function lurkPoint(w: World, waterId: string, s?: Ship) {
  // pirates wait beside the sea roads; the cunning ones beside the busiest
  const pts = lanePointsIn(waterId);
  if (pts.length) {
    const sharp = s ? s.captain.traits.cunning : 0.5;
    const weights = pts.map((x) => {
      const [a, b] = x.key.split('|');
      const traffic = (w.stats.lanes[a + '>' + b]?.trips ?? 0) + (w.stats.lanes[b + '>' + a]?.trips ?? 0);
      return 0.25 + traffic * (0.3 + sharp);
    });
    const pt = pts[weighted(w, weights)].p;
    return pushToSea({ x: pt.x + range(w, -30, 30), y: pt.y + range(w, -30, 30) });
  }
  const c = WATER[waterId].center;
  for (let i = 0; i < 8; i++) {
    const p = pushToSea({ x: c.x + range(w, -150, 150), y: c.y + range(w, -130, 130) });
    if (waterAt(p.x, p.y) === waterId) return p;
  }
  return pushToSea(c);
}

/** leave the haven: choose where to hunt */
export function piratePlan(w: World, s: Ship) {
  const mem = s.pirate!;
  const tr = s.captain.traits;
  const home = PORT[s.homePortId].dock;
  const opts: (DecisionOption & { water: string; u: number })[] = [];
  for (const wd of WATERS) {
    const rich = mem.rich[wd.id] ?? 30;
    const heat = mem.heat[wd.id] ?? 0.1;
    const far = dist(home, wd.center);
    const crowd = w.ships.filter((o) => o !== s && o.alive && o.kind === 'pirate' && o.destWaterId === wd.id).length;
    const u = rich / 30 - heat * (2.6 - tr.bold * 1.6) - far / 900 - crowd * 0.5 + (w.waters[wd.id].wardUntil > w.t ? -1.2 : 0);
    opts.push({
      key: 'opt.hunt', params: { water: wd.id }, score: Math.round(u * 100) / 100, chosen: false, water: wd.id, u,
      parts: { rich: Math.round(rich), heat: Math.round(heat * 100), dist: Math.round(far), rivals: crowd },
    });
  }
  // softmax: restless captains spread their bets, patient ones go where it pays
  const temp = 0.35 + 0.6 * tr.wander;
  const weights = opts.map((o) => Math.exp(o.u / temp));
  const pickI = weighted(w, weights);
  const chosen = opts[pickI];
  chosen.chosen = true;
  const shownOpts = [...opts].sort((x, y) => y.score - x.score).slice(0, 5);
  if (!shownOpts.includes(chosen)) shownOpts[shownOpts.length - 1] = chosen;
  opts.sort((a, b) => b.u - a.u);
  const best = opts[0];
  s.destWaterId = chosen.water;
  s.destPortId = null;
  s.portId = null;
  s.state = 'sailing';
  mem.sortieStartT = w.t;
  mem.sortieLoot = 0;
  s.phaseT = w.t;
  setPath(s, seaPath(s.pos, lurkPoint(w, chosen.water, s)));
  const reasons = [];
  if ((mem.rich[chosen.water] ?? 0) > 45) reasons.push({ key: 'why.richWater', params: { water: chosen.water, rich: Math.round(mem.rich[chosen.water]) }, weight: 0.7 });
  else reasons.push({ key: 'why.tryWater', params: { water: chosen.water }, weight: 0.3 });
  if ((mem.heat[chosen.water] ?? 0) < 0.2) reasons.push({ key: 'why.coolWater', params: { water: chosen.water }, weight: 0.4 });
  else reasons.push({ key: 'why.hotWater', params: { water: chosen.water, pct: Math.round(mem.heat[chosen.water] * 100) }, weight: -0.4 });
  if (chosen !== best) reasons.push({ key: 'why.gamble', params: { water: best.water }, weight: 0.2 });
  s.decision = {
    t: w.t, key: 'goal.hunt', params: { water: chosen.water }, reasons,
    // show the five best-looking waters, and always the one actually chosen (a gamble may fall outside them)
    options: shownOpts.map(({ key, params, score, parts, chosen }) => ({ key, params, score, parts, chosen })),
  };
}

function goHome(w: World, s: Ship, key: string, why: string) {
  s.state = 'returning';
  s.targetShipId = null;
  s.destPortId = s.homePortId;
  setPath(s, seaPath(s.pos, s.homePortId));
  s.decision = { t: w.t, key, params: { port: s.homePortId }, reasons: [{ key: why, params: { loot: Math.round(s.pirate!.sortieLoot) }, weight: 0.5 }], options: [] };
}

/** back at the haven: fence, pay out, patch up — and remember how the trip paid */
export function pirateDock(w: World, s: Ship) {
  const mem = s.pirate!;
  const port = w.ports[s.homePortId];
  const def = PORT[s.homePortId];
  s.state = 'docked';
  s.portId = s.homePortId;
  s.destPortId = null;
  s.speed = 0;
  s.path = [];
  let got = 0;
  const hook = w.ports['hook'];
  for (const g of GOOD_IDS) {
    const q = s.cargo[g];
    if (!q) continue;
    if (!def.hidden) {
      got += sellValue(port.id, g, port.stock[g], q);
      port.stock[g] += q;
    } else {
      // the Bell has no market: goods are fenced on through Skerry Hook at a discount
      got += q * GOOD[g].basePrice * 0.5;
      hook.stock[g] += q * 0.6;
    }
  }
  s.cargo = {};
  s.gold += got;
  if (!def.hidden) port.tradeToday += got;

  // --- learning: richness of the water we just hunted = loot per day spent
  const water = s.destWaterId;
  const days = Math.max(0.5, (w.t - mem.sortieStartT) / 24);
  if (water) {
    const rate = mem.sortieLoot / days;
    mem.rich[water] = lerp(mem.rich[water] ?? 30, rate, 0.45);
    // talk in the haven: band-mates hear about it too
    for (const o of w.ships) {
      if (o !== s && o.alive && o.kind === 'pirate' && o.factionId === s.factionId && o.pirate) {
        o.pirate.rich[water] = lerp(o.pirate.rich[water] ?? 30, rate, 0.15);
        o.pirate.heat[water] = lerp(o.pirate.heat[water] ?? 0.1, mem.heat[water] ?? 0.1, 0.2);
      }
    }
  }
  if (mem.sortieLoot > 0 || days > 1) {
    emit(w, {
      type: mem.sortieLoot > 60 ? 'ev.pirateHome' : 'ev.pirateEmpty', tag: 'piracy', weight: 1, ships: [s.id], portId: port.id, pos: def.dock, factions: [s.factionId],
      data: { loot: Math.round(mem.sortieLoot), water: water ?? '', days: Math.round(days * 10) / 10 },
    });
  }
  s.morale = clamp(s.morale + (mem.sortieLoot > 120 ? 0.2 : mem.sortieLoot > 30 ? 0.08 : -0.04), 0, 1);
  mem.sortieLoot = 0;

  let rest = range(w, 8, 18);
  if (s.hull < 90 && s.gold > 30) {
    const pts = Math.min(100 - s.hull, Math.floor((s.gold - 20) / 2));
    if (pts > 0) { s.hull += pts; s.gold -= pts * 2; rest += pts * 0.25; }
  }
  while (s.crew < s.maxCrew && s.gold > 60) { s.crew++; s.gold -= 14; }
  if (s.gold > 400) {
    // easy come, easy go: a share is drunk away in the haven (and warms its economy)
    const spree = (s.gold - 400) * 0.3;
    s.gold -= spree;
    hook.tradeToday += spree;
    hook.treasury += spree * 0.2;
  }
  if (s.gold > 800 && s.arms < 1.5 && s.maxCrew < 28) {
    // success breeds a bigger, better-armed crew
    s.arms += 0.06;
    s.maxCrew += 2;
    s.gold -= 450;
    emit(w, { type: 'ev.pirateGrow', tag: 'piracy', weight: 1, ships: [s.id], portId: port.id, pos: def.dock, factions: [s.factionId], data: { crew: s.maxCrew } });
  }
  s.busyUntil = w.t + rest;
  s.decision = { t: w.t, key: 'goal.carouse', params: { port: s.homePortId }, reasons: [{ key: 'why.fencing', weight: 0.3 }], options: [] };
}

/** look around: wardens to avoid, prey worth the risk */
function perceive(w: World, s: Ship): void {
  // one look every tenth of an hour, however finely time is being stepped
  const mem = s.pirate!;
  if (w.t - (mem.lookT ?? -1) < TICK - 1e-9) return;
  mem.lookT = w.t;
  const tr = s.captain.traits;
  const vis = visibility(w, s.pos);
  const night = vis < 0.6;
  const R = 185 * (0.55 + 0.45 * vis) * (0.85 + 0.3 * tr.cunning) * (s.factionId === 'lanterns' && night ? 1.35 : 1);
  const mine = fighting(s);

  // --- wardens first
  for (const o of w.ships) {
    if (!o.alive || o.kind !== 'warden' || o.state === 'docked') continue;
    const d = dist(o.pos, s.pos);
    if (d < R * 1.15 && fighting(o) > mine * (0.55 + 0.5 * tr.bold)) {
      const wid = waterAt(s.pos.x, s.pos.y);
      s.pirate!.heat[wid] = clamp((s.pirate!.heat[wid] ?? 0) + 0.3, 0, 1);
      if (s.targetShipId) {
        const t = w.ships.find((x) => x.id === s.targetShipId);
        if (t && t.pursuerId === s.id) merchantShookOff(w, t, s);
      }
      goHome(w, s, 'goal.evade', 'why.wardenNear');
      s.state = 'fleeing';
      fx(w, { kind: 'flee', pos: { ...s.pos }, shipId: s.id });
      return;
    }
  }
  if (s.state === 'hunting' || w.t < s.cooldownUntil) return;
  if (cargoUnits(s) > s.capacity * 0.85) return;

  // --- prey
  const opts: (DecisionOption & { ship: Ship; ev: number })[] = [];
  for (const o of w.ships) {
    if (!o.alive || o.kind !== 'merchant' || o.state === 'docked' || w.t < o.cooldownUntil) continue;
    const d = dist(o.pos, s.pos);
    if (d > R) continue;
    // too close to a harbour's guns
    let nearPort = false;
    for (const pid in w.ports) { const pd = PORT[pid]; if (!pd.hidden && !w.ports[pid].vacant && pd.kind !== 'haven' && dist(pd.dock, o.pos) < 70) nearPort = true; }
    if (nearPort) continue;
    const value = cargoValue(o) * (0.75 + 0.5 * rand(w)) + Math.max(0, o.gold) * 0.08; // an estimate from a distance
    const theirs = fighting(o);
    const pWin = Math.pow(mine, 1.6) / (Math.pow(mine, 1.6) + Math.pow(theirs, 1.6));
    const rel = relation(w, s.factionId, knownAs(w, o)); // (a ship of the player's under a house's flag is the house's to them: flag.ts)
    const ev = pWin * value * 0.7 - (1 - pWin) * (80 + 60 * (1 - tr.bold)) - d * 0.12;
    opts.push({
      key: rel >= 22 ? 'opt.spare' : 'opt.attack', params: { ship: o.id }, score: Math.round(ev), chosen: false, ship: o, ev: rel >= 22 ? -999 : ev,
      parts: { value: Math.round(value), odds: Math.round(pWin * 100), dist: Math.round(d), rel: Math.round(rel) },
    });
  }
  if (!opts.length) return;
  opts.sort((a, b) => b.ev - a.ev);
  const need = 30 * (1.35 - tr.bold) * (1.2 - tr.greed * 0.4);
  const waitOpt: DecisionOption = { key: 'opt.keepWaiting', params: {}, score: Math.round(need), parts: { value: 0, odds: 0, dist: 0, rel: 0 }, chosen: false };
  const best = opts[0];
  if (best.ev > need) {
    best.chosen = true;
    s.state = 'hunting';
    s.targetShipId = best.ship.id;
    s.phaseT = w.t;
    s.decision = {
      t: w.t, key: 'goal.chase', params: { ship: best.ship.id },
      reasons: [
        { key: 'why.fatPrize', params: { value: best.parts.value }, weight: 0.7 },
        { key: best.parts.odds > 65 ? 'why.weakPrey' : 'why.evenFight', params: { pct: best.parts.odds }, weight: best.parts.odds > 65 ? 0.6 : -0.2 },
        ...(night ? [{ key: 'why.darkness', weight: 0.3 }] : []),
      ],
      options: [...opts.slice(0, 3).map(({ key, params, score, parts, chosen }) => ({ key, params, score, parts, chosen })), waitOpt],
    };
  } else if (best.key === 'opt.spare' && best.ship.cooldownUntil < w.t && rand(w) < 0.02) {
    emit(w, { type: 'ev.spared', tag: 'piracy', weight: 1, ships: [s.id, best.ship.id], pos: { ...best.ship.pos }, factions: [s.factionId, best.ship.factionId], data: {} });
    best.ship.cooldownUntil = w.t + 12;
  }
}

/** how far off this ship makes out a pirate closing in, by how well one can see */
export function noticeRange(t: Ship, vis: number): number {
  return 95 * (0.35 + 0.65 * vis) * (0.7 + 0.6 * t.captain.traits.cunning) * nerve(t, 'lookout');
}

export function stepPirate(w: World, s: Ship, dt: number) {
  const mem = s.pirate!;
  switch (s.state) {
    case 'docked':
      s.speed = 0;
      if (w.t >= s.busyUntil) piratePlan(w, s);
      return;
    case 'sailing':
      if (followPath(w, s, dt)) {
        s.state = 'lurking';
        s.phaseT = w.t;
        s.path = [];
      }
      perceive(w, s);
      return;
    case 'lurking': {
      const water = s.destWaterId ?? waterAt(s.pos.x, s.pos.y);
      if (s.pathIdx >= s.path.length) {
        // drift to a new spot every so often
        setPath(s, [lurkPoint(w, water, s)]);
      }
      const arrived = steerToward(w, s, s.path[s.pathIdx], dt, 0.3) < 10;
      if (arrived) s.pathIdx = s.path.length;
      keepAtSea(s);
      perceive(w, s);
      if (s.state !== 'lurking') return;
      const daysOut = (w.t - mem.sortieStartT) / 24;
      const tr = s.captain.traits;
      const full = cargoUnits(s) > s.capacity * 0.6;
      if (full) goHome(w, s, 'goal.returnLoot', 'why.holdFull');
      else if (s.hull < 45) goHome(w, s, 'goal.limpHome', 'why.licking');
      else if (daysOut > 4.5 + tr.bold * 3 + (1 - tr.wander) * 2) goHome(w, s, mem.sortieLoot > 40 ? 'goal.returnLoot' : 'goal.returnEmpty', mem.sortieLoot > 40 ? 'why.enough' : 'why.barren');
      else if (s.morale < 0.22) goHome(w, s, 'goal.returnEmpty', 'why.grumbling');
      return;
    }
    case 'hunting': {
      const t = w.ships.find((x) => x.id === s.targetShipId);
      const giveUp = (escaped: boolean) => {
        if (t && t.pursuerId === s.id && escaped) merchantShookOff(w, t, s);
        s.targetShipId = null;
        s.state = 'lurking';
        s.cooldownUntil = w.t + 2;
        s.path = [];
        s.pathIdx = 0;
        s.decision = { t: w.t, key: 'goal.lurk', params: { water: s.destWaterId ?? '' }, reasons: [{ key: 'why.lostPrey', weight: -0.3 }], options: [] };
      };
      if (!t || !t.alive || t.state === 'docked' || t.kind !== 'merchant') return giveUp(false);
      const d = dist(t.pos, s.pos);
      const vis = visibility(w, s.pos);
      if (w.t - s.phaseT > 11 || d > 340) return giveUp(true);
      // lead the target
      const lead = clamp(d / Math.max(4, s.baseSpeed), 0, 6) * 0.7;
      const aim = { x: t.pos.x + Math.cos(t.heading) * t.speed * lead, y: t.pos.y + Math.sin(t.heading) * t.speed * lead };
      steerToward(w, s, aim, dt, 1.22);
      keepAtSea(s);
      // the prey notices sooner in clear daylight and with a sharp captain
      // (and a careful captain of the player's keeps the sharper lookout: nerve.ts)
      const notice = noticeRange(t, vis);
      if (d < notice && t.pursuerId !== s.id) merchantThreat(w, t, s, fighting(t), fighting(s));
      if (d < 13) {
        resolveRaid(w, s, t);
        if (s.alive && s.state === 'hunting') {
          s.state = 'lurking';
          s.path = [];
          s.pathIdx = 0;
        }
        return;
      }
      perceive(w, s); // wardens may interrupt
      return;
    }
    case 'returning':
    case 'fleeing':
      if (followPath(w, s, dt)) pirateDock(w, s);
      return;
  }
}

/** daily: heat cools, old riches are half-forgotten */
export function pirateDaily(w: World, s: Ship) {
  const mem = s.pirate!;
  for (const wd of WATERS) {
    mem.heat[wd.id] = (mem.heat[wd.id] ?? 0) * 0.95;
    mem.rich[wd.id] = lerp(mem.rich[wd.id] ?? 30, 28, 0.02);
  }
  void gauss; void dayOf;
}
