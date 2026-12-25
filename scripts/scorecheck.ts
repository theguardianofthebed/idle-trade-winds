// How much do two stretches of the same ship under the SAME strategy differ, by the luck of the sea alone?
//   npx tsx scripts/scorecheck.ts [days] [seed...]
// The ship's panel lays the stretch since the last change of strategy beside the one before it (shipbook.ts,
// scoreOf) and says "better", "worse" or "about the same". That is only honest if a difference of the size it
// calls better or worse seldom comes about by chance. This cuts the lives of ships that never change their
// setting into blocks of N voyages and compares each block with the next: the share of pairs that differ by more
// than a threshold is how often the card would cry wolf. Then the same with a real change in the middle
// (greed 0 → 100, 'steady' → 'daring'), to see how often a true difference is told. Last, new ships: a ship makes more
// by the month in its youth whatever its strategy, and a change made then must not be praised for it.
// If the figures in shipbook.ts (SCORE) are touched, run this. COUNT=0,0.3,1 tries several values of SCORE.count on
// the first part (and the first of them on the second).
import './tune';
import { DIALS, setDial, setStrategy } from '../src/sim/fleet';
import { SCORE, judge, ratesOf, scoreOf, shipTallyBetween } from '../src/sim/shipbook';
import { advance } from '../src/sim/sim';
import { createWorld } from '../src/sim/world';
import type { Ship, ShipTally, World } from '../src/sim/types';
import { grantShip } from './grant';

const days = Number(process.argv[2] ?? 600);
const seeds = process.argv.slice(3).map(Number).filter((n) => Number.isFinite(n));
if (!seeds.length) seeds.push(5, 7, 11, 13);
const HOMES = ['auremar', 'tidewick', 'corran'];

interface Mark { t: number; tally: ShipTally }
/** the ships' counts, noted at every voyage's end */
function sail(seed: number, tune: (w: World, s: Ship, i: number) => void): Mark[][] {
  const w = createWorld(seed);
  advance(w, 24 * 5);
  const mine = HOMES.map((home, i) => { const s = grantShip(w, home, 'steady')!; tune(w, s, i); return s; });
  const marks: Mark[][] = mine.map((s) => [{ t: w.t, tally: { ...s.own!.tally } }]);
  for (let h = 5 * 24; h < days * 24; h += 2) {
    advance(w, 2);
    mine.forEach((s, i) => {
      if (!s.alive) return;
      const tl = s.own!.tally;
      if (tl.voyages !== marks[i][marks[i].length - 1].tally.voyages) marks[i].push({ t: w.t, tally: { ...tl } });
    });
  }
  return marks;
}

/** the gap between two figures: the difference over the larger of the two */
const gapOf = (a: number, b: number) => (b - a) / Math.max(Math.abs(a), Math.abs(b), 1);
const pct = (n: number, of: number) => ((100 * n) / Math.max(1, of)).toFixed(0).padStart(3) + '%';

const COUNTS = (process.env.COUNT ?? String(SCORE.count)).split(',').map(Number);
function noise(name: string, tune: (w: World, s: Ship, i: number) => void) {
  const lives = seeds.flatMap((seed) => sail(seed, tune));
  for (const n of [8, 12, 20, 30, 60]) {
    const gaps: number[] = [];
    const wolf = COUNTS.map(() => 0);
    for (const m of lives) {
      for (let i = 0; i + 2 * n < m.length; i += n) {
        const pair = () => [ratesOf({ days: (m[i + n].t - m[i].t) / 24, tally: shipTallyBetween(m[i].tally, m[i + n].tally) }), ratesOf({ days: (m[i + 2 * n].t - m[i + n].t) / 24, tally: shipTallyBetween(m[i + n].tally, m[i + 2 * n].tally) })] as const;
        const [a, b] = pair();
        gaps.push(gapOf(a.profitADay, b.profitADay));
        COUNTS.forEach((c, k) => { const keep = SCORE.count; SCORE.count = c; const [x, y] = pair(); if (judge(x, y) !== 'same') wolf[k]++; SCORE.count = keep; });
      }
    }
    const beyond = (x: number) => pct(gaps.filter((g) => Math.abs(g) > x).length, gaps.length);
    console.log(`${name.padEnd(14)} blocks of ${String(n).padStart(2)} voyages  pairs ${String(gaps.length).padStart(4)}   profit a day differs by >20% ${beyond(0.2)}  >35% ${beyond(0.35)}  >50% ${beyond(0.5)}   |   the card would say better or worse: ${COUNTS.map((c, k) => `${pct(wolf[k], gaps.length)}${COUNTS.length > 1 ? ` (count ${c})` : ''}`).join('  ')}`);
  }
}

