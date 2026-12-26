// ---------------------------------------------------------------------------
// Encounters at sea: raids, tribute, fights, captures and sinkings.
// ---------------------------------------------------------------------------
import { bury, dayOf, emit, fx } from './chronicle';
import { note } from './daybook';
import { markVoyage } from './logbook';
import { FACTION, GOOD, GOOD_IDS, PORT, waterAt } from './data';
import { knownAs } from './flag';
import { fell, wantedOf } from './infamy';
import { seaPath } from './nav';
import { relation, shiftRelation } from './relations';
import { chance, clamp, dist, gauss, range } from './rng';
import { fighting, setPath } from './sailing';
import { cargoUnits } from './world';
import { batter } from './yard';
import type { GoodId, Ship, World } from './types';

export function cargoValue(s: Ship): number {
  let v = 0;
  for (const g of GOOD_IDS) v += (s.cargo[g] ?? 0) * GOOD[g].basePrice;
  return v;
}

export function bumpDanger(w: World, waterId: string, amount: number) {
  const wa = w.waters[waterId];
  if (!wa) return;
  wa.danger = clamp(wa.danger + amount, 0, 1);
  wa.incidents++;
  wa.incidentsToday++;
}

function tie(s: Ship, other: Ship, kind: 'grudge' | 'thanks' | 'fear', day: number) {
  s.ties = s.ties.filter((t) => !(t.ship === other.id && t.kind === kind));
  s.ties.unshift({ ship: other.id, kind, day });
  if (s.ties.length > 6) s.ties.pop();
}

/** move up to `frac` of the victim's cargo into the taker's hold; returns value moved */
function seize(taker: Ship, victim: Ship, frac: number): { value: number; units: number; top?: GoodId } {
  let room = taker.capacity - cargoUnits(taker);
  let value = 0;
  let units = 0;
  let top: GoodId | undefined;
  let topV = 0;
  // most valuable goods first
  const order = GOOD_IDS.slice().sort((a, b) => GOOD[b].basePrice - GOOD[a].basePrice);
  for (const g of order) {
    const have = victim.cargo[g] ?? 0;
    if (!have || room <= 0) continue;
    const take = Math.min(room, Math.ceil(have * frac));
    victim.cargo[g] = have - take;
    if (victim.cargo[g]! <= 0) delete victim.cargo[g];
    taker.cargo[g] = (taker.cargo[g] ?? 0) + take;
    room -= take;
    units += take;
    const v = take * GOOD[g].basePrice;
    value += v;
    if (v > topV) { topV = v; top = g; }
  }
  return { value, units, top };
}

export function sinkShip(w: World, s: Ship, cause: string, by?: Ship) {
  if (!s.alive) return;
  s.alive = false;
  s.state = 'sunk';
  s.speed = 0;
  s.busyUntil = w.t + 3; // lingers a few hours for the renderer, then is cleared
  const waterId = waterAt(s.pos.x, s.pos.y);
  w.factions[s.factionId].respawnAt.push(w.t + 24 * range(w, 5, 10));
  w.stats.today.sunk++;
  w.stats.totals.sunk++;
  fx(w, { kind: 'sink', pos: { ...s.pos }, shipId: s.id });
  note(w, s, 'lost');
  // (a pirate with a price on his head: the tale is told after the sinking — and it is the tale that is the great
  //  news of the day, so the sinking itself is told a little more quietly — infamy.ts)
  const priced = !!wantedOf(s);
  emit(w, {
    type: 'ev.sunk.' + cause, tag: cause === 'storm' ? 'weather' : 'piracy', weight: priced ? 2 : 3, ships: by ? [s.id, by.id] : [s.id], pos: { ...s.pos }, waterId,
    factions: by ? [s.factionId, by.factionId] : [s.factionId], data: { value: Math.round(cargoValue(s)) },
  });
  bury(w, s, cause);
  // (…the price goes to the merchantman who sank him, or back into the wardens' chest)
  fell(w, s, cause, by);
}

function sendHome(w: World, s: Ship, key: string) {
  s.state = 'returning';
  s.targetShipId = null;
  // whoever it was chasing can breathe again
  for (const o of w.ships) if (o.pursuerId === s.id) o.pursuerId = null;
  s.destPortId = s.homePortId;
  setPath(s, seaPath(s.pos, s.homePortId));
  s.decision = { t: w.t, key, params: { port: s.homePortId }, reasons: [{ key: 'why.licking', weight: -0.6 }], options: [] };
}

