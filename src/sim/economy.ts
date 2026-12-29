// ---------------------------------------------------------------------------
// Port economy: stock, price, production, appetite — and how they adapt.
// ---------------------------------------------------------------------------
import { relief } from './calamity';
import { emit } from './chronicle';
import { DAYS_PER_SEASON, FRONTIER_PORTS, GOOD, GOOD_IDS, GOODS, MARKET_PORTS, PORT, openPorts } from './data';
import { patronStep } from './patron';
import { clamp, lerp, rand } from './rng';

/** how many people a harbour of each rank can hold (kept here, next to the growth rule that uses it; growth.ts re-exports it) */
export const RANK_CAP = [10, 22, 44, 80, 130, 190];
import type { GoodId, PortState, World } from './types';

/** daily consumption per port/good at appetite 1, balanced to ~world production */
export const CONS_BASE: Record<string, Record<GoodId, number>> = {};
export const PROD_BASE: Record<string, Record<GoodId, number>> = {};

(function balance() {
  const defaults: Partial<Record<GoodId, number>> = { grain: 1, fish: 1, salt: 0.5 };
  for (const p of MARKET_PORTS) {
    CONS_BASE[p.id] = {} as Record<GoodId, number>;
    PROD_BASE[p.id] = {} as Record<GoodId, number>;
    for (const g of GOOD_IDS) PROD_BASE[p.id][g] = p.produces[g] ?? 0;
  }
  CONS_BASE['bell'] = Object.fromEntries(GOOD_IDS.map((g) => [g, 0])) as Record<GoodId, number>;
  PROD_BASE['bell'] = Object.fromEntries(GOOD_IDS.map((g) => [g, 0])) as Record<GoodId, number>;
  for (const g of GOOD_IDS) {
    let prod = 0;
    let wsum = 0;
    for (const p of MARKET_PORTS) {
      prod += p.produces[g] ?? 0;
      wsum += (p.wants[g] ?? defaults[g] ?? 0) * p.pop;
    }
    for (const p of MARKET_PORTS) {
      const wgt = (p.wants[g] ?? defaults[g] ?? 0) * p.pop;
      CONS_BASE[p.id][g] = wsum > 0 ? (wgt / wsum) * prod * 0.93 : 0;
    }
    // shores settled later eat at the same rate per head as the founding harbours do;
    // what they make and what they eat is added on top of the old balance, not carved out of it
    for (const p of FRONTIER_PORTS) {
      const wgt = (p.wants[g] ?? defaults[g] ?? 0) * p.pop;
      (CONS_BASE[p.id] ||= {} as Record<GoodId, number>)[g] = wsum > 0 ? (wgt / wsum) * prod * 0.93 : 0;
      (PROD_BASE[p.id] ||= {} as Record<GoodId, number>)[g] = p.produces[g] ?? 0;
    }
  }
})();

export function seasonOf(t: number): number {
  return Math.floor(t / 24 / DAYS_PER_SEASON) % 4;
}

/** seasonal production swing per good */
function seasonFactor(g: GoodId, t: number): number {
  const yearPos = (t / 24 / (DAYS_PER_SEASON * 4)) % 1; // 0..1
  const wave = (peak: number, amp: number) => 1 + amp * Math.cos((yearPos - peak) * Math.PI * 2);
  switch (g) {
    case 'grain': return wave(0.6, 0.3); // harvest late Highsun / Emberfall
    case 'wine': return wave(0.65, 0.25);
    case 'fish': return wave(0.1, 0.2); // Bloomtide runs
    case 'tea': return wave(0.2, 0.22);
    case 'spice': return wave(0.4, 0.15);
    case 'salt': return wave(0.4, 0.2); // sun-dried
    case 'timber': return wave(0.85, 0.12);
    default: return 1;
  }
}

export function incidentFactor(w: World, portId: string, g: GoodId): number {
  let f = 1;
  for (const inc of w.incidents) {
    if (inc.portId !== portId) continue;
    if (inc.kind === 'blight' && inc.good === g) f *= 1 - 0.7 * inc.power;
    else if (inc.kind === 'bounty' && inc.good === g) f *= 1 + 0.9 * inc.power;
    else if (inc.kind === 'unrest') f *= 0.75;
  }
  return f;
}