/**
 * What the card itself says some days after a change (or after a change that changes nothing). The ships sail as
 * 'provider' until they have found their feet (the card compares nothing with a ship's first days: SCORE.young);
 * then the setting `before` is given them, and half-way through the run the setting `after`.
 */
const GROWN = SCORE.young + 5;
function verdicts(name: string, before: (w: World, s: Ship) => void, after: (w: World, s: Ship) => void) {
  const said: Record<string, number> = {};
  const half = Math.max(GROWN + 60, Math.round(days / 2));
  for (const seed of seeds) {
    const w = createWorld(seed);
    advance(w, 24 * 5);
    const mine = HOMES.map((home) => grantShip(w, home, 'provider')!);
    advance(w, 24 * GROWN);
    for (const s of mine) if (s.alive) { setStrategy(w, s.id, 'steady'); before(w, s); }
    advance(w, 24 * (half - GROWN - 5));
    for (const s of mine) if (s.alive) after(w, s);
    advance(w, 24 * Math.max(60, days - half));
    for (const s of mine) if (s.alive) { const v = scoreOf(w, s).verdict; said[v] = (said[v] ?? 0) + 1; }
  }
  console.log(`${name.padEnd(34)} ${Object.entries(said).map(([k, n]) => `${k} ${n}`).join(' · ')}`);
}

/**
 * A new ship earns more by the month whatever its strategy (it starts with little coin and no roads it knows). A
 * change made in its first weeks must not be praised for that: here a change that changes nothing is made on day
 * 20 of the ships' lives, and the card is read every day until day 110.
 */
function young() {
  let ships = 0, more = 0, wolf = 0;
  const said: Record<string, number> = {};
  for (const seed of seeds) {
    for (const strat of ['steady', 'daring'] as const) {
      const w = createWorld(seed);
      advance(w, 24 * 5);
      const mine = HOMES.map((home) => grantShip(w, home, strat)!);
      advance(w, 24 * 20);
      for (const s of mine) if (s.alive) setDial(w, s.id, 'honor', s.captain.traits.honor + 0.01);
      const ever = mine.map(() => new Set<string>());
      for (let d = 0; d < 90; d++) { advance(w, 24); mine.forEach((s, i) => { if (s.alive) ever[i].add(scoreOf(w, s).verdict); }); }
      mine.forEach((s, i) => {
        if (!s.alive) return;
        ships++;
        const { now, before } = scoreOf(w, s);
        if (now && before && ratesOf(now).profitADay > ratesOf(before).profitADay) more++;
        if (ever[i].has('better') || ever[i].has('worse')) wolf++;
        for (const v of ever[i]) said[v] = (said[v] ?? 0) + 1;
      });
    }
  }
  console.log(`ships ${ships} · made more a day after the "change" than before it: ${more} · ever told better or worse: ${wolf} · verdicts seen (ships): ${Object.entries(said).map(([k, n]) => `${k} ${n}`).join(' · ')}`);
}

console.log(`${days} days, seeds ${seeds.join(', ')} (three ships each). The card asks for ${SCORE.enough} voyages on each side and calls a gap better or worse beyond ${SCORE.sure} times its scatter.`);
console.log('--- the same setting all along: how far apart are two blocks of voyages, one after the other?');
noise('steady', () => {});
noise('daring', (w, s) => { setStrategy(w, s.id, 'daring'); });
noise('all dials 50', (w, s) => { for (const d of DIALS) setDial(w, s.id, d, 0.5); });
SCORE.count = COUNTS[0];
console.log(`--- what the card says at the end of the run, of a change made half-way (the ships were given the first setting on day ${GROWN + 5}, past their youth)`);
// (a change that changes nothing a captain weighs: the honour dial by a hundredth. Whatever is said but "same" is chance.)
verdicts('honor 60 → 61 (no real change)', () => {}, (w, s) => { setDial(w, s.id, 'honor', 0.61); });
verdicts('steady → daring', () => {}, (w, s) => { setStrategy(w, s.id, 'daring'); });
verdicts('daring → steady', (w, s) => { setStrategy(w, s.id, 'daring'); }, (w, s) => { setStrategy(w, s.id, 'steady'); });
verdicts('greed 0 → 100', (w, s) => { setDial(w, s.id, 'greed', 0); }, (w, s) => { setDial(w, s.id, 'greed', 1); });
console.log(`--- a change that changes nothing, made on day 20 of a new ship's life (the card read daily to day 110; SCORE.young is ${SCORE.young} days)`);
young();