/** A pirate has run a merchant down. */
export function resolveRaid(w: World, pirate: Ship, victim: Ship) {
  const day = dayOf(w.t);
  const waterId = waterAt(victim.pos.x, victim.pos.y);
  const pos = { x: (pirate.pos.x + victim.pos.x) / 2, y: (pirate.pos.y + victim.pos.y) / 2 };
  let sP = fighting(pirate);
  let sM = fighting(victim);
  // honourable neighbours come to help
  const helpers: Ship[] = [];
  for (const o of w.ships) {
    if (o === victim || !o.alive || o.state === 'docked') continue;
    if (o.kind === 'merchant' && dist(o.pos, victim.pos) < 85 && o.captain.traits.honor > 0.55 && relation(w, knownAs(w, o), knownAs(w, victim)) >= 0) {
      helpers.push(o);
      sM += fighting(o) * 0.6;
    } else if (o.kind === 'warden' && dist(o.pos, victim.pos) < 110) {
      helpers.push(o);
      sM += fighting(o);
    }
  }
  const pt = pirate.captain.traits;
  const vt = victim.captain.traits;
  const ratio = sM / Math.max(1, sP);
  const value = cargoValue(victim);
  victim.stats.attacked++;
  note(w, victim, 'raids');
  victim.pursuerId = null;
  pirate.targetShipId = null;
  pirate.pirate!.lastRaidT = w.t;
  pirate.cooldownUntil = w.t + range(w, 3, 7);
  if (victim.merchant?.trip) victim.merchant.trip.incident = true;
  markVoyage(victim, 'raid');
  const m = victim.merchant;
  if (m) m.danger[waterId] = clamp((m.danger[waterId] ?? 0.1) + 0.45, 0, 1);
  bumpDanger(w, waterId, 0.2);
  w.stats.today.raids++;
  w.stats.totals.raids++;
  if (m?.trip) { const lane = w.stats.lanes[m.trip.from + '>' + m.trip.to]; if (lane) lane.raids++; }
  tie(victim, pirate, 'grudge', day);

  const willFight = helpers.length > 0 || ratio > 0.8 + (0.5 - vt.bold) * 0.7 || (value > 0 && vt.greed > 0.8 && ratio > 0.55);
  const base = { ships: [pirate.id, victim.id, ...helpers.map((h) => h.id)], pos, waterId, factions: [pirate.factionId, victim.factionId] };

  if (!willFight) {
    // --- strike colours and pay
    const merciful = pt.honor > 0.32;
    const frac = merciful ? 0.4 + 0.2 * pt.greed : 0.95;
    const got = seize(pirate, victim, frac);
    const goldTaken = Math.min(victim.gold > 0 ? victim.gold * (merciful ? 0.1 : 0.3) : 0, 400);
    victim.gold -= goldTaken;
    pirate.gold += goldTaken;
    const loot = got.value + goldTaken;
    pirate.pirate!.sortieLoot += loot;
    pirate.stats.raidsWon++;
    pirate.stats.loot += loot;
    victim.stats.lost += loot;
    note(w, victim, 'robbed', loot);
    victim.morale = clamp(victim.morale - (merciful ? 0.1 : 0.2), 0, 1);
    pirate.morale = clamp(pirate.morale + 0.08, 0, 1);
    w.stats.today.raidLoot += loot;
    if (!w.stats.today.worstLoss || loot > w.stats.today.worstLoss.loss) w.stats.today.worstLoss = { ship: victim.id, loss: Math.round(loot), water: waterId };
    pirate.pirate!.raids.unshift({ day, water: waterId, victim: victim.id, loot: Math.round(loot), outcome: merciful ? 'tribute' : 'plunder' });
    shiftRelation(w, pirate.factionId, victim.factionId, merciful ? 1.5 : -7, merciful ? 'rel.tribute' : 'rel.plunder', { water: waterId });
    emit(w, { ...base, type: merciful ? 'ev.tribute' : 'ev.plunder', tag: 'piracy', weight: 2, data: { loot: Math.round(loot), good: got.top ?? '', units: got.units, ratio: Math.round(ratio * 100) } });
    fx(w, { kind: 'combat', pos, power: 0.4 });
  } else {
    // --- a fight
    const pWin = Math.pow(sP, 1.6) / (Math.pow(sP, 1.6) + Math.pow(sM, 1.6));
    // (a blessing on the merchant weighs nothing here: it does not turn away what another captain has chosen to do — boon.ts)
    const luck = clamp(pWin + gauss(w) * 0.1 + (pirate.omenUntil > w.t ? -0.2 : 0), 0.03, 0.97);
    const pirateWins = chance(w, luck);
    fx(w, { kind: 'combat', pos, power: 1 });
    if (pirateWins) {
      const got = seize(pirate, victim, 0.85);
      const goldTaken = Math.min(Math.max(0, victim.gold) * 0.3, 500);
      victim.gold -= goldTaken;
      pirate.gold += goldTaken;
      const loot = got.value + goldTaken;
      batter(victim, range(w, 22, 48) * (1.2 - vt.cunning * 0.4));
      victim.crew = Math.max(2, victim.crew - Math.round(range(w, 1, 3)));
      victim.morale = clamp(victim.morale - 0.24, 0, 1);
      pirate.hull -= range(w, 4, 16) * clamp(ratio, 0.4, 1.4);
      pirate.crew = Math.max(4, pirate.crew - (chance(w, 0.5) ? 1 : 0));
      pirate.morale = clamp(pirate.morale + 0.12, 0, 1);
      pirate.pirate!.sortieLoot += loot;
      pirate.stats.raidsWon++;
      pirate.stats.loot += loot;
      victim.stats.lost += loot;
      note(w, victim, 'robbed', loot);
      w.stats.today.raidLoot += loot;
      if (!w.stats.today.worstLoss || loot > w.stats.today.worstLoss.loss) w.stats.today.worstLoss = { ship: victim.id, loss: Math.round(loot), water: waterId };
      pirate.pirate!.raids.unshift({ day, water: waterId, victim: victim.id, loot: Math.round(loot), outcome: 'won' });
      shiftRelation(w, pirate.factionId, victim.factionId, -6, 'rel.raid', { water: waterId });
      emit(w, { ...base, type: 'ev.raidWon', tag: 'piracy', weight: 2, data: { loot: Math.round(loot), good: got.top ?? '', units: got.units, odds: Math.round(luck * 100) } });
      if (victim.hull <= 0) sinkShip(w, victim, 'raid', pirate);
      else if (m) m.danger[waterId] = clamp((m.danger[waterId] ?? 0) + 0.2, 0, 1);
    } else {
      pirate.hull -= range(w, 18, 40);
      pirate.crew = Math.max(4, pirate.crew - Math.round(range(w, 1, 4)));
      pirate.morale = clamp(pirate.morale - 0.2, 0, 1);
      batter(victim, range(w, 5, 18));
      victim.morale = clamp(victim.morale + 0.12, 0, 1);
      pirate.stats.raidsLost++;
      note(w, victim, 'beaten');
      pirate.pirate!.raids.unshift({ day, water: waterId, victim: victim.id, loot: 0, outcome: 'lost' });
      pirate.pirate!.heat[waterId] = clamp((pirate.pirate!.heat[waterId] ?? 0) + 0.25, 0, 1);
      tie(pirate, victim, 'fear', day);
      for (const h of helpers) {
        tie(victim, h, 'thanks', day);
        if (h.factionId !== victim.factionId) shiftRelation(w, h.factionId, victim.factionId, 6, 'rel.rescue', { water: waterId });
        h.morale = clamp(h.morale + 0.06, 0, 1);
      }
      shiftRelation(w, pirate.factionId, victim.factionId, -3, 'rel.raid', { water: waterId });
      emit(w, { ...base, type: helpers.length ? 'ev.raidRescued' : 'ev.raidRepelled', tag: 'piracy', weight: 2, data: { odds: Math.round(luck * 100), helper: helpers[0]?.id ?? '' } });
      if (pirate.hull <= 0) sinkShip(w, pirate, 'fight', victim);
      else if (pirate.hull < 55 || pirate.morale < 0.3) sendHome(w, pirate, 'goal.limpHome');
      if (victim.hull <= 0) sinkShip(w, victim, 'raid', pirate);
    }
  }
  if (pirate.pirate!.raids.length > 10) pirate.pirate!.raids.pop();
  // the victim limps on (or resumes) toward wherever it was headed
  if (victim.alive && victim.state === 'fleeing') {
    victim.state = 'sailing';
  }
  if (victim.alive) {
    victim.cooldownUntil = w.t + 10; // pirates leave a freshly-robbed ship alone for a while
  }
}

