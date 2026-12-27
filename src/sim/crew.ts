// Daily life aboard: wages, morale, desertion, mutiny, bankruptcy, new crews.
import { CALMED, turnsAside } from './boon';
import { bury, emit, forgetShip, fx } from './chronicle';
import { note } from './daybook';
import { FACTION, FACTIONS, PORT, WATERS, openPorts } from './data';
import { OWN_OVERDRAFT, dialsOf, settleAshore } from './fleet';
import { CHARTER_MAX } from './growth';
import { fell, wantedOf } from './infamy';
import { granted } from './master';
import { seaPath } from './nav';
import { chance, clamp, irange, range } from './rng';
import { setPath } from './sailing';
import { handOver } from './succession';
import { cargoUnits, makeCaptain, makeShip, netWorth } from './world';
import type { Ship, World } from './types';

function retire(w: World, s: Ship, fate: string) {
  // (a band with a price on its captain's head that breaks up: the price goes back to the chest — infamy.ts)
  fell(w, s, fate);
  s.alive = false;
  s.state = 'sunk';
  s.busyUntil = w.t; // removed at once (no sinking animation)
  bury(w, s, fate);
  w.factions[s.factionId].respawnAt.push(w.t + 24 * range(w, 6, 12));
}

/** what it takes to bail out a ship with this much coin: enough to clear the debt and leave a little to trade with */
export const bailNeed = (gold: number) => Math.max(450, Math.round(150 - gold));

/**
 * A merchant deep in the red: the house covers the debt, or the captain turns pirate, or the
 * ship is sold off (one of the player's: the crew settles ashore). Returns false when the ship is
 * no longer a merchant afterwards.
 */
export function settleDebts(w: World, s: Ship): boolean {
  const tr = s.captain.traits;
  const fac = w.factions[s.factionId];
  const need = bailNeed(s.gold);
  // (the harbour lenders trust the Keeper's name: the player's purse may run a little into the red to save a ship)
  const canCover = s.own ? fac.treasury - need >= -OWN_OVERDRAFT : fac.treasury > need + 300;
  // (a house stops lending to a captain who already owes it 2,600; the player's purse is the player's own money
  //  and saves its ships for as long as it can pay — a ship of theirs is lost to debt only when the purse is empty)
  if (canCover && (s.own || s.debt + need <= 2600)) {
    fac.treasury -= need;
    s.gold += need;
    s.debt += need;
    note(w, s, 'bail', need);
    emit(w, { type: 'ev.bailout', tag: 'crew', weight: 1, ships: [s.id], portId: s.portId ?? undefined, factions: [s.factionId], pos: { ...s.pos }, data: { gold: need } });
    return true;
  }
  // (the player's own captains do not turn their coats, and their ships are not sold off:
  //  the captain and crew settle in the harbour where the ship lies, and the ship is gone)
  if (s.own) {
    settleAshore(w, s);
    return false;
  }
  if (tr.bold > 0.62 && tr.honor < 0.42) {
    turnPirate(w, s, 'ev.turnPirate');
    return false;
  }
  emit(w, { type: 'ev.bankrupt', tag: 'crew', weight: 2, ships: [s.id], portId: s.portId ?? undefined, factions: [s.factionId], pos: { ...s.pos }, data: {} });
  retire(w, s, 'bankrupt');
  return false;
}

