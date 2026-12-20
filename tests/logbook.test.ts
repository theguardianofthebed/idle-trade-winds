// The logbook of each ship of the player's: a line for every voyage — from where to where, what was in the hold,
// what it was bought and sold for, why the captain chose the road and what befell on the way. It only writes:
// no dice, and no rule of the sea reads it.
import { readFileSync, readdirSync } from 'node:fs';
import { join } from 'node:path';
import { describe, expect, it } from 'vitest';
import { orderSail, ownShips } from '../src/sim/fleet';
import { LOGBOOK, loadOf, logVoyage, logbookOf, markVoyage, setOut } from '../src/sim/logbook';
import { deserialize, serialize } from '../src/sim/save';
import { advance } from '../src/sim/sim';
import { SAVE_VERSION, createWorld } from '../src/sim/world';
import type { Ship, Voyage, World } from '../src/sim/types';
import { newFleetUi } from '../src/ui/fleet';
import { bindWorld, setLang } from '../src/ui/i18n';
import { inspectorHtml } from '../src/ui/inspector';
import { LOG_SHOWN, logbookHtml } from '../src/ui/logbook';
import { NEWS } from '../src/ui/news';
import { en } from '../src/ui/lang/en';
import { ko } from '../src/ui/lang/ko';
import { grantShip } from '../scripts/grant';

const PORTS = ['auremar', 'wren', 'saffron'];
const STRATS = ['steady', 'daring', 'provider'] as const;
function fleet(seed = 5, n = 3): { w: World; ships: Ship[] } {
  const w = createWorld(seed);
  advance(w, 24 * 2);
  const ships: Ship[] = [];
  for (let i = 0; i < n; i++) ships.push(grantShip(w, PORTS[i], STRATS[i])!);
  return { w, ships };
}
const read = (html: string) => html.replace(/<[^>]*>/g, ' ').replace(/\s+/g, ' ');
const raw = /\{\w+\}|\[[가-힣]+\/[가-힣]+\]|(?:lb|why|own|ui|news)\.[a-z]+[.\w]*/i;
const trip = (over: Partial<NonNullable<NonNullable<Ship['merchant']>['trip']>> = {}) => ({ from: 'auremar', to: 'wren', startT: 0, expected: 100, spent: 200, goods: { grain: 20 }, incident: false, ...over });

