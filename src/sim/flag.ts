// ---------------------------------------------------------------------------
// The flag over the player's ships (the owner's direction of 2026-12-04, item I).
//
// A player begins under the flag of one of the merchant houses, and may found a fleet of their own once
// three of their ships are afloat. The ships, the purse and the patronage stay the player's own throughout
// (fleet.ts): the flag is a name the ships borrow, and what that name does is decided here and nowhere else.
//
// Under a house's flag
//  - the house's name opens doors: a harbour asks of the ship the dues it would ask of the house (never more
//    than it would ask of the ship by its own name), and a captain weighing a harbour counts the house's
//    welcome there as their own;
//  - other crews know the ship as the house's: a band of pirates that has an understanding with the house
//    lets it pass, and whoever would stand by the house's ships stands by it;
//  - at the house's home harbours the ship is kin: it buys a little cheaper and sells a little dearer there
//    (captains reckon with it, so the fleet drifts toward its house's harbours), repairs cost half the price
//    and half the time, and the crew rests as at home;
//  - and the house takes its share of every profitable voyage. The share is larger the more ships sail under
//    that flag (the house's own and the player's), so a crowded flag is a dear one and a small house a cheap one.
// Under their own flag the ships have only their own name: the welcome their own trade has earned them, harbour
// by harbour (it is earned under a house's flag too), and no share to anyone.
//
// Two promises kept here:
//  - nothing here rolls the world's dice, and a world whose player flies no house's flag runs exactly as it did
//    before there were flags;
//  - what the player's ships do is remembered against their own name, never the house's: their trade does not
//    raise the house's welcome, and a raid on them does not sour the house's dealings. The house gains the
//    share and nothing else.
//
// (How a player should begin — under a house, as here, or with a small fleet of their own from the first day —
//  is the owner's to say: open question 4 of docs/idle-direction.md. An old world's fleet stays the player's own.)
// ---------------------------------------------------------------------------
import { emit, fx } from './chronicle';
import { FACTION, HOUSES, OWN_FACTION, PORT, PORTS } from './data';
import { plainDues } from './economy';
import { notePatronGain, patronEdge, patronStep } from './patron';
import { noteRegularGain, regularEdge } from './regular';
import { noteRoamGain, roamEdge } from './roam';
import { homeEdge, noteHomeGain } from './home';
import { clamp } from './rng';
import type { FactionDef, PortState, Ship, World } from './types';

export const FLAG = {
  /** ships afloat before the player may found a fleet of their own */
  foundShips: 3,
  /** days between one change of flag and the next (the first choice is free) */
  changeDays: 30,
  /** the house's share of a voyage's profit: `perShip` for every ship under the flag (its own and the player's), up to `max` */
  share: { perShip: 0.005, max: 0.1 },
  /** at the house's home harbours repairs cost this share of the usual price, and take this share of the time */
  repair: 0.5,
  /** kin's price at the house's home harbours: the share cheaper the ship buys there, and dearer it sells */
  edge: 0.01,
};

/** the houses a player may sail with: the merchant houses of the Reach */
export const FLAG_HOUSES: FactionDef[] = HOUSES.filter((f) => f.kind === 'merchant');
const isHouse = (id: string) => FLAG_HOUSES.some((f) => f.id === id);

/** the harbours a house calls home: those that count it their own house (PortDef.homeFaction) — not every harbour
 *  one of its crews happens to be based in */
export function houseHomes(house: string): string[] {
  return PORTS.filter((p) => p.homeFaction === house).map((p) => p.id);
}

const afloat = (w: World) => w.ships.filter((s) => s.alive && !!s.own).length;

/** the house whose flag the player's ships fly now (null: their own colours, or none chosen yet) */
export function flagHouse(w: World): string | null {
  const h = w.player.flag?.house;
  return h && isHouse(h) ? h : null;
}

/** has the player a flag at all? (A new player has none until they choose one with their first ship.) */
export function hasFlag(w: World): boolean {
  return !!flagHouse(w) || !!w.player.flag?.founded;
}