function turnPirate(w: World, s: Ship, type: string) {
  const old = s.factionId;
  const band = s.captain.traits.cunning > 0.6 ? 'lanterns' : 'gulls';
  w.factions[old].respawnAt.push(w.t + 24 * range(w, 6, 12));
  s.kind = 'pirate';
  s.factionId = band;
  s.homePortId = FACTION[band].homePortId;
  s.merchant = undefined;
  // nobody hunts a merchant that is no longer one, and it stops running
  forgetShip(w, s.id);
  s.pursuerId = null;
  s.targetShipId = null;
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
    const wage = s.kind === 'merchant' ? 2.4 : s.kind === 'pirate' ? 0.5 : 0;
    s.gold -= s.crew * wage + (s.kind === 'merchant' ? s.capacity * 0.14 : 0);
    // long days at sea wear on people; port and pay restore them
    s.morale = clamp(s.morale + (atSea ? -0.008 : 0.02) + (s.gold < 0 ? -0.035 : 0.004) + (0.62 - s.morale) * 0.03, 0, 1);
    s.stats.worth.push(Math.round(netWorth(w, s)));
    if (s.stats.worth.length > 40) s.stats.worth.shift();

    if (s.kind === 'merchant') {
      const m = s.merchant!;
      // beliefs about danger relax when nothing happens
      for (const k in m.danger) m.danger[k] = Math.max(0.03, m.danger[k] * 0.975);
      // --- bankruptcy
      if (s.gold < -380 && s.state === 'docked' && cargoUnits(s) === 0 && !settleDebts(w, s)) continue;
      if (s.debt > 0 && s.gold > 500) { const pay = Math.min(s.debt, 120); s.gold -= pay; s.debt -= pay; w.factions[s.factionId].treasury += pay; note(w, s, 'repaid', pay); }
    }

    // --- crew tension
    if (s.kind !== 'warden' && s.morale < 0.2 && chance(w, 0.22)) {
      const mutiny = s.morale < 0.1 && tr.honor < 0.45 && chance(w, 0.4);
      if (!mutiny && s.crew <= 4) {
        // (too few hands left for any to slip away)
      } else if (turnsAside(w, s, 'crew')) {
        // (a blessed crew mostly thinks better of it: boon.ts. And there the muttering ends, as it would have once
        //  the malcontents had gone: spirits come back above the mark where hands begin to slip away. Otherwise the
        //  ship would be left with a crew that stays aboard and stays miserable, and the same trouble would be
        //  "turned aside" again every morning.)
        s.morale = Math.max(s.morale + 0.08, CALMED);
      } else if (mutiny) {
        if (s.kind === 'merchant' && !s.own && chance(w, 0.4)) { turnPirate(w, s, 'ev.mutinyPirate'); continue; }
        const old = s.captain.name;
        const dials = dialsOf(s.captain.traits);
        // (the price was on the old captain's head, not on the ship — and the end of the hunt is the day's great
        //  news, so the mutiny itself is told a little more quietly: infamy.ts)
        const priced = !!wantedOf(s);
        fell(w, s, 'mutiny');
        handOver(w, s, makeCaptain(w, s.kind, FACTION[s.factionId].bias), 'mutiny');
        if (s.own) Object.assign(s.captain.traits, dials); // the new captain takes up the same standing orders (the switches stay with the ship)
        s.morale = 0.55;
        note(w, s, 'crew');
        emit(w, { type: 'ev.mutiny', tag: 'crew', weight: priced ? 2 : 3, ships: [s.id], pos: { ...s.pos }, factions: [s.factionId], data: { old: old.en, oldKo: old.ko } });
      } else {
        const n = Math.min(s.crew - 3, irange(w, 1, 3));
        s.crew -= n;
        s.morale = clamp(s.morale + 0.08, 0, 1);
        note(w, s, 'crew');
        emit(w, { type: 'ev.desertion', tag: 'crew', weight: 1, ships: [s.id], pos: { ...s.pos }, factions: [s.factionId], data: { n } });
      }
    }
    // --- a pirate band that cannot pay breaks up
    if (s.kind === 'pirate' && s.gold < -260 && s.state === 'docked') {
      emit(w, { type: 'ev.disband', tag: 'piracy', weight: 2, ships: [s.id], portId: s.portId ?? undefined, factions: [s.factionId], pos: { ...s.pos }, data: {} });
      retire(w, s, 'disbanded');
    }
  }

  // --- houses and bands commission replacements
  const merchantsAlive = w.ships.filter((s) => s.alive && s.kind === 'merchant').length;
  for (const f of FACTIONS) {
    const fs = w.factions[f.id];
    if (f.player) {
      // the player's fleet builds nothing by itself: ships are launched by the player, the purse is theirs to spend
      fs.respawnAt.length = 0;
      const mine = w.ships.filter((s) => s.alive && s.factionId === f.id);
      if (mine.length || fs.worth.length) {
        fs.worth.push(Math.round(mine.reduce((a, s) => a + netWorth(w, s), fs.treasury)));
        if (fs.worth.length > 40) fs.worth.shift();
      }
      continue;
    }
    let alive = w.ships.filter((s) => s.alive && s.factionId === f.id).length;
    // how many ships this house or band may keep: its founding fleet, plus what it has earned since.
    // Pirates multiply when there is more to prey on.
    const allowed = f.crews + (f.kind === 'merchant' ? fs.charter : f.kind === 'pirate' ? Math.floor(Math.max(0, merchantsAlive - 18) / 5) : 0);
    // a house with a charter it has not yet filled lays down a new hull
    if (f.kind === 'merchant' && alive + fs.respawnAt.length < allowed) fs.respawnAt.push(w.t + 24 * range(w, 3, 8));
    fs.respawnAt = fs.respawnAt.filter((at) => {
      if (w.t < at) return true;
      const cost = f.kind === 'merchant' ? 450 : 0;
      if (alive >= allowed + (f.kind === 'warden' ? 0 : 2)) return false; // enough hands already (e.g. defectors joined)
      if (fs.treasury < cost) return true; // wait until the house can afford it
      fs.treasury -= cost;
      const homes = f.id === 'lowwater' ? ['lanthe', 'brinemoor', 'mistral', 'wren'] : [f.homePortId];
      const s = makeShip(w, f.id, homes[irange(w, 0, homes.length - 1)]);
      w.ships.push(s);
      alive++;
      emit(w, { type: f.kind === 'pirate' ? 'ev.newPirates' : 'ev.newCrew', tag: 'crew', weight: 2, ships: [s.id], portId: s.homePortId, factions: [f.id], pos: PORT[s.homePortId].dock, data: {} });
      fx(w, { kind: 'spawn', pos: PORT[s.homePortId].dock, shipId: s.id });
      return false;
    });
    // treasuries: wardens are funded by Auremar's tariffs
    if (f.kind === 'warden') {
      fs.treasury += w.ports['auremar'].tradeToday * 0.02 + 20;
      // the fleet grows when the sea is frightening and shrinks when it is calm
      const dangers = WATERS.map((x) => w.waters[x.id].danger).sort((a, b) => b - a);
      const fear = (dangers[0] + dangers[1] + dangers[2]) / 3;
      const cutters = w.ships.filter((s) => s.alive && s.kind === 'warden');
      if (fear > 0.3 && cutters.length + fs.respawnAt.length < 5 && fs.treasury > 2500 && chance(w, 0.3)) {
        fs.treasury -= 2000;
        const s = makeShip(w, 'wardens');
        w.ships.push(s);
        emit(w, { type: 'ev.newCutter', tag: 'faction', weight: 2, ships: [s.id], portId: s.homePortId, factions: ['wardens'], pos: PORT[s.homePortId].dock, data: { n: cutters.length + 1 } });
        fx(w, { kind: 'spawn', pos: PORT[s.homePortId].dock, shipId: s.id });
      } else if (fs.treasury > 8000 && chance(w, 0.15)) {
        // the crown's surplus goes back into the harbours: a grant of works for the town that has the least
        const poor = openPorts(w).filter((p) => p.kind !== 'haven' && w.ports[p.id].works < 5)
          .sort((a, b) => w.ports[a.id].works - w.ports[b.id].works || w.ports[a.id].prosperity - w.ports[b.id].prosperity)[0];
        if (poor) {
          fs.treasury -= 4000;
          const port = w.ports[poor.id];
          port.works = Math.min(5, port.works + 0.5);
          port.prosperity = clamp(port.prosperity + 0.04, 0, 1);
          emit(w, { type: 'ev.crownGrant', tag: 'faction', weight: 2, portId: poor.id, factions: ['wardens'], pos: poor.dock, data: {} });
          fx(w, { kind: 'invest', pos: poor.town, portId: poor.id });
        } else fs.treasury = Math.min(fs.treasury, 12000);
      } else if (fear < 0.06 && cutters.length > 3 && chance(w, 0.08)) {
        const s = cutters.find((x) => x.state === 'docked');
        if (s) {
          s.alive = false; s.state = 'sunk'; s.busyUntil = w.t;
          bury(w, s, 'paidOff');
          emit(w, { type: 'ev.cutterPaidOff', tag: 'faction', weight: 1, ships: [s.id], portId: s.homePortId, factions: ['wardens'], pos: PORT[s.homePortId].dock, data: {} });
        }
      }
    } else if (f.kind === 'merchant' && fs.treasury > 5000) {
      // a rich house spends on its home harbour
      const home = w.ports[f.homePortId];
      if (home.works < 5 && chance(w, 0.25)) {
        fs.treasury -= 3000;
        home.works = Math.min(5, home.works + 0.5);
        home.prosperity = clamp(home.prosperity + 0.05, 0, 1);
        emit(w, { type: 'ev.houseWorks', tag: 'faction', weight: 2, portId: home.id, factions: [f.id], pos: PORT[home.id].dock, data: {} });
        fx(w, { kind: 'invest', pos: PORT[home.id].town, portId: home.id });
      } else if (granted(fs) < 2 && fs.treasury > 8000 * (Math.max(0, granted(fs)) + 1) + 3000 && chance(w, 0.04)) {
        // or on its own fleet: a rich house can buy the right to keep one or two more ships
        // (beyond that, only the growth of its home harbour earns a charter)
        // (what the crown has granted is counted whoever holds the charters now: one sold to another house is not
        //  handed out again — master.ts)
        fs.treasury -= 8000 * (Math.max(0, granted(fs)) + 1);
        fs.charter++;
        emit(w, { type: 'ev.charter', tag: 'faction', weight: 2, portId: f.homePortId, factions: [f.id], pos: PORT[f.homePortId].dock, data: { n: f.crews + fs.charter } });
      } else if (fs.treasury > 26000) {
        // or simply on feasts, dowries and marble
        fs.treasury *= 0.97;
      }
    }
    const worth = w.ships.filter((s) => s.alive && s.factionId === f.id).reduce((a, s) => a + netWorth(w, s), fs.treasury);
    fs.worth.push(Math.round(worth));
    if (fs.worth.length > 40) fs.worth.shift();
  }
}
