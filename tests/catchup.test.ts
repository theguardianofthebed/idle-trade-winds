// The sea while the game was shut: the days offered to a returning player, and the sailing of them at once.
import { afterEach, describe, expect, it } from 'vitest';
import { CATCHUP, daysAsked, daysDone, daysOwed, newRun, sail } from '../src/catchup';
import { TICK } from '../src/sim';
import { ownShips } from '../src/sim/fleet';
import { serialize } from '../src/sim/save';
import { advance } from '../src/sim/sim';
import { createWorld } from '../src/sim/world';
import type { World } from '../src/sim/types';
import { awayHtml, markNow } from '../src/ui/daybook';
import { bindWorld, setLang } from '../src/ui/i18n';
import { cardOnContinue, catchOfferHtml, catchingHtml, owedDays, welcomeHtml } from '../src/ui/welcome';
import { grantShip } from '../scripts/grant';

const HOUR = 3600000;
const read = (html: string) => html.replace(/<[^>]*>/g, '');
const raw = /\b(back|catch|away)\.[a-z]|\{\w*\}|undefined|NaN/;

function fleet(n = 2, seed = 5, days = 6): World {
  const w = createWorld(seed);
  advance(w, 24 * 2);
  for (const p of ['auremar', 'wren', 'saffron'].slice(0, n)) grantShip(w, p, 'steady');
  advance(w, 24 * days);
  return w;
}
/** a clock that goes on by `ms` each time it is read */
const clock = (ms: number) => { let at = 0; return () => (at += ms); };

afterEach(() => setLang('ko'));

describe('the days owed for the time the game was shut', () => {
  it('are whole days at the trial rate, none for less than one, never more than the most', () => {
    const h = CATCHUP.hoursPerDay * HOUR;
    expect(daysOwed(0)).toBe(0);
    expect(daysOwed(h - 1)).toBe(0);
    expect(daysOwed(h)).toBe(1);
    expect(daysOwed(7.9 * h)).toBe(7);
    expect(daysOwed(CATCHUP.most * h)).toBe(CATCHUP.most);
    expect(daysOwed(400 * 24 * HOUR)).toBe(CATCHUP.most);
  });
  it('are none when the time is not known, or the clock was set back', () => {
    for (const x of [null, undefined, NaN, Infinity, -5 * HOUR]) expect(daysOwed(x)).toBe(0);
  });
  it('are offered only to a player with a ship afloat, and only where the game can sail them', () => {
    const bare = createWorld(5);
    advance(bare, 48);
    expect(owedDays(bare, 10 * HOUR)).toBe(0);
    const w = fleet();
    expect(ownShips(w).length).toBeGreaterThan(0);
    expect(owedDays(w, 10 * HOUR)).toBe(daysOwed(10 * HOUR));
    const o = { stored: true, summaries: true, newsSeen: 9999, savedAt: 1000, now: 1000 + 10 * HOUR };
    expect(cardOnContinue(w, { ...o, canCatchUp: true })!.owed).toBe(daysOwed(10 * HOUR));
    expect(cardOnContinue(w, o)!.owed).toBe(0);
    expect(cardOnContinue(w, { ...o, canCatchUp: true, now: 1000 + 5 * 60000 })!.owed).toBe(0);
  });
});