/** A warden cutter has caught a pirate. */
export function resolveArrest(w: World, warden: Ship, pirate: Ship) {
  const waterId = waterAt(pirate.pos.x, pirate.pos.y);
  const pos = { x: (pirate.pos.x + warden.pos.x) / 2, y: (pirate.pos.y + warden.pos.y) / 2 };
  const sW = fighting(warden) * (w.waters[waterId].wardUntil > w.t ? 1.25 : 1);
  const sP = fighting(pirate);
  const pWin = Math.pow(sW, 1.6) / (Math.pow(sW, 1.6) + Math.pow(sP, 1.6));
  const wins = chance(w, clamp(pWin + gauss(w) * 0.08, 0.05, 0.95));
  warden.targetShipId = null;
  warden.cooldownUntil = w.t + 4;
  pirate.pursuerId = null;
  pirate.pirate!.heat[waterId] = clamp((pirate.pirate!.heat[waterId] ?? 0) + 0.5, 0, 1);
  fx(w, { kind: 'combat', pos, power: 1.2 });
  const base = { ships: [warden.id, pirate.id], pos, waterId, factions: [warden.factionId, pirate.factionId] };
  if (wins) {
    pirate.hull -= range(w, 25, 50);
    pirate.crew = Math.max(3, pirate.crew - Math.round(range(w, 2, 5)));
    pirate.morale = clamp(pirate.morale - 0.25, 0, 1);
    warden.hull -= range(w, 4, 14);
    const seized = cargoValue(pirate);
    w.waters[waterId].danger = clamp(w.waters[waterId].danger - 0.12, 0, 1);
    if (pirate.hull < 26 || pirate.crew <= 3 || pirate.morale < 0.06) {
      // taken
      pirate.alive = false;
      pirate.state = 'sunk';
      pirate.busyUntil = w.t + 2;
      warden.stats.captures++;
      warden.warden!.captures++;
      w.stats.totals.captures++;
      bury(w, pirate, 'captured');
      w.factions[pirate.factionId].respawnAt.push(w.t + 24 * range(w, 7, 13));
      w.factions['wardens'].treasury += 150 + seized * 0.5;
      warden.morale = clamp(warden.morale + 0.2, 0, 1);
      emit(w, { ...base, type: 'ev.captured', tag: 'piracy', weight: wantedOf(pirate) ? 2 : 3, data: { seized: Math.round(seized) } });
      // (…and if there was a price on his head, the hunt is over, and that is the day's great news: infamy.ts)
      fell(w, pirate, 'captured', warden);
      fx(w, { kind: 'capture', pos, shipId: pirate.id });
    } else {
      pirate.cargo = {};
      warden.morale = clamp(warden.morale + 0.08, 0, 1);
      emit(w, { ...base, type: 'ev.wardenWon', tag: 'piracy', weight: 2, data: { seized: Math.round(seized) } });
      sendHome(w, pirate, 'goal.limpHome');
    }
  } else {
    warden.hull -= range(w, 20, 40);
    warden.crew = Math.max(6, warden.crew - Math.round(range(w, 1, 4)));
    warden.morale = clamp(warden.morale - 0.15, 0, 1);
    pirate.hull -= range(w, 6, 16);
    pirate.morale = clamp(pirate.morale + 0.15, 0, 1);
    emit(w, { ...base, type: 'ev.wardenLost', tag: 'piracy', weight: 2, data: {} });
    if (warden.hull <= 0) sinkShip(w, warden, 'fight', pirate);
    else if (warden.hull < 60) sendHome(w, warden, 'goal.limpHome');
    if (pirate.alive && pirate.hull <= 0) sinkShip(w, pirate, 'fight', warden);
  }
}

export const havenOf = (s: Ship) => PORT[s.homePortId];
export const _f = FACTION;
