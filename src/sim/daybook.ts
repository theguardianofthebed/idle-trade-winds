// ---------------------------------------------------------------------------
// The daybook of the player's ships.
//
// A player who leaves the game to itself has to be able to hear, on coming back, what their ships did meanwhile:
// what reached the purse and what left it, how many voyages were made and what they earned, what the sea did to
// the ships. The chronicle tells the stories, but it forgets (it keeps a few thousand lines), and nobody can be
// asked to add them up. So the simulation keeps count.
//
// The count is one row of figures that only ever grow (FleetTally), and a closing page for each of the last days.
// What happened over any stretch of time is the count at its end less the count at its beginning — yesterday, the
// last week, or "since you last looked", for which the interface keeps the count it saw then.
//
// The daybook only counts. It throws no dice and changes nothing: a world runs exactly as it would without it,
// and a world in which the player has no ships never writes in it.
// ---------------------------------------------------------------------------
import { OWN_FACTION } from './data';
import { voyageReckoned } from './shipbook';
import type { Daybook, DaybookPage, FleetTally, Ship, ShipTally, World } from './types';

/** closing pages kept: enough for a month of days (the difference between two pages is a span of days) */
export const DAYBOOK_DAYS = 31;

export const emptyTally = (): FleetTally => ({
  earned: 0, repaid: 0, back: 0, bail: 0, gifts: 0, hulls: 0, share: 0,
  voyages: 0, losing: 0, profit: 0,
  raids: 0, beaten: 0, robbed: 0, storms: 0, spared: 0, crew: 0, finds: 0,
  launched: 0, lost: 0,
});
export const TALLY_KEYS = Object.keys(emptyTally()) as (keyof FleetTally)[];

export const newDaybook = (): Daybook => ({ total: emptyTally(), days: [] });

/**
 * Write into the daybook: `what` happened to this ship (or was done with the purse), `amount` of it.
 * Given a ship that is not the player's, nothing is written — so the callers need not ask whose ship it is.
 * What is a ship's own doing is written in that ship's book as well (shipbook.ts).
 */
export function note(w: World, s: Ship | null, what: keyof FleetTally, amount = 1) {
  if (s && !s.own) return;
  w.player.book.total[what] += amount;
  const mine = s?.own?.tally as Partial<Record<keyof FleetTally, number>> | undefined;
  if (mine && mine[what] !== undefined) mine[what]! += amount;
}

/** a voyage of this ship has come to an end with this profit (a loss, if it is below nothing). The caller leaves out
 *  the passages on which nothing was carried and nothing bought, as the sea's own count of voyages does.
 *  `bidden`: the harbour was named by the player — the ship's own book keeps count of those. */
export function noteVoyage(w: World, s: Ship, profit: number, bidden = false) {
  if (!s.own) return;
  const books: (FleetTally | ShipTally | undefined)[] = [w.player.book.total, s.own.tally];
  for (const b of books) {
    if (!b) continue;
    b.voyages++;
    b.profit += profit;
    if (profit < 0) b.losing++;
  }
  if (s.own.tally) {
    s.own.tally.profit2 += profit * profit;
    if (bidden) s.own.tally.bidden++;
    voyageReckoned(s, profit, bidden);
  }
}

/** the day is over: close its page (from sim.ts, when everything else of the day has been reckoned) */
export function closeDaybook(w: World, day: number) {
  // (a player with no ship yet has nothing to keep a book of)
  if (w.player.launched <= 0) return;
  const book = w.player.book;
  const afloat = w.ships.filter((s) => s.alive && !!s.own);
  // (each ship's own count as it stands tonight: what a ship did over some days is the difference of two pages)
  const byShip: Record<string, ShipTally> = {};
  for (const s of afloat) if (s.own!.tally) byShip[s.id] = { ...s.own!.tally };
  book.days.push({
    day,
    purse: Math.round(w.factions[OWN_FACTION]?.treasury ?? 0),
    ships: afloat.length,
    tally: { ...book.total },
    byShip,
  });
  if (book.days.length > DAYBOOK_DAYS) book.days.splice(0, book.days.length - DAYBOOK_DAYS);
}

/** the count `b` less the count `a`: what happened between the two */
export function tallyBetween(a: FleetTally, b: FleetTally): FleetTally {
  const out = emptyTally();
  for (const k of TALLY_KEYS) out[k] = b[k] - a[k];
  return out;
}

/** gold that reached the purse, and gold that left it, in a count */
export const purseIn = (t: FleetTally) => t.earned + t.repaid + t.back;
export const purseOut = (t: FleetTally) => t.bail + t.gifts + t.hulls;

/** did anything at all happen in this count? */
export const tallyEmpty = (t: FleetTally) => TALLY_KEYS.every((k) => Math.abs(t[k]) < 0.5);

export interface DaybookSpan {
  /** the days it covers (the last of them is the last closed day) */
  days: number;
  /** the first and last day covered */
  from: number;
  to: number;
  tally: FleetTally;
  /** the purse and the ships afloat at the end of the span, and at its beginning (null: the book does not go back that far) */
  purse: number;
  ships: number;
  purseBefore: number | null;
  shipsBefore: number | null;
}

/**
 * The last `n` closed days taken together (fewer, if the book has not been kept that long; never more than the
 * book keeps). Null if no day has been closed yet. A book younger than the span asked for is given whole: its
 * first page holds everything since the book was begun (with the first ship — or, in a world older than the
 * daybook, on the day that world was opened again: a part of a day).
 */
export function lastDays(w: World, n = 1): DaybookSpan | null {
  const pages = w.player.book.days;
  if (!pages.length) return null;
  n = Math.max(1, Math.min(DAYBOOK_DAYS - 1, Math.floor(n)));
  const end = pages[pages.length - 1];
  // (pages are kept day after day without a gap; with a page before the span, the span is what was added since.
  //  Without one the book has never been trimmed — it trims only beyond DAYBOOK_DAYS pages — and begins here.)
  const before: DaybookPage | null = pages.length > n ? pages[pages.length - 1 - n] : null;
  const first = before ? pages[pages.length - n] : pages[0];
  return {
    days: end.day - first.day + 1,
    from: first.day,
    to: end.day,
    tally: before ? tallyBetween(before.tally, end.tally) : { ...end.tally },
    purse: end.purse,
    ships: end.ships,
    purseBefore: before ? before.purse : null,
    shipsBefore: before ? before.ships : null,
  };
}

/** day by day, oldest first: what each of the last `n` closed days brought (for a small chart). The same days as lastDays(w, n). */
export function dailyTallies(w: World, n = 7): { day: number; tally: FleetTally }[] {
  const pages = w.player.book.days;
  n = Math.max(1, Math.min(DAYBOOK_DAYS - 1, Math.floor(n)));
  const out: { day: number; tally: FleetTally }[] = [];
  // (the first page of a book that has never been trimmed is a day of its own: everything from the first ship on)
  for (let i = Math.max(0, pages.length - n); i < pages.length; i++) out.push({ day: pages[i].day, tally: i === 0 ? { ...pages[0].tally } : tallyBetween(pages[i - 1].tally, pages[i].tally) });
  return out;
}
