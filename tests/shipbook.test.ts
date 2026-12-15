// The book of each ship of the player's: the simulation counts what every ship did by itself and remembers how
// that count stood each time the ship's strategy was changed; the interface lays the stretch since the last
// change beside the one before it — and says "better" or "worse" only when the gap is more than luck.
import { readFileSync, readdirSync } from 'node:fs';
import { join } from 'node:path';
import { describe, expect, it } from 'vitest';
import { OWN_FACTION } from '../src/sim/data';
import { lastDays, noteVoyage } from '../src/sim/daybook';
import { launchCost, orderSail, ownShips, setAuto, setDial, setRule, setStrategy } from '../src/sim/fleet';
import { joinHouse } from '../src/sim/flag';
import { deserialize, serialize } from '../src/sim/save';
import { SCORE, SHIP_KEYS, STRETCHES_KEPT, emptyShipTally, judge, ratesOf, sameSetting, scatterOf, scoreOf, settingOf, shipLastDays, shipTallyBetween, stretchSpans, toPurse } from '../src/sim/shipbook';
import { advance } from '../src/sim/sim';
import { SAVE_VERSION, createWorld } from '../src/sim/world';
import type { FleetTally, Ship, ShipTally, World } from '../src/sim/types';
import { keeperHtml } from '../src/ui/fleet';
import { bindWorld, setLang } from '../src/ui/i18n';
import { changedParts, ownBookHtml, scoreHtml, shipWeekLine } from '../src/ui/shipbook';
import { en } from '../src/ui/lang/en';
import { ko } from '../src/ui/lang/ko';
import { grantShip } from '../scripts/grant';

const PORTS = ['auremar', 'wren', 'saffron', 'tidewick', 'corran'];
const STRATS = ['steady', 'daring', 'pathfinder', 'provider', 'daring'] as const;
function fleet(n = 3, seed = 5): { w: World; ships: Ship[] } {
  const w = createWorld(seed);
  advance(w, 24 * 2);
  const ships: Ship[] = [];
  for (let i = 0; i < n; i++) ships.push(grantShip(w, PORTS[i], STRATS[i])!);
  return { w, ships };
}
const days = (w: World, n: number) => advance(w, 24 * n);
const read = (html: string) => html.replace(/<[^>]*>/g, ' ').replace(/\s+/g, ' ');
const say = (w: World, lang: 'ko' | 'en' = 'en') => { setLang(lang); bindWorld(w); };
const raw = /\{\w+\}|(?:sb|book|own|trait|ui)\.[a-z]+[.\w]*/i;
/** step on until `until` holds (at most `max` days) */
function sailUntil(w: World, until: () => boolean, max = 40): boolean {
  for (let h = 0; h < max * 24 * 10 && !until(); h++) advance(w, 0.1);
  return until();
}
const tallyOf = (over: Partial<ShipTally>): ShipTally => ({ ...emptyShipTally(), ...over });

