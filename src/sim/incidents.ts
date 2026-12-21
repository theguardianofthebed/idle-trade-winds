// ---------------------------------------------------------------------------
// The slower stories: festivals, blights, bounties, unrest, rumours, disputes,
// and the occasional petition that reaches the player.
// ---------------------------------------------------------------------------
import { BOON } from './boon';
import { dayOf, emit, fx } from './chronicle';
import { FACTION, GOOD, GOOD_IDS, HOUSES, PORT, WATERS, openPorts } from './data';
import { PROD_BASE } from './economy';
import { feastCried } from './feast';
import { shiftRelation, relation, wearyPeace } from './relations';
import { chance, clamp, dist, irange, pick, rand, range } from './rng';
import { makeShip } from './world';
import type { GoodId, Petition, World } from './types';

function activeAt(w: World, portId: string, kind: string) {
  return w.incidents.some((i) => i.portId === portId && i.kind === kind);
}

export function dailyIncidents(w: World) {
  const day = dayOf(w.t);
  // --- expire
  const endedGroups = new Set<number>();
  const spent: typeof w.incidents = [];
  w.incidents = w.incidents.filter((i) => {
    if (w.t < i.endT) return true;
    if (i.kind === 'unrest') return true; // ends only when the town has calmed (below), so the tariff is always rolled back
    if (i.kind === 'alliance') return true; // stands until the houses' regard has sunk (relations.ts)
    if (i.kind === 'feud') {
      spent.push(i); // a feud that has run its course ends in a weary peace (made below, once this list is settled)
      return true;
    }
    if (i.kind === 'blight' && i.group !== undefined) {
      // a lean season ends everywhere at once: one line in the chronicle, not six
      if (!endedGroups.has(i.group)) {
        endedGroups.add(i.group);
        emit(w, { type: 'ev.leanEnd', tag: 'port', weight: 2, data: { good: i.good ?? '' } });
      }
      return false;
    }
    if (i.kind === 'blight') emit(w, { type: 'ev.blightEnd', tag: 'port', weight: 1, portId: i.portId, pos: PORT[i.portId!].dock, data: { good: i.good ?? '' } });
    if (i.kind === 'dispute') {
      w.ports[i.portId!].standing[i.factionA!] = clamp((w.ports[i.portId!].standing[i.factionA!] ?? 0) + 35, -100, 100);
      emit(w, { type: 'ev.disputeEnd', tag: 'faction', weight: 1, portId: i.portId, factions: [i.factionA!], pos: PORT[i.portId!].dock, data: {} });
    }
    return false;
  });
  for (const i of spent) wearyPeace(w, i.factionA!, i.factionB!);

  const ports = openPorts(w).map((p) => w.ports[p.id]);

  // --- festival
  if (chance(w, 0.07)) {
    // (a town that has cried a festival of its own is busy making ready for that one: feast.ts)
    const cands = ports.filter((p) => p.prosperity > 0.5 && p.festivalUntil < w.t && !feastCried(p) && p.unrest < 0.3);
    if (cands.length) {
      const p = pick(w, cands);
      p.festivalUntil = w.t + 24 * 3;
      w.incidents.push({ id: w.nextId++, kind: 'festival', portId: p.id, startT: w.t, endT: w.t + 72, power: 1 });
      emit(w, { type: 'ev.festival', tag: 'port', weight: 2, portId: p.id, pos: PORT[p.id].dock, data: {} });
      fx(w, { kind: 'festival', pos: PORT[p.id].town, portId: p.id });
    }
  }
  // --- blight / poor harvest
  if (chance(w, 0.055)) {
    const p = pick(w, ports);
    const goods = GOOD_IDS.filter((g) => PROD_BASE[p.id][g] > 4);
    if (goods.length && !activeAt(w, p.id, 'blight')) {
      const g = pick(w, goods);
      const len = range(w, 6, 11);
      w.incidents.push({ id: w.nextId++, kind: 'blight', portId: p.id, good: g, startT: w.t, endT: w.t + 24 * len, power: range(w, 0.6, 1) });
      emit(w, { type: 'ev.blight', tag: 'port', weight: 2, portId: p.id, pos: PORT[p.id].dock, data: { good: g, days: Math.round(len) } });
    }
  }
  // --- a lean season: one staple fails across every harbour that makes it
  if (chance(w, 0.024) && !w.incidents.some((i) => i.group !== undefined)) {
    const g: GoodId = chance(w, 0.5) ? 'grain' : 'fish';
    const makers = ports.filter((p) => PROD_BASE[p.id][g] > 0);
    const len = irange(w, 10, 15);
    const power = range(w, 0.6, 0.85);
    const group = w.nextId++;
    for (const p of makers) {
      w.incidents = w.incidents.filter((i) => !(i.kind === 'blight' && i.portId === p.id && i.good === g));
      w.incidents.push({ id: w.nextId++, kind: 'blight', portId: p.id, good: g, startT: w.t, endT: w.t + 24 * len, power, group });
    }
    emit(w, { type: 'ev.lean', tag: 'port', weight: 3, data: { good: g, days: len } });
  }
  // --- bounty / rich vein / great catch
  if (chance(w, 0.05)) {
    const p = pick(w, ports);
    const goods = GOOD_IDS.filter((g) => PROD_BASE[p.id][g] > 4);
    if (goods.length && !activeAt(w, p.id, 'bounty') && !activeAt(w, p.id, 'blight')) {
      const g = pick(w, goods);
      const len = range(w, 5, 8);
      w.incidents.push({ id: w.nextId++, kind: 'bounty', portId: p.id, good: g, startT: w.t, endT: w.t + 24 * len, power: range(w, 0.6, 1) });
      emit(w, { type: 'ev.bounty', tag: 'port', weight: 2, portId: p.id, pos: PORT[p.id].dock, data: { good: g, days: Math.round(len) } });
    }
  }
  // --- unrest
  for (const p of ports) {
    const has = w.incidents.find((i) => i.kind === 'unrest' && i.portId === p.id);
    if (!has && p.unrest > 0.6) {
      w.incidents.push({ id: w.nextId++, kind: 'unrest', portId: p.id, startT: w.t, endT: w.t + 24 * 60, power: 1 });
      p.tariff += 0.04;
      emit(w, { type: 'ev.unrest', tag: 'port', weight: 3, portId: p.id, pos: PORT[p.id].dock, data: {} });
      // hungry harbours breed pirates
      const pirates = w.ships.filter((s) => s.alive && s.kind === 'pirate').length;
      if (pirates < 9 && chance(w, 0.6)) {
        const fid = chance(w, 0.6) ? 'gulls' : 'lanterns';
        const s = makeShip(w, fid);
        s.crew = Math.max(8, s.crew - 5);
        s.maxCrew = s.crew;
        s.gold = 60;
        w.ships.push(s);
        emit(w, { type: 'ev.desperate', tag: 'piracy', weight: 2, ships: [s.id], portId: p.id, factions: [fid], pos: PORT[p.id].dock, data: {} });
      }
    } else if (has && p.unrest < 0.3) {
      w.incidents = w.incidents.filter((i) => i !== has);
      p.tariff = Math.max(PORT[p.id].kind === 'haven' ? 0 : 0.04, p.tariff - 0.04);
      emit(w, { type: 'ev.unrestEnd', tag: 'port', weight: 2, portId: p.id, pos: PORT[p.id].dock, data: {} });
    }
  }
  // --- true rumours: a real price spike becomes harbour talk everywhere
  if (chance(w, 0.3)) {
    let best: { p: string; g: GoodId; r: number } | null = null;
    for (const p of ports) for (const g of GOOD_IDS) {
      const r = p.price[g] / GOOD[g].basePrice;
      if (r > 1.9 && (!best || r > best.r) && !w.incidents.some((i) => i.kind === 'rumor' && i.portId === p.id && i.good === g)) best = { p: p.id, g, r };
    }
    if (best) {
      w.incidents.push({ id: w.nextId++, kind: 'rumor', portId: best.p, good: best.g, startT: w.t, endT: w.t + 24 * 5, power: 1, truth: true });
      for (const o of ports) {
        const note = (o.news.prices[best.p] ||= { day, p: {} });
        note.day = day;
        note.p[best.g] = w.ports[best.p].price[best.g];
      }
      emit(w, { type: 'ev.rumor', tag: 'trade', weight: 2, portId: best.p, pos: PORT[best.p].dock, data: { good: best.g, price: Math.round(w.ports[best.p].price[best.g]) } });
    }
  }
  // --- false rumours: a sly, faithless captain in port sends rivals on a fool's errand
  if (chance(w, 0.12)) {
    const liars = w.ships.filter((s) => s.alive && s.kind === 'merchant' && !s.own && s.state === 'docked' && s.captain.traits.cunning > 0.62 && s.captain.traits.honor < 0.4);
    if (liars.length) {
      const liar = pick(w, liars);
      const here = w.ports[liar.portId!];
      const far = pick(w, ports.filter((p) => p.id !== here.id && dist(PORT[p.id].dock, PORT[here.id].dock) > 500));
      const rivals = HOUSES.filter((f) => f.kind === 'merchant' && f.id !== liar.factionId).sort((a, b) => relation(w, liar.factionId, a.id) - relation(w, liar.factionId, b.id));
      if (far && rivals.length) {
        const g = pick(w, GOOD_IDS.filter((x) => GOOD[x].cls !== 'staple'));
        const note = (here.news.prices[far.id] ||= { day, p: {} });
        note.day = day + 1; // looks fresher than anything else on the board
        note.p[g] = GOOD[g].basePrice * range(w, 2.2, 2.8);
        (far.planted ||= {})[g] = liar.factionId;
        w.incidents.push({ id: w.nextId++, kind: 'rumor', portId: far.id, good: g, factionA: liar.factionId, startT: w.t, endT: w.t + 24 * 6, power: 1, truth: false });
        emit(w, { type: 'ev.falseRumor', tag: 'faction', weight: 2, ships: [liar.id], portId: here.id, factions: [liar.factionId], pos: PORT[here.id].dock, data: { good: g, target: far.id } });
      }
    }
  }
  // --- tariff dispute between a house and a port
  if (chance(w, 0.035)) {
    const f = pick(w, HOUSES.filter((x) => x.kind === 'merchant'));
    const p = pick(w, ports.filter((x) => PORT[x.id].homeFaction !== f.id && PORT[x.id].kind !== 'haven'));
    if (p && !activeAt(w, p.id, 'dispute')) {
      const len = irange(w, 6, 10);
      p.standing[f.id] = clamp((p.standing[f.id] ?? 0) - 45, -100, 100);
      w.incidents.push({ id: w.nextId++, kind: 'dispute', portId: p.id, factionA: f.id, startT: w.t, endT: w.t + 24 * len, power: 1 });
      emit(w, { type: 'ev.dispute', tag: 'faction', weight: 2, portId: p.id, factions: [f.id], pos: PORT[p.id].dock, data: { days: len } });
      const homeF = PORT[p.id].homeFaction;
      if (homeF && FACTION[homeF].kind === 'merchant') shiftRelation(w, f.id, homeF, -8, 'rel.dispute', { port: p.id });
    }
  }
  // --- pirate bands quarrel over the same waters
  const gulls = w.ships.filter((s) => s.alive && s.factionId === 'gulls' && (s.state === 'lurking' || s.state === 'hunting'));
  const lanterns = w.ships.filter((s) => s.alive && s.factionId === 'lanterns' && (s.state === 'lurking' || s.state === 'hunting'));
  for (const a of gulls) for (const b of lanterns) {
    if (a.destWaterId === b.destWaterId && dist(a.pos, b.pos) < 160 && chance(w, 0.5)) {
      const loser = rand(w) < 0.5 ? a : b;
      const winner = loser === a ? b : a;
      loser.hull -= range(w, 8, 20);
      loser.morale = clamp(loser.morale - 0.1, 0, 1);
      loser.pirate!.heat[loser.destWaterId!] = clamp((loser.pirate!.heat[loser.destWaterId!] ?? 0) + 0.3, 0, 1);
      shiftRelation(w, 'gulls', 'lanterns', -5, 'rel.turf', { water: a.destWaterId! });
      emit(w, { type: 'ev.turfWar', tag: 'piracy', weight: 2, ships: [winner.id, loser.id], pos: { ...loser.pos }, factions: ['gulls', 'lanterns'], data: {} });
      fx(w, { kind: 'combat', pos: { ...loser.pos }, power: 0.6 });
    }
  }
}