describe('sailing those days at once', () => {
  it('makes, to the letter, the sea that the same days make one step at a time', () => {
    const a = fleet();
    const b = fleet();
    expect(serialize(a)).toBe(serialize(b));
    const run = newRun(5);
    let calls = 0;
    // (a clock that runs out every few steps: the days are sailed over many frames)
    while (run.left > 0 && calls++ < 100000) sail(a, run, 1, clock(0.4));
    expect(calls).toBeGreaterThan(20);
    advance(b, 24 * 5);
    expect(serialize(a)).toBe(serialize(b));
    expect(a.fx.length).toBe(0);
    expect(run.failed).toBe(0);
  });
  it('counts whole days, and stops when its time for the frame is spent', () => {
    const w = fleet(1);
    const run = newRun(3);
    expect(daysAsked(run)).toBe(3);
    expect(daysDone(run)).toBe(0);
    const t0 = w.t;
    const n = sail(w, run, 1, clock(1));
    expect(n).toBe(8);
    expect(w.t - t0).toBeCloseTo(8 * TICK, 6);
    while (daysDone(run) < 1) sail(w, run, 1, clock(1));
    expect(Math.round((w.t - t0) / TICK)).toBe(Math.round(24 / TICK));
    sail(w, run, 1e9, () => 0);
    expect(run.left).toBe(0);
    expect(daysDone(run)).toBe(3);
    expect(sail(w, run, 1e9, () => 0)).toBe(0);
    expect(w.t - t0).toBeCloseTo(72, 6);
  });
  it('goes on past a step that throws, and counts it', () => {
    const w = fleet(1);
    const t0 = w.t;
    const run = newRun(1);
    // (a world broken on purpose: every step throws before it moves the hour)
    const broken = { ...w, ships: null } as unknown as World;
    const err = console.error;
    console.error = () => {};
    try { sail(broken, run, 1e9, () => 0); } finally { console.error = err; }
    expect(run.left).toBe(0);
    expect(run.failed).toBeGreaterThan(0);
    expect(w.t).toBe(t0);
  });
  it('asks for nothing when no days are owed', () => {
    for (const d of [0, -3, 0.9]) expect(newRun(d).left).toBe(0);
  });
  it('leaves no ship of the player standing still for want of a word', () => {
    const w = fleet(3);
    const before = ownShips(w).map((s) => ({ id: s.id, trips: s.stats.trips }));
    const run = newRun(CATCHUP.most);
    sail(w, run, 1e9, () => 0);
    for (const b of before) {
      const s = w.ships.find((x) => x.id === b.id)!;
      // (a ship may be lost in thirty days; one still afloat has gone on trading)
      if (s.alive) expect(s.stats.trips).toBeGreaterThan(b.trips);
    }
  });
});

describe('what the player is shown', () => {
  it('the offer names the days, says it is a trial and what it costs, in both languages', () => {
    for (const lang of ['ko', 'en'] as const) {
      setLang(lang);
      expect(catchOfferHtml(0)).toBe('');
      for (const n of [1, 12]) {
        const html = catchOfferHtml(n);
        expect(html).toContain('data-act="catch-go"');
        const text = read(html);
        expect(text).not.toMatch(raw);
        if (n > 1) expect(text).toContain(String(n));
        expect(text).toContain(String(CATCHUP.most));
      }
      const run = catchingHtml(4, 12, 31);
      expect(run).toContain('data-act="catch-stop"');
      expect(run).toContain('width:33%');
      expect(read(run)).not.toMatch(raw);
    }
  });
  it('the card that meets a returning player carries the offer only when days are owed', () => {
    const w = fleet();
    for (const lang of ['ko', 'en'] as const) {
      setLang(lang);
      bindWorld(w);
      expect(welcomeHtml(w, { sinceMs: 9 * HOUR, owed: 9 })).toContain('wb-catch-go');
      expect(welcomeHtml(w, { sinceMs: 9 * HOUR })).not.toContain('wb-catch-go');
      expect(welcomeHtml(w, { sinceMs: 9 * HOUR, owed: 0 })).not.toContain('wb-catch-go');
    }
  });
  it('the days sailed are told by "while you were away", from the mark taken before', () => {
    const w = fleet(2);
    setLang('ko');
    bindWorld(w);
    const from = markNow(w);
    const day = Math.floor(w.t / 24);
    sail(w, newRun(9), 1e9, () => 0);
    const text = read(awayHtml(w, from, markNow(w)));
    expect(text).toContain(`${day + 1}일째 → ${day + 10}일째`);
    expect(text).not.toMatch(raw);
  });
});
