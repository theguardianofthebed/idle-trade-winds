// Daily life aboard: wages, morale, desertion, mutiny, bankruptcy, new crews.
import { dayOf, emit, fx } from './chronicle';
import { FACTION, FACTIONS, PORT, WATERS } from './data';
import { seaPath } from './nav';
import { chance, clamp, irange, range } from './rng';
import { setPath } from './sailing';
import { cargoUnits, makeCaptain, makeShip, netWorth } from './world';
import type { Ship, World } from './types';

function retire(w: World, s: Ship, fate: string) {
  s.alive = false;
  s.state = 'sunk';
  s.busyUntil = w.t; // removed at once (no sinking animation)
  w.graveyard.unshift({ id: s.id, name: s.name, captain: s.captain.name, factionId: s.factionId, kind: s.kind, day: dayOf(w.t), fate });
  w.factions[s.factionId].respawnAt.push(w.t + 24 * range(w, 6, 12));
}

function turnPirate(w: World, s: Ship, type: string) {
  const old = s.factionId;
  const band = s.captain.traits.cunning > 0.6 ? 'lanterns' : 'gulls';
  w.factions[old].respawnAt.push(w.t + 24 * range(w, 6, 12));
  s.kind = 'pirate';
  s.factionId = band;
  s.homePortId = FACTION[band].homePortId;
  s.merchant = undefined;
  s.pirate = { rich: {}, heat: {}, sortieStartT: w.t, sortieLoot: 0, lastRaidT: -99, raids: [] };
  for (const wd of WATERS) { s.pirate.rich[wd.id] = 35; s.pirate.heat[wd.id] = 0.1; }
  s.arms = Math.max(s.arms, 0.9);
  s.crew = Math.max(s.crew, 10);
  s.maxCrew = Math.max(s.maxCrew, 14);
  s.baseSpeed = Math.max(s.baseSpeed, 12.8);
  s.morale = 0.6;
  s.debt = 0;
  s.gold = Math.max(s.gold, 40);
  s.cargo = {};
  s.state = 'returning';
  s.portId = null;
  s.destPortId = s.homePortId;
  s.destWaterId = null;
  setPath(s, seaPath(s.pos, s.homePortId));
  s.decision = { t: w.t, key: 'goal.joinBand', params: { port: s.homePortId }, reasons: [{ key: 'why.nothingLeft', weight: -0.8 }], options: [] };
  emit(w, { type, tag: 'crew', weight: 3, ships: [s.id], pos: { ...s.pos }, factions: [old, band], data: { from: old } });
  fx(w, { kind: 'curse', pos: { ...s.pos }, shipId: s.id });
}

