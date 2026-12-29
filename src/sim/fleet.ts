// ---------------------------------------------------------------------------
// The player's own ships: "The Keeper's Own".
//
// At most five, and each dearer by far than the one before. Each is an ordinary merchant crew that reckons exactly as
// every other captain does (merchants.ts); what the player chooses is the
// hull (yard.ts), its temperament (the strategy) and, when they wish, where
// it goes next.
//
// Two promises kept here:
//  - they do not tip the sea: hulls of much the same size as other crews sail (a
//    little faster or sturdier at most), the same prices, pirates and wages as
//    anyone else, and never more than five of them;
//  - they are never left idle for good: a ship told to hold, or to await
//    orders, takes up its own trade again after a few days.
// ---------------------------------------------------------------------------
import { relieve, reliefGifts, reliefOpen } from './calamity';
import { bury, emit, fx } from './chronicle';
import { note } from './daybook';
import { OWN_FACTION, PORT, openPorts } from './data';
import { sailByOrder, waitsOutStorms } from './merchants';
import { worksNeeded } from './growth';
import { seaPath } from './nav';
import { PATRON, fadePatronage, giftSize, patronGifts, patronStep } from './patron';
import { clamp, range } from './rng';
import { setPath, weatherAt } from './sailing';
import { emptyShipTally, openShipBook, strategyTurned } from './shipbook';
import { cargoUnits, makeShip, netWorth } from './world';
import { DESIGNS, DESIGN_IDS, isDesign, yardHull } from './yard';
import type { DesignId, OwnDial, OwnPreset, OwnRules, PortState, Ship, Traits, World } from './types';

export const OWN_MAX = 5;
/**
 * What a hull costs: the first plain trader, and how many times dearer each further ship is than the one before
 * (1,200 · 6,000 · 30,000 · 150,000 · 750,000 gold). The owner's aim is a third ship after about a month of
 * play, a fourth after some months and a fifth much later; how many days of the game a month is has not been
 * settled, so the pace is set in days of the game for now (scripts/pacecheck.ts measures it: with the ships left
 * to themselves, the third ship comes about day 240–330, the fourth about day 640–910, the fifth between day
 * 2,500 and 4,000 — later when ships are lost on the way).
 * To quicken or slow the whole climb, change `first`; to make the late ships dearer beside the early ones, `step`.
 */
export const HULL_PRICE = { first: 1200, step: 5 };
/** Favour launches a ship only when none is afloat (the first one, or a new start after every ship is lost) */
export const FIRST_FAVOR = 30;
/** the coin every new ship of the player's is given to begin trading with. It is not the player's to take back:
 *  a ship paid off returns only what it holds beyond this (or Favour could be turned into gold, ship after ship). */
export const OWN_FLOAT = 600;
/** a ship holding or awaiting orders in harbour takes up its own trade again after this many hours */
export const AWAIT_HOURS = 72;
/** how far into the red the purse may go to keep one of its ships from ruin */
export const OWN_OVERDRAFT = 1500;

/** a ship that has found nothing worth the voyage for this many hours sails anyway (see merchantPlan) */
export const IDLE_HOURS = 96;

/** the dials the player may turn, each 0..1 */
export const DIALS: OwnDial[] = ['bold', 'greed', 'honor', 'wander'];
export const RULE_IDS: (keyof OwnRules)[] = ['waitStorm', 'shunDanger', 'feedHungry', 'hireGuards', 'refit'];

/**
 * The four temperaments: ready-made settings of the dials (how bold, greedy, dutiful and restless
 * the captain is) and of the switches below. The player may then turn any dial or flip any switch;
 * skill (cunning) is the captain's own and is not for the choosing.
 */
