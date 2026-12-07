// ---------------------------------------------------------------------------
// Patronage: gold given to a harbour, and what the giver's ships are granted there in return.
//
// The player's purse (fleet.ts: sponsor) gives a harbour a gift of gold. The gold goes into the harbour's chest,
// which the town spends by its own rules (growth.ts: the upkeep of its works, new works when it is ready to grow,
// a festival when the chest is full; economy.ts: lighter dues for every ship). What the giver gets is a standing
// with that harbour, counted in gifts remembered: every gift adds to it, and it fades by a small share each day,
// so a patron who gives no more is in time a stranger again (unless the purse has pledged to keep its step:
// then it gives again by itself whenever the standing slips, for as long as it can pay).
//
// The standing is read in three steps. On each, the giver's ships are granted more in that harbour:
//   1  patron          no harbour dues; repairs at half the price and in half the time; the crew rests as at home
//   2  great patron    … and the patron's price: its ships buy a little cheaper and sell a little dearer there
//   3  first patron    … and a better patron's price
// Captains reckon with all of it when they choose a road (merchants.ts), so a fleet drifts toward the harbours
// it has befriended. Nothing here touches any other ship, and nothing here rolls the world's dice.
//
// The gift is sized to the harbour (a great city expects more of its patrons than a landing), and the figures are
// set so that keeping the first seat in a harbour the fleet uses daily costs about what it brings in, while in a
// harbour the fleet seldom sees it is plain generosity (scripts/sponsorcheck.ts measures both).
// ---------------------------------------------------------------------------
import type { PortState } from './types';

// (the standing itself lives on the harbour: PortState.patron[house] = { pts, given, gain })

export const PATRON = {
  /** one gift, in gold, to a landing (rank 0); a harbour of rank r is given (r + 1) times as much */
  gift: 250,
  /** the standing (counted in gifts) at which each step is reached. A little under whole gifts on purpose: the second
   *  and the fourth gift then carry the patron over the line with some weeks to spare (a gift that landed exactly on
   *  the line would be faded below it by the next morning) */
  steps: [0.5, 1.8, 3.6],
  /** the most standing a harbour remembers (in gifts): a patron cannot pay years ahead */
  cap: 6,
  /** the standing fades by one part in this many each day (half of it is gone in about 0.7 × this many days) */
  fadeDays: 150,
  /** the patron's price, per step (0 = none … 3): the share cheaper the patron's ships buy, and dearer they sell */
  edge: [0, 0, 0.015, 0.03],
  /** repairs cost a patron's ships this share of the usual price, and take this share of the usual time */
  repair: 0.5,
};
export const PATRON_STEPS = PATRON.steps.length;

/** the gold of one gift to this harbour */
export function giftSize(port: PortState): number {
  return PATRON.gift * (port.rank + 1);
}

/** the giver's standing with the harbour, counted in gifts (0 … PATRON.cap). It is kept in gifts, not in gold, so
 *  that a harbour which rises a rank (and expects larger gifts from then on) takes nothing from what it remembers. */
export function patronGifts(port: PortState | undefined, factionId: string): number {
  return port?.patron?.[factionId]?.pts ?? 0;
}

/** the same standing as gold: what it would cost to give it today */
export function patronPoints(port: PortState | undefined, factionId: string): number {
  return port ? patronGifts(port, factionId) * giftSize(port) : 0;
}

/** 0 = a stranger, 1 = patron, 2 = great patron, 3 = first patron */
export function patronStep(port: PortState | undefined, factionId: string): number {
  // (every ship that is not the player's stops at the first line: no harbour has a patron among them)
  if (!port?.patron?.[factionId]?.pts) return 0;
  const gifts = patronGifts(port, factionId);
  let step = 0;
  while (step < PATRON_STEPS && gifts >= PATRON.steps[step]) step++;
  return step;
}

/** the patron's price in this harbour: the share cheaper this house's ships buy and dearer they sell (0 for a stranger) */
export function patronEdge(port: PortState | undefined, factionId: string): number {
  return PATRON.edge[patronStep(port, factionId)];
}

/** all the gold this house has ever given the harbour */
export function patronGiven(port: PortState | undefined, factionId: string): number {
  return port?.patron?.[factionId]?.given ?? 0;
}

/** all the gold this house's ships have saved or gained here by its patronage (so the giver can see what the gifts came to) */
export function patronGain(port: PortState | undefined, factionId: string): number {
  return port?.patron?.[factionId]?.gain ?? 0;
}

/** a patron's ship has saved or gained this much gold here by the patronage: kept in the harbour's books */
export function notePatronGain(port: PortState, factionId: string, gold: number) {
  const p = port.patron?.[factionId];
  if (p && gold > 0) p.gain += gold;
}

/** days until the standing has faded below its present step (Infinity for a stranger) */
export function daysToFade(port: PortState | undefined, factionId: string): number {
  const step = patronStep(port, factionId);
  if (!port || !step) return Infinity;
  const keep = 1 - 1 / PATRON.fadeDays;
  return Math.max(0, Math.ceil(Math.log(PATRON.steps[step - 1] / patronGifts(port, factionId)) / Math.log(keep)));
}

/** the step this house has pledged to keep at the harbour (0 = no pledge; see fleet.ts: setPledge) */
export function patronPledge(port: PortState | undefined, factionId: string): number {
  return port?.patron?.[factionId]?.keep ?? 0;
}

/** once a day per harbour: every standing fades a little (what the harbour says of it is the fleet's affair: fleet.ts) */
export function fadePatronage(port: PortState) {
  if (!port.patron) return;
  for (const f in port.patron) {
    const p = port.patron[f];
    if (!p.pts) continue;
    p.pts *= 1 - 1 / PATRON.fadeDays;
    if (p.pts < 0.004) p.pts = 0; // (what was given and gained stays in the books)
  }
}