export function dailyCrews(w: World) {
  for (const s of w.ships) {
    if (!s.alive) continue;
    const tr = s.captain.traits;
    const atSea = s.state !== 'docked';
    const wage = s.kind === 'merchant' ? 1.1 : s.kind === 'pirate' ? 0.8 : 0;
    s.gold -= s.crew * wage;
    // long days at sea wear on people; port and pay restore them
    s.morale = clamp(s.morale + (atSea ? -0.012 : 0.02) + (s.gold < 0 ? -0.05 : 0.004) + (0.6 - s.morale) * 0.02, 0, 1);
    s.stats.worth.push(Math.round(netWorth(w, s)));
    if (s.stats.worth.length > 40) s.stats.worth.shift();

    if (s.kind === 'merchant') {
      const m = s.merchant!;
      // beliefs about danger relax when nothing happens
      for (const k in m.danger) m.danger[k] = Math.max(0.03, m.danger[k] * 0.975);
      // --- bankruptcy
      if (s.gold < -60 && s.state === 'docked' && cargoUnits(s) === 0) {
        const fac = w.factions[s.factionId];
        if (fac.treasury > 500 && s.debt < 600) {
          fac.treasury -= 320;
          s.gold += 320;
          s.debt += 320;
          emit(w, { type: 'ev.bailout', tag: 'crew', weight: 1, ships: [s.id], portId: s.portId ?? undefined, factions: [s.factionId], pos: { ...s.pos }, data: { gold: 320 } });
        } else if (tr.bold > 0.62 && tr.honor < 0.42) {
          turnPirate(w, s, 'ev.turnPirate');
          continue;
        } else {
          emit(w, { type: 'ev.bankrupt', tag: 'crew', weight: 2, ships: [s.id], portId: s.portId ?? undefined, factions: [s.factionId], pos: { ...s.pos }, data: {} });
          retire(w, s, 'bankrupt');
          continue;
        }
      }
      if (s.debt > 0 && s.gold > 500) { const pay = Math.min(s.debt, 120); s.gold -= pay; s.debt -= pay; w.factions[s.factionId].treasury += pay; }
    }

    // --- crew tension
    if (s.kind !== 'warden' && s.morale < 0.24 && chance(w, 0.3)) {
      if (s.morale < 0.14 && tr.honor < 0.45 && chance(w, 0.5)) {
        if (s.kind === 'merchant' && chance(w, 0.4)) { turnPirate(w, s, 'ev.mutinyPirate'); continue; }
        const old = s.captain.name;
        s.captain = makeCaptain(w, s.kind, FACTION[s.factionId].bias);
        s.morale = 0.55;
        emit(w, { type: 'ev.mutiny', tag: 'crew', weight: 3, ships: [s.id], pos: { ...s.pos }, factions: [s.factionId], data: { old: old.en, oldKo: old.ko } });
      } else if (s.crew > 4) {
        const n = Math.min(s.crew - 3, irange(w, 1, 3));
        s.crew -= n;
        s.morale = clamp(s.morale + 0.08, 0, 1);
        emit(w, { type: 'ev.desertion', tag: 'crew', weight: 1, ships: [s.id], pos: { ...s.pos }, factions: [s.factionId], data: { n } });
      }
    }
    // --- a pirate band that cannot pay breaks up
    if (s.kind === 'pirate' && s.gold < -120 && s.state === 'docked') {
      emit(w, { type: 'ev.disband', tag: 'piracy', weight: 2, ships: [s.id], portId: s.portId ?? undefined, factions: [s.factionId], pos: { ...s.pos }, data: {} });
      retire(w, s, 'disbanded');
    }
  }

  // --- houses and bands commission replacements
  for (const f of FACTIONS) {
    const fs = w.factions[f.id];
    const alive = w.ships.filter((s) => s.alive && s.factionId === f.id).length;
    fs.respawnAt = fs.respawnAt.filter((at) => {
      if (w.t < at) return true;
      const cost = f.kind === 'merchant' ? 450 : 0;
      if (alive >= f.crews + 2) return false; // enough hands already (e.g. defectors joined)
      if (fs.treasury < cost) return true; // wait until the house can afford it
      fs.treasury -= cost;
      const homes = f.id === 'lowwater' ? ['lanthe', 'brinemoor', 'mistral'] : [f.homePortId];
      const s = makeShip(w, f.id, homes[irange(w, 0, homes.length - 1)]);
      w.ships.push(s);
      emit(w, { type: f.kind === 'pirate' ? 'ev.newPirates' : 'ev.newCrew', tag: 'crew', weight: 2, ships: [s.id], portId: s.homePortId, factions: [f.id], pos: PORT[s.homePortId].dock, data: {} });
      fx(w, { kind: 'spawn', pos: PORT[s.homePortId].dock, shipId: s.id });
      return false;
    });
    // treasuries: wardens are funded by Auremar's tariffs
    if (f.kind === 'warden') fs.treasury += w.ports['auremar'].tradeToday * 0.02 + 20;
    const worth = w.ships.filter((s) => s.alive && s.factionId === f.id).reduce((a, s) => a + netWorth(w, s), fs.treasury);
    fs.worth.push(Math.round(worth));
    if (fs.worth.length > 40) fs.worth.shift();
  }
}