/** the house under whose flag this ship sails (null for every ship but the player's, and for theirs under their own colours) */
export function sailsUnder(w: World, s: Ship): string | null {
  return s.own ? flagHouse(w) : null;
}

/** the name by which harbours and other crews know this ship: its house's — for the player's, the house whose flag it flies */
export function knownAs(w: World, s: Ship): string {
  return sailsUnder(w, s) ?? s.factionId;
}

/** how many ships sail under a house's flag: the house's own, and the player's if that is their flag */
export function flagShips(w: World, house: string): number {
  return w.ships.filter((s) => s.alive && s.factionId === house).length + (flagHouse(w) === house ? afloat(w) : 0);
}

/** the ships the share is reckoned on: those under the flag — and, for a player not yet under it, the ships they
 *  would bring (at least one), so that a flag is priced as it would be for them */
export function flagCount(w: World, house: string): number {
  return flagShips(w, house) + (flagHouse(w) === house ? 0 : Math.max(1, afloat(w)));
}

/** the share of a voyage's profit the house asks of a ship under its flag (as things stand: it grows with the flag) */
export function flagShare(w: World, house: string): number {
  return clamp(FLAG.share.perShip * flagCount(w, house), 0, FLAG.share.max);
}

// --- what the flag does for a ship (called from merchants.ts, pirates.ts, combat.ts) ----------------------

/** the welcome this ship meets in a harbour: its own name's, or its flag's if that is better */
export function standingOf(w: World, port: PortState, s: Ship): number {
  const mine = port.standing[s.factionId] ?? 0;
  const house = sailsUnder(w, s);
  return house ? Math.max(mine, port.standing[house] ?? 0) : mine;
}

/** the dues a harbour asks of this ship, were its house no patron there: by its own name, or by its flag's if that asks less */
export function plainDuesOf(w: World, port: PortState, s: Ship): number {
  const mine = plainDues(port, s.factionId);
  const house = sailsUnder(w, s);
  return house ? Math.min(mine, plainDues(port, house)) : mine;
}

/** the dues a harbour asks of this ship (none of its patron's ships: patron.ts) */
export function duesOf(w: World, port: PortState, s: Ship): number {
  return patronStep(port, s.factionId) >= 1 ? 0 : plainDuesOf(w, port, s);
}

/** is this harbour a home of the house whose flag the ship flies? */
export function kinHarbour(w: World, s: Ship, portId: string): boolean {
  const house = sailsUnder(w, s);
  return !!house && PORT[portId]?.homeFaction === house;
}

/** a patron's price for this ship here (patron.ts), or kin's if that is better: the two never add up */
function houseEdge(w: World, port: PortState, s: Ship): number {
  return Math.max(patronEdge(port, s.factionId), kinHarbour(w, s, port.id) ? FLAG.edge : 0);
}

/**
 * The better prices that are the ship's own doing in a harbour: a regular's (regular.ts), a long-absent sail's
 * (roam.ts — never both: a harbour does not count a ship it sees weekly as long away), and its home harbour's
 * (home.ts). Only one is paid on a quay: at home, the home harbour's price if it is at least what the others would
 * come to; otherwise theirs. `inHours`: as it would be were the ship to come in after a voyage of so many hours.
 */
export function ownEdges(w: World, port: PortState, s: Ship, inHours?: number): { regular: number; roam: number; home: number } {
  const regular = regularEdge(w, s, port.id, inHours);
  const roam = roamEdge(w, s, port.id, inHours);
  const home = homeEdge(w, s, port.id, inHours);
  return home > 0 && home >= regular + roam ? { regular: 0, roam: 0, home } : { regular, roam, home: 0 };
}

/** the share cheaper this ship buys in a harbour, and dearer it sells: its patron's price there or kin's, whichever
 *  is better — and on top of that the one better price that is the ship's own doing (ownEdges: a regular's, a
 *  long-absent sail's or its home harbour's — which takes nothing from what the gifts or the flag are worth).
 *  `inHours`: as it would be were the ship to come in after a voyage of so many hours (a captain weighing the road). */