export const STRATEGIES: Record<OwnPreset, Pick<Traits, OwnDial>> = {
  /** known roads, calm water, small sure profits */
  steady: { bold: 0.3, greed: 0.45, honor: 0.6, wander: 0.15 },
  /** the fattest margin, whatever water lies between; sails through storms, stands and fights */
  daring: { bold: 0.88, greed: 0.88, honor: 0.3, wander: 0.4 },
  /** drawn to harbours it has not seen; carries news as much as cargo */
  pathfinder: { bold: 0.6, greed: 0.35, honor: 0.5, wander: 0.94 },
  /** feeds hungry harbours first, stands by ships in trouble, takes a thinner margin */
  provider: { bold: 0.55, greed: 0.15, honor: 0.94, wander: 0.25 },
};
export const STRATEGY_IDS = Object.keys(STRATEGIES) as OwnPreset[];

/** the switches each temperament comes with */
export const STRATEGY_RULES: Record<OwnPreset, OwnRules> = {
  steady: { waitStorm: true, shunDanger: true, feedHungry: true, hireGuards: true, refit: true },
  daring: { waitStorm: false, shunDanger: false, feedHungry: false, hireGuards: true, refit: true },
  pathfinder: { waitStorm: true, shunDanger: false, feedHungry: false, hireGuards: true, refit: true },
  provider: { waitStorm: true, shunDanger: false, feedHungry: true, hireGuards: true, refit: true },
};

/** set every dial and switch to a temperament's */
export function applyStrategy(s: Ship, strategy: OwnPreset) {
  if (!s.own) return;
  s.own.strategy = strategy;
  s.own.rules = { ...STRATEGY_RULES[strategy] };
  Object.assign(s.captain.traits, STRATEGIES[strategy]);
}

/** the four dials as they stand (to hand on to a new captain, or to compare with a preset) */
export function dialsOf(tr: Traits): Pick<Traits, OwnDial> {
  return { bold: tr.bold, greed: tr.greed, honor: tr.honor, wander: tr.wander };
}

/** which temperament the dials and switches now amount to: one of the four, or 'custom' */
function nameStrategy(s: Ship) {
  const o = s.own!;
  const tr = s.captain.traits;
  o.strategy = STRATEGY_IDS.find((id) =>
    DIALS.every((d) => Math.abs(tr[d] - STRATEGIES[id][d]) < 0.005) && RULE_IDS.every((r) => o.rules[r] === STRATEGY_RULES[id][r])) ?? 'custom';
}

/** is this ship short of money in earnest? Captains buy cargo on credit every other week, and that is not it:
 *  a ship is in the red when its coin and its cargo together would not clear what it owes the chandlers. */
export function inTheRed(w: World, s: Ship): boolean {
  return netWorth(w, s) + s.debt < 0;
}

/**
 * Is this ship of the player's waiting in harbour for their word? The one place that says so — the dock's line,
 * the notice, the ship's panel and the ring on the chart all ask here. A ship told to wait counts as waiting from
 * the moment it is in harbour, also while it is still unloading (`waitT` 0: the captain has not yet looked for
 * word), and stops counting once the captain has given up waiting and is choosing for himself (`waitT` below 0).
 */
export function awaitsWord(s: Ship): boolean {
  return !!s.own && s.alive && !s.own.auto && s.state === 'docked' && !s.own.order && s.own.waitT >= 0;
}

export function ownShips(w: World): Ship[] {
  return w.ships.filter((s) => s.alive && !!s.own);
}
export function purse(w: World): number {
  return w.factions[OWN_FACTION]?.treasury ?? 0;
}

function own(w: World, id: string): Ship | undefined {
  return w.ships.find((s) => s.id === id && s.alive && !!s.own && !!s.merchant);
}

// --- launching ---------------------------------------------------------------------

/**
 * What the next ship costs. A ship is built for gold from the purse the earlier ships have filled; the price
 * depends on the design and, far more, on how many ships are already afloat: each costs HULL_PRICE.step times
 * the one before. Favour launches the plain trader only, and only when no ship is afloat (that is how the first
 * ship comes to be, when the purse is still empty).
 */
