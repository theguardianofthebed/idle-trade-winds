// Faction relations and the reasons behind them.
import { dayOf, emit } from './chronicle';
import { FACTION } from './data';
import { clamp } from './rng';
import type { World } from './types';

/**
 * What passes between the merchant houses (the figures the check script may try others of: scripts/latecheck.ts).
 *   undercut  — a slight: selling a good into a market another house sold the same good to within the day
 *               (it is taken amiss half the time). It was -1.5 until 2026-12-13, and then the slights alone
 *               outweighed every good turn: within 200 days all six pairs of houses were below nought, by day 600
 *               they sat at -50 to -100 for good, no feud was ever made up and no alliance ever sworn.
 *   fed       — a good turn: bringing bread or fish to a harbour that is another house's home when it had less
 *               than `fedBelow` days of it left. Counted once a day between any two houses.
 *   wearyDays — a feud that has run this long ends in a weary peace (the houses stand at `peaceAt` again),
 *               whatever their captains still think of one another.
 * A feud breaks out when regard falls to `feudAt`, is made up when it climbs back to `peaceAt`; an alliance is
 * sworn at `allyAt` and lapses when regard has sunk to `lapseAt`.
 */
export const REGARD = { undercut: -0.35, forgiveAt: 15, forgive: 0.25, fed: 3, fedBelow: 3, fade: 0.006, wearyDays: 200, feudAt: -45, peaceAt: -22, allyAt: 60, lapseAt: 40 };

/** a house has sold into a market where `other` sold the same good within the day: a slight — unless they are friends */
export function undercut(w: World, seller: string, other: string, portId: string, good: string) {
  const slight = REGARD.undercut * (relation(w, seller, other) >= REGARD.forgiveAt ? REGARD.forgive : 1);
  if (slight) shiftRelation(w, seller, other, slight, 'rel.undercut', { port: portId, good });
}

export function relation(w: World, a: string, b: string): number {
  if (a === b) return 100;
  return w.factions[a]?.relations[b] ?? 0;
}

export function shiftRelation(w: World, a: string, b: string, delta: number, key: string, params?: Record<string, string | number>) {
  if (a === b || !w.factions[a] || !w.factions[b]) return;
  const before = relation(w, a, b);
  const after = clamp(before + delta, -100, 100);
  w.factions[a].relations[b] = after;
  w.factions[b].relations[a] = after;
  const day = dayOf(w.t);
  for (const [x, y] of [[a, b], [b, a]]) {
    const notes = w.factions[x].relationNotes;
    const last = notes[0];
    if (last && last.other === y && last.key === key && last.day === day) last.delta += delta;
    else notes.unshift({ other: y, day, delta, key, params });
    if (notes.length > 24) notes.pop();
  }
  const bothMerchant = FACTION[a].kind === 'merchant' && FACTION[b].kind === 'merchant';
  const mixed = (FACTION[a].kind === 'pirate') !== (FACTION[b].kind === 'pirate') && FACTION[a].kind !== 'warden' && FACTION[b].kind !== 'warden';
  // thresholds crossed become stories
  if (bothMerchant) {
    // (each mark is looked at by itself: one great turn may end a feud and swear an alliance, or break one and start the other)
    if (before >= REGARD.lapseAt && after < REGARD.lapseAt) lapse(w, a, b);
    if (before > REGARD.feudAt && after <= REGARD.feudAt && !feuding(w, a, b)) {
      w.incidents.push({ id: w.nextId++, kind: 'feud', factionA: a, factionB: b, startT: w.t, endT: w.t + 24 * REGARD.wearyDays, power: 1 });
      emit(w, { type: 'ev.feud', tag: 'faction', weight: 3, factions: [a, b], data: {} });
    }
    if (before < REGARD.peaceAt && after >= REGARD.peaceAt) reconcile(w, a, b);
    if (before < REGARD.allyAt && after >= REGARD.allyAt) swear(w, a, b);
  } else if (mixed && before < 22 && after >= 22) {
    emit(w, { type: 'ev.understanding', tag: 'faction', weight: 3, factions: [a, b], data: {} });
  } else if (mixed && before >= 22 && after < 22) {
    emit(w, { type: 'ev.understandingEnd', tag: 'faction', weight: 2, factions: [a, b], data: {} });
  }
}

/** end a feud between two houses, if there is one */
function reconcile(w: World, a: string, b: string) {
  if (!feuding(w, a, b)) return;
  w.incidents = w.incidents.filter((i) => !(i.kind === 'feud' && between(i, a, b)));
  emit(w, { type: 'ev.reconcile', tag: 'faction', weight: 2, factions: [a, b], data: {} });
}

const between = (i: { factionA?: string; factionB?: string }, a: string, b: string) => (i.factionA === a && i.factionB === b) || (i.factionA === b && i.factionB === a);

