// ---------------------------------------------------------------------------
// The book of each ship of the player's.
//
// The daybook (daybook.ts) counts what the player's ships did taken together. That tells a player how the purse
// fares, but not which ship fills it and which one drains it, nor whether the strategy they set last week was a
// good idea. So each ship keeps the same kind of count for itself — figures that only ever grow — and remembers
// how that count stood each time its strategy was changed. What a ship did under one setting is the count at the
// end of that stretch less the count at its beginning, and two stretches can be laid side by side.
//
// Which voyages belong to which setting: a change of strategy takes hold the next time the captain chooses a road
// (fleet.ts). A voyage already under way was chosen by the old setting, so it is counted to the old stretch, and
// the new one begins when that voyage ends.
//
// Like the daybook, this only counts. It throws no dice and changes nothing a captain looks at.
// ---------------------------------------------------------------------------
import { DAYBOOK_DAYS } from './daybook';
import type { Setting, Ship, ShipTally, Stretch, World } from './types';

/** stretches kept for each ship: the one it sails by now and the few before it */
export const STRETCHES_KEPT = 4;

export const emptyShipTally = (): ShipTally => ({
  earned: 0, repaid: 0, bail: 0, share: 0,
  voyages: 0, losing: 0, profit: 0, bidden: 0, profit2: 0,
  raids: 0, beaten: 0, robbed: 0, storms: 0, spared: 0, crew: 0, finds: 0,
});
export const SHIP_KEYS = Object.keys(emptyShipTally()) as (keyof ShipTally)[];

/** the count `b` less the count `a` */
export function shipTallyBetween(a: ShipTally, b: ShipTally): ShipTally {
  const out = emptyShipTally();
  for (const k of SHIP_KEYS) out[k] = b[k] - a[k];
  return out;
}

/** what the ship has paid into the purse less what the purse has had to lend it */
export const toPurse = (t: ShipTally) => t.earned + t.repaid - t.bail;

/** the strategy of one of the player's ships as it is set now */
export function settingOf(s: Ship): Setting {
  const tr = s.captain.traits;
  return { strategy: s.own!.strategy, dials: { bold: tr.bold, greed: tr.greed, honor: tr.honor, wander: tr.wander }, rules: { ...s.own!.rules } };
}

/** are these the same setting? (The dials are kept in hundredths.) */
export function sameSetting(a: Setting, b: Setting): boolean {
  const dials = Object.keys(a.dials) as (keyof Setting['dials'])[];
  const rules = Object.keys(a.rules) as (keyof Setting['rules'])[];
  return dials.every((d) => Math.abs(a.dials[d] - b.dials[d]) < 0.005) && rules.every((r) => a.rules[r] === b.rules[r]);
}

const copyOf = (set: Setting): Setting => ({ strategy: set.strategy, dials: { ...set.dials }, rules: { ...set.rules } });

/** open the book of a ship: at its launch, or — for a ship of a world older than these books — on the day that
 *  world is opened again (what the ship did before was never counted, and is not made up) */
export function openShipBook(s: Ship, t: number) {
  const o = s.own;
  if (!o) return;
  o.tally = emptyShipTally();
  o.bookT = t;
  o.stretches = [{ ...settingOf(s), t, at: emptyShipTally() }];
  o.turned = 0;
}

/** the stretch the ship sails by now */
const current = (s: Ship): Stretch => s.own!.stretches[s.own!.stretches.length - 1];

/** a new stretch begins here, under the setting as it now stands */
function beginStretch(w: World, s: Ship) {
  const o = s.own!;
  const now = settingOf(s);
  const cur = current(s);
  o.turned = 0;
  if (sameSetting(cur, now)) return;
  if (o.tally.voyages === cur.at.voyages) {
    // (no voyage was ended under the setting that is now given up: there is nothing of it to lay beside anything.
    //  The stretch is simply set anew — and if that brings back the setting of the stretch before, the ship has
    //  in truth gone on as it was: that stretch continues.)
    const before = o.stretches[o.stretches.length - 2];
    if (before && sameSetting(before, now)) { o.stretches.pop(); return; }
    Object.assign(cur, copyOf(now), { t: w.t, at: { ...o.tally } });
    return;
  }
  o.stretches.push({ ...copyOf(now), t: w.t, at: { ...o.tally } });
  if (o.stretches.length > STRETCHES_KEPT) o.stretches.splice(0, o.stretches.length - STRETCHES_KEPT);
}

/**
 * The player has turned a dial, flipped a switch or picked a temperament (fleet.ts). A ship with a voyage under
 * way finishes it under the old count; any other begins its new stretch at once. Turning everything back to what
 * it was before a voyage has ended leaves no trace.
 */
export function strategyTurned(w: World, s: Ship) {
  const o = s.own;
  if (!o?.stretches?.length) return;
  if (s.merchant?.trip) {
    o.turned = sameSetting(current(s), settingOf(s)) ? 0 : w.t;
    return;
  }
  beginStretch(w, s);
}

