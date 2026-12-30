// World creation: ports, factions, crews.
import { CONS_BASE, PROD_BASE, refreshPrices, targetStock } from './economy';
import {
  FACTION, FACTIONS, FAMILY_NAMES, GIVEN_NAMES, GOOD_IDS, MARKET_PORTS, PIRATE_EPITHETS, PORT, PORTS, SHIP_ADJ, SHIP_NOUN, WATERS,
} from './data';
import { newDaybook } from './daybook';
import { livingNames, seatMasters } from './master';
import { freeName } from './names';
import { RANK_CAP, RANK_OF_KIND } from './growth';
import { clamp, gauss, irange, pick, rand, range } from './rng';
import type { Captain, DaySummary, GoodId, LText, PortState, Ship, ShipKind, Traits, World } from './types';

export const SAVE_VERSION = 27;

export function emptyDay(day: number): DaySummary {
  return { day, trades: 0, tradeValue: 0, raids: 0, raidLoot: 0, sunk: 0, storms: 0, headlines: [], avgPrice: {}, merchantWorth: 0, pirateWorth: 0, pop: 0 };
}

function goodRecord<T>(f: (g: GoodId) => T): Record<GoodId, T> {
  return Object.fromEntries(GOOD_IDS.map((g) => [g, f(g)])) as Record<GoodId, T>;
}

function makePort(w: World, id: string): PortState {
  const def = PORT[id];
  const p: PortState = {
    id,
    pop: def.pop,
    prosperity: def.kind === 'capital' ? 0.7 : def.kind === 'major' ? 0.6 : 0.5,
    unrest: def.kind === 'haven' ? 0.2 : 0.05,
    works: 0,
    rank: def.frontier ? 0 : RANK_OF_KIND[def.kind],
    rank0: def.frontier ? 0 : RANK_OF_KIND[def.kind],
    rise: 0,
    land: def.hidden ? 1 : clamp(1 + gauss(w) * 0.15, 0.7, 1.35),
    crafts: {},
    stock: goodRecord((g) => {
      const t = targetStock(id, g);
      const surplus = PROD_BASE[id][g] - CONS_BASE[id][g];
      return t * clamp(1 + Math.sign(surplus) * 0.35 + gauss(w) * 0.12, 0.45, 1.7);
    }),
    price: goodRecord(() => 0),
    effort: Object.fromEntries(Object.keys(def.produces).map((g) => [g, 1])),
    appetite: goodRecord(() => 1),
    cover: goodRecord(() => 9),
    tariff: def.kind === 'haven' ? 0 : def.kind === 'capital' ? 0.06 : 0.04,
    treasury: def.pop * 20,
    news: { prices: {}, danger: {} },
    standing: Object.fromEntries(FACTIONS.map((f) => [f.id, def.homeFaction === f.id ? 40 : f.kind === 'pirate' ? (def.kind === 'haven' ? 30 : -50) : 0])),
    patron: {},
    festivalUntil: 0,
    history: { price: goodRecord(() => []), pop: [], prosperity: [], unrest: [], trade: [] },
    tradeToday: 0,
    visitsToday: 0,
    log: [],
  };
  if (def.frontier) {
    // an empty shore: no people, no stores, no market until settlers come (settle.ts)
    p.vacant = true;
    p.settle = 0;
    p.pop = 0;
    p.prosperity = 0.5;
    p.treasury = 0;
    for (const g of GOOD_IDS) p.stock[g] = 0;
  }
  refreshPrices(p);
  return p;
}

export { makePort as makePortState };

export function makeTraits(w: World, bias: Partial<Traits>): Traits {
  const t = (b = 0) => clamp(0.5 + b + gauss(w) * 0.17, 0.04, 0.97);
  return { bold: t(bias.bold), greed: t(bias.greed), cunning: t(bias.cunning), honor: t(bias.honor), wander: t(bias.wander) };
}

const TITLES: Record<ShipKind, LText[]> = {
  merchant: [
    { en: 'Master', ko: '선주' }, { en: 'Captain', ko: '선장' }, { en: 'Factor', ko: '행수' }, { en: 'Skipper', ko: '키잡이' },
  ],
  pirate: [{ en: 'Captain', ko: '두목' }, { en: 'Reaver', ko: '약탈자' }],
  warden: [{ en: 'Warden-Captain', ko: '수호대장' }],
};

/** a captain's name of a given name and a family name · of a given name and a pirate's epithet */
const famName = (given: LText, fam: LText): LText => ({ en: `${given.en} ${fam.en}`, ko: `${given.ko} ${fam.ko}` });
const epName = (given: LText, ep: LText): LText => ({ en: `${given.en} ${ep.en}`, ko: `${ep.ko} ${given.ko}` });