/** what a harbour can make of a good per day before effort and season: its founding trades plus workshops opened since */
export function makes(port: PortState, g: GoodId): number {
  return PROD_BASE[port.id][g] + (port.crafts[g] ?? 0);
}

export function prodRate(w: World, port: PortState, g: GoodId): number {
  const base = makes(port, g);
  if (!base) return 0;
  // a harbour that has risen in rank has more hands at work (see growth.ts)
  const hands = clamp(1 + 0.16 * (port.rank - port.rank0), 0.76, 1.8);
  return base * hands * port.land * (port.effort[g] ?? 1) * seasonFactor(g, w.t) * incidentFactor(w, port.id, g) * (1 + port.works * 0.12) * (0.82 + 0.36 * port.prosperity);
}

export function consRate(w: World, port: PortState, g: GoodId): number {
  const base = CONS_BASE[port.id][g];
  if (!base) return 0;
  const def = PORT[port.id];
  let f = port.appetite[g] * (port.pop / def.pop);
  if (port.festivalUntil > w.t && GOOD[g].cls === 'luxury') f *= 1.9;
  // people buy less of what is dear and more of what is cheap (staples least of all)
  const dear = port.price[g] / GOOD[g].basePrice || 1;
  const elastic = GOOD[g].cls === 'staple' ? 0.35 : GOOD[g].cls === 'material' ? 0.55 : 0.75;
  f *= clamp(Math.pow(dear, -elastic), 0.4, 1.12);
  return base * f;
}

export function targetStock(portId: string, g: GoodId): number {
  return (PROD_BASE[portId][g] + CONS_BASE[portId][g]) * 12 + 14;
}

export function priceFor(portId: string, g: GoodId, stock: number): number {
  const ratio = Math.max(stock, 0.5) / targetStock(portId, g);
  const mult = clamp(Math.pow(ratio, -0.7), 0.42, 2.8);
  return GOOD[g].basePrice * mult;
}

export function refreshPrices(port: PortState) {
  for (const g of GOOD_IDS) port.price[g] = priceFor(port.id, g, port.stock[g]);
}

const SPREAD = 0.07;

/** gold needed to buy `qty` from the port, given a (possibly virtual) stock level */
export function buyCost(portId: string, g: GoodId, stock: number, qty: number): number {
  let cost = 0;
  let left = qty;
  let s = stock;
  while (left > 0) {
    const n = Math.min(4, left);
    cost += priceFor(portId, g, s - n / 2) * n;
    s -= n;
    left -= n;
  }
  return cost * (1 + SPREAD);
}

/** gold received for selling `qty` to the port (before tariff) */
export function sellValue(portId: string, g: GoodId, stock: number, qty: number): number {
  let val = 0;
  let left = qty;
  let s = stock;
  while (left > 0) {
    const n = Math.min(4, left);
    val += priceFor(portId, g, s + n / 2) * n;
    s += n;
    left -= n;
  }
  return val * (1 - SPREAD);
}

/**
 * A harbour with a full chest asks less of visiting ships (down to 40% of its usual dues),
 * which draws more trade: wealth feeds traffic instead of piling up.
 */
export function duesFactor(port: PortState): number {
  const rich = clamp(port.treasury / (4000 + PORT[port.id].pop * 250), 0, 1);
  return 1 - 0.6 * rich;
}

/** the dues a harbour asks of a house's ships, by its standing there (were it no patron of the harbour) */
export function plainDues(port: PortState, factionId: string): number {
  const st = port.standing[factionId] ?? 0;
  return clamp(port.tariff * duesFactor(port) - st * 0.0006, 0, 0.3);
}

export function tariffFor(port: PortState, factionId: string): number {
  // a harbour asks no dues of its patron's ships (patron.ts)
  return patronStep(port, factionId) >= 1 ? 0 : plainDues(port, factionId);
}

/** continuous production / consumption; called every game hour */
export function tickPort(w: World, port: PortState, dtDays: number) {
  if (PORT[port.id].hidden || port.vacant) return;
  for (const g of GOOD_IDS) {
    const prod = prodRate(w, port, g) * dtDays;
    const cons = consRate(w, port, g) * dtDays;
    let s = port.stock[g] + prod - cons;
    if (s < 0) s = 0;
    const cap = targetStock(port.id, g) * 3;
    if (s > cap) s = cap; // spoils / no room in the warehouses
    port.stock[g] = s;
  }
  refreshPrices(port);
}