/**
 * A voyage has ended with this profit (daybook.ts, where the ship's count is kept): the stretch it belongs to —
 * the one whose setting chose its road, still the last in the list while a change waits — remembers the most and
 * the least a voyage made. Not those to a harbour the player named: they say nothing of the strategy.
 */
export function voyageReckoned(s: Ship, profit: number, bidden: boolean) {
  const o = s.own;
  if (bidden || !o?.stretches?.length) return;
  const st = current(s);
  if (st.best === undefined || profit > st.best) st.best = profit;
  if (st.worst === undefined || profit < st.worst) st.worst = profit;
}

/** a voyage of this ship has been reckoned to the end (merchants.ts — the one place where a voyage ends): a change
 *  of strategy made meanwhile counts from here */
export function voyageOver(w: World, s: Ship) {
  if (s.own?.turned && s.own.stretches?.length) beginStretch(w, s);
}

export interface StretchSpan extends Setting {
  /** when it began and when it ended (hour; the current one ends now) */
  from: number;
  to: number;
  days: number;
  tally: ShipTally;
  /** the stretch the ship sails by now */
  current: boolean;
  /** the most and the least one of its voyages made (null: no voyage of the captain's choosing yet, or not kept) */
  best: number | null;
  worst: number | null;
  /** some of its voyages ended before ships kept those two figures: they tell of the later ones only */
  partial: boolean;
}

/** the stretches of a ship with what each came to, oldest first */
export function stretchSpans(w: World, s: Ship): StretchSpan[] {
  const o = s.own;
  if (!o?.stretches) return [];
  return o.stretches.map((st, i) => {
    const next = o.stretches[i + 1];
    const to = next ? next.t : w.t;
    return { ...copyOf(st), from: st.t, to, days: Math.max(0, (to - st.t) / 24), tally: shipTallyBetween(st.at, next ? next.at : o.tally), current: !next, best: st.best ?? null, worst: st.worst ?? null, partial: !!st.blind };
  });
}

/** the part of a span that can be laid beside another: so much a day, so much a voyage */
export interface Rates {
  days: number;
  voyages: number;
  /** voyages the captain chose (not those to a harbour the player named) */
  chosen: number;
  /** what the voyages made in a day */
  profitADay: number;
  /** how far that figure might be off by the luck of the sea alone (one standard error; see scoreOf) */
  luckADay: number;
  /** profit of a voyage, on average (null: no voyage) */
  perVoyage: number | null;
  /** voyages in ten days */
  perTenDays: number;
  /** what reached the purse in a day, less what the purse lent */
  purseADay: number;
}
/**
 * How far the profit of a run of voyages might be off by luck alone (one standard error of the sum). Two things
 * are left to chance: what each voyage makes — the voyages scatter about their average, and the squares tell by
 * how much — and how many voyages there happen to be in the days. Voyages do not come by pure chance (a ship sails,
 * sells and sails again), so only a part of that second scatter is reckoned: SCORE.count.
 */
export function scatterOf(t: ShipTally): number {
  const n = t.voyages;
  if (n <= 0) return 0;
  const mean = t.profit / n;
  const spread = Math.max(0, t.profit2 - n * mean * mean); // n × the variance of a voyage
  return Math.sqrt(spread + SCORE.count * n * mean * mean);
}

export function ratesOf(span: { days: number; tally: ShipTally }): Rates {
  const t = span.tally;
  const days = Math.max(span.days, 1 / 24);
  return {
    days: span.days,
    voyages: t.voyages,
    chosen: t.voyages - t.bidden,
    profitADay: t.profit / days,
    luckADay: scatterOf(t) / days,
    perVoyage: t.voyages > 0 ? t.profit / t.voyages : null,
    perTenDays: (t.voyages / days) * 10,
    purseADay: toPurse(t) / days,
  };
}

/**
 * When may a difference between two stretches be called one?
 *
 * Two stretches of the same ship under the very same setting differ too — by a great deal: of two runs of a dozen
 * voyages, one after the other, every other pair differs by more than a third in what it made a day
 * (scripts/scorecheck.ts). So the card does not go by the size of the gap. It asks whether the gap is larger than
 * the luck of the sea would make it: each stretch's profit a day has a scatter that the voyages themselves tell
 * (`luckADay`, from `scatterOf`), and only a gap of more than `sure` times the two scatters taken together — and
 * of at least `apart` of the larger figure — is called better or worse. Anything less is "no telling".
 * scorecheck measures how often that rule cries wolf (two stretches under one setting told apart): over 600 days
 * on four seas, 2–9% of the pairs for stretches of 8 to 30 voyages and up to 14% for stretches of 60 (few pairs;
 * shorter runs on fewer seas have shown up to one pair in six). It is as wary as it is because the strategies of
 * this sea lie close together: most real differences are smaller than its luck, and the card will mostly say
 * "no telling". What it does say is only this much: luck alone seldom makes a gap of this size.
 */