export function launchCost(w: World, design: DesignId = 'trader'): { favor: number; gold: number } {
  const n = Math.min(OWN_MAX - 1, ownShips(w).length);
  return { favor: FIRST_FAVOR, gold: Math.round((HULL_PRICE.first * HULL_PRICE.step ** n * (isDesign(design) ? DESIGNS[design].price : 1)) / 10) * 10 };
}

/** the least gold that builds a ship now (the cheapest design) */
export function cheapestHull(w: World): number {
  return Math.min(...DESIGN_IDS.map((d) => launchCost(w, d).gold));
}

/**
 * What a new ship in this one's place would cost, were this one lost: the least gold that builds a hull with this
 * ship gone. The yard prices a hull by how many ships are afloat, not by which ship went — so the loss of any ship
 * of five leaves a place as dear as the fifth was. (With no other ship afloat Favour launches a plain trader again:
 * launchCost.) Nothing here is a rule of its own: it is the yard's price, asked of the fleet as it would be.
 */
export function hullAfterLoss(w: World, shipId: string): number {
  return cheapestHull({ ...w, ships: w.ships.filter((x) => x.id !== shipId) } as World);
}

export type Pay = 'favor' | 'gold';

export function canLaunch(w: World, portId: string, pay: Pay, design: DesignId = 'trader'): { ok: boolean; why?: string } {
  const def = PORT[portId];
  const port = w.ports[portId];
  if (!def || !port || def.hidden || port.vacant || def.kind === 'haven') return { ok: false, why: 'own.badPort' };
  if (!isDesign(design)) return { ok: false, why: 'own.badDesign' };
  if (ownShips(w).length >= OWN_MAX) return { ok: false, why: 'own.full' };
  const cost = launchCost(w, design);
  if (pay === 'favor' && design !== 'trader') return { ok: false, why: 'own.favorPlain' };
  if (pay === 'favor' && ownShips(w).length > 0) return { ok: false, why: 'own.favorFirst' };
  if (pay === 'favor' && w.player.favor < cost.favor) return { ok: false, why: 'deed.noFavor' };
  if (pay === 'gold' && purse(w) < cost.gold) return { ok: false, why: 'own.noGold' };
  return { ok: true };
}

/** launch one of the player's own ships at a harbour, which becomes its home: the hull that harbour's yard has on the slip */
export function launchOwn(w: World, portId: string, pay: Pay, strategy: OwnPreset = 'steady', design: DesignId = 'trader'): Ship | null {
  if (!canLaunch(w, portId, pay, design).ok) return null;
  const cost = launchCost(w, design);
  const hull = yardHull(w, portId, design); // (before the launch is counted: this is the hull the player was shown)
  if (pay === 'favor') {
    w.player.favor -= cost.favor;
    w.player.spent += cost.favor;
  } else {
    w.factions[OWN_FACTION].treasury -= cost.gold;
    note(w, null, 'hulls', cost.gold);
  }
  const s = makeShip(w, OWN_FACTION, portId);
  // the hull is the yard's, not a roll of the world's dice; the rest is the same for every ship of the player's
  s.capacity = hull.capacity;
  s.baseSpeed = hull.baseSpeed;
  s.sturdy = hull.sturdy;
  s.crew = s.maxCrew = hull.crew;
  s.arms = 0.65;
  s.gold = OWN_FLOAT;
  s.morale = 0.78;
  s.busyUntil = w.t + 1.5;
  s.own = { strategy, auto: true, order: null, waitT: 0, unbidden: 0, paid: 0, rules: { ...STRATEGY_RULES[strategy] }, idleT: 0, design, packed: 0, tally: emptyShipTally(), bookT: w.t, stretches: [], turned: 0, calls: [], regularGain: 0, seen: { [portId]: w.t }, roamCalls: 0, roamGain: 0, homeT: w.t, homeCalls: 0, homeGain: 0, logbook: [] };
  applyStrategy(s, strategy);
  openShipBook(s, w.t); // (the ship's own book begins with the setting it is launched with)
  w.ships.push(s);
  w.player.launched++;
  note(w, s, 'launched');
  emit(w, { type: 'ev.own.launch', tag: 'player', weight: 2, ships: [s.id], portId, factions: [OWN_FACTION], pos: PORT[portId].dock, data: { n: ownShips(w).length } });
  fx(w, { kind: 'spawn', pos: PORT[portId].dock, shipId: s.id });
  fx(w, { kind: 'bless', pos: PORT[portId].dock, shipId: s.id, power: 0.8 });
  return s;
}