describe('the logbook: writing', () => {
  it('only writes: it asks no dice, and nothing in the simulation reads what it has written', () => {
    const dir = join(__dirname, '..', 'src', 'sim');
    const src = readFileSync(join(dir, 'logbook.ts'), 'utf8');
    expect(src).not.toMatch(/from '\.\/rng'|rand\(|chance\(|Math\.random|Date\b/);
    const keepers = new Set(['logbook.ts', 'types.ts', 'fleet.ts', 'save.ts']);
    const readers = readdirSync(dir).filter((f) => f.endsWith('.ts') && /\.logbook\b|\.setOut\b|logbookOf/.test(readFileSync(join(dir, f), 'utf8')));
    expect(readers.filter((f) => !keepers.has(f))).toEqual([]);
    // (fleet.ts and save.ts only lay the empty book)
    for (const f of ['fleet.ts', 'save.ts']) expect(readFileSync(join(dir, f), 'utf8')).not.toMatch(/\.logbook\.|\.logbook\[/);
  });

  it('every voyage the ship’s book counts leaves a line, and the lines add up to the book', () => {
    const { w, ships } = fleet(5);
    advance(w, 24 * 30);
    let lines = 0;
    for (const s of ships.filter((x) => x.alive)) {
      const log = logbookOf(s);
      const tl = s.own!.tally;
      expect(tl.voyages).toBeGreaterThan(3);
      // (thirty days are fewer voyages than a logbook keeps)
      expect(tl.voyages).toBeLessThanOrEqual(LOGBOOK.kept);
      expect(log.length).toBe(tl.voyages);
      expect(Math.abs(log.reduce((a, v) => a + v.profit, 0) - tl.profit)).toBeLessThanOrEqual(log.length * 0.5 + 1e-6);
      expect(log.filter((v) => v.profit < 0).length).toBeLessThanOrEqual(tl.losing);
      expect(log.filter((v) => v.bidden).length).toBe(tl.bidden);
      for (let i = 0; i < log.length; i++) {
        const v = log[i];
        // newest first; each is what it says it is
        if (i > 0) expect(log[i - 1].t).toBeGreaterThanOrEqual(v.t);
        // (what the market paid, and what a harbour's order paid on top of it: orders.ts)
        expect(Math.abs(v.got + (v.bounty ?? 0) - v.spent - v.profit)).toBeLessThanOrEqual(1);
        expect(v.days).toBeGreaterThan(0);
        expect(v.t).toBeLessThanOrEqual(w.t + 0.06);
        expect(w.ports[v.from] && w.ports[v.to]).toBeTruthy();
        expect(v.spent > 0 || v.sold > 0).toBe(true);
        // a voyage of the captain's own choosing says why
        if (!v.bidden) { expect(v.why?.length, JSON.stringify(v)).toBeGreaterThan(0); expect(v.why!.length).toBeLessThanOrEqual(LOGBOOK.why); }
        lines++;
      }
      // the voyage under way is not in it yet, and nothing noted is left over in harbour
      if (!s.merchant!.trip) expect(s.own!.setOut).toBeUndefined();
    }
    expect(lines).toBeGreaterThan(15);
    // no other ship keeps one
    for (const s of w.ships.filter((x) => !x.own)) expect((s as unknown as { own?: unknown }).own).toBeUndefined();
  });

  it('the newest come first and only the last few are kept', () => {
    const { w, ships } = fleet(7, 1);
    const s = ships[0];
    for (let i = 0; i < LOGBOOK.kept + 5; i++) { w.t += 10; logVoyage(w, s, trip({ startT: w.t - 10 }), 'wren', 20, 300 + i, 100 + i, true); }
    const log = logbookOf(s);
    expect(log.length).toBe(LOGBOOK.kept);
    expect(log[0].profit).toBe(100 + LOGBOOK.kept + 4);
    expect(log[log.length - 1].profit).toBe(105);
  });

  it('what the captain said and what befell is written beside the voyage, and the next one begins clean', () => {
    const { w, ships } = fleet(7, 1);
    const s = ships[0];
    s.merchant!.trip = trip();
    setOut(s, [{ key: 'why.noSafeRoad', weight: -0.3 }, { key: 'why.cheapHere', params: { port: 'auremar', good: 'grain', pct: 12 }, weight: 0.5 }, { key: 'why.dearThere', params: { port: 'wren', good: 'grain', price: 30, age: 2 }, weight: 0.5 }, { key: 'why.stakeLow', weight: 0.2 }]);
    markVoyage(s, 'storm');
    logVoyage(w, s, s.merchant!.trip!, 'tidewick', 12, 150, -50, true);
    const v = logbookOf(s)[0];
    // what spoke for the road, the foremost of it; what was against is not given as the reason
    expect(v.why!.map((r) => r.key)).toEqual(['why.cheapHere', 'why.dearThere']);
    expect(v.storm).toBe(true);
    expect(v.raid).toBeUndefined();
    expect(v.meant).toBe('wren');
    expect(v.to).toBe('tidewick');
    expect(loadOf(v)).toBe(20);
    expect(s.own!.setOut).toBeUndefined();
    // an empty passage leaves no line, and what was noted for it does not stick to the next voyage
    s.merchant!.trip = trip({ spent: 0, goods: {} });
    markVoyage(s, 'raid');
    logVoyage(w, s, s.merchant!.trip!, 'wren', 0, 0, 0, false);
    expect(logbookOf(s).length).toBe(1);
    expect(s.own!.setOut).toBeUndefined();
    // a harbour the player named: the road was not the captain's to give reasons for
    s.merchant!.trip = trip({ bidden: true });
    setOut(s, [{ key: 'why.cheapHere', weight: 0.5 }]);
    logVoyage(w, s, s.merchant!.trip!, 'wren', 20, 320, 120, true);
    expect(logbookOf(s)[0].bidden).toBe(true);
    expect(logbookOf(s)[0].why).toBeUndefined();
    expect(logbookOf(s)[0].meant).toBeUndefined();
    // nothing is marked on a ship with no voyage under way, nor on a ship that is not the player's
    s.merchant!.trip = undefined;
    markVoyage(s, 'raid');
    expect(s.own!.setOut).toBeUndefined();
    const other = w.ships.find((x) => x.kind === 'merchant' && !x.own && x.merchant?.trip)!;
    const before = JSON.stringify(other);
    markVoyage(other, 'raid'); setOut(other, [{ key: 'why.cheapHere' }]); logVoyage(w, other, other.merchant!.trip!, 'wren', 1, 1, 1, true);
    expect(JSON.stringify(other)).toBe(before);
  });

  it('a raid on the way is in the line of that voyage', () => {
    // (many seas, daring ships: somewhere a ship is raided and comes in afterwards)
    let found: Voyage | undefined;
    for (let seed = 3; seed < 12 && !found; seed++) {
      const w = createWorld(seed);
      advance(w, 24 * 2);
      const ships = ['auremar', 'wren', 'saffron'].map((p) => grantShip(w, p, 'daring')!);
      for (let d = 0; d < 60 && !found; d++) {
        advance(w, 24);
        for (const s of ships) found ||= logbookOf(s).find((v) => v.raid);
      }
      if (found) expect(ships.reduce((a, s) => a + s.own!.tally.raids, 0)).toBeGreaterThan(0);
    }
    expect(found).toBeTruthy();
  });

  it('the logbook does not change the sea: the same world with the lines thrown away sails on the same', () => {
    const a = fleet(11).w;
    const b = fleet(11).w;
    for (let d = 0; d < 20; d++) {
      advance(a, 24); advance(b, 24);
      for (const s of ownShips(b)) { s.own!.logbook = []; }
    }
    const strip = (w: World) => { const c = JSON.parse(serialize(w)) as World; for (const s of c.ships) if (s.own) { s.own.logbook = []; delete s.own.setOut; } return JSON.stringify(c); };
    expect(strip(a)).toBe(strip(b));
  });

  it('is kept in the save, and a world from before logbooks opens with empty ones', () => {
    const { w, ships } = fleet(5);
    advance(w, 24 * 12);
    const back = deserialize(serialize(w))!;
    for (const s of ships.filter((x) => x.alive)) expect(logbookOf(back.ships.find((x) => x.id === s.id)!)).toEqual(logbookOf(s));
    const old = JSON.parse(serialize(w)) as World;
    old.version = 15;
    for (const s of old.ships) if (s.own) { delete (s.own as Partial<Ship['own'] & object>).logbook; delete s.own.setOut; }
    const up = deserialize(JSON.stringify(old))!;
    expect(up.version).toBe(SAVE_VERSION);
    for (const s of ownShips(up)) expect(s.own!.logbook).toEqual([]);
    // …and writes its first line when the voyage under way ends
    advance(up, 24 * 6);
    expect(ownShips(up).some((s) => logbookOf(s).length > 0)).toBe(true);
    for (const s of ownShips(up)) expect(inspectorHtml(up, { kind: 'ship', id: s.id }, false, newFleetUi())).toBeTruthy();
  });
});

describe('the logbook: told', () => {
  it('shows the newest few and unfolds to all, in both tongues, with no raw key and no figure of the hold', () => {
    const { w, ships } = fleet(5);
    advance(w, 24 * 25);
    // (all three are sent: one that happens to be at sea with an empty hold makes a passage that leaves no line)
    for (const s of ships) orderSail(w, s.id, 'tidewick');
    advance(w, 24 * 8);
    for (const lang of ['ko', 'en'] as const) {
      setLang(lang); bindWorld(w);
      for (const s of ships.filter((x) => x.alive)) {
        const log = logbookOf(s);
        const folded = logbookHtml(s, false);
        const open = logbookHtml(s, true);
        expect((folded.match(/<li/g) ?? []).length).toBe(Math.min(LOG_SHOWN, log.length));
        expect((open.match(/<li/g) ?? []).length).toBe(log.length);
        expect(folded).toContain('data-own="logbook"');
        expect(read(open)).not.toMatch(raw);
        // every voyage gives its profit as written
        for (const v of log) expect(read(open)).toContain((v.profit > 0 ? '+' : v.profit < 0 ? '−' : '') + Math.abs(v.profit).toLocaleString(lang === 'ko' ? 'ko-KR' : 'en-US'));
        // what the captain reckoned on is not given for a harbour the player named (it may have been for another)
        expect((open.match(/<small>/g) ?? []).length).toBe(log.filter((v) => v.expected && !v.bidden).length);
        // the panel has the logbook once, and not the old short list beside it
        const panel = inspectorHtml(w, { kind: 'ship', id: s.id }, false, { ...newFleetUi(), log: true });
        expect(panel).toContain('blk-log');
        expect((panel.match(/class="lb"/g) ?? []).length).toBe(1);
        if (log.length) expect(panel).not.toContain('class="ledger"');
      }
    }
    setLang('ko'); bindWorld(w);
    expect(ships.some((s) => logbookOf(s).some((v) => v.bidden))).toBe(true);
    const bid = ships.find((s) => logbookOf(s).some((v) => v.bidden))!;
    expect(read(logbookHtml(bid, true))).toContain(ko['lb.mark.bidden']);
    // a ship of another house has none, and a new ship says that it will write
    const other = w.ships.find((x) => !x.own && x.kind === 'merchant')!;
    expect(logbookHtml(other, true)).toBe('');
    expect(inspectorHtml(w, { kind: 'ship', id: other.id }, false, newFleetUi())).not.toContain('blk-log');
    const fresh = grantShip(w, 'corran', 'steady')!;
    expect(read(logbookHtml(fresh, false))).toContain(ko['lb.none']);
  });

  it('every kind of line reads whole in both tongues: lost cargo, cargo already aboard, part lost, another harbour, storm', () => {
    const { w, ships } = fleet(7, 1);
    const s = ships[0];
    const base: Voyage = { from: 'auremar', to: 'wren', t: 100, days: 1, goods: { grain: 20, salt: 8 }, sold: 28, spent: 300, got: 420, profit: 120, expected: 90 };
    s.own!.logbook = [
      { ...base, sold: 0, got: 0, profit: -300, raid: true },
      { ...base, spent: 0, profit: 420, expected: 0, bidden: true },
      { ...base, sold: 11, got: 150, profit: -150, raid: true, storm: true, meant: 'tidewick', to: 'saffron' },
      ...Array.from({ length: LOGBOOK.kept - 3 }, () => ({ ...base })),
    ];
    for (const lang of ['ko', 'en'] as const) {
      setLang(lang); bindWorld(w);
      const dict = lang === 'ko' ? ko : en;
      const html = read(logbookHtml(s, true));
      expect(html).not.toMatch(raw);
      const plain = (k: keyof typeof ko) => (dict[k] as string).replace(/\{\w+\}.*$/, '').replace(/^.*\{\w+\}/, '').trim();
      for (const k of ['lb.deal.lost', 'lb.deal.free', 'lb.short', 'lb.mark.raid', 'lb.mark.storm', 'lb.mark.bidden'] as const) expect(html, k).toContain(plain(k).slice(0, 12));
      expect(html).toContain(lang === 'ko' ? '타이드윅 으로 가려다' : 'bound for');
      expect(html).toContain(read(dict['lb.hint'].replace('{n}', String(LOGBOOK.kept))));
      // the hold is not summed up anywhere: 28 units were loaded, and that figure is not printed
      expect(html).not.toMatch(/(^|\D)28(\D|$)/);
    }
  });

  it('the captain’s reason for the road comes before "no word came"', () => {
    const { ships } = fleet(7, 1);
    const s = ships[0];
    setOut(s, [{ key: 'why.idleLong', params: { days: 3 }, weight: 0.3 }, { key: 'why.noOrders', weight: 0.3 }, { key: 'why.cheapHere', weight: 0.5 }, { key: 'why.dearThere', weight: 0.5 }]);
    expect(s.own!.setOut!.why!.map((r) => r.key)).toEqual(['why.cheapHere', 'why.dearThere']);
  });

  it('is worded in both tongues with the same blanks, and the game says it is new', () => {
    const keys = Object.keys(ko).filter((k) => k.startsWith('lb.') || k.startsWith('news.logbook'));
    expect(keys.length).toBeGreaterThan(15);
    const blanks = (s: string) => (s.match(/\{\w+\}/g) ?? []).sort().join();
    for (const k of keys) {
      expect(en[k as keyof typeof en], k).toBeTruthy();
      expect(blanks(en[k as keyof typeof en] as string), k).toBe(blanks(ko[k as keyof typeof ko] as string));
      expect(ko[k as keyof typeof ko] + (en[k as keyof typeof en] as string), k).not.toMatch(/선단|fleet/i);
    }
    const last = NEWS[NEWS.length - 1];
    expect(NEWS.map((x) => x.n)).toEqual(NEWS.map((_, i) => i + 1));
    expect(NEWS.some((x) => x.id === 'logbook' && x.say?.log === 'lb.title')).toBe(true);
    expect(last.n).toBe(NEWS.length);
  });
});