export function makeCaptain(w: World, kind: ShipKind, bias: Partial<Traits>): Captain {
  const given = pick(w, GIVEN_NAMES);
  // (nobody living bears the name already — names.ts. The dice are thrown exactly as they were: a name that is
  //  taken moves along its list, and no die knows of it)
  const taken = livingNames(w);
  let name: LText;
  if (kind === 'pirate' && rand(w) < 0.7) {
    const ep = pick(w, PIRATE_EPITHETS);
    name = freeName(taken, PIRATE_EPITHETS.indexOf(ep), PIRATE_EPITHETS.length, (i) => epName(given, PIRATE_EPITHETS[i]));
  } else {
    const fam = pick(w, FAMILY_NAMES);
    name = freeName(taken, FAMILY_NAMES.indexOf(fam), FAMILY_NAMES.length, (i) => famName(given, FAMILY_NAMES[i]));
  }
  return {
    name,
    title: pick(w, TITLES[kind]),
    portraitSeed: Math.floor(rand(w) * 1e9),
    age: irange(w, 24, 63),
    since: Math.floor(w.t / 24 + 1e-6),
    traits: makeTraits(w, bias),
  };
}

function shipName(w: World, kind: ShipKind): LText {
  for (let tries = 0; tries < 30; tries++) {
    const a = pick(w, SHIP_ADJ[kind]);
    const n = pick(w, SHIP_NOUN[kind]);
    const name = { en: `The ${a.en} ${n.en}`, ko: `${a.ko} ${n.ko}호` };
    if (!w.ships.some((s) => s.name.en === name.en) && !w.graveyard.some((s) => s.name.en === name.en)) return name;
  }
  const a = pick(w, SHIP_ADJ[kind]);
  const n = pick(w, SHIP_NOUN[kind]);
  const k = irange(w, 2, 9);
  return { en: `The ${a.en} ${n.en} ${'I'.repeat(Math.min(3, k - 1))}`, ko: `${a.ko} ${n.ko} ${k}호` };
}


export function makeShip(w: World, factionId: string, homePortId?: string): Ship {
  const f = FACTION[factionId];
  const kind = f.kind as ShipKind;
  const home = homePortId ?? f.homePortId;
  const captain = makeCaptain(w, kind, f.bias);
  const small = factionId === 'lowwater';
  let capacity = 0, baseSpeed = 0, crew = 0, arms = 0, gold = 0;
  if (kind === 'merchant') {
    capacity = small ? irange(w, 44, 64) : irange(w, 70, 124);
    baseSpeed = small ? range(w, 13, 14) : 13.8 - (capacity - 70) / 54 * 2 + range(w, -0.3, 0.3);
    crew = small ? irange(w, 5, 8) : irange(w, 8, 14);
    arms = range(w, 0.45, 0.8) + (captain.traits.bold - 0.5) * 0.2;
    gold = small ? range(w, 220, 380) : range(w, 420, 800);
    if (factionId === 'compact') gold *= 1.3;
  } else if (kind === 'pirate') {
    capacity = irange(w, 44, 70);
    baseSpeed = range(w, 15.2, 16.8);
    crew = irange(w, 14, 22);
    arms = range(w, 0.95, 1.25);
    gold = range(w, 150, 350);
  } else {
    capacity = 30;
    baseSpeed = range(w, 15.8, 16.8);
    crew = irange(w, 22, 28);
    arms = range(w, 1.3, 1.5);
    gold = 400;
  }
  const dock = PORT[home].dock;
  const id = `${kind[0]}${(w.nextId++).toString(36)}${Math.floor(rand(w) * 1296).toString(36)}`;
  const s: Ship = {
    id, kind, name: shipName(w, kind), factionId, captain, homePortId: home, alive: true, bornT: w.t,
    pos: { x: dock.x + range(w, -8, 8), y: dock.y + range(w, -8, 8) },
    heading: PORT[home].facing, speed: 0, baseSpeed,
    hull: 100, crew, maxCrew: crew, arms, morale: range(w, 0.62, 0.82), gold, debt: 0, capacity, cargo: {},
    state: 'docked', portId: home, destPortId: null, destWaterId: null, targetShipId: null, pursuerId: null,
    path: [], pathIdx: 0, busyUntil: w.t + range(w, 0.5, 9), cooldownUntil: 0,
    decision: null,
    blessedUntil: 0, omenUntil: 0, insightUntil: 0, spared: 0, sparedT: -999, ties: [], phaseT: w.t, stormHurt: 0,
    stats: { profit: 0, trips: 0, raidsWon: 0, raidsLost: 0, loot: 0, lost: 0, attacked: 0, escaped: 0, captures: 0, worth: [] },
    log: [],
  };
  if (kind === 'merchant') {
    s.merchant = { routePref: {}, danger: {}, prices: {}, ledger: [] };
    // every captain starts knowing home prices and a few rumours of elsewhere
    const day = Math.floor(w.t / 24);
    const known = new Set<string>([home]);
    while (known.size < 5) known.add(pick(w, MARKET_PORTS).id);
    for (const pid of known) {
      const port = w.ports[pid];
      s.merchant.prices[pid] = { day: pid === home ? day : day - irange(w, 2, 9), p: { ...port.price } };
    }
    for (const wd of WATERS) s.merchant.danger[wd.id] = clamp(0.12 + (wd.id === 'ashen' || wd.id === 'bellsound' ? 0.35 : 0) + (wd.id === 'teeth' ? 0.15 : 0), 0, 1);
  } else if (kind === 'pirate') {
    s.pirate = { rich: {}, heat: {}, sortieStartT: w.t, sortieLoot: 0, lastRaidT: -99, raids: [] };
    for (const wd of WATERS) {
      // optimistic priors so every water gets tried at least once
      s.pirate.rich[wd.id] = 30 + rand(w) * 20;
      s.pirate.heat[wd.id] = wd.id === 'glasswater' ? 0.5 : 0.1;
    }
  } else {
    s.warden = { alarm: {}, captures: 0 };
    for (const wd of WATERS) s.warden.alarm[wd.id] = 0.2;
  }
  return s;
}