// --- standing choices --------------------------------------------------------------

export function setStrategy(w: World, shipId: string, strategy: OwnPreset): boolean {
  const s = own(w, shipId);
  if (!s || !STRATEGIES[strategy]) return false;
  applyStrategy(s, strategy);
  strategyTurned(w, s);
  return true;
}

/** turn one dial of the captain's judgement (0..1, in hundredths). Any value is allowed: no setting can lay the ship up.
 *  (A change of strategy takes hold the next time the captain chooses a road; it does not cut the harbour rest short.) */
export function setDial(w: World, shipId: string, dial: OwnDial, value: number): boolean {
  const s = own(w, shipId);
  if (!s || !DIALS.includes(dial) || !Number.isFinite(value)) return false;
  s.captain.traits[dial] = Math.round(clamp(value, 0, 1) * 100) / 100;
  nameStrategy(s);
  strategyTurned(w, s);
  return true;
}

/** flip one of the standing rules */
export function setRule(w: World, shipId: string, rule: keyof OwnRules, on: boolean): boolean {
  const s = own(w, shipId);
  if (!s || !RULE_IDS.includes(rule)) return false;
  s.own!.rules[rule] = !!on;
  nameStrategy(s);
  strategyTurned(w, s);
  return true;
}

/** do two of the player's ships trade by the same dials and switches? */
export function sameStrategy(a: Ship, b: Ship): boolean {
  if (!a.own || !b.own) return false;
  return DIALS.every((d) => Math.abs(a.captain.traits[d] - b.captain.traits[d]) < 0.005) && RULE_IDS.every((r) => a.own!.rules[r] === b.own!.rules[r]);
}

/**
 * Set one of the player's ships to trade as another does: its four dials and its switches, nothing else (the
 * captain's skill is his own; orders, name, hull and book stay the ship's). With five ships, setting each by hand
 * is a chore. Throws no dice. False when there is nothing to change.
 */
export function copyStrategy(w: World, fromId: string, toId: string): boolean {
  const from = own(w, fromId);
  const to = own(w, toId);
  if (!from || !to || from === to || sameStrategy(from, to)) return false;
  Object.assign(to.captain.traits, dialsOf(from.captain.traits));
  to.own!.rules = { ...from.own!.rules };
  nameStrategy(to);
  strategyTurned(w, to);
  return true;
}

/** the player's other ships that do not yet trade as this one does (those "give this way to all" would change) */
export function strategyOdd(w: World, shipId: string): Ship[] {
  const s = own(w, shipId);
  return s ? ownShips(w).filter((o) => o !== s && !sameStrategy(s, o)) : [];
}

/** auto: trade by its strategy. Not auto: wait in harbour for orders (never longer than AWAIT_HOURS). */
export function setAuto(w: World, shipId: string, auto: boolean): boolean {
  const s = own(w, shipId);
  if (!s) return false;
  s.own!.auto = auto;
  s.own!.waitT = 0;
  s.own!.unbidden = 0;
  // a docked ship thinks again at once, so the change shows
  if (s.state === 'docked') s.busyUntil = Math.min(s.busyUntil, w.t + 0.3);
  return true;
}