export function edgeOf(w: World, port: PortState, s: Ship, inHours?: number): number {
  const own = ownEdges(w, port, s, inHours);
  return houseEdge(w, port, s) + own.regular + own.roam + own.home;
}

/** is the better price this ship gets here kin's (the flag's doing), not a patron's? */
export function kinPrice(w: World, port: PortState, s: Ship): boolean {
  return kinHarbour(w, s, port.id) && FLAG.edge > patronEdge(port, s.factionId);
}

/** of the gold a better price came to on a call: the parts that were the regular's price, the long-absent sail's
 *  and the home harbour's (the rest was a patron's or kin's) */
export function ownParts(w: World, port: PortState, s: Ship, gold: number): { regular: number; roam: number; home: number } {
  const own = ownEdges(w, port, s);
  // (one of the three at most is not nothing — ownEdges — so this is that price and the house's, added as they always were)
  const all = own.regular + own.roam + own.home + houseEdge(w, port, s);
  const part = (r: number) => (r > 0 ? (gold * r) / all : 0);
  return { regular: part(own.regular), roam: part(own.roam), home: part(own.home) };
}

/** of the gold a better price came to on a call, the part that was the regular's price (the rest was a patron's or kin's) */
export function regularPart(w: World, port: PortState, s: Ship, gold: number): number {
  return ownParts(w, port, s, gold).regular;
}

/** …and the part that was the welcome of a harbour the ship had long been away from (roam.ts) */
export function roamPart(w: World, port: PortState, s: Ship, gold: number): number {
  return ownParts(w, port, s, gold).roam;
}

/** …and the part that was its home harbour's price (home.ts) */
export function homePart(w: World, port: PortState, s: Ship, gold: number): number {
  return ownParts(w, port, s, gold).home;
}

/** what that better price came to on a call: the parts that are the ship's own doing are written in the ship's own
 *  book, the rest in the harbour's book of its patron, or in the flag's ledger if it was kin's price */
export function noteEdgeGain(w: World, port: PortState, s: Ship, gold: number) {
  if (gold <= 0) return;
  const own = ownParts(w, port, s, gold);
  noteRegularGain(s, own.regular);
  noteRoamGain(s, own.roam);
  noteHomeGain(s, own.home);
  gold -= own.regular + own.roam + own.home;
  if (gold <= 0) return;
  if (kinPrice(w, port, s)) w.player.flag.gain += gold;
  else notePatronGain(port, s.factionId, gold);
}

/** the dues a harbour asks of the player's fleet as things stand (for the harbour's panel: what its ships pay there) */
export function fleetDues(w: World, port: PortState): number {
  if (patronStep(port, OWN_FACTION) >= 1) return 0;
  const mine = plainDues(port, OWN_FACTION);
  const house = flagHouse(w);
  return house ? Math.min(mine, plainDues(port, house)) : mine;
}

/** what the flag has spared this ship on a call (dues not asked, a cheaper repair): kept for the player's ledger */
export function noteFlagGain(w: World, s: Ship, gold: number) {
  if (gold > 0 && sailsUnder(w, s)) w.player.flag.gain += gold;
}

/** what a sale would have cost the ship in dues under its own name, less what it was asked: the flag's doing */
export function duesSpared(w: World, port: PortState, s: Ship, revenue: number): number {
  if (!sailsUnder(w, s) || patronStep(port, s.factionId) >= 1) return 0;
  return revenue * Math.max(0, plainDues(port, s.factionId) - plainDuesOf(w, port, s));
}

/**
 * A voyage has made this profit: the house takes its share. Returns the gold taken (0 for every ship that flies
 * no house's flag). The caller takes it out of what would have gone to the fleet's purse.
 */
export function houseShare(w: World, s: Ship, profit: number): number {
  const house = sailsUnder(w, s);
  if (!house || profit <= 0 || !w.factions[house]) return 0;
  const due = profit * flagShare(w, house);
  w.factions[house].treasury += due;
  w.player.flag.dues += due;
  return due;
}