/**
 * How fast a town with empty larders turns restless: above `from` of hunger, `climb` per day for each full point of it.
 * (0.28 until 2026-12-07. Since captains stopped sailing empty the larders are refilled sooner, and at the old
 * pace no town was ever hungry long enough to rise — the sea had lost its troubles. At 0.5 a town with one
 * empty larder is in uproar within a week instead of a fortnight, and over the years unrest is about as common
 * as it was: two to five risings in 400 days, fewer in a world's first hundred days.)
 */
export const HUNGER = { from: 0.3, climb: 0.5 };

/**
 * A town grows only as fast as its larder allows: with less than `full` days of its thinnest staple on the
 * shelves newcomers come more slowly, and with `bare` days or fewer nobody new settles at all (`rate` is the
 * pace of a thriving, well-fed town with room to grow).
 * (Until 2026-12-13 only real hunger held a town back, so every harbour filled to what its rank could hold
 * whether or not the ships could feed that many: after 800 days the grown towns lived at the edge of an empty
 * larder and rose in uproar again and again — three or four risings in the first 800 days, sixteen to twenty
 * in the next 700. Now a town stops taking people in while its shelves are thin, and settles at the size the
 * ships can feed. Check with scripts/latecheck.ts.)
 */
export const GROWTH = { rate: 0.008, bare: 3, full: 8 };

/** the staple a town has least of, and how many days of eating are left of it (30 = more than enough to matter) */
export function thinnestStaple(w: World, port: PortState): { good: GoodId; days: number } {
  let good: GoodId = 'grain';
  let days = 30;
  for (const g of GOOD_IDS) {
    if (GOOD[g].cls !== 'staple') continue;
    const cons = consRate(w, port, g);
    if (cons <= 0.01) continue;
    const cover = port.stock[g] / cons;
    if (cover < days) { days = cover; good = g; }
  }
  return { good, days };
}

/** how freely a town with so many days of its thinnest staple takes newcomers in: 0 (none settle) to 1 */
export const larderRoom = (days: number) => clamp((days - GROWTH.bare) / (GROWTH.full - GROWTH.bare), 0, 1);

const push = (arr: number[], v: number, cap: number) => {
  arr.push(Math.round(v * 100) / 100);
  if (arr.length > cap) arr.shift();
};

