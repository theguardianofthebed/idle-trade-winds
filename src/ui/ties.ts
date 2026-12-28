// What of the sea's story concerns the player's own ships, and why (2026-12-29).
//
// Four nights gave the old sea its great events — a harbour burnt, a pirate with a price on the head, a house's new
// master, a charter sold — and every one of them was told to the player as news of somewhere else. A fire in the
// harbour a ship of theirs was built in read exactly like a fire at the far end of the map, and the pirate who had
// set upon their ships three times was taken without a word that it was that one. Here a telling can ask of any
// event: "is this near the player, and how?" — and say so in a few words after the sentence.
//
// A tie is one of five things, the nearest first:
//   raider  the pirate ship this event is the fate of (a price cried, taken, sunk, a mutiny, broken up) set upon the
//           player's ships — as the chronicle still tells, and the pirate's own list of raids. (It is the SHIP that
//           is remembered: after a mutiny the new captain's "raids won" are counted afresh, the ship's past is not.)
//   home    it happened in the harbour one of the player's ships calls home (the harbour it was built in)
//   patron  it happened in a harbour that counts the player a patron
//   flag    it is the business of the house whose flag the player's ships fly
//   kin     it happened in a harbour that house calls home (where the player's ships are received as kin)
// The weaker the tie, the weightier the news must be: anything of note (weight 2 and up) in a home port or a
// sponsored harbour, the house's own story under its flag (HOUSE_NEWS, or great news), only great news (weight 3)
// in a harbour of that house — or half the sea's chatter would be "close to your ships".
//
// Only reads the world: no dice, nothing written. What is said is of the moment it is asked — a card that must stay
// as it was written keeps the ties it found then (daybook.ts: `AwayMark.ties`, welcome.ts: `Stood.ties`).
import { OWN_FACTION, PORT } from '../sim/data';
import { flagHouse, houseHomes } from '../sim/flag';
import { ownShips } from '../sim/fleet';
import { patronStep } from '../sim/patron';
import type { ChronicleEvent, World } from '../sim/types';
import { esc, factionName, portName, shipName, t } from './i18n';

export type Tie =
  /** `ship`: the one ship of the player's it set upon, when there was only one */
  | { kind: 'raider'; ship?: string }
  /** `port`: named in the words when the event's sentence speaks of two harbours */
  | { kind: 'home'; n: number; ship: string; port?: string }
  | { kind: 'patron'; port?: string }
  /** `house`: always named — the sentence of a house's news often names two of them */
  | { kind: 'flag'; house: string }
  | { kind: 'kin'; house: string };

/** the ways a pirate sets upon a merchant, as the chronicle names them (won or lost: every one of them was a raid) */
const RAIDS = new Set(['ev.plunder', 'ev.tribute', 'ev.raidWon', 'ev.raidRepelled', 'ev.raidRescued']);

/** what of a house's lesser news (weight 2) is its story all the same: charters won, bought and sold, and how it stands with the other houses */
const HOUSE_NEWS = new Set(['ev.charterSold', 'ev.charter', 'ev.crownGrant', 'ev.alliance', 'ev.allianceEnd', 'ev.reconcile', 'ev.understandingEnd']);

/** the news of a harbour whose sentence names a second harbour as well */
const TWO_PORTS = new Set(['ev.eclipsed', 'ev.settled']);

/** which of an event's ships is the pirate whose fate it tells (-1: the event is not the fate of a pirate) */
function fated(type: string): number {
  if (type === 'ev.captured') return 1;
  if (type === 'ev.wanted' || type === 'ev.wantedEnd' || type === 'ev.mutiny' || type === 'ev.disband' || type.startsWith('ev.sunk.')) return 0;
  return -1;
}

/** what is looked up once for a whole list of events */
export interface TieCtx {
  /** harbour → the player's ships that call it home */
  homes: Map<string, string[]>;
  /** pirate ship → the ships of the player's it set upon. (Which, not how often: the chronicle of an old sea lets
   *  raids go, and a count that shrank from four to two on the same line was found in review.) */
  raiders: Map<string, Set<string>>;
  flag: string | null;
  kin: Set<string>;
}