/** two houses swear an alliance (it stands until their regard has sunk to `lapseAt`) */
function swear(w: World, a: string, b: string) {
  if (allied(w, a, b)) return;
  w.incidents.push({ id: w.nextId++, kind: 'alliance', factionA: a, factionB: b, startT: w.t, endT: w.t + 24 * 36500, power: 1 });
  emit(w, { type: 'ev.alliance', tag: 'faction', weight: 2, factions: [a, b], data: {} });
}

/** an alliance lapses, if there is one */
function lapse(w: World, a: string, b: string) {
  if (!allied(w, a, b)) return;
  w.incidents = w.incidents.filter((i) => !(i.kind === 'alliance' && between(i, a, b)));
  emit(w, { type: 'ev.allianceEnd', tag: 'faction', weight: 2, factions: [a, b], data: {} });
}

export function allied(w: World, a: string, b: string): boolean {
  return w.incidents.some((i) => i.kind === 'alliance' && between(i, a, b));
}

/**
 * A feud has run its course: the houses are weary of it and make a grudging peace
 * (called when the feud's days are up; if tempers had cooled sooner it was made up already).
 */
export function wearyPeace(w: World, a: string, b: string) {
  const r = relation(w, a, b);
  if (r < REGARD.peaceAt) shiftRelation(w, a, b, REGARD.peaceAt - r, 'rel.weary');
  else reconcile(w, a, b);
}

/**
 * A ship of house `guest` has landed `g` at a harbour that is house `host`'s home, where there were `coverDays`
 * of it left: if the larder was thin the host remembers it kindly (once a day between any two houses).
 * Throws no dice.
 */
export function fedHome(w: World, guest: string, host: string, portId: string, good: string, coverDays: number) {
  if (guest === host || coverDays >= REGARD.fedBelow) return;
  if (FACTION[guest]?.kind !== 'merchant' || FACTION[host]?.kind !== 'merchant' || FACTION[guest].player || FACTION[host].player) return;
  const day = dayOf(w.t);
  if (w.factions[host].relationNotes.some((n) => n.other === guest && n.key === 'rel.fed' && n.day === day)) return;
  shiftRelation(w, guest, host, REGARD.fed, 'rel.fed', { port: portId, good });
}

/**
 * Called when a world is opened: two merchant houses who stand at `feudAt` or lower with no feud declared are at
 * feud all the same, and are counted so. In a world that has always run under these rules there are none (a feud
 * is declared the day regard falls that low, and stands until peace lifts it): this is for worlds grown under the
 * rules before 2026-12-13, where a feud was forgotten after 200 days while the houses went on at -60 to -100 —
 * without this their old hatred would stand in no list, never end in a weary peace, and be told as "a feud has
 * broken out" months later when the houses, half made up, wobbled back across the mark.
 * They have been at it a long while already: the weary peace comes soon (the first after 40 days, then one
 * every 20). Tells nothing in the chronicle, throws no dice, and changes nothing when asked twice.
 */
export function standingFeuds(w: World) {
  const houses = Object.keys(w.factions).filter((id) => FACTION[id]?.kind === 'merchant' && !FACTION[id].player);
  let n = 0;
  for (let i = 0; i < houses.length; i++) for (let j = i + 1; j < houses.length; j++) {
    const a = houses[i], b = houses[j];
    if (relation(w, a, b) > REGARD.feudAt || feuding(w, a, b)) continue;
    w.incidents.push({ id: w.nextId++, kind: 'feud', factionA: a, factionB: b, startT: w.t, endT: w.t + 24 * (40 + 20 * n++), power: 1 });
  }
}

export function feuding(w: World, a: string, b: string): boolean {
  return w.incidents.some((i) => i.kind === 'feud' && between(i, a, b));
}

/** old grudges and old friendships both fade a little every day */
export function driftRelations(w: World, baseline: Record<string, Record<string, number>>) {
  for (const a in w.factions) {
    for (const b in w.factions[a].relations) {
      const base = baseline[a]?.[b] ?? 0;
      const cur = w.factions[a].relations[b];
      // (between two merchant houses memory is longer: REGARD.fade)
      const houses = FACTION[a]?.kind === 'merchant' && FACTION[b]?.kind === 'merchant' && !FACTION[a].player && !FACTION[b].player;
      const next = cur + (base - cur) * (houses ? REGARD.fade : 0.012);
      w.factions[a].relations[b] = next;
      // time heals: a feud ends when tempers have cooled, even with no single act of peace
      if (cur < REGARD.peaceAt && next >= REGARD.peaceAt && a < b) reconcile(w, a, b);
      // ...and loosens: an alliance nobody has had cause to remember lapses
      if (cur >= REGARD.lapseAt && next < REGARD.lapseAt && a < b) lapse(w, a, b);
    }
  }
}