/** a name the player typed: no control characters or markup, at most 24 characters */
const cleanName = (name: string) => Array.from(name.replace(/[\u0000-\u001f<>]/g, '').trim()).slice(0, 24).join('').trim();

export function renameOwn(w: World, shipId: string, name: string): boolean {
  const s = own(w, shipId);
  const clean = cleanName(name);
  if (!s || !clean) return false;
  s.name = { en: clean, ko: clean };
  return true;
}

/** the player names the captain of one of their ships (asked when the ship is launched, and whenever they like) */
export function renameCaptain(w: World, shipId: string, name: string): boolean {
  const s = own(w, shipId);
  const clean = cleanName(name);
  if (!s || !clean) return false;
  s.captain.name = { en: clean, ko: clean };
  return true;
}

/** the player picks another face for the captain's portrait (null: the face the captain came with).
 *  Only the picture changes: nothing in the simulation depends on it. */
export function setCaptainFace(w: World, shipId: string, face: number | null): boolean {
  const s = own(w, shipId);
  if (!s) return false;
  if (face === null || face === s.captain.portraitSeed) { delete s.captain.face; return true; }
  if (!Number.isInteger(face) || face < 0 || face >= 1e9) return false;
  s.captain.face = face;
  return true;
}

// --- orders ------------------------------------------------------------------------

export function canOrderSail(w: World, shipId: string, portId: string): { ok: boolean; why?: string } {
  const s = own(w, shipId);
  if (!s) return { ok: false, why: 'deed.badTarget' };
  const def = PORT[portId];
  const port = w.ports[portId];
  if (!def || !port || def.hidden || port.vacant) return { ok: false, why: 'own.badPort' };
  if (s.state === 'docked' && s.portId === portId) return { ok: false, why: 'own.alreadyThere' };
  return { ok: true };
}

/** "Make for that harbour." Works in harbour and at sea. */
export function orderSail(w: World, shipId: string, portId: string, load = true): boolean {
  if (!canOrderSail(w, shipId, portId).ok) return false;
  const s = own(w, shipId)!;
  const o = s.own!;
  o.order = { kind: 'sail', port: portId, load, t: w.t };
  o.waitT = 0;
  o.unbidden = 0;
  if (s.state === 'docked') {
    // cast off promptly (the captain still finishes what is in hand)
    s.busyUntil = Math.min(s.busyUntil, w.t + 0.6);
  } else if (s.state === 'fleeing' && s.pursuerId) {
    // running from a pirate: first get clear. The order stands, and the ship turns for that harbour once it is safe
    const m = s.merchant!;
    // (a ship sent where it was going anyway is on its captain's voyage still: shipbook.ts counts the others apart)
    if (m.trip) { if (m.trip.to !== portId) { m.trip.bidden = true; delete m.trip.hoped; delete m.trip.hopedAt; } m.trip.to = portId; }
  } else {
    // already under way: put the helm over now; whatever is in the hold is sold there
    const m = s.merchant!;
    // (the player named another harbour than the captain had chosen: this voyage is not the strategy's doing)
    if (m.trip) { if (m.trip.to !== portId) { m.trip.bidden = true; delete m.trip.hoped; delete m.trip.hopedAt; } m.trip.to = portId; }
    else m.trip = { from: s.homePortId, to: portId, startT: w.t, expected: 0, spent: 0, goods: { ...s.cargo }, incident: false, bidden: true };
    s.state = 'sailing';
    s.destPortId = portId;
    setPath(s, seaPath(s.pos, portId));
    s.decision = {
      t: w.t, key: 'goal.order', params: { port: portId, from: '', good: '', qty: cargoUnits(s), expected: Math.round(m.trip.expected) },
      reasons: [{ key: 'why.keeperWord', params: { port: portId }, weight: 1 }], options: [],
    };
  }
  return true;
}