/** once per day: adaptation, growth, mood, history */
export function dailyPort(w: World, port: PortState) {
  const def = PORT[port.id];
  if (def.hidden || port.vacant) return;
  let staples = 0;
  let comforts = 0;
  let nComfort = 0;
  const larder = larderRoom(thinnestStaple(w, port).days);
  for (const g of GOOD_IDS) {
    const cons = consRate(w, port, g);
    const cover = cons > 0.01 ? port.stock[g] / cons : 30;
    port.cover[g] = cover;
    const cls = GOOD[g].cls;
    if (cls === 'staple') staples += clamp(cover / 5, 0, 1) / 2;
    else if (cons > 0.3) {
      comforts += clamp(cover / 5, 0, 1);
      nComfort++;
    }

    // --- settlements learn: effort follows price, appetite follows price & wealth
    if (makes(port, g) > 0) {
      // work harder when the warehouses are being emptied, ease off when they overflow
      const ratio = port.stock[g] / targetStock(port.id, g);
      const signal = clamp(1.75 - 0.6 * ratio, 0.6, 1.5);
      port.effort[g] = clamp(lerp(port.effort[g] ?? 1, signal, 0.06), 0.55, 1.5);
    }
    const wantLux = cls === 'luxury' ? 0.75 + port.prosperity * 0.6 : cls === 'staple' ? 1 : 0.9 + port.prosperity * 0.2;
    port.appetite[g] = clamp(lerp(port.appetite[g], wantLux, 0.08), 0.55, 1.6);
  }
  const comfort = nComfort ? comforts / nComfort : 1;
  const tradeGlow = clamp(port.tradeToday / (def.pop * 14), 0, 1);
  const festive = port.festivalUntil > w.t ? 0.15 : 0;
  const targetPros = clamp(0.15 + staples * 0.4 + comfort * 0.25 + tradeGlow * 0.25 + port.works * 0.04 + festive - port.unrest * 0.3, 0, 1);
  port.prosperity = lerp(port.prosperity, targetPros, 0.1);

  // unrest climbs when bellies are empty, sinks when fed
  const hunger = 1 - staples;
  // one empty larder (hunger 0.5) is enough to set a town muttering within a week
  const dUnrest = hunger > HUNGER.from ? (hunger - HUNGER.from) * HUNGER.climb : -0.035;
  port.unrest = clamp(port.unrest + dUnrest - festive * 0.2, 0, 1);

  // people drift toward prosperous, fed towns
  // ...but a town can only grow as far as its larder allows: growth slows as it fills up,
  // and hungry or restless towns lose people until the ships can feed those who stay
  // ...and as far as its rank allows: a village cannot hold a city's people until it has become a town (growth.ts)
  const cap = RANK_CAP[port.rank];
  const room = clamp((cap - port.pop) / (cap * 0.25), 0, 1);
  // (a town a great fire emptied, and which a patron has given to since, sees its people home sooner: calamity.ts)
  const growth = Math.max(0, port.prosperity - 0.45) * GROWTH.rate * room * larder * relief(port) - Math.max(0, 0.45 - port.prosperity) * 0.004 - hunger * hunger * 0.02 - port.unrest * 0.003;
  // a town that has lost its rank empties gradually, not overnight
  if (port.pop > cap) port.pop = Math.max(cap, port.pop * 0.99);
  else port.pop = clamp(port.pop * (1 + growth), Math.min(def.pop * 0.6, cap), cap);

  port.treasury += port.tradeToday * port.tariff * duesFactor(port);

  for (const g of GOOD_IDS) push(port.history.price[g], port.price[g], 60);
  push(port.history.pop, port.pop, 60);
  push(port.history.prosperity, port.prosperity, 60);
  push(port.history.unrest, port.unrest, 60);
  push(port.history.trade, port.tradeToday, 60);
  port.tradeToday = 0;
  port.visitsToday = 0;

  // gossip fades
  for (const k in port.news.danger) port.news.danger[k] *= 0.93;
  // the packet-post: a couple of letters with prices from elsewhere arrive each day
  const day = Math.floor(w.t / 24);
  for (let i = 0; i < 2; i++) {
    const open = openPorts(w);
    const other = open[Math.floor(rand(w) * open.length)];
    if (other.id === port.id) continue;
    port.news.prices[other.id] = { day: day - 1, p: { ...w.ports[other.id].price } };
  }
}

/** which good is the port shortest of / richest in — for labels and summaries */
export function portNeeds(port: PortState): { scarce: GoodId[]; plenty: GoodId[] } {
  const rel = GOODS.map((g) => ({ g: g.id, r: port.price[g.id] / g.basePrice }));
  const scarce = rel.filter((x) => x.r > 1.35 && CONS_BASE[port.id][x.g] > 0.3).sort((a, b) => b.r - a.r).slice(0, 3).map((x) => x.g);
  const plenty = rel.filter((x) => x.r < 0.75 && makes(port, x.g) > 0).sort((a, b) => a.r - b.r).slice(0, 3).map((x) => x.g);
  return { scarce, plenty };
}

export function shortageWatch(w: World, port: PortState) {
  const def = PORT[port.id];
  if (def.hidden || port.vacant) return;
  for (const g of ['grain', 'fish'] as GoodId[]) {
    const has = w.incidents.find((i) => i.kind === 'shortage' && i.portId === port.id && i.good === g);
    if (!has && port.cover[g] < 1.2) {
      w.incidents.push({ id: w.nextId++, kind: 'shortage', portId: port.id, good: g, startT: w.t, endT: w.t + 24 * 40, power: 1 });
      emit(w, { type: 'ev.shortage', tag: 'port', weight: 2, portId: port.id, pos: def.dock, data: { good: g } });
      // word of high prices spreads on every tide
      for (const other of Object.values(w.ports)) {
        const note = (other.news.prices[port.id] ||= { day: 0, p: {} });
        note.day = Math.floor(w.t / 24);
        note.p[g] = port.price[g];
      }
    } else if (has && port.cover[g] > 4) {
      w.incidents = w.incidents.filter((i) => i !== has);
      emit(w, { type: 'ev.shortageEnd', tag: 'port', weight: 1, portId: port.id, pos: def.dock, data: { good: g } });
    }
  }
}