export const SCORE = {
  /** voyages a stretch must hold before it is laid beside another */
  enough: 8,
  /** how many times the scatter a gap must be */
  sure: 2,
  /** how much of pure chance there is in the number of voyages a stretch holds (1: they come as by the throw of a
   *  die; 0: like clockwork) */
  count: 0.5,
  /** …and the gap must be at least this share of the larger of the two figures. The sea itself changes between
   *  one stretch and the next (towns grow, pirates come and go): over long stretches the scatter of the voyages
   *  shrinks, and what is left of a small gap is as likely the sea's doing as the strategy's. */
  apart: 0.3,
  /** a ship's first days are no measure of a strategy: a new ship begins with little coin and no roads it knows,
   *  and makes half again as much in a day by its fourth month as in its first (profit a day, eight seas: about
   *  110 in the first month, 180 in the fourth). A stretch begun before the ship was this many days old is never
   *  called better or worse than: the change would be praised for what was only the ship finding its feet. */
  young: 90,
  /** …nor is a stretch judged in which more than this share of the voyages were to harbours the player named:
   *  those are the player's doing, not the strategy's */
  bidden: 0.25,
};

export type Verdict =
  /** only one stretch so far: nothing to compare */
  | 'alone'
  /** the change waits for the voyage under way to end */
  | 'waiting'
  /** one of the two stretches is too short to say anything */
  | 'early'
  /** the stretch before was the ship's own beginning: no measure of anything */
  | 'green'
  /** too many of the voyages were sailed on the player's word */
  | 'steered'
  | 'better' | 'worse'
  /** the gap is no larger than luck makes it */
  | 'same';

/** is `b` better or worse than `a` by more than luck, or is there no telling? */
export function judge(a: Rates, b: Rates): 'better' | 'worse' | 'same' {
  const luck = Math.hypot(a.luckADay, b.luckADay);
  const gap = b.profitADay - a.profitADay;
  const least = Math.max(SCORE.sure * luck, SCORE.apart * Math.max(Math.abs(a.profitADay), Math.abs(b.profitADay)));
  if (luck <= 0 || Math.abs(gap) <= least) return 'same';
  return gap > 0 ? 'better' : 'worse';
}

/** the stretch now and the one before it, and what may honestly be said of the two.
 *  `need`: voyages the current stretch still lacks before anything is said (verdict 'early'; 0 when it is the
 *  stretch before that is too short — that one will never grow, and nothing is promised). */
export function scoreOf(w: World, s: Ship): { now: StretchSpan | null; before: StretchSpan | null; verdict: Verdict; need: number } {
  const spans = stretchSpans(w, s);
  const now = spans[spans.length - 1] ?? null;
  const before = spans.length > 1 ? spans[spans.length - 2] : null;
  // (while the change waits, `now` is still the stretch under the old setting)
  if (s.own?.turned) return { now, before, verdict: 'waiting', need: 0 };
  if (!now || !before) return { now, before, verdict: 'alone', need: 0 };
  const a = ratesOf(before), b = ratesOf(now);
  if (a.voyages < SCORE.enough) return { now, before, verdict: 'early', need: 0 };
  if (b.voyages < SCORE.enough) return { now, before, verdict: 'early', need: SCORE.enough - b.voyages };
  if (before.from < s.bornT + SCORE.young * 24) return { now, before, verdict: 'green', need: 0 };
  if ([a, b].some((r) => r.voyages - r.chosen > SCORE.bidden * r.voyages)) return { now, before, verdict: 'steered', need: 0 };
  return { now, before, verdict: judge(a, b), need: 0 };
}

export interface ShipSpan {
  /** closed days the ship was afloat for, of the last `n` */
  days: number;
  tally: ShipTally;
}

/**
 * What this ship did over the last `n` closed days of the daybook (the same days as daybook.ts's lastDays). A
 * ship younger than that is given from its launch: its count began at nothing. Null if the book has no closed
 * day with this ship on it yet.
 */
export function shipLastDays(w: World, s: Ship, n = 7): ShipSpan | null {
  const pages = w.player.book.days;
  n = Math.max(1, Math.min(DAYBOOK_DAYS - 1, Math.floor(n)));
  const end = pages[pages.length - 1];
  const last = end?.byShip?.[s.id];
  if (!last) return null;
  const first = Math.max(0, pages.length - n);
  const before = first > 0 ? pages[first - 1].byShip?.[s.id] : undefined;
  let days = 0;
  for (let i = first; i < pages.length; i++) if (pages[i].byShip?.[s.id]) days++;
  return { days, tally: before ? shipTallyBetween(before, last) : { ...last } };
}