// --- the player's choices ---------------------------------------------------------------------------

/** days until the flag may be changed again (0: now) */
export function flagWait(w: World): number {
  const f = w.player.flag;
  if (!f.since) return 0;
  return Math.max(0, Math.ceil(FLAG.changeDays - (w.t - f.since) / 24));
}

export function canJoin(w: World, house: string): { ok: boolean; why?: string } {
  if (!isHouse(house) || !w.factions[house]) return { ok: false, why: 'flag.badHouse' };
  if (flagHouse(w) === house) return { ok: false, why: 'flag.already' };
  if (flagWait(w) > 0) return { ok: false, why: 'flag.tooSoon' };
  return { ok: true };
}

/** sail under a merchant house's flag from now on */
export function joinHouse(w: World, house: string): boolean {
  if (!canJoin(w, house).ok) return false;
  const f = w.player.flag;
  const first = !hasFlag(w);
  f.house = house;
  // (the first choice costs no waiting: a player who chose in haste may choose again at once — but only once)
  f.since = first ? 0 : w.t;
  if (!first || afloat(w) > 0) {
    const home = PORT[FACTION[house].homePortId];
    emit(w, { type: 'ev.own.join', tag: 'player', weight: 2, portId: home.id, factions: [OWN_FACTION, house], pos: home.dock, data: {} });
    fx(w, { kind: 'bless', pos: home.dock, portId: home.id, power: 0.8 });
  }
  return true;
}

/** a name the player typed: no control characters or markup, at most 24 characters. The name the fleet has always
 *  had (in either language) is no name of the player's: it stays the fleet's own, told in the language of the day. */
function cleanName(name: string): string {
  const clean = Array.from(name.replace(/[\u0000-\u001f<>]/g, '').trim()).slice(0, 24).join('').trim();
  const own = FACTION[OWN_FACTION].name;
  return clean === own.en || clean === own.ko ? '' : clean;
}

export function canFound(w: World): { ok: boolean; why?: string } {
  const f = w.player.flag;
  if (f.founded && !flagHouse(w)) return { ok: false, why: 'flag.already' };
  // (a fleet once founded may raise its colours again however few ships are left of it)
  if (!f.founded && afloat(w) < FLAG.foundShips) return { ok: false, why: 'flag.fewShips' };
  if (flagWait(w) > 0) return { ok: false, why: 'flag.tooSoon' };
  return { ok: true };
}

/** found a fleet of the player's own (three ships afloat), or raise its colours again after a time under a house */
export function foundFleet(w: World, name = ''): boolean {
  if (!canFound(w).ok) return false;
  const f = w.player.flag;
  const again = f.founded;
  const left = flagHouse(w);
  f.house = null;
  f.founded = true;
  f.since = w.t;
  const clean = cleanName(name);
  if (clean) f.name = clean;
  const at = w.ships.find((s) => s.alive && !!s.own);
  emit(w, {
    type: again ? 'ev.own.colours' : 'ev.own.found', tag: 'player', weight: again ? 2 : 3, factions: left ? [OWN_FACTION, left] : [OWN_FACTION],
    ships: at ? [at.id] : undefined, pos: at ? { ...at.pos } : undefined, data: { n: afloat(w) },
  });
  if (at) fx(w, { kind: 'bless', pos: { ...at.pos }, shipId: at.id, power: 1.5 });
  return true;
}

/** give the player's own fleet another name (whenever they like; an empty name gives back the one it always had) */
export function nameFleet(w: World, name: string): boolean {
  const f = w.player.flag;
  if (!f.founded) return false;
  const clean = cleanName(name);
  if (clean) f.name = clean;
  else delete f.name;
  return true;
}

/** the name the player gave their fleet, if they gave it one */
export function fleetName(w: World): string | undefined {
  return w.player.flag?.founded ? w.player.flag.name : undefined;
}