export function tieCtx(w: World): TieCtx {
  const homes = new Map<string, string[]>();
  for (const s of ownShips(w)) {
    const at = homes.get(s.homePortId);
    if (at) at.push(s.id);
    else homes.set(s.homePortId, [s.id]);
  }
  const raiders = new Map<string, Set<string>>();
  const mark = (pirate: string, victim: string) => {
    const r = raiders.get(pirate);
    if (r) r.add(victim);
    else raiders.set(pirate, new Set([victim]));
  };
  // (the victim is the second ship of a raid and its side the second of the two: combat.ts)
  for (const e of w.chronicle) {
    if (RAIDS.has(e.type) && e.factions?.[1] === OWN_FACTION && e.ships && e.ships.length >= 2) mark(e.ships[0], e.ships[1]);
  }
  // a pirate still afloat keeps its last raids itself: the chronicle of an old sea may have let them go
  const mine = new Set<string>(ownShips(w).map((s) => s.id));
  for (const g of w.graveyard) if (g.factionId === OWN_FACTION) mine.add(g.id);
  for (const s of w.ships) {
    if (!s.alive || !s.pirate) continue;
    for (const r of s.pirate.raids) if (mine.has(r.victim)) mark(s.id, r.victim);
  }
  const flag = flagHouse(w);
  return { homes, raiders, flag, kin: new Set(flag ? houseHomes(flag) : []) };
}

/**
 * How this event concerns the player, or null if it does not (or is the player's own: those are told as theirs
 * already). Routine entries (weight 1) are nobody's news.
 */
export function tieOf(w: World, e: ChronicleEvent, ctx: TieCtx = tieCtx(w)): Tie | null {
  if (e.weight < 2 || e.factions?.includes(OWN_FACTION)) return null;
  const who = fated(e.type);
  if (who >= 0) {
    const r = e.ships?.[who] ? ctx.raiders.get(e.ships[who]) : undefined;
    if (r) return r.size === 1 ? { kind: 'raider', ship: [...r][0] } : { kind: 'raider' };
    return null;
  }
  // the house's own story — not every rumour, quarrel over a price or gift to a harbour's works that names it
  if (e.tag === 'faction') return ctx.flag && e.factions?.includes(ctx.flag) && (e.weight >= 3 || HOUSE_NEWS.has(e.type)) ? { kind: 'flag', house: ctx.flag } : null;
  // a harbour's own news (not every sale and quarrel that happened to take place there)
  if ((e.tag === 'port' || e.tag === 'world') && e.portId && PORT[e.portId]) {
    // (a sentence that speaks of two harbours — one that took another's place, a new shore and its mother town —
    //  must be told which of them is meant)
    const port = TWO_PORTS.has(e.type) ? { port: e.portId } : {};
    const home = ctx.homes.get(e.portId);
    if (home) return { kind: 'home', n: home.length, ship: home[0], ...port };
    if (patronStep(w.ports[e.portId], OWN_FACTION) > 0) return { kind: 'patron', ...port };
    // (the weakest of the ties: only what is great news anywhere)
    if (ctx.flag && ctx.kin.has(e.portId) && e.weight >= 3) return { kind: 'kin', house: ctx.flag };
  }
  return null;
}

/** the ties of a list of events, by the events' ids (only those that have one) */
export function tiesOf(w: World, evs: ChronicleEvent[], ctx: TieCtx = tieCtx(w)): Record<number, Tie> {
  const out: Record<number, Tie> = {};
  for (const e of evs) {
    const tie = tieOf(w, e, ctx);
    if (tie) out[e.id] = tie;
  }
  return out;
}

/** a tie in a few words: "home port of the Silverwind" */
export function tieText(tie: Tie): string {
  // (a card may be read long after it was written: a ship the sea has forgotten by then is not named)
  const known = (id?: string) => (id && shipName(id) !== '—' ? shipName(id) : '');
  const at = (port: string | undefined, s: string) => (port ? `${portName(port)} — ${s}` : s);
  switch (tie.kind) {
    case 'raider': return known(tie.ship) ? t('tie.raider.one', { ship: known(tie.ship) }) : t('tie.raider');
    case 'home': return at(tie.port, tie.n === 1 && known(tie.ship) ? t('tie.home', { ship: known(tie.ship) }) : t('tie.home.many', { n: tie.n }));
    case 'patron': return at(tie.port, t('tie.patron'));
    case 'flag': return t('tie.flag', { house: factionName(tie.house) });
    case 'kin': return t('tie.kin', { house: factionName(tie.house) });
  }
}

/** the same, as it stands after an event's sentence ('' without a tie) */
export const tieHtml = (tie: Tie | null | undefined): string => (tie ? ` <small class="tie-near" title="${esc(t('tie.tip'))}">${esc(tieText(tie))}</small>` : '');