/** "Stay where you are." Only in harbour, and only for a few days. */
export function orderHold(w: World, shipId: string): boolean {
  const s = own(w, shipId);
  if (!s || s.state !== 'docked') return false;
  s.own!.order = { kind: 'hold', t: w.t, until: w.t + AWAIT_HOURS };
  s.own!.waitT = 0;
  s.own!.unbidden = 0;
  s.busyUntil = w.t; // think again at once, so the order shows
  return true;
}

export function cancelOrder(w: World, shipId: string): boolean {
  const s = own(w, shipId);
  if (!s || !s.own!.order) return false;
  s.own!.order = null;
  if (s.state === 'docked') s.busyUntil = Math.min(s.busyUntil, w.t + 0.3);
  return true;
}

/**
 * Called from merchantPlan for a docked own ship that is free to act.
 *  'done'     — this module has decided what the ship does now
 *  'unbidden' — it waited for orders long enough and now chooses for itself
 *  'free'     — nothing to say: plan as any merchant would
 */
export function ownStandingOrders(w: World, s: Ship): 'done' | 'unbidden' | 'free' {
  const o = s.own!;
  const here = s.portId!;
  const ord = o.order;
  if (ord?.kind === 'sail') {
    const port = ord.port ? w.ports[ord.port] : undefined;
    if (!port || port.vacant || ord.port === here) o.order = null; // nothing left to do
    else {
      // even the Keeper's word waits for a storm to leave the harbour mouth (unless the ship is told to sail through storms)
      if (weatherAt(w, PORT[here].dock).storm > 0.35 && waitsOutStorms(s)) {
        s.busyUntil = w.t + range(w, 2, 4);
        s.decision = { t: w.t, key: 'goal.waitStorm', params: { port: here }, reasons: [{ key: 'why.stormHere', weight: -1 }, { key: 'why.keeperWord', params: { port: ord.port! }, weight: 0.6 }], options: [] };
        return 'done';
      }
      sailByOrder(w, s, ord.port!, ord.load !== false);
      return 'done';
    }
  } else if (ord?.kind === 'hold') {
    const left = (ord.until ?? 0) - w.t;
    if (left > 0) {
      s.busyUntil = w.t + Math.min(left, 3);
      s.morale = clamp(s.morale + 0.002, 0, 1);
      s.decision = { t: w.t, key: 'goal.holdOrder', params: { port: here, hours: Math.ceil(left) }, reasons: [{ key: 'why.keeperHold', weight: 0.6 }], options: [] };
      return 'done';
    }
    o.order = null;
  }
  if (o.auto) return 'free';
  // awaiting orders: patient, but not for ever
  if (o.waitT < 0) return 'unbidden'; // already chose for itself here; keep going until it sails
  if (!o.waitT) o.waitT = w.t;
  // a ship left without word again and again waits less each time: it is never laid up for long
  const left = Math.max(8, AWAIT_HOURS / (1 + 2 * o.unbidden)) - (w.t - o.waitT);
  if (left > 0) {
    s.busyUntil = w.t + Math.min(left, 3);
    s.decision = { t: w.t, key: 'goal.awaitOrders', params: { port: here, hours: Math.ceil(left) }, reasons: [{ key: 'why.awaiting', weight: 0.2 }], options: [] };
    return 'done';
  }
  o.waitT = -1;
  o.unbidden++;
  return 'unbidden';
}

// --- the purse ---------------------------------------------------------------------

/** sell one of the player's ships out of service (in harbour only); what it holds goes to the purse */
export function retireOwn(w: World, shipId: string): boolean {
  const s = own(w, shipId);
  if (!s || s.state !== 'docked') return false;
  // what the ship holds (coin, and its cargo at a fair price) beyond the float it was launched with. Nothing for the
  // hull: a ship launched and paid off at once must leave the purse no fuller than it was.
  const back = Math.max(0, Math.round(netWorth(w, s)) - OWN_FLOAT);
  w.factions[OWN_FACTION].treasury += back;
  note(w, s, 'back', back);
  s.alive = false;
  s.state = 'sunk';
  s.busyUntil = w.t;
  emit(w, { type: 'ev.own.retire', tag: 'player', weight: 2, ships: [s.id], portId: s.portId ?? undefined, factions: [OWN_FACTION], pos: { ...s.pos }, data: { gold: back } });
  bury(w, s, 'retired');
  return true;
}