describe('the ship’s book: counting', () => {
  it('only counts: it asks no dice, and nothing in the simulation reads what it has written', () => {
    const src = readFileSync(new URL('../src/sim/shipbook.ts', import.meta.url), 'utf8');
    expect(src).not.toMatch(/from '\.\/rng'|rand\(|chance\(|Math\.random|Date\b/);
    // (a ship's count, its stretches and the pages' "byShip" are for the interface: no rule of the sea may look at them.
    //  The files that keep the books, launch a ship with one, or mend an old save are the only ones to name them.)
    const dir = 'src/sim';
    const keepers = ['shipbook.ts', 'daybook.ts', 'fleet.ts', 'save.ts', 'types.ts'];
    for (const f of readdirSync(dir).filter((x) => x.endsWith('.ts') && !keepers.includes(x))) {
      expect(readFileSync(join(dir, f), 'utf8'), f).not.toMatch(/\.tally\b|\.stretches\b|\.turned\b|\.bookT\b|byShip|profit2/);
    }
    // …and fleet.ts only where a ship is launched
    const inFleet = readFileSync(join(dir, 'fleet.ts'), 'utf8').split('\n').filter((l) => /stretches|\.tally\b|\.turned\b|bookT/.test(l));
    expect(inFleet.length).toBe(1);
    expect(inFleet[0]).toContain('s.own = {');
  });

  it('the ships’ books add up to the daybook of them all, and a ship’s "paid into the purse" is its book’s', () => {
    for (const seed of [5, 7]) {
      const { w, ships } = fleet(4, seed);
      if (seed === 7) joinHouse(w, 'lowwater');
      days(w, 150);
      // (a ship that is gone takes its book with it out of the world; the test still holds it, and it counts here)
      const afloat = ships;
      const total = w.player.book.total as FleetTally;
      for (const k of SHIP_KEYS) {
        if (k === 'bidden' || k === 'profit2') continue;
        const sum = afloat.reduce((a, s) => a + s.own!.tally[k], 0);
        expect(sum, `${k}, seed ${seed}`).toBeCloseTo(total[k as keyof FleetTally], 4);
      }
      expect(total.voyages).toBeGreaterThan(60);
      if (seed === 7) expect(total.share).toBeGreaterThan(0);
      for (const s of afloat) {
        expect(s.own!.tally.earned).toBeCloseTo(s.own!.paid, 4);
        // the squares are of the very voyages that were counted
        expect(s.own!.tally.profit2).toBeGreaterThan(0);
        expect(s.own!.tally.profit2).toBeGreaterThanOrEqual((s.own!.tally.profit * s.own!.tally.profit) / Math.max(1, s.own!.tally.voyages) - 1e-6);
        expect(s.own!.tally.bidden).toBe(0);
      }
      // the pages know the ships that were afloat that night, and no others
      const page = w.player.book.days[w.player.book.days.length - 1];
      expect(Object.keys(page.byShip!).sort()).toEqual(ownShips(w).map((s) => s.id).sort());
    }
  }, 60000);

  it('a ship that is not the player’s keeps no book, and a voyage is written with its square and whose word it was', () => {
    const { w, ships } = fleet(1);
    const other = w.ships.find((s) => s.kind === 'merchant' && !s.own)!;
    noteVoyage(w, other, 500, true);
    expect(other.own).toBeUndefined();
    expect(w.player.book.total.voyages).toBe(0);
    const s = ships[0];
    noteVoyage(w, s, 300);
    noteVoyage(w, s, -100, true);
    expect(s.own!.tally).toMatchObject({ voyages: 2, losing: 1, profit: 200, profit2: 100000, bidden: 1 });
    expect(w.player.book.total).toMatchObject({ voyages: 2, losing: 1, profit: 200 });
  });

  it('a voyage to a harbour the player named is counted apart; one the captain chose is not', () => {
    const { w, ships } = fleet(1);
    const s = ships[0];
    days(w, 12);
    expect(s.own!.tally.voyages).toBeGreaterThan(0);
    expect(s.own!.tally.bidden).toBe(0);
    setAuto(w, s.id, false);
    expect(sailUntil(w, () => s.state === 'docked' && s.busyUntil <= w.t + 0.5)).toBe(true);
    const dest = PORTS.find((p) => p !== s.portId)!;
    const before = { ...s.own!.tally };
    expect(orderSail(w, s.id, dest, true)).toBe(true);
    expect(sailUntil(w, () => s.state === 'docked' && s.portId === dest)).toBe(true);
    const d = shipTallyBetween(before, s.own!.tally);
    // (a passage with an empty hold is no voyage; one with a cargo is the player's)
    expect(d.bidden).toBe(d.voyages);
    expect(d.voyages).toBeLessThanOrEqual(1);
    // at sea: sent to another harbour than the captain chose, the voyage becomes the player's; sent where it was
    // bound anyway, it stays the captain's
    setAuto(w, s.id, true);
    expect(sailUntil(w, () => s.state === 'sailing' && !!s.merchant!.trip && s.merchant!.trip.spent > 0)).toBe(true);
    const bound = s.merchant!.trip!.to;
    expect(s.merchant!.trip!.bidden).toBeFalsy();
    expect(orderSail(w, s.id, bound)).toBe(true);
    expect(s.merchant!.trip!.bidden).toBeFalsy();
    const other = PORTS.find((p) => p !== bound && p !== s.portId)!;
    expect(orderSail(w, s.id, other)).toBe(true);
    expect(s.merchant!.trip!.bidden).toBe(true);
    const had = { ...s.own!.tally };
    expect(sailUntil(w, () => s.own!.tally.voyages > had.voyages)).toBe(true);
    expect(s.own!.tally.bidden).toBe(had.bidden + 1);
    // …and the same for a ship that is running from a pirate when the word comes
    expect(sailUntil(w, () => s.state === 'sailing' && !!s.merchant!.trip)).toBe(true);
    s.state = 'fleeing';
    s.pursuerId = 'nobody';
    const to = s.merchant!.trip!.to;
    expect(orderSail(w, s.id, to)).toBe(true);
    expect(s.merchant!.trip!.bidden).toBeFalsy();
    expect(orderSail(w, s.id, PORTS.find((p) => p !== to)!)).toBe(true);
    expect(s.merchant!.trip!.bidden).toBe(true);
  }, 60000);

  it('each closed day keeps every ship’s count, and the last days of the ships add up to the last days of them all', () => {
    const { w, ships } = fleet(3);
    days(w, 9);
    const late = grantShip(w, 'tidewick', 'steady')!;
    days(w, 2.5);
    // (a page holds the counts as they stood when the day was closed: looked at in that very moment — a voyage may
    //  end in the next tenth of an hour)
    const pages = w.player.book.days.length;
    for (let i = 0; i < 240 && w.player.book.days.length === pages; i++) advance(w, 0.1);
    expect(w.player.book.days.length).toBe(pages + 1);
    {
      const page = w.player.book.days[w.player.book.days.length - 1];
      for (const s of ownShips(w)) expect(page.byShip![s.id]).toEqual(s.own!.tally);
    }
    const span = lastDays(w, 7)!;
    expect(span.days).toBe(7);
    const page = w.player.book.days[w.player.book.days.length - 1];
    let voyages = 0, earned = 0;
    for (const s of ships) {
      const mine = shipLastDays(w, s, 7)!;
      expect(mine.days).toBe(7);
      voyages += mine.tally.voyages;
      earned += mine.tally.earned;
    }
    // the ship launched three days ago is given whole: its count began at nothing
    const young = shipLastDays(w, late, 7)!;
    expect(young.days).toBe(3);
    expect(young.tally).toEqual(late.own!.tally);
    expect(voyages + young.tally.voyages).toBe(span.tally.voyages);
    expect(earned + young.tally.earned).toBeCloseTo(span.tally.earned, 4);
    expect(span.tally.voyages).toBeGreaterThan(3);
    // a ship the book has no page of yet
    const newborn = grantShip(w, 'corran', 'steady')!;
    expect(shipLastDays(w, newborn, 7)).toBeNull();
  }, 30000);
});

describe('the ship’s book: stretches of a strategy', () => {
  it('a ship is launched with one stretch, under the setting it was launched with', () => {
    const { w, ships } = fleet(2);
    for (const [i, s] of ships.entries()) {
      expect(s.own!.stretches.length).toBe(1);
      expect(s.own!.stretches[0]).toMatchObject({ strategy: STRATS[i], t: s.bornT, at: emptyShipTally() });
      expect(sameSetting(s.own!.stretches[0], settingOf(s))).toBe(true);
      expect(s.own!.turned).toBe(0);
      expect(s.own!.bookT).toBe(s.bornT);
    }
    expect(stretchSpans(w, ships[0]).length).toBe(1);
    expect(scoreOf(w, ships[0]).verdict).toBe('alone');
  });

  it('settings tried and given up before any voyage has ended leave no trace: one stretch, whatever was dragged through', () => {
    const { w, ships } = fleet(1);
    const s = ships[0];
    // (just launched: in harbour, no voyage chosen yet)
    expect(s.merchant!.trip).toBeUndefined();
    for (let v = 0; v <= 100; v += 5) setDial(w, s.id, 'greed', v / 100);
    setRule(w, s.id, 'waitStorm', false);
    expect(s.own!.stretches.length).toBe(1);
    expect(s.own!.stretches[0].strategy).toBe('custom');
    expect(sameSetting(s.own!.stretches[0], settingOf(s))).toBe(true);
    setStrategy(w, s.id, 'daring');
    expect(s.own!.stretches.length).toBe(1);
    expect(s.own!.stretches[0].strategy).toBe('daring');
    expect(s.own!.stretches[0].dials.greed).toBe(0.88);
    // the stretch that is set anew begins anew: from this hour, and from the count as it stands
    advance(w, 1);
    expect(s.merchant!.trip).toBeUndefined();
    s.own!.tally.finds = 2; // (something befell the ship meanwhile, though no voyage ended)
    setStrategy(w, s.id, 'provider');
    expect(s.own!.stretches.length).toBe(1);
    expect(s.own!.stretches[0]).toMatchObject({ strategy: 'provider', t: w.t });
    expect(s.own!.stretches[0].t).toBeGreaterThan(s.bornT);
    expect(s.own!.stretches[0].at.finds).toBe(2);
  });

  it('a switch alone, or a dial moved by a hundredth, is a change of strategy like any other', () => {
    const { w, ships } = fleet(1);
    const s = ships[0];
    days(w, 20);
    expect(sailUntil(w, () => s.state === 'docked' && !s.merchant!.trip)).toBe(true);
    expect(setRule(w, s.id, 'feedHungry', false)).toBe(true);
    expect(s.own!.stretches.length).toBe(2);
    expect(s.own!.stretches[1]).toMatchObject({ strategy: 'custom', rules: { feedHungry: false, waitStorm: true } });
    expect(s.own!.stretches[0].rules.feedHungry).toBe(true);
    const had = s.own!.tally.voyages;
    expect(sailUntil(w, () => s.own!.tally.voyages > had && s.state === 'docked' && !s.merchant!.trip, 60)).toBe(true);
    expect(setDial(w, s.id, 'honor', 0.61)).toBe(true);
    expect(s.own!.stretches.length).toBe(3);
    expect(s.own!.stretches[2].dials.honor).toBe(0.61);
    expect(s.own!.stretches[1].dials.honor).toBe(0.6);
    // setting it to what it already is changes nothing
    expect(setDial(w, s.id, 'honor', 0.61)).toBe(true);
    expect(s.own!.stretches.length).toBe(3);
    expect(sameSetting(s.own!.stretches[2], settingOf(s))).toBe(true);
    expect(sameSetting(s.own!.stretches[1], settingOf(s))).toBe(false);
  }, 30000);

  it('a change made in harbour after voyages begins a new stretch at once, and the old one keeps what it did', () => {
    const { w, ships } = fleet(1);
    const s = ships[0];
    days(w, 20);
    expect(sailUntil(w, () => s.state === 'docked' && !s.merchant!.trip)).toBe(true);
    const done = { ...s.own!.tally };
    expect(done.voyages).toBeGreaterThan(2);
    const at = w.t;
    expect(setStrategy(w, s.id, 'daring')).toBe(true);
    expect(s.own!.turned).toBe(0);
    expect(s.own!.stretches.length).toBe(2);
    expect(s.own!.stretches[1]).toMatchObject({ strategy: 'daring', t: at, at: done });
    days(w, 15);
    const [old, now] = stretchSpans(w, s);
    expect(old).toMatchObject({ strategy: 'steady', from: s.bornT, to: at, current: false });
    expect(old.tally).toEqual(done);
    expect(now).toMatchObject({ strategy: 'daring', from: at, to: w.t, current: true });
    expect(now.tally.voyages).toBe(s.own!.tally.voyages - done.voyages);
    expect(now.tally.voyages).toBeGreaterThan(0);
    expect(now.days).toBeCloseTo(15, 5);
    // dragging a dial on from here, before another voyage has ended, would make no third stretch — but a voyage has ended:
    setDial(w, s.id, 'bold', 0.5);
    expect(sailUntil(w, () => !s.own!.turned)).toBe(true);
    expect(s.own!.stretches.length).toBe(3);
  }, 30000);

  it('a voyage under way belongs to the setting that chose it: the new stretch waits for its end', () => {
    const { w, ships } = fleet(1);
    const s = ships[0];
    days(w, 10);
    expect(sailUntil(w, () => s.state === 'sailing' && !!s.merchant!.trip && (s.merchant!.trip.spent > 0))).toBe(true);
    const before = s.own!.tally.voyages;
    expect(setStrategy(w, s.id, 'daring')).toBe(true);
    expect(s.own!.turned).toBe(w.t);
    expect(s.own!.stretches.length).toBe(1);
    expect(scoreOf(w, s).verdict).toBe('waiting');
    expect(sailUntil(w, () => !s.own!.turned)).toBe(true);
    // the voyage that was under way has been counted — to the old stretch; the new one begins at the quay, that hour
    expect(s.state).toBe('docked');
    expect(s.merchant!.trip).toBeUndefined();
    expect(w.t - s.own!.stretches[s.own!.stretches.length - 1].t).toBeLessThan(0.2);
    expect(s.own!.stretches.length).toBe(2);
    expect(s.own!.tally.voyages).toBe(before + 1);
    expect(s.own!.stretches[1].at.voyages).toBe(before + 1);
    expect(s.own!.stretches[1].strategy).toBe('daring');
    expect(stretchSpans(w, s)[0].tally.voyages).toBe(before + 1);
    expect(stretchSpans(w, s)[1].tally.voyages).toBe(0);
  }, 30000);

  it('turned and turned back while a voyage is under way: nothing waits, nothing is begun', () => {
    const { w, ships } = fleet(1);
    const s = ships[0];
    days(w, 10);
    expect(sailUntil(w, () => s.state === 'sailing' && !!s.merchant!.trip)).toBe(true);
    setDial(w, s.id, 'greed', 0.9);
    expect(s.own!.turned).toBeGreaterThan(0);
    setStrategy(w, s.id, 'steady');
    expect(s.own!.turned).toBe(0);
    expect(s.own!.stretches[0].strategy).toBe('steady');
    days(w, 10);
    expect(s.own!.stretches.length).toBe(1);
  }, 30000);

  it('a setting given up before a voyage ended under it, for the one before: the earlier stretch simply goes on', () => {
    const { w, ships } = fleet(1);
    const s = ships[0];
    days(w, 20);
    expect(sailUntil(w, () => s.state === 'docked' && !s.merchant!.trip)).toBe(true);
    const first = { ...s.own!.stretches[0] };
    setStrategy(w, s.id, 'daring');
    expect(s.own!.stretches.length).toBe(2);
    setStrategy(w, s.id, 'pathfinder'); // (no voyage under 'daring': the stretch is set anew)
    expect(s.own!.stretches.length).toBe(2);
    expect(s.own!.stretches[1].strategy).toBe('pathfinder');
    setStrategy(w, s.id, 'steady'); // (…and back to where it was)
    expect(s.own!.stretches.length).toBe(1);
    expect(s.own!.stretches[0]).toEqual(first);
  }, 30000);

  it('only the last few stretches are kept, and no setting can be made that stops the count', () => {
    const { w, ships } = fleet(1);
    const s = ships[0];
    const order = ['daring', 'steady', 'provider', 'pathfinder', 'daring', 'steady'] as const;
    for (const next of order) {
      const had = s.own!.tally.voyages;
      expect(sailUntil(w, () => s.own!.tally.voyages > had && s.state === 'docked' && !s.merchant!.trip, 60)).toBe(true);
      setStrategy(w, s.id, next);
    }
    expect(s.own!.stretches.length).toBe(STRETCHES_KEPT);
    expect(s.own!.stretches[STRETCHES_KEPT - 1].strategy).toBe('steady');
    const spans = stretchSpans(w, s);
    // the stretches follow one another without a gap, and each begins with the count the one before ended on
    for (let i = 1; i < spans.length; i++) expect(spans[i].from).toBe(spans[i - 1].to);
    const kept = spans.reduce((a, sp) => a + sp.tally.voyages, 0);
    expect(kept).toBe(s.own!.tally.voyages - s.own!.stretches[0].at.voyages);
  }, 60000);
});

describe('the ship’s book: what may be said of two stretches', () => {
  const span = (days: number, over: Partial<ShipTally>) => ({ days, tally: tallyOf(over) });
  /** `n` voyages over `days` days, each making about `each` (alternately `spread` more and less) */
  const run = (days: number, n: number, each: number, spread: number) => {
    let profit = 0, profit2 = 0;
    for (let i = 0; i < n; i++) { const p = each + (i % 2 ? spread : -spread); profit += p; profit2 += p * p; }
    return span(days, { voyages: n, profit, profit2 });
  };

  it('the rates are the count over the days, and the purse’s is what was paid in less what was lent', () => {
    const r = ratesOf(span(20, { voyages: 10, profit: 3000, profit2: 1000000, bidden: 3, earned: 500, repaid: 100, bail: 200 }));
    expect(r).toMatchObject({ days: 20, voyages: 10, chosen: 7, profitADay: 150, perVoyage: 300, perTenDays: 5, purseADay: 20 });
    // the scatter of the sum: what the voyages differ by among themselves, and a part of the chance in their number
    const t10 = tallyOf({ voyages: 10, profit: 3000, profit2: 1000000 });
    expect(scatterOf(t10)).toBeCloseTo(Math.sqrt(100000 + SCORE.count * 10 * 300 * 300), 6);
    expect(r.luckADay).toBeCloseTo(scatterOf(t10) / 20, 6);
    expect(SCORE.count).toBeGreaterThan(0); // (voyages alike to the coin are not thereby beyond luck)
    expect(SCORE.count).toBeLessThanOrEqual(1);
    expect(scatterOf(tallyOf({ voyages: 4, profit: 400, profit2: 40000 }))).toBeCloseTo(Math.sqrt(SCORE.count * 4 * 100 * 100), 6);
    expect(scatterOf(emptyShipTally())).toBe(0);
    expect(toPurse(tallyOf({ earned: 10, repaid: 5, bail: 40 }))).toBe(-25);
    expect(ratesOf(span(10, {})).perVoyage).toBeNull();
  });

  it('a gap is called better or worse only when it is more than the scatter of the voyages would make it', () => {
    // steady voyages, clearly more of the same: better
    expect(judge(ratesOf(run(40, 20, 200, 20)), ratesOf(run(40, 20, 400, 20)))).toBe('better');
    expect(judge(ratesOf(run(40, 20, 400, 20)), ratesOf(run(40, 20, 200, 20)))).toBe('worse');
    // the same two averages with voyages that scatter widely: no telling
    expect(judge(ratesOf(run(40, 20, 200, 900)), ratesOf(run(40, 20, 400, 900)))).toBe('same');
    // a small gap between steady voyages: no telling either
    expect(judge(ratesOf(run(40, 20, 200, 150)), ratesOf(run(40, 20, 215, 150)))).toBe('same');
    // more voyages of the same kind in the same days is better trade, though each made the same
    expect(judge(ratesOf(run(40, 12, 300, 10)), ratesOf(run(40, 30, 300, 10)))).toBe('better');
    // the rule's own figure: just inside and just outside `sure` scatters
    const a = { ...ratesOf(run(10, 10, 100, 0)), profitADay: 100, luckADay: 30 };
    const edge = Math.hypot(30, 40) * SCORE.sure;
    expect(judge(a, { ...a, profitADay: 100 + edge - 1, luckADay: 40 })).toBe('same');
    expect(judge(a, { ...a, profitADay: 100 + edge + 1, luckADay: 40 })).toBe('better');
    expect(judge(a, { ...a, profitADay: 100 - edge - 1, luckADay: 40 })).toBe('worse');
    // …and however little the voyages scatter, a gap that is a small share of the figures is not told: the sea changes too
    const calm = { ...a, luckADay: 0.5 };
    expect(judge(calm, { ...calm, profitADay: 100 / (1 - SCORE.apart) - 2 })).toBe('same');
    expect(judge(calm, { ...calm, profitADay: 100 / (1 - SCORE.apart) + 2 })).toBe('better');
    expect(judge(calm, { ...calm, profitADay: 100 * (1 - SCORE.apart) - 2 })).toBe('worse');
    expect(judge(calm, { ...calm, profitADay: 100 * (1 - SCORE.apart) + 2 })).toBe('same');
    // voyages that tell nothing of their scatter (none at all) are not thereby beyond luck
    const blind = { ...a, luckADay: 0 };
    expect(judge(blind, { ...blind, profitADay: 900 })).toBe('same');
    // a stretch that has only just begun has a rate all the same, and not a boundless one
    const fresh = ratesOf(span(0, { voyages: 1, profit: 240, profit2: 57600 }));
    expect(fresh.profitADay).toBeCloseTo(240 * 24, 6);
    expect(fresh.perTenDays).toBeCloseTo(240, 6);
    // the figures of the rule were measured (scripts/scorecheck.ts; the youth of a ship in simulation-notes.md):
    // whoever changes one measures again, and then writes the new figure here
    expect(SCORE).toEqual({ enough: 8, sure: 2, count: 0.5, apart: 0.3, young: 90, bidden: 0.25 });
    expect(STRETCHES_KEPT).toBe(4);
  });

  it('nothing is said of a stretch with too few voyages, on either side; and only a wait that will end is promised', () => {
    const { w, ships } = fleet(1);
    const s = ships[0];
    const o = s.own!;
    s.bornT = w.t - 24 * 400; // (an old ship: its first months are long past)
    const at = (voyages: number, each: number): ShipTally => tallyOf({ voyages, profit: voyages * each, profit2: voyages * each * each });
    // twenty steady voyages under 'steady', then a change; three voyages since, each making six times as much
    const first = { ...settingOf(s), t: w.t - 24 * 60, at: emptyShipTally() };
    setStrategy(w, s.id, 'daring');
    o.stretches = [first, { ...settingOf(s), t: w.t - 24 * 6, at: at(20, 200) }];
    o.tally = { ...at(20, 200), voyages: 23, profit: 20 * 200 + 3 * 1200, profit2: 20 * 200 * 200 + 3 * 1200 * 1200 };
    o.turned = 0;
    expect(scoreOf(w, s)).toMatchObject({ verdict: 'early', need: SCORE.enough - 3 });
    // one voyage short still
    const n = SCORE.enough;
    const grown = (k: number): ShipTally => ({ ...at(20, 200), voyages: 20 + k, profit: 20 * 200 + k * 1200, profit2: 20 * 200 * 200 + k * 1200 * 1200 });
    o.stretches[1].t = w.t - 24 * 2 * n;
    o.tally = grown(n - 1);
    expect(scoreOf(w, s)).toMatchObject({ verdict: 'early', need: 1 });
    // enough voyages now: a real difference
    o.tally = grown(n);
    expect(scoreOf(w, s)).toMatchObject({ verdict: 'better', need: 0 });
    // …but if it was the stretch before that was short, nothing can be said however long this one grows — and no
    // wait is promised, for that stretch is over and will never hold more
    o.stretches[1].at = at(n - 1, 200);
    o.tally = { ...at(n - 1, 200), voyages: n - 1 + 3, profit: (n - 1) * 200 + 3 * 1200, profit2: (n - 1) * 200 * 200 + 3 * 1200 * 1200 };
    expect(scoreOf(w, s)).toMatchObject({ verdict: 'early', need: 0 });
    o.tally = { ...at(n - 1, 200), voyages: n - 1 + 40, profit: (n - 1) * 200 + 40 * 1200, profit2: (n - 1) * 200 * 200 + 40 * 1200 * 1200 };
    expect(scoreOf(w, s)).toMatchObject({ verdict: 'early', need: 0 });
  });

  it('a new ship’s first months are no measure: a change made then is never praised or blamed for the ship finding its feet', () => {
    const { w, ships } = fleet(1);
    const s = ships[0];
    const o = s.own!;
    const at = (voyages: number, each: number): ShipTally => tallyOf({ voyages, profit: voyages * each, profit2: voyages * each * each });
    const n = SCORE.enough + 12;
    const first = { ...settingOf(s), t: w.t - 24 * 100, at: emptyShipTally() };
    setStrategy(w, s.id, 'daring');
    o.stretches = [first, { ...settingOf(s), t: w.t - 24 * 2 * n, at: at(20, 200) }];
    o.tally = { ...at(20, 200), voyages: 20 + n, profit: 20 * 200 + n * 1200, profit2: 20 * 200 * 200 + n * 1200 * 1200 };
    o.turned = 0;
    // the stretch before began on the day the ship was launched
    s.bornT = first.t;
    expect(scoreOf(w, s).verdict).toBe('green');
    // …or a day short of the age at which a ship has found its feet
    s.bornT = first.t - 24 * (SCORE.young - 1);
    expect(scoreOf(w, s).verdict).toBe('green');
    // from that age on the two stretches are laid side by side
    s.bornT = first.t - 24 * SCORE.young;
    expect(scoreOf(w, s).verdict).toBe('better');
    // (the same on a living sea: three young ships, a change that changes nothing a captain weighs, a hundred days —
    //  whatever the card says on the way, it is never "better" or "worse")
    const sea = fleet(3, 11);
    days(sea.w, 20);
    for (const x of sea.ships) setDial(sea.w, x.id, 'honor', sea.ships.indexOf(x) === 0 ? 0.61 : x.captain.traits.honor + 0.01);
    const said = new Set<string>();
    for (let d = 0; d < 90; d++) { days(sea.w, 1); for (const x of sea.ships) if (x.alive) said.add(scoreOf(sea.w, x).verdict); }
    expect([...said].filter((v) => v === 'better' || v === 'worse')).toEqual([]);
    expect(said.has('green')).toBe(true);
  }, 60000);

  it('voyages sailed on the player’s word say nothing of a strategy: with many of them, nothing is said', () => {
    const { w, ships } = fleet(1);
    const s = ships[0];
    const o = s.own!;
    s.bornT = w.t - 24 * 400;
    const at = (voyages: number, each: number, bidden = 0): ShipTally => tallyOf({ voyages, profit: voyages * each, profit2: voyages * each * each, bidden });
    const first = { ...settingOf(s), t: w.t - 24 * 80, at: emptyShipTally() };
    setStrategy(w, s.id, 'daring');
    const set = (bBefore: number, bNow: number) => {
      o.stretches = [first, { ...settingOf(s), t: w.t - 24 * 40, at: at(20, 200, bBefore) }];
      o.tally = { ...at(20, 200, bBefore + bNow), voyages: 40, profit: 20 * 200 + 20 * 1200, profit2: 20 * 200 * 200 + 20 * 1200 * 1200 };
      o.turned = 0;
    };
    set(0, 0);
    expect(scoreOf(w, s).verdict).toBe('better');
    // a quarter of the voyages at the most
    set(0, Math.floor(20 * SCORE.bidden));
    expect(scoreOf(w, s).verdict).toBe('better');
    set(0, Math.floor(20 * SCORE.bidden) + 1);
    expect(scoreOf(w, s).verdict).toBe('steered');
    set(Math.floor(20 * SCORE.bidden) + 1, 0);
    expect(scoreOf(w, s).verdict).toBe('steered');
  });

  it('ships that never changed anything of weight are seldom told that their strategy got better or worse', () => {
    // (scripts/scorecheck.ts measures this at length; here a small sea is watched so that the rule cannot be loosened unseen)
    let pairs = 0, wolf = 0;
    for (const seed of [5, 11]) {
      const { w, ships } = fleet(3, seed);
      const marks: { t: number; tally: ShipTally }[][] = ships.map((s) => [{ t: w.t, tally: { ...s.own!.tally } }]);
      for (let d = 0; d < 260; d++) {
        days(w, 1);
        ships.forEach((s, i) => { if (s.alive && s.own!.tally.voyages - marks[i][marks[i].length - 1].tally.voyages >= SCORE.enough) marks[i].push({ t: w.t, tally: { ...s.own!.tally } }); });
      }
      for (const m of marks) {
        for (let i = 0; i + 2 < m.length; i++) {
          const a = ratesOf({ days: (m[i + 1].t - m[i].t) / 24, tally: shipTallyBetween(m[i].tally, m[i + 1].tally) });
          const b = ratesOf({ days: (m[i + 2].t - m[i + 1].t) / 24, tally: shipTallyBetween(m[i + 1].tally, m[i + 2].tally) });
          pairs++;
          if (judge(a, b) !== 'same') wolf++;
        }
      }
    }
    expect(pairs).toBeGreaterThan(40);
    expect(wolf / pairs).toBeLessThan(0.1);
  }, 120000);
});

describe('the ship’s book: saved and opened again', () => {
  it('the books survive a save, and a world from before them opens with every ship’s book begun that day', () => {
    const { w, ships } = fleet(3);
    days(w, 12);
    setStrategy(w, ships[0].id, 'daring');
    days(w, 12);
    const back = deserialize(serialize(w))!;
    expect(back.version).toBe(SAVE_VERSION);
    for (const s of ownShips(w)) {
      const b = back.ships.find((x) => x.id === s.id)!;
      expect(b.own!.tally).toEqual(s.own!.tally);
      expect(b.own!.stretches).toEqual(s.own!.stretches);
      expect(b.own!.turned).toBe(s.own!.turned);
    }
    // version 12: ships without books, pages without "byShip", voyages without "bidden"
    const old = JSON.parse(serialize(w));
    old.version = 12;
    for (const s of old.ships) {
      if (!s.own) continue;
      delete s.own.tally; delete s.own.stretches; delete s.own.turned; delete s.own.bookT;
      if (s.merchant?.trip) delete s.merchant.trip.bidden;
    }
    for (const p of old.player.book.days) delete p.byShip;
    const up = deserialize(JSON.stringify(old))!;
    expect(up.version).toBe(SAVE_VERSION);
    const total = { ...up.player.book.total };
    expect(total.voyages).toBeGreaterThan(0); // (the daybook of them all is kept as it was)
    for (const s of ownShips(up)) {
      expect(s.own!.tally).toEqual(emptyShipTally());
      expect(s.own!.bookT).toBe(up.t);
      expect(s.own!.stretches).toEqual([{ ...settingOf(s), t: up.t, at: emptyShipTally() }]);
      expect(s.own!.turned).toBe(0);
      // (the pages of the days before know nothing of single ships: nothing is said, and nothing breaks)
      expect(shipLastDays(up, s, 7)).toBeNull();
      say(up, 'ko');
      expect(shipWeekLine(up, s)).toBe('');
      expect(read(ownBookHtml(up, s))).toContain(`${Math.floor(up.t / 24) + 1}일째부터`);
    }
    expect(keeperHtml(up)).not.toContain('sb-row');
    days(up, 10);
    for (const s of ownShips(up)) {
      const mine = shipLastDays(up, s, 7)!;
      expect(mine.days).toBe(7);
      for (const k of SHIP_KEYS) expect(Number.isFinite(s.own!.tally[k]), k).toBe(true);
    }
    const sum = ownShips(up).reduce((a, s) => a + s.own!.tally.voyages, 0);
    expect(sum).toBe(up.player.book.total.voyages - total.voyages);
    expect(sum).toBeGreaterThan(0);
  }, 30000);
});

describe('the ship’s book: telling', () => {
  it('a ship’s panel tells what the ship has been to the purse, its voyages and what befell it, in both languages', () => {
    const { w, ships } = fleet(2);
    days(w, 14);
    for (const lang of ['ko', 'en'] as const) {
      say(w, lang);
      for (const s of ships) {
        const html = ownBookHtml(w, s);
        const txt = read(html);
        expect(txt, lang).not.toMatch(raw);
        expect(html).toContain('class="bk sb"');
        expect(txt).toContain(String(s.own!.tally.voyages));
        // (launched on the third day, fourteen days ago: its fifteenth day afloat — and its fifteenth under this strategy)
        expect(txt).toContain(lang === 'ko' ? '띄운 지 15일째' : 'Day 15 afloat');
        expect(txt).toContain(lang === 'ko' ? '으로 15일째' : 'Day 15 under the present strategy');
        // nothing has been changed: nothing is compared, and the card says what it is waiting for
        expect(html).not.toContain('sb-score');
        expect(txt).toContain(read((lang === 'ko' ? ko : en)['sb.score.alone']));
        // (the figures of the hull are never among a ship's figures: AGENTS.md)
        expect(txt).not.toContain(String(s.capacity));
      }
    }
    // "paid into the purse" is the very figure the fleet's list gives under the same words
    say(w, 'ko');
    for (const s of ships) {
      expect(read(ownBookHtml(w, s))).toContain(read(`지갑에 보탠 돈 ${Math.round(s.own!.paid).toLocaleString('en-US')}금`));
      expect(read(keeperHtml(w))).toContain(`지갑에 보탠 돈 ${Math.round(s.own!.paid).toLocaleString('en-US')}금`);
    }
    // a ship the purse had to help says so, in red — and what it has paid back of that is said beside it, not added to what it paid in
    ships[0].own!.tally.bail = 320;
    expect(ownBookHtml(w, ships[0])).toContain('지갑이 메워 준 빚 <b class="neg">320금</b>');
    expect(read(ownBookHtml(w, ships[0]))).not.toContain('갚음');
    ships[0].own!.tally.repaid = 120;
    expect(read(ownBookHtml(w, ships[0]))).toContain('320금 (그중 120금은 갚음)');
    expect(read(ownBookHtml(w, ships[0]))).toContain(`지갑에 보탠 돈 ${Math.round(ships[0].own!.tally.earned).toLocaleString('en-US')}금`);
    // (a ship the purse never had to help says nothing of debts — whether any of these needed help in its first
    //  fortnight is the sea's doing, so one is given a clean slate)
    const lent = ships[1].own!.tally.bail;
    ships[1].own!.tally.bail = 0;
    expect(ownBookHtml(w, ships[1])).not.toContain('메워 준 빚');
    ships[1].own!.tally.bail = lent;
    // the ship's last days: its voyages, and what it was to the purse on balance (what it paid in less what it was lent)
    const page = w.player.book.days[w.player.book.days.length - 1];
    const s1 = ships[1];
    const week = shipLastDays(w, s1, 7)!;
    // (in the black or in the red: a daring ship's first fortnight may well have cost the purse more than it brought)
    const net = Math.round(toPurse(week.tally));
    expect(read(ownBookHtml(w, s1))).toContain(`지갑에 ${net > 0 ? '+' : net < 0 ? '−' : ''}${Math.abs(net).toLocaleString('en-US')}금`);
    // (and a week in the black is told with a plus)
    page.byShip![s1.id].earned += 5000;
    expect(read(ownBookHtml(w, s1))).toContain(`지갑에 +${(net + 5000).toLocaleString('en-US')}금`);
    page.byShip![s1.id].earned -= 5000;
    page.byShip![s1.id].bail += 9000;
    expect(read(ownBookHtml(w, s1))).toContain(`지갑에 −${Math.round(9000 - toPurse(week.tally)).toLocaleString('en-US')}금`);
    // a count that lost money on balance says so once, and not "n of them at a loss" on top
    const lossy = tallyOf({ voyages: 3, losing: 2, profit: -400, profit2: 200000 });
    s1.own!.tally = lossy;
    expect(read(ownBookHtml(w, s1))).toContain('항해 3번 · 손해 400금');
    expect(read(ownBookHtml(w, s1))).not.toContain('그중 2번은 손해');
    s1.own!.tally = { ...lossy, profit: 400 };
    expect(read(ownBookHtml(w, s1))).toContain('항해 3번 · 이익 400금 (그중 2번은 손해)');
  }, 30000);

  it('after a change the two stretches stand side by side, with what was changed and no more said than the rule allows', () => {
    const { w, ships } = fleet(1);
    const s = ships[0];
    const o = s.own!;
    days(w, 3);
    s.bornT = w.t - 24 * 400; // (an old ship)
    const at = (voyages: number, each: number, more: Partial<ShipTally> = {}): ShipTally => tallyOf({ voyages, profit: voyages * each, profit2: voyages * each * each, ...more });
    const first = { ...o.stretches[0] };
    setDial(w, s.id, 'greed', 0.8);
    setRule(w, s.id, 'waitStorm', false);
    const set = (now: ShipTally, since: number, mid: ShipTally) => {
      // (thirty-four days under the old setting, then `since` days under the new)
      o.stretches = [{ ...first, t: w.t - 24 * (34 + since), strategy: 'steady', dials: { ...first.dials, greed: 0.45 }, rules: { ...first.rules, waitStorm: true }, at: emptyShipTally() }, { ...settingOf(s), t: w.t - 24 * since, at: mid }];
      o.tally = now;
      o.turned = 0;
    };
    const mid = at(20, 200, { raids: 2, losing: 3, earned: 480 });
    // early
    set({ ...mid, voyages: 23, profit: 4000 + 1800, profit2: 800000 + 3 * 360000, earned: 700, losing: 4, raids: 7 }, 5.4, mid);
    for (const lang of ['ko', 'en'] as const) {
      say(w, lang);
      const html = scoreHtml(w, s);
      const txt = read(html);
      expect(txt, lang).not.toMatch(raw);
      expect(html).toContain('sb-score');
      expect(html).toContain('sb-early');
      // what was changed, by the names the dials and switches wear
      expect(changedParts(o.stretches[0], o.stretches[1])).toEqual([`${(lang === 'ko' ? ko : en)['trait.greed']} 45 → 80`, `${(lang === 'ko' ? ko : en)['own.rule.waitStorm']}: ${(lang === 'ko' ? ko : en)['ui.off']}`]);
      expect(txt).toContain('45 → 80');
      // both columns: the names of the two settings, their days, their voyages
      expect(txt).toContain((lang === 'ko' ? ko : en)['own.strat.steady']);
      expect(txt).toContain((lang === 'ko' ? ko : en)['own.strat.custom']);
      expect(txt).toContain(lang === 'ko' ? '바꾸기 전 · 34일 동안' : 'before · 34 d');
      // (five days and a part of the sixth: the sixth day under the new setting)
      expect(txt).toContain(lang === 'ko' ? '지금 · 6일째' : 'now · day 6');
      expect(txt).toContain(lang === 'ko' ? `${SCORE.enough - 3}번을 더` : `after ${SCORE.enough - 3} more`);
      // each row: the stretch before on the left, the one now on the right
      const row = (key: string) => `${read((lang === 'ko' ? ko : en)[key])} `;
      const unit = lang === 'ko' ? '번' : '';
      const g = lang === 'ko' ? '금' : '';
      expect(txt).toContain(`${row('sb.row.voyages')}20${unit} 3${unit}`);
      expect(txt).toContain(`${row('sb.row.day')}118${g} 333${g}`); // 4,000 in 34 days · 1,800 in 5.4
      expect(txt).toContain(`${row('sb.row.voyage')}200${g} 600${g}`);
      expect(txt).toContain(`${row('sb.row.losing')}3${unit} 1${unit}`);
      expect(txt).toContain(`${row('sb.row.purse')}+14${g} +41${g}`); // 480 in 34 days · 220 in 5.4
      expect(txt).toContain(`${row('sb.row.raids')}2${unit} 5${unit}`);
      expect(txt).not.toContain(read((lang === 'ko' ? ko : en)['sb.say.better']));
    }
    // enough voyages and a gap beyond luck: said, in so many words
    const n = SCORE.enough;
    set({ ...mid, voyages: 20 + n, profit: 4000 + n * 1200, profit2: 800000 + n * 1440000 }, 2 * n, mid);
    say(w, 'ko');
    expect(scoreOf(w, s).verdict).toBe('better');
    expect(scoreHtml(w, s)).toContain('sb-better');
    expect(read(scoreHtml(w, s))).toContain(ko['sb.say.better']);
    // the figures in the table are the rates
    const txt = read(scoreHtml(w, s));
    expect(txt).toContain('118금'); // 4,000 over 34 days
    expect(txt).toContain('600금'); // 1,200 a voyage, one every two days
    expect(txt).toContain('200금');
    expect(txt).toContain('1,200금');
    // the same gap with voyages that scatter widely: no telling
    set({ ...mid, voyages: 20 + n, profit: 4000 + n * 1200, profit2: 800000 + n * 30000000 }, 2 * n, mid);
    expect(scoreHtml(w, s)).toContain('sb-same');
    expect(read(scoreHtml(w, s))).toContain(ko['sb.say.same']);
    // voyages the player sent the ship on are told of, for they say nothing of the strategy
    expect(scoreHtml(w, s)).not.toContain(ko['sb.row.bidden']);
    set({ ...mid, voyages: 20 + n, profit: 4000 + n * 1200, profit2: 800000 + n * 1440000, bidden: 4 }, 2 * n, mid);
    expect(read(scoreHtml(w, s))).toContain(`${ko['sb.row.bidden']} 0번 4번`);
    expect(scoreHtml(w, s)).toContain('sb-steered');
    expect(read(scoreHtml(w, s))).toContain(ko['sb.say.steered']);
    // a stretch before that was too short: no wait is promised, in either language
    set({ ...at(3, 200), voyages: 5, profit: 600 + 2400, profit2: 120000 + 2 * 1440000 }, 4, at(3, 200));
    expect(read(scoreHtml(w, s))).toContain('바꾸기 전에 마친 항해가 3번뿐이라');
    expect(read(scoreHtml(w, s))).not.toContain('더 마치면');
    say(w, 'en');
    expect(read(scoreHtml(w, s))).toContain(`Voyages ended before the change: 3. That is too few`);
    expect(read(scoreHtml(w, s))).not.toContain('compared after');
    // one voyage is not "1 voyages"
    for (const k of Object.keys(en).filter((k) => k.startsWith('sb.'))) expect(en[k].replace(/\{n\} voyages · /, ''), k).not.toMatch(/\{(n|voyages|need)\} voyages?\b/);
    // the ship's youth
    say(w, 'ko');
    set({ ...mid, voyages: 20 + n, profit: 4000 + n * 1200, profit2: 800000 + n * 1440000 }, 2 * n, mid);
    s.bornT = o.stretches[0].t;
    expect(scoreHtml(w, s)).toContain('sb-green');
    expect(read(scoreHtml(w, s))).toContain(`처음 ${SCORE.young}일쯤`);
    expect(read(scoreHtml(w, s))).not.toContain(ko['sb.say.better']);
    s.bornT = w.t - 24 * 400;
    // and while a change waits for a voyage to end, the card says so and compares nothing yet
    o.turned = w.t;
    expect(scoreHtml(w, s)).not.toContain('sb-score');
    expect(read(scoreHtml(w, s))).toContain(ko['sb.score.waiting']);
  }, 30000);

  it('the fleet’s list says of each ship what it did these last days, and marks the one that drains the purse', () => {
    const { w, ships } = fleet(3);
    w.factions[OWN_FACTION].treasury += launchCost(w).gold; // (so that nothing here hangs on a thin purse)
    days(w, 10);
    for (const lang of ['ko', 'en'] as const) {
      say(w, lang);
      const html = keeperHtml(w);
      expect(read(html), lang).not.toMatch(raw);
      expect(html.split('class="sb-row').length - 1).toBe(3);
      for (const s of ships) {
        const line = read(shipWeekLine(w, s));
        const week = shipLastDays(w, s, 7)!;
        expect(line).toContain(lang === 'ko' ? '지난 7일' : 'Last 7 days');
        // its voyages' profit and what it was to the purse on balance: the figures of its own seven days
        if (week.tally.voyages > 0) expect(line).toContain(Math.round(Math.abs(week.tally.profit)).toLocaleString('en-US'));
        expect(line).toContain(`+${Math.round(toPurse(week.tally)).toLocaleString('en-US')}`);
        if (week.tally.voyages > 0) expect(line).toContain(lang === 'ko' ? `항해 ${week.tally.voyages}번` : week.tally.voyages === 1 ? '1 voyage ·' : `${week.tally.voyages} voyages`);
        // each ship is still named once on the page
        expect(html.split(`<a class="ent ent-ship mine" data-sel="ship:${s.id}">`).length - 1).toBe(1);
      }
      expect(html).toContain((lang === 'ko' ? ko : en)['sb.ships.hint']);
    }
    // a ship the purse lent more than it paid in
    const page = w.player.book.days[w.player.book.days.length - 1];
    page.byShip![ships[1].id].bail += 5000;
    say(w, 'ko');
    expect(shipWeekLine(w, ships[1])).toContain('sb-row drain');
    expect(shipWeekLine(w, ships[1])).toContain('class="neg">−');
    expect(shipWeekLine(w, ships[0])).not.toContain('drain');
    expect(keeperHtml(w)).toContain(ko['sb.ships.hint.drain']);
  }, 30000);
});