export function createWorld(seed = 20261203): World {
  const w: World = {
    version: SAVE_VERSION,
    seed,
    rng: seed | 0,
    t: 6, // the chronicle opens at dawn
    nextId: 1,
    ports: {},
    ships: [],
    graveyard: [],
    factions: {},
    waters: {},
    wind: { dir: 0.6, speed: 0.6, targetDir: 0.6 },
    cells: [],
    overcast: 0.25,
    incidents: [],
    orders: [],
    chronicle: [],
    petitions: [],
    stats: {
      lanes: {},
      days: [],
      today: emptyDay(0),
      priceHistory: goodRecord(() => []),
      totals: { trades: 0, tradeValue: 0, raids: 0, sunk: 0, captures: 0 },
    },
    player: { favor: 40, favorMax: 100, spent: 0, deeds: 0, launched: 0, flag: { house: null, founded: false, since: 0, dues: 0, gain: 0 }, book: newDaybook(), journal: { n: 0, lost: 0, lines: [] } },
    fx: [],
  };
  for (const p of PORTS) w.ports[p.id] = makePort(w, p.id);
  // every world begins with two harbours already on the rise (a different pair each time),
  // so that the first change of rank comes within the first season or two
  for (const kind of ['village', 'minor'] as const) {
    const lucky = w.ports[pick(w, MARKET_PORTS.filter((p) => p.kind === kind)).id];
    lucky.pop = RANK_CAP[lucky.rank] * 0.86;
    lucky.works = lucky.rank + 0.6;
    lucky.land = clamp(lucky.land + 0.12, 0.7, 1.35);
  }
  for (const wd of WATERS) {
    w.waters[wd.id] = { id: wd.id, danger: wd.id === 'ashen' || wd.id === 'bellsound' ? 0.3 : 0.05, incidents: 0, history: [], incidentsToday: 0, fairWindUntil: 0, illWindUntil: 0, wardUntil: 0, log: [] };
  }
  for (const f of FACTIONS) {
    const relations: Record<string, number> = {};
    for (const o of FACTIONS) {
      if (o.id === f.id) continue;
      let r = 0;
      if (f.kind === 'merchant' && o.kind === 'merchant') r = 12;
      if (f.kind === 'pirate' && o.kind === 'pirate') r = -15;
      if ((f.kind === 'pirate') !== (o.kind === 'pirate')) r = -45;
      if ((f.kind === 'warden' && o.kind === 'pirate') || (f.kind === 'pirate' && o.kind === 'warden')) r = -85;
      if ((f.kind === 'warden' && o.kind === 'merchant') || (f.kind === 'merchant' && o.kind === 'warden')) r = 30;
      relations[o.id] = r;
    }
    // old stories: the Compact and the Circle have never liked each other; the Gulls tolerate the Circle's coin
    w.factions[f.id] = { id: f.id, treasury: f.player ? 0 : f.kind === 'merchant' ? 1400 : 600, relations, relationNotes: [], worth: [], respawnAt: [], charter: 0, log: [] };
  }
  const setRel = (a: string, b: string, v: number) => { w.factions[a].relations[b] = v; w.factions[b].relations[a] = v; };
  setRel('compact', 'saffron', -18);
  setRel('compact', 'wardens', 55);
  setRel('saffron', 'gulls', -12);
  setRel('freesails', 'lowwater', 28);
  setRel('gulls', 'lanterns', -35);

  for (const f of FACTIONS) {
    for (let i = 0; i < f.crews; i++) {
      let home = f.homePortId;
      if (f.id === 'lowwater') home = ['lanthe', 'brinemoor', 'mistral', 'wren'][i % 4];
      if (f.id === 'compact' && i === 4) home = 'ember';
      if (f.id === 'freesails' && i >= 3) home = i === 3 ? 'greywater' : 'pellam';
      if (f.id === 'saffron' && i === 3) home = 'corran';
      w.ships.push(makeShip(w, f.id, home));
    }
  }
  // (every merchant house has a master from the first day: read off the seed, no die — master.ts)
  seatMasters(w);
  return w;
}

export function netWorth(w: World, s: Ship): number {
  let v = s.gold - s.debt;
  for (const g of GOOD_IDS) {
    const q = s.cargo[g];
    if (q) v += q * (w.ports[s.homePortId]?.price[g] ?? 0) * 0.8;
  }
  return v;
}

export function cargoUnits(s: Ship): number {
  let n = 0;
  for (const k in s.cargo) n += s.cargo[k as GoodId] || 0;
  return n;
}