/**
 * The end of a ruined ship of the player's (crew.ts: deep in debt, and the purse cannot cover it). It is not sold
 * off and it never turns pirate: the captain and crew go ashore in the harbour where the ship lies and become
 * townsfolk there, and the ship is gone. Ruin is only reckoned in harbour with the hold empty, so the harbour the
 * ship lies in is the nearest one (if that is the free anchorage, the nearest town instead); the town gains the
 * few hands that stepped ashore, and nothing else changes.
 */
export function settleAshore(w: World, s: Ship) {
  let portId = s.portId ?? s.homePortId;
  // (not among the pirates of a free anchorage, nor on a shore nobody lives on: the crew makes for the nearest town)
  const town = (id: string) => !!PORT[id] && !PORT[id].hidden && PORT[id].kind !== 'haven' && !!w.ports[id] && !w.ports[id].vacant;
  if (!town(portId)) {
    const d2 = (id: string) => (PORT[id].dock.x - s.pos.x) ** 2 + (PORT[id].dock.y - s.pos.y) ** 2;
    portId = openPorts(w).filter((p) => town(p.id)).sort((a, b) => d2(a.id) - d2(b.id))[0]?.id ?? s.homePortId;
  }
  const port = w.ports[portId];
  if (port && !port.vacant) port.pop += s.crew / 100; // (a harbour's people are counted in hundreds)
  // (a quiet end: told as news of the player's fleet — a banner and the soft cue — not as a deed of the player's)
  emit(w, {
    type: 'ev.own.settle', tag: 'crew', weight: 2, ships: [s.id], portId, factions: [OWN_FACTION], pos: { ...s.pos },
    data: { captain: s.captain.name.en, captainKo: s.captain.name.ko, crew: s.crew, days: Math.max(1, Math.round((w.t - s.bornT) / 24)) },
  });
  s.alive = false;
  s.state = 'sunk';
  s.busyUntil = w.t; // gone at once: it did not sink
  note(w, s, 'lost');
  bury(w, s, 'settled');
}

/** the gold of one gift from the purse to this harbour (the grander the harbour, the larger the gift it expects) */
export function sponsorCost(w: World, portId: string): number {
  const port = w.ports[portId];
  return port ? giftSize(port) : 0;
}

export function canSponsor(w: World, portId: string): { ok: boolean; why?: string } {
  const def = PORT[portId];
  const port = w.ports[portId];
  // (not the pirates' free anchorage: the Keeper's gold does not go to them)
  if (!def || !port || def.hidden || port.vacant || def.kind === 'haven') return { ok: false, why: 'own.badPort' };
  // (a harbour remembers only so much: a gift that would not all be remembered is not taken)
  // (… but a burnt town takes what brings its people home, even from a patron it can remember no more of: calamity.ts)
  if (patronGifts(port, OWN_FACTION) > PATRON.cap - 1 && !reliefOpen(port)) return { ok: false, why: 'own.patronFull' };
  if (purse(w) < giftSize(port)) return { ok: false, why: 'own.noGold' };
  return { ok: true };
}

/**
 * Give a harbour a gift from the purse. The gold goes into the harbour's chest, for the town to spend as it sees
 * fit; a town whose works are behind what its next rank asks builds at once if the chest can now pay its usual
 * price for them (it need not wait until it is full and thriving, as it would with its own dues: growth.ts). In
 * return the fleet's standing with the harbour grows, and with it what its ships are granted there (patron.ts).
 * `held`: the step the fleet held before today's fading (set when the purse makes good a pledge), so that keeping
 * a step is not told as reaching it.
 */