// --- petitions --------------------------------------------------------------

export function dailyPetitions(w: World) {
  w.petitions = w.petitions.filter((p) => w.t < p.expiresT && !(p.type === 'pet.storm' && !w.cells.some((c) => c.id === p.data.cell)));
  if (w.petitions.length >= 2 || !chance(w, 0.45)) return;
  const mk = (p: Omit<Petition, 'id' | 'bornT' | 'expiresT'>) => {
    if (w.petitions.some((x) => x.type === p.type && x.portId === p.portId && x.shipId === p.shipId && x.waterId === p.waterId)) return;
    const pet: Petition = { ...p, id: w.nextId++, bornT: w.t, expiresT: w.t + 48 };
    w.petitions.push(pet);
    emit(w, { type: 'ev.petition', tag: 'player', weight: 2, portId: p.portId, ships: p.shipId ? [p.shipId] : undefined, waterId: p.waterId, data: { pet: p.type } });
  };
  const roll = rand(w);
  if (roll < 0.3) {
    const hungry = openPorts(w).map((p) => w.ports[p.id]).filter((p) => p.cover.grain < 2 || p.cover.fish < 2);
    if (hungry.length) {
      const p = pick(w, hungry);
      const g: GoodId = p.cover.grain < p.cover.fish ? 'grain' : 'fish';
      return mk({ type: 'pet.famine', portId: p.id, good: g, data: { good: g }, choices: [{ key: 'relief', cost: 15 }, { key: 'decline', cost: 0 }] });
    }
  }
  if (roll < 0.55) {
    const storm = w.cells.find((c) => c.kind === 'storm' && c.name);
    if (storm) {
      // which harbour lies in its path?
      let target: string | null = null;
      let bd = 600;
      for (const p of openPorts(w)) {
        const ahead = { x: storm.pos.x + storm.vel.x * 14, y: storm.pos.y + storm.vel.y * 14 };
        const d = dist(p.dock, ahead);
        if (d < bd) { bd = d; target = p.id; }
      }
      if (target) return mk({ type: 'pet.storm', portId: target, data: { storm: storm.name!.en, stormKo: storm.name!.ko, cell: storm.id }, choices: [{ key: 'calm', cost: 20 }, { key: 'decline', cost: 0 }] });
    }
  }
  if (roll < 0.8) {
    const poor = w.ships.filter((s) => s.alive && s.kind === 'merchant' && s.captain.traits.honor > 0.5 && (s.gold < 120 || s.morale < 0.35 || s.hull < 50)
      // (a ship already under a blessing has nothing to ask for: boon.ts)
      && !(s.blessedUntil > w.t));
    if (poor.length) {
      const s = pick(w, poor);
      return mk({ type: 'pet.captain', shipId: s.id, data: {}, choices: [{ key: 'bless', cost: BOON.blessing.cost }, { key: 'decline', cost: 0 }] });
    }
  }
  const hot = WATERS.map((x) => w.waters[x.id]).filter((x) => x.danger > 0.5 && x.wardUntil < w.t).sort((a, b) => b.danger - a.danger)[0];
  if (hot) return mk({ type: 'pet.wardens', waterId: hot.id, data: {}, choices: [{ key: 'ward', cost: 20 }, { key: 'decline', cost: 0 }] });
}
