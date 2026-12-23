// ---------------------------------------------------------------------------
// The logbook of each ship of the player's: its voyages, one by one.
//
// The ship's book (shipbook.ts) adds a ship's voyages up; the strategy's report lays two stretches side by side. What
// neither tells is the voyage itself — from where to where, with what in the hold, bought for how much and sold for
// how much, what the captain had reckoned on, why he chose that road and what befell on the way. A player who looks
// in once a day wants to read exactly that: "what has she been doing?"
//
// So a ship of the player's writes a line when a voyage ends, and keeps the last few. The reasons are those the
// captain gave when he put to sea (they are gone from his mind by the time he is in); what befell is marked as it
// happens.
//
// Like the two books, this only writes. It throws no dice, and no rule of the sea reads it.
// ---------------------------------------------------------------------------
import { GOOD_IDS } from './data';
import type { GoodId, MerchantMemory, Reason, Ship, Voyage, World } from './types';

export const LOGBOOK = {
  /** voyages a ship remembers, newest first */
  kept: 24,
  /** reasons kept of each: the foremost the captain gave */
  why: 2,
};

/** what may befall a voyage and is written beside it */
export type VoyageMark = 'raid' | 'storm';

/** the captain has chosen a road and puts to sea (merchants.ts): what he said of it is kept for the line to come */
export function setOut(s: Ship, reasons: Reason[]) {
  if (!s.own) return;
  // (what spoke for the road comes first; a road taken for want of a better keeps what was said against the rest)
  //  — and the weightiest first: "no word came from the owner" is said before the trade, but is not why this road)
  const fore = reasons.filter((r) => (r.weight ?? 0) > -0.05);
  const byWeight = (fore.length ? fore : reasons).map((r, i) => ({ r, i })).sort((x, y) => (y.r.weight ?? 0) - (x.r.weight ?? 0) || x.i - y.i).map((x) => x.r);
  s.own.setOut = { why: byWeight.slice(0, LOGBOOK.why).map((r) => ({ key: r.key, ...(r.params ? { params: { ...r.params } } : {}) })) };
}

/** something has befallen the voyage under way (a raid: combat.ts; a storm that hurt: sim.ts) */
export function markVoyage(s: Ship, what: VoyageMark) {
  if (!s.own || !s.merchant?.trip) return;
  (s.own.setOut ||= {})[what] = true;
}

const tenth = (x: number) => Math.round(x * 10) / 10;

/**
 * A voyage has been reckoned to the end in this harbour (merchants.ts — the one place where a voyage ends).
 * `told`: it carried or bought something — the same voyages the books count; an empty passage leaves no line.
 * `got` is what the market paid after the harbour's dues; `bounty` what a harbour's order paid on top (in `profit`);
 * `welcome` the part of `got` that was the better price of a harbour the ship had long been away from, `home`
 * the part that was its home harbour's price for its own ship.
 * Whatever was noted for the voyage is cleared either way: the next one begins clean.
 */
export function logVoyage(w: World, s: Ship, trip: NonNullable<MerchantMemory['trip']>, portId: string, sold: number, got: number, profit: number, told: boolean, bounty = 0, late = false, welcome = 0, home = 0) {
  const o = s.own;
  if (!o) return;
  const noted = o.setOut;
  delete o.setOut;
  if (!told) return;
  const goods: Partial<Record<GoodId, number>> = {};
  for (const g of GOOD_IDS) if ((trip.goods[g] ?? 0) >= 0.05) goods[g] = tenth(trip.goods[g]!);
  const v: Voyage = {
    from: trip.from, to: portId, t: tenth(w.t), days: tenth(Math.max(0, w.t - trip.startT) / 24),
    goods, sold: tenth(sold), spent: Math.round(trip.spent), got: Math.round(got), profit: Math.round(profit), expected: Math.round(trip.expected),
  };
  if (portId !== trip.to) v.meant = trip.to;
  // (a harbour the player named: the road was not the captain's to give reasons for)
  if (trip.bidden) v.bidden = true;
  else if (noted?.why?.length) v.why = noted.why;
  if (noted?.raid) v.raid = true;
  if (noted?.storm) v.storm = true;
  // (a harbour's order: what it paid on top of the price — or that the ship sailed for it and came too late: orders.ts)
  if (bounty >= 0.5) v.bounty = Math.round(bounty);
  if (late) v.late = true;
  // (it came in as a sail long unseen: what the harbour's welcome added to the price of what it sold — roam.ts)
  if (welcome >= 0.5) v.welcome = Math.round(welcome);
  // (it came home as its harbour's own ship: what the home harbour's price added to what it sold for — home.ts)
  if (home >= 0.5) v.home = Math.round(home);
  (o.logbook ||= []).unshift(v);
  if (o.logbook.length > LOGBOOK.kept) o.logbook.length = LOGBOOK.kept;
}

/** the voyages a ship remembers, newest first */
export const logbookOf = (s: Ship): Voyage[] => s.own?.logbook ?? [];

/** units in the hold when a voyage put to sea */
export const loadOf = (v: Voyage): number => GOOD_IDS.reduce((a, g) => a + (v.goods[g] ?? 0), 0);