export function sponsor(w: World, portId: string, held = 0): boolean {
  if (!canSponsor(w, portId).ok) return false;
  const port = w.ports[portId];
  const gold = giftSize(port);
  const before = Math.max(held, patronStep(port, OWN_FACTION));
  w.factions[OWN_FACTION].treasury -= gold;
  port.treasury += gold;
  note(w, null, 'gifts', gold);
  const mine = (port.patron[OWN_FACTION] ||= { pts: 0, given: 0, gain: 0 });
  mine.pts = Math.min(PATRON.cap, mine.pts + 1);
  mine.given += gold;
  // (the gift buys nothing by itself: the works are paid for out of the chest, at the town's own price)
  const price = 1500 + 1200 * port.works;
  if (port.works < worksNeeded(port.rank) && port.works < 5 && port.treasury >= price) {
    port.treasury -= price;
    port.works = Math.min(5, port.works + 0.5);
    emit(w, { type: 'ev.patronWorks', tag: 'port', weight: 2, portId, factions: [OWN_FACTION], pos: PORT[portId].dock, data: { gold: Math.round(price) } });
  }
  port.prosperity = clamp(port.prosperity + 0.02, 0, 1);
  // (a town winning back what a great fire took: the gift brings its people home sooner — calamity.ts)
  const relief = relieve(port) ? reliefGifts(port) : 0;
  const step = patronStep(port, OWN_FACTION);
  // (a pledge follows the patron up: who has promised to keep a step and then climbs higher keeps the higher one)
  if (mine.keep) mine.keep = Math.max(mine.keep, step);
  const rose = step > before;
  emit(w, {
    type: rose ? 'ev.own.patron' : held ? 'ev.own.pledge' : 'ev.own.sponsor', tag: 'player', weight: rose ? 2 : 1, portId, factions: [OWN_FACTION], pos: PORT[portId].dock,
    data: relief ? { gold, step, relief } : { gold, step },
  });
  fx(w, { kind: 'invest', pos: PORT[portId].town, portId });
  return true;
}

/**
 * A pledge: the purse keeps the step the fleet now holds at this harbour, giving again by itself whenever the
 * standing has slipped below it (so a player who looks in once a day need not top up every harbour by hand).
 * Off: the standing fades as it will.
 */
/** the most gifts a pledge gives in a day (one keeps a step; more only after the purse has been short for a long while) */
export const PLEDGE_GIFTS = 3;

export function setPledge(w: World, portId: string, on: boolean): boolean {
  const port = w.ports[portId];
  const mine = port?.patron?.[OWN_FACTION];
  if (!mine) return false;
  if (!on) { mine.keep = 0; return true; }
  const step = patronStep(port, OWN_FACTION);
  if (step < 1) return false;
  mine.keep = step;
  return true;
}

/**
 * Once a day per harbour: every standing fades a little; the purse keeps what it has pledged, if it can pay; and
 * the harbour says so when the fleet has slipped a step all the same.
 */
export function dailyPatronage(w: World, port: PortState) {
  const mine = port.patron?.[OWN_FACTION];
  const before = patronStep(port, OWN_FACTION);
  fadePatronage(port);
  if (!mine) return;
  // (a short purse skips the day and tries again tomorrow: the pledge stands, and is made good when there is gold
  //  again — a step at a time, at most PLEDGE_GIFTS gifts a day)
  for (let n = 0; n < PLEDGE_GIFTS && (mine.keep ?? 0) > patronStep(port, OWN_FACTION) && canSponsor(w, port.id).ok; n++) sponsor(w, port.id, Math.max(1, before));
  const after = patronStep(port, OWN_FACTION);
  if (after < before) {
    emit(w, { type: 'ev.own.patronFade', tag: 'player', weight: 1, portId: port.id, factions: [OWN_FACTION], pos: PORT[port.id].dock, data: { step: after } });
  }
}
