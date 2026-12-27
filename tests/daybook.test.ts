// The daybook of the player's ships: the simulation keeps count of what they did and met with, and the interface
// tells it — in the Dawn Ledger, in the fleet's panel, and to a player who comes back after leaving the game alone.
import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import { BOON, turnsAside } from '../src/sim/boon';
import { resolveRaid, sinkShip } from '../src/sim/combat';
import { settleDebts } from '../src/sim/crew';
import { emit } from '../src/sim/chronicle';
import { OWN_FACTION } from '../src/sim/data';
import { DAYBOOK_DAYS, TALLY_KEYS, dailyTallies, emptyTally, lastDays, note, noteVoyage, purseIn, purseOut, tallyBetween, tallyEmpty } from '../src/sim/daybook';
import { OWN_MAX, launchCost, launchOwn, ownShips, purse, retireOwn, setDial, setPledge, setRule, settleAshore, sponsor } from '../src/sim/fleet';
import { joinHouse } from '../src/sim/flag';
import { merchantArrive } from '../src/sim/merchants';
import { doDeed } from '../src/sim/player';
import { deserialize, serialize } from '../src/sim/save';
import { advance } from '../src/sim/sim';
import { SAVE_VERSION, createWorld } from '../src/sim/world';
import type { FleetTally, Ship, World } from '../src/sim/types';
import { gazetteHtml } from '../src/ui/almanac';
import { AWAY, BEST_DAYS, awayEvents, awayHtml, befellParts, fleetWeekHtml, gazetteFleetHtml, markNow, wasAway, type AwayMark } from '../src/ui/daybook';
import { keeperHtml } from '../src/ui/fleet';
import { bindWorld, setLang } from '../src/ui/i18n';
import { en } from '../src/ui/lang/en';
import { ko } from '../src/ui/lang/ko';
import { grantShip } from '../scripts/grant';

const PORTS = ['auremar', 'wren', 'saffron', 'tidewick', 'corran'];
const STRATS = ['steady', 'daring', 'pathfinder', 'provider', 'daring'] as const;
/** a world with `n` of the player's ships afloat; `granted` is the gold that was put into the purse to build them */
function fleet(n = 3, seed = 5): { w: World; ships: Ship[]; granted: number } {
  const w = createWorld(seed);
  advance(w, 24 * 2);
  let granted = 0;
  const ships: Ship[] = [];
  for (let i = 0; i < n; i++) {
    granted += launchCost(w).gold;
    ships.push(grantShip(w, PORTS[i], STRATS[i])!);
  }
  return { w, ships, granted };
}
const days = (w: World, n: number) => advance(w, 24 * n);
const total = (w: World) => w.player.book.total;
/** step by step until the day turns, and not a step further */
function toDawn(w: World) {
  const day = Math.floor(w.t / 24);
  while (Math.floor(w.t / 24) === day) advance(w, 0.1);
}
const read = (html: string) => html.replace(/<[^>]*>/g, ' ').replace(/\s+/g, ' ');
const say = (w: World, lang: 'ko' | 'en' = 'en') => { setLang(lang); bindWorld(w); };
const raw = /\{\w+\}|(?:book|away|ev|own)\.[a-z]+[.\w]*/i;

describe('the daybook: counting', () => {
  it('only counts: it throws no dice, and a world without ships of the player’s writes nothing in it', () => {
    // (the file may neither ask the dice nor touch anything but the book)
    const src = readFileSync(new URL('../src/sim/daybook.ts', import.meta.url), 'utf8');
    expect(src).not.toMatch(/from '\.\/rng'|rand\(|chance\(|Math\.random|Date\b/);
    const w = createWorld(7);
    days(w, 60);
    // (the sea was busy meanwhile: voyages ended and ships were robbed, none of them the player's)
    expect(w.stats.totals.trades).toBeGreaterThan(100);
    expect(w.stats.totals.raids).toBeGreaterThan(0);
    expect(total(w)).toEqual(emptyTally());
    expect(w.player.book.days).toEqual([]);
    // a ship that is not the player's is never written in, whoever calls
    const other = w.ships.find((s) => s.kind === 'merchant' && !s.own)!;
    note(w, other, 'raids');
    noteVoyage(w, other, 500);
    expect(tallyEmpty(total(w))).toBe(true);
  }, 30000);

  it('the purse’s book balances: every coin that reaches the purse or leaves it is written down', () => {
    for (const seed of [5, 7]) {
      const { w, granted } = fleet(4, seed);
      if (seed === 7) joinHouse(w, 'lowwater');
      let gifted = 20000;
      w.factions[OWN_FACTION].treasury += gifted; // (so that there is something to give away)
      for (const p of ['auremar', 'wren']) { expect(sponsor(w, p)).toBe(true); expect(sponsor(w, p)).toBe(true); expect(setPledge(w, p, true)).toBe(true); }
      let paidOff = false;
      for (let d = 0; d < 220; d++) {
        days(w, 1);
        // a ship in trouble now and then, so that the purse has to lend (and is paid back)
        if (d % 40 === 5) for (const s of ownShips(w)) if (s.state === 'docked') { s.gold = -500; break; }
        if (d >= 150 && !paidOff) {
          // pay one off and build another (on the first day one of them lies in harbour)
          const s = ownShips(w).find((x) => x.state === 'docked');
          if (s) s.gold += 3000; // (so that paying it off brings something back to the purse)
          if (s && retireOwn(w, s.id)) {
            paidOff = true;
            const cost = launchCost(w).gold;
            if (purse(w) < cost) { w.factions[OWN_FACTION].treasury += cost; gifted += cost; }
            expect(launchOwn(w, 'saffron', 'gold')).not.toBeNull();
          }
        }
      }
      const t = total(w);
      expect(t.earned).toBeGreaterThan(1000);
      expect(t.gifts).toBeGreaterThan(0);
      expect(t.bail).toBeGreaterThan(0);
      expect(t.repaid).toBeGreaterThan(0);
      expect(t.back).toBeGreaterThan(0);
      expect(t.hulls).toBeGreaterThanOrEqual(granted);
      // what is in the purse = what was put there from outside + what came in − what went out
      expect(purse(w)).toBeCloseTo(granted + gifted + purseIn(t) - purseOut(t), 3);
      // (a house's share is not out of the purse: it never reached it)
      if (seed === 7) expect(t.share).toBeGreaterThan(0);
      else expect(t.share).toBe(0);
      expect(t.share).toBeCloseTo(w.player.flag.dues, 6);
    }
  }, 120000);

  it('a voyage brought to an end is one voyage, with the profit the ship’s own log shows; a passage with an empty hold is none', () => {
    const { w, ships } = fleet(1);
    const s = ships[0];
    // sail until the ship has a cargo and a harbour to bring it to, then bring it there
    for (let h = 0; h < 24 * 30 && !(s.merchant!.trip && s.merchant!.trip.spent > 0 && s.state === 'sailing'); h++) advance(w, 1);
    expect(s.merchant!.trip?.spent).toBeGreaterThan(0);
    const before = { ...total(w) };
    const paid = s.own!.paid;
    merchantArrive(w, s, s.merchant!.trip!.to);
    const d = tallyBetween(before, total(w));
    expect(d.voyages).toBe(1);
    expect(Math.round(d.profit)).toBe(s.merchant!.ledger[0].profit);
    expect(d.losing).toBe(d.profit < 0 ? 1 : 0);
    // what the ship paid into the purse on that call is what the book says reached the purse
    expect(d.earned).toBeCloseTo(s.own!.paid - paid, 6);
    // a voyage that lost money is a voyage, and a losing one
    const mid = { ...total(w) };
    noteVoyage(w, s, -40);
    expect(tallyBetween(mid, total(w))).toEqual({ ...emptyTally(), voyages: 1, losing: 1, profit: -40 });
    noteVoyage(w, s, 40);
    expect(total(w).losing - mid.losing).toBe(1);
    // over a long run: the ships cross empty now and then to fetch a cargo, and those passages are not told as voyages
    const here = { ...total(w) };
    const trips = s.stats.trips;
    days(w, 80);
    const told = total(w).voyages - here.voyages;
    expect(told).toBeGreaterThan(10);
    expect(told).toBeLessThan(s.stats.trips - trips);
  }, 30000);

  it('the book agrees with the chronicle: every raid, storm, stroke of luck and trouble with the crew that is told there is counted here', () => {
    // five reckless ships (no waiting for storms, no shunning of dangerous roads), so that the sea does its worst
    // (a seed in which every kind of trouble does befall them within 200 days — trouble with the crew is the rare one:
    //  none to two in most worlds. When a rule of the sea changes and this world's luck with it, pick another seed.
    //  2026-12-22: festivals cried ahead moved the dice, and seed 11's fleet was never once rescued; 14 has plenty of each.)
    const w = createWorld(14);
    days(w, 2);
    for (let i = 0; i < 5; i++) {
      const s = grantShip(w, PORTS[i], 'daring')!;
      for (const r of ['waitStorm', 'shunDanger', 'hireGuards'] as const) setRule(w, s.id, r, false);
      setDial(w, s.id, 'bold', 1);
    }
    const mine = new Set(ownShips(w).map((s) => s.id));
    const seen = { raids: 0, beaten: 0, robbed: 0, storms: 0, crew: 0, finds: 0, lost: 0 };
    let lastId = w.nextId;
    for (let d = 0; d < 200; d++) {
      days(w, 1);
      for (const e of w.chronicle) {
        if (e.id < lastId) continue;
        const victim = e.ships?.[1];
        if (['ev.tribute', 'ev.plunder', 'ev.raidWon', 'ev.raidRepelled', 'ev.raidRescued'].includes(e.type) && victim && mine.has(victim)) {
          seen.raids++;
          if (e.type === 'ev.raidRepelled' || e.type === 'ev.raidRescued') seen.beaten++;
          else seen.robbed += Number(e.data.loot);
        }
        const first = e.ships?.[0];
        if (!first || !mine.has(first)) continue;
        if (e.type === 'ev.stormDamage') seen.storms++;
        if (e.type === 'ev.desertion' || e.type === 'ev.mutiny') seen.crew++;
        if (e.type.startsWith('ev.find.')) seen.finds++;
        if (e.type.startsWith('ev.sunk.') || e.type === 'ev.own.settle') seen.lost++;
      }
      lastId = w.nextId;
    }
    const t = total(w);
    // (the sea did do its worst: each of these happened)
    for (const k of ['raids', 'beaten', 'storms', 'crew', 'finds'] as const) expect(seen[k], k).toBeGreaterThan(0);
    expect(seen.robbed).toBeGreaterThan(0);
    for (const k of ['raids', 'beaten', 'storms', 'crew', 'finds', 'lost'] as const) expect(t[k], k).toBe(seen[k]);
    // (the chronicle tells each loss in whole gold)
    expect(Math.abs(t.robbed - seen.robbed)).toBeLessThanOrEqual(seen.raids * 0.5);
    expect(t.losing).toBeGreaterThan(0);
    expect(t.losing).toBeLessThan(t.voyages);
  }, 60000);

  it('what befalls a ship is counted: raids and what they took, storms, luck turned aside, a ship lost', () => {
    const { w, ships } = fleet(2);
    const [a, b] = ships;
    const pirate = w.ships.find((s) => s.kind === 'pirate' && s.alive)!;
    // --- a raid on a ship with a full hold: one raid, and what was taken is what the ship lost
    a.state = 'sailing'; a.portId = null;
    a.cargo = { spice: 30 };
    a.gold = 1000;
    pirate.pos = { ...a.pos };
    let before = { ...total(w) };
    const lostBefore = a.stats.lost;
    resolveRaid(w, pirate, a);
    let d = tallyBetween(before, total(w));
    expect(d.raids).toBe(1);
    expect(d.robbed).toBeCloseTo(a.stats.lost - lostBefore, 6);
    // (it was beaten off, or it cost the ship something: never both, never neither)
    expect(d.beaten === 1).toBe(!(d.robbed > 0));
    // a ship that strikes its colours is robbed without a fight: a raid, what it paid, and nobody beaten off
    const c0 = grantShip(w, 'saffron')!;
    c0.state = 'sailing'; c0.portId = null;
    c0.pos = { x: 3000, y: 3000 }; // (far from any neighbour who might come to help)
    c0.cargo = { spice: 40 };
    c0.gold = 800;
    c0.arms = 0.01; c0.crew = 2;
    c0.captain.traits.bold = 0; c0.captain.traits.greed = 0;
    pirate.pos = { ...c0.pos };
    pirate.hull = 100; pirate.crew = Math.max(pirate.crew, 12);
    before = { ...total(w) };
    const lost0 = c0.stats.lost;
    resolveRaid(w, pirate, c0);
    d = tallyBetween(before, total(w));
    expect(w.chronicle[w.chronicle.length - 1].type).toMatch(/^ev\.(tribute|plunder)$/);
    expect(d.raids).toBe(1);
    expect(d.beaten).toBe(0);
    expect(d.robbed).toBeGreaterThan(0);
    expect(d.robbed).toBeCloseTo(c0.stats.lost - lost0, 6);
    retireOwn(w, c0.id) || sinkShip(w, c0, 'storm');
    // a raid on somebody else's ship is no business of the book's
    const other = w.ships.find((s) => s.kind === 'merchant' && !s.own && s.alive)!;
    before = { ...total(w) };
    other.cargo = { spice: 10 };
    pirate.pos = { ...other.pos };
    resolveRaid(w, pirate, other);
    expect(total(w)).toEqual(before);

    // --- a blessing that turns ill luck aside is counted once for each time it does
    w.player.favor = 100;
    expect(doDeed(w, 'bless', b.id)).toBe(true);
    before = { ...total(w) };
    const spared = b.spared;
    for (let i = 0; i < 40; i++) turnsAside(w, b, 'storm');
    d = tallyBetween(before, total(w));
    expect(d.spared).toBe(b.spared - spared);
    expect(d.spared).toBeGreaterThan(40 * BOON.blessing.spare * 0.5);

    // --- a ship sunk is a ship lost; so is one whose crew goes ashore for good; one paid off is not
    before = { ...total(w) };
    sinkShip(w, b, 'storm');
    expect(tallyBetween(before, total(w)).lost).toBe(1);
    const c = grantShip(w, 'saffron')!;
    before = { ...total(w) };
    settleAshore(w, c);
    expect(tallyBetween(before, total(w)).lost).toBe(1);
    const e = grantShip(w, 'saffron')!;
    e.gold = 2000;
    before = { ...total(w) };
    expect(retireOwn(w, e.id)).toBe(true);
    d = tallyBetween(before, total(w));
    expect(d.lost).toBe(0);
    expect(d.back).toBeGreaterThan(0);
    // (somebody else's wreck is not counted)
    before = { ...total(w) };
    sinkShip(w, other.alive ? other : w.ships.find((s) => s.kind === 'merchant' && !s.own && s.alive)!, 'storm');
    expect(total(w)).toEqual(before);
  });

  it('a ship the purse keeps afloat: the loan is written down, and so is every coin paid back', () => {
    const { w, ships } = fleet(1);
    const s = ships[0];
    w.factions[OWN_FACTION].treasury = 3000;
    s.gold = -500;
    const before = { ...total(w) };
    expect(settleDebts(w, s)).toBe(true);
    const lent = tallyBetween(before, total(w)).bail;
    expect(lent).toBe(s.debt);
    expect(purse(w)).toBe(3000 - lent);
    // the ship pays it back out of what it earns
    s.gold = 5000;
    const debt = s.debt;
    days(w, 3);
    expect(s.debt).toBeLessThan(debt);
    expect(tallyBetween(before, total(w)).repaid).toBe(debt - s.debt);
  });

  it('closes a page every day once there is a ship, keeps a month of them, and tells any span of days from them', () => {
    const w = createWorld(11);
    days(w, 3);
    expect(lastDays(w)).toBeNull(); // (nothing to keep a book of yet)
    grantShip(w, 'auremar');
    grantShip(w, 'wren', 'daring');
    days(w, 1);
    // the first page holds everything from the first ship on (the launches among it)
    let y = lastDays(w, 1)!;
    expect(w.player.book.days.length).toBe(1);
    expect(y.days).toBe(1);
    expect(y.tally.launched).toBe(2);
    expect(y.ships).toBe(2);
    expect(y.purseBefore).toBeNull();
    // (asked for a week of a book one day old: the book whole)
    expect(lastDays(w, 7)!.tally).toEqual(y.tally);
    expect(lastDays(w, 7)!.days).toBe(1);
    expect(dailyTallies(w, 7)).toEqual([{ day: y.to, tally: y.tally }]);
    // (the page is closed with the last step of the day: the purse it shows is the purse at that moment)
    w.factions[OWN_FACTION].treasury += 777;
    toDawn(w);
    expect(lastDays(w, 1)!.purse).toBe(Math.round(purse(w)));
    expect(lastDays(w, 1)!.purse).toBeGreaterThanOrEqual(777);

    days(w, 11);
    const pages = w.player.book.days;
    expect(pages.length).toBe(13);
    for (let i = 1; i < pages.length; i++) {
      expect(pages[i].day).toBe(pages[i - 1].day + 1);
      for (const k of TALLY_KEYS) expect(pages[i].tally[k]).toBeGreaterThanOrEqual(pages[i - 1].tally[k] - (k === 'profit' ? Infinity : 0));
    }
    // the last closed day is the day before today
    y = lastDays(w, 1)!;
    expect(y.to).toBe(Math.floor(w.t / 24) - 1);
    expect(y.tally).toEqual(tallyBetween(pages[11].tally, pages[12].tally));
    expect(y.purse).toBe(pages[12].purse);
    expect(y.purseBefore).toBe(pages[11].purse);
    // a week is its seven days added up
    const week = lastDays(w, 7)!;
    expect(week.days).toBe(7);
    expect(week.from).toBe(week.to - 6);
    const perDay = dailyTallies(w, 7);
    expect(perDay.length).toBe(7);
    expect(perDay.map((d) => d.day)).toEqual([0, 1, 2, 3, 4, 5, 6].map((i) => week.from + i));
    for (const k of TALLY_KEYS) expect(perDay.reduce((a, d) => a + d.tally[k], 0)).toBeCloseTo(week.tally[k], 6);
    expect(week.tally.voyages).toBeGreaterThan(0);
    // (and a young book's days add up to the whole of it, the first page among them)
    const all = dailyTallies(w, 30);
    expect(all.length).toBe(13);
    for (const k of TALLY_KEYS) expect(all.reduce((a, d) => a + d.tally[k], 0)).toBeCloseTo(lastDays(w, 30)!.tally[k], 6);

    // a wreck is not a ship afloat on the page that closes over it (it lies on the water for a few hours yet)
    const today = Math.floor(w.t / 24);
    while (Math.floor((w.t + 1) / 24) === today) advance(w, 0.5);
    const wreck = ownShips(w)[0];
    sinkShip(w, wreck, 'storm');
    toDawn(w);
    expect(w.ships).toContain(wreck);
    expect(lastDays(w, 1)!.ships).toBe(1);
    expect(lastDays(w, 1)!.shipsBefore).toBe(2);
    expect(lastDays(w, 1)!.tally.lost).toBe(1);
    // never more than a month of pages, however long the world runs; and the spans stay right
    days(w, DAYBOOK_DAYS + 9);
    expect(w.player.book.days.length).toBe(DAYBOOK_DAYS);
    const month = lastDays(w, 999)!;
    expect(month.days).toBe(DAYBOOK_DAYS - 1);
    expect(month.tally).toEqual(tallyBetween(w.player.book.days[0].tally, w.player.book.days[DAYBOOK_DAYS - 1].tally));
    // the count itself is never trimmed: it has every voyage since the first ship
    expect(total(w).launched).toBe(2);
    expect(purseIn({ ...emptyTally(), earned: 1, repaid: 2, back: 4 })).toBe(7);
    expect(purseOut({ ...emptyTally(), bail: 1, gifts: 2, hulls: 4, share: 100 })).toBe(7);
  }, 60000);

  it('a saved world keeps its book, and an old world’s book begins on the day it is opened', () => {
    const { w } = fleet(2);
    days(w, 9);
    const back = deserialize(serialize(w))!;
    expect(back.version).toBe(SAVE_VERSION);
    expect(back.player.book).toEqual(w.player.book);
    // (and both go on alike)
    days(w, 5); days(back, 5);
    expect(back.player.book).toEqual(w.player.book);

    // version 11: no book in the save
    const old = JSON.parse(serialize(fleet(3).w));
    old.version = 11;
    delete old.player.book;
    const up = deserialize(JSON.stringify(old))!;
    expect(up.version).toBe(SAVE_VERSION);
    expect(up.player.book).toEqual({ total: emptyTally(), days: [] });
    days(up, 4);
    expect(up.player.book.days.length).toBe(4);
    expect(lastDays(up, 4)!.tally.launched).toBe(0); // (what happened before the book was begun is not made up)
    expect(ownShips(up).length).toBe(3);
  }, 30000);
});

describe('the daybook: telling', () => {
  const tallyOf = (over: Partial<FleetTally>): FleetTally => ({ ...emptyTally(), ...over });

  it('the Dawn Ledger tells what the player’s ships did yesterday, in both languages, and says nothing to a player without ships', () => {
    const none = createWorld(5);
    days(none, 3);
    say(none);
    expect(gazetteFleetHtml(none)).toBe('');
    expect(gazetteHtml(none)).not.toContain('bk-dawn');

    const { w } = fleet(3);
    days(w, 14);
    const y = lastDays(w, 1)!;
    for (const lang of ['ko', 'en'] as const) {
      say(w, lang);
      const dict = lang === 'ko' ? ko : en;
      const html = gazetteFleetHtml(w);
      const text = read(html);
      expect(text).toContain(dict['book.yesterday']);
      expect(text).not.toMatch(raw);
      // the purse as it stood when the day closed, and the day's voyages
      expect(text).toContain(Math.round(y.purse).toLocaleString(lang === 'ko' ? 'ko-KR' : 'en-US'));
      if (y.tally.voyages > 0) expect(text).toContain(lang === 'ko' ? `항해 ${y.tally.voyages}번` : `Voyages ended: ${y.tally.voyages} ·`);
      // it stands in the ledger itself, above the news of the sea
      const whole = gazetteHtml(w);
      expect(whole).toContain(html);
      expect(whole.indexOf('bk-dawn')).toBeLessThan(whole.indexOf('gz-line'));
    }
  }, 30000);

  it('says each thing that befell the ships, and only those', () => {
    say(createWorld(3), 'en');
    expect(befellParts(emptyTally())).toEqual([]);
    const parts = befellParts(tallyOf({ raids: 3, robbed: 420.4, beaten: 1, storms: 2, spared: 4, crew: 1, finds: 2, lost: 1, launched: 1 })).map(read);
    expect(parts.length).toBe(7);
    expect(parts[0]).toContain('ships lost: 1'); // (a lost ship first)
    expect(parts.join(' | ')).toMatch(/pirates 3×.*robbed of 420 gold.*beaten off 1×/);
    expect(befellParts(tallyOf({ raids: 1 })).map(read)).toEqual(['set upon by pirates 1×']);
    expect(befellParts(tallyOf({ spared: 2 })).length).toBe(1);
  });

  it('the fleet’s panel shows the last days, and day by day what reached the purse', () => {
    const { w } = fleet(3);
    say(w, 'ko');
    // before the first dawn: a promise, no figures
    expect(read(fleetWeekHtml(w))).toContain(ko['book.week.none']);
    days(w, 10);
    const html = fleetWeekHtml(w);
    const week = lastDays(w, 7)!;
    expect(read(html)).toContain(`지난 7일 (${week.from + 1}일째 ~ ${week.to + 1}일째)`);
    expect((html.match(/<i title=/g) ?? []).length).toBe(7);
    expect(read(html)).not.toMatch(raw);
    expect(keeperHtml(w)).toContain(html);
    // a player who has never had a ship sees none of it
    const none = createWorld(5);
    say(none, 'ko');
    expect(fleetWeekHtml(none)).toBe('');
  }, 30000);

  it('a player counts as away only after a good while without a touch, and only if the sea has moved on', () => {
    const { w } = fleet(2);
    const from = markNow(w);
    // a few minutes of watching is not being away, however far the world ran
    days(w, 5);
    let back = markNow(w);
    expect(wasAway(w, from, back, AWAY.watching - 1, false)).toBe(false);
    expect(wasAway(w, from, back, AWAY.watching, false)).toBe(true);
    // with the window out of sight a minute is enough
    expect(wasAway(w, from, back, AWAY.unseen - 1, true)).toBe(false);
    expect(wasAway(w, from, back, AWAY.unseen, true)).toBe(true);
    // a long absence from a paused or barely moved world is nothing to tell
    const still = markNow(w);
    advance(w, 24 * AWAY.days - 1);
    back = markNow(w);
    expect(wasAway(w, still, back, 36000, true)).toBe(false);
    advance(w, 2);
    expect(wasAway(w, still, markNow(w), 36000, true)).toBe(true);
    // a player without ships is told nothing
    const none = createWorld(5);
    const a = markNow(none);
    days(none, 6);
    expect(wasAway(none, a, markNow(none), 36000, true)).toBe(false);
  }, 30000);

  it('“while you were away” tells the days between two marks: the purse then and now, the voyages, what befell the ships', () => {
    // (a sea where none of the three is lost of itself in these days: the story below has exactly one ship lost.
    //  Sea 7 served until 2026-12-23, when the pathfinder's roads changed there — roam.ts)
    const { w, ships } = fleet(3, 11);
    days(w, 4);
    const from = markNow(w);
    days(w, 20);
    // (something worth telling, so that the card has a story: one ship goes down in a storm)
    sinkShip(w, ships[2], 'storm');
    days(w, 1);
    const back = markNow(w);
    const tl = tallyBetween(from.tally, back.tally);
    expect(tl.voyages).toBeGreaterThan(5);
    expect(tl.lost).toBe(1);
    for (const lang of ['ko', 'en'] as const) {
      say(w, lang);
      const dict = lang === 'ko' ? ko : en;
      const loc = lang === 'ko' ? 'ko-KR' : 'en-US';
      const html = awayHtml(w, from, back);
      const text = read(html);
      expect(text).toContain(dict['away.title']);
      expect(text).not.toMatch(raw);
      // the days it covers
      expect(text).toContain(lang === 'ko' ? `${Math.floor(from.t / 24) + 1}일째 → ${Math.floor(back.t / 24) + 1}일째 · 21일 동안` : `Day ${Math.floor(from.t / 24) + 1} → day ${Math.floor(back.t / 24) + 1} · 21 days`);
      // the purse then and now
      // (a purse in the red — it may lend beyond what it holds to save a ship — is told with a true minus sign)
      const coin = (x: number) => Math.round(x).toLocaleString(loc).replace('-', '−');
      expect(text).toContain(`${coin(from.purse)} → ${coin(back.purse)}`);
      // the ships then and now (one was lost)
      expect(text).toContain('3 → 2');
      expect(text).toContain(lang === 'ko' ? '배 1척을 잃음' : 'ships lost: 1');
      expect(text).toContain(lang === 'ko' ? `항해 ${tl.voyages}번` : `Voyages ended: ${tl.voyages} ·`);
      // how near the next ship is
      expect(text).toContain(dict['away.next']);
      // the sinking is among the things worth knowing, and can be clicked to go there
      const sunk = w.chronicle.find((e) => e.type === 'ev.sunk.storm' && e.ships?.[0] === ships[2].id)!;
      expect(html).toContain(`data-ev="${sunk.id}"`);
    }
    // the card tells of the days between the marks and no others: it reads the same however far the world runs on
    say(w, 'en');
    const then = awayHtml(w, from, back);
    days(w, 3);
    const later = awayHtml(w, from, back);
    const strip = (h: string) => read(h).replace(/Towards the next ship.*$/, '').replace(/Best voyage:[^·]*?\+[\d,]+/, '');
    expect(strip(later)).toBe(strip(then));
    // nothing but the player's own ships among the events, heaviest first kept, in the order they happened
    const evs = awayEvents(w, from.t, back.t);
    expect(evs.length).toBeGreaterThan(0);
    expect(evs.length).toBeLessThanOrEqual(4);
    for (const e of evs) { expect(e.factions).toContain(OWN_FACTION); expect(e.t).toBeGreaterThan(from.t); expect(e.t).toBeLessThanOrEqual(back.t); }
    for (let i = 1; i < evs.length; i++) expect(evs[i].t).toBeGreaterThanOrEqual(evs[i - 1].t);
  }, 30000);

  it('tells a count as it stands: what reached the purse and what left it, a loss as a loss, the purse once, the next ship only when there is one to wait for', () => {
    const { w } = fleet(2);
    say(w, 'en');
    const base = markNow(w);
    /** a mark five days on, with this much more in the count */
    const on = (over: Partial<FleetTally>, purseThen: number, ships = base.ships): AwayMark => {
      const tally = { ...base.tally };
      for (const k of TALLY_KEYS) tally[k] += over[k] ?? 0;
      return { t: base.t + 24 * 5, purse: purseThen, ships, tally };
    };
    const from = { ...base, purse: 1000 };
    let text = read(awayHtml(w, from, on({ earned: 100, repaid: 20, back: 3, gifts: 600, bail: 450, hulls: 6000, share: 77, voyages: 4, losing: 3, profit: -250 }, 400)));
    // everything that came in is "into the purse": what the ships paid, what they paid back, what a ship paid off brought
    expect(text).toContain('+123 gold into the purse');
    expect(text).toContain('Out of the purse 600 to harbours · 450 to keep a ship from ruin · 6,000 for new hulls');
    expect(text).toContain('The house’s share 77 (taken before it reached the purse)');
    // voyages that lost money overall are told as a loss
    expect(text).toContain('Voyages ended: 4 · 250 gold lost');
    expect(text).not.toContain('gold made');
    // the purse then and now, with the fall shown as a fall — and told once (no "now …" beside what came in)
    expect(text).toContain('Purse 1,000 → 400 −600');
    expect(text).not.toContain('(now');
    expect(text).toContain(en['book.quiet']);
    // a profit is told as made, with the losing voyages among it; nothing out, no share: those lines are not there
    text = read(awayHtml(w, from, on({ earned: 50, voyages: 6, losing: 2, profit: 900 }, 1050)));
    expect(text).toContain('Voyages ended: 6 · 900 gold made (2 of them at a loss)');
    expect(text).toContain('Purse 1,000 → 1,050 +50');
    expect(text).not.toContain(en['book.out']);
    expect(text).not.toContain(en['book.share']);
    // a purse that stands where it stood has no "+0" beside it; one in the red is told with a minus
    expect(read(awayHtml(w, from, on({}, 1000)))).toMatch(/Purse 1,000 → 1,000 (?![+−])/);
    expect(read(awayHtml(w, from, on({ bail: 1500 }, -500)))).toContain('Purse 1,000 → −500 −1,500');
    // the ships then and now are the marks', not the sea's of the moment
    expect(read(awayHtml(w, from, on({ lost: 1 }, 1000, 1)))).toContain('Your ships afloat 2 → 1');
    expect(read(awayHtml(w, from, on({}, 1000)))).not.toContain(en['away.ships']);
    // "towards the next ship": only for a player who has a ship and room for another
    expect(read(awayHtml(w, from, on({}, 1000)))).toContain(en['away.next']);
    expect(read(awayHtml(w, from, on({ lost: 2 }, 1000, 0)))).not.toContain(en['away.next']);
    const full = read(awayHtml(w, { ...from, ships: OWN_MAX }, on({}, 9e6, OWN_MAX)));
    expect(full).not.toContain(en['away.next']);
    // once the purse can pay, the bar gives way: "worth a look now" below says so, of the purse as it stands (tests/nextup.test.ts)
    expect(read(awayHtml(w, from, on({}, 9e6)))).not.toContain(en['away.next']);
  });

  it('the Dawn Ledger and the bars read the book’s pages: a quiet day is said to be quiet, a fleet that is gone has no news, the bars are what reached the purse', () => {
    const { w } = fleet(2);
    say(w, 'en');
    const page = (day: number, over: Partial<FleetTally>, ships = 2) => ({ day, purse: 500, ships, tally: { ...emptyTally(), launched: 2, ...over } });
    // nothing written yesterday, ships afloat: said in a line
    w.player.book.days = [page(10, {}), page(11, {})];
    expect(read(gazetteFleetHtml(w))).toContain(en['book.nothing']);
    // nothing written and no ship left: no section at all
    w.player.book.days = [page(10, {}, 0), page(11, {}, 0)];
    expect(gazetteFleetHtml(w)).toBe('');
    // …but the day the last ship went down is told
    w.player.book.days = [page(10, {}, 1), page(11, { lost: 1 }, 0)];
    expect(read(gazetteFleetHtml(w))).toContain('ships lost: 1');
    // yesterday is the last page less the one before, not the whole book
    w.player.book.days = [page(10, { earned: 5000, voyages: 40, profit: 9000 }), page(11, { earned: 5060, voyages: 43, profit: 9400, repaid: 15 })];
    const text = read(gazetteFleetHtml(w));
    expect(text).toContain('+75 gold into the purse (now 500)');
    expect(text).toContain('Voyages ended: 3 · 400 gold made');
    // the bars: one for each day, as tall as what reached the purse that day (not what the voyages made)
    w.player.book.days = [page(10, {}), page(11, { earned: 100, profit: 900 }), page(12, { earned: 400, profit: 1000 }), page(13, { earned: 400, back: 200, profit: 5000 })];
    const bars = [...fleetWeekHtml(w).matchAll(/<i title="([^"]*)" style="height:(\d+)%"( class="nil")?>/g)].map((m) => [m[1], +m[2], !!m[3]]);
    expect(bars).toEqual([['Day 11: +0', 3, true], ['Day 12: +100', 33, false], ['Day 13: +300', 100, false], ['Day 14: +200', 67, false]]);
  });

  it('“the best voyage” is one of the days told of, over a few days and over more', () => {
    const { w } = fleet(3, 7);
    say(w, 'en');
    let tried = 0;
    for (let d = 0; d < 30 && tried < 3; d++) {
      days(w, 1);
      const y = lastDays(w, 1)!;
      const profits = ownShips(w).flatMap((s) => s.merchant!.ledger.filter((l) => l.day === y.to && l.profit > 0).map((l) => l.profit));
      const text = read(gazetteFleetHtml(w));
      if (!profits.length) { expect(text).not.toContain('Best voyage'); continue; }
      tried++;
      expect(text).toContain(`+${Math.max(...profits).toLocaleString('en-US')}`);
      expect(/Best voyage:.*\+([\d,]+)/.exec(text)?.[1]).toBe(Math.max(...profits).toLocaleString('en-US'));
    }
    expect(tried).toBe(3);
    // (a ship lost on the days told of leaves it unsaid — the best of those that are left may not have been the best:
    //  tests/away-story.test.ts. So a sea where none of the three is lost of itself in these days.)
    const calm = fleet(3, 11).w;
    say(calm, 'en');
    days(calm, 4);
    const from = markNow(calm);
    days(calm, BEST_DAYS - 2);
    expect(tallyBetween(from.tally, markNow(calm).tally).lost).toBe(0);
    expect(read(awayHtml(calm, from))).toContain('Best voyage');
    // (over a longer span the ledgers no longer hold it all, and the logbooks tell it — until they too have let go of
    //  voyages of the span)
    days(calm, 4);
    expect(tallyBetween(from.tally, markNow(calm).tally).lost).toBe(0);
    expect(read(awayHtml(calm, from))).toContain('Best voyage');
  }, 30000);

  it('of the events while away, the player’s own and the weighty ones are told: what befell a ship before how a cargo sold, luck last, in the order they happened', () => {
    const { w, ships } = fleet(1);
    const s = ships[0];
    const other = w.ships.find((x) => x.kind === 'merchant' && !x.own)!;
    const t0 = w.t;
    const ev = (type: string, tag: 'trade' | 'piracy' | 'crew' | 'weather', weight: 1 | 2 | 3, mine = true) => {
      w.t += 1;
      return emit(w, { type, tag, weight, ships: [mine ? s.id : other.id], factions: [mine ? OWN_FACTION : other.factionId], pos: { ...s.pos }, data: {} }).id;
    };
    // (in an order in which "the latest" alone would choose otherwise)
    const raid = ev('ev.plunder', 'piracy', 2);
    const small = ev('ev.desertion', 'crew', 1);
    const storm = ev('ev.stormDamage', 'weather', 2);
    const theirs = ev('ev.sunk.storm', 'weather', 3, false);
    const sale = ev('ev.tradeBig', 'trade', 2);
    const find = ev('ev.find.whales', 'crew', 2);
    const mutiny = ev('ev.mutiny', 'crew', 3);
    const until = w.t;
    const late = ev('ev.sunk.storm', 'weather', 3);
    const ids = (limit: number, to = until) => awayEvents(w, t0, to, limit).map((e) => e.id);
    // the heaviest first kept, then what befell a ship, then a sale, then luck — told in the order they happened
    expect(ids(1)).toEqual([mutiny]);
    expect(ids(3)).toEqual([raid, storm, mutiny]);
    expect(ids(2)).toEqual([storm, mutiny]);
    expect(ids(4)).toEqual([raid, storm, sale, mutiny]);
    expect(ids(9)).toEqual([raid, storm, sale, find, mutiny]);
    // (never a small matter, never somebody else's, never what happened after the player was back)
    for (const id of [small, theirs, late]) expect(ids(9)).not.toContain(id);
    expect(ids(9, Infinity)).toContain(late);
    // and nothing from before the player left
    expect(awayEvents(w, until, Infinity, 9).map((e) => e.id)).toEqual([late]);
  });

  it('of two sales of the same weight the greater is told first, whichever came later', () => {
    const { w, ships } = fleet(1);
    const s = ships[0];
    const t0 = w.t;
    const sale = (type: string, profit: number) => {
      w.t += 1;
      return emit(w, { type, tag: 'trade', weight: 2, ships: [s.id], factions: [OWN_FACTION], pos: { ...s.pos }, data: { profit } }).id;
    };
    const great = sale('ev.tradeBig', 1218);
    const lossA = sale('ev.tradeLoss', -128);
    const lossB = sale('ev.tradeLoss', -123);
    expect(awayEvents(w, t0, w.t, 1).map((e) => e.id)).toEqual([great]);
    expect(awayEvents(w, t0, w.t, 2).map((e) => e.id)).toEqual([great, lossA]);
    expect(awayEvents(w, t0, w.t, 3).map((e) => e.id)).toEqual([great, lossA, lossB]);
  });

  it('a player is told nothing when there was nobody’s ship to tell of', () => {
    const { w } = fleet(1);
    const then = markNow(w);
    days(w, 6);
    const now = markNow(w);
    // ships then or now: told
    expect(wasAway(w, then, now, 36000, true)).toBe(true);
    // no ship then, none now, and nothing written meanwhile (the last one was lost long ago): not told
    const none = { ...then, ships: 0 };
    expect(wasAway(w, none, { ...now, ships: 0, tally: { ...then.tally } }, 36000, true)).toBe(false);
    // …but the days on which the last ship was lost are told
    expect(wasAway(w, then, { ...now, ships: 0, tally: { ...then.tally, lost: then.tally.lost + 1 } }, 36000, true)).toBe(true);
    expect(wasAway(w, none, { ...now, ships: 0, tally: { ...then.tally, lost: then.tally.lost + 1 } }, 36000, true)).toBe(true);
    // a player who has never had a ship is told nothing, whatever the marks say
    const bare = createWorld(5);
    const a = markNow(bare);
    days(bare, 6);
    expect(wasAway(bare, { ...a, ships: 1 }, { ...markNow(bare), ships: 1 }, 36000, true)).toBe(false);
  });

  it('the figures of the player’s hulls are in none of it', () => {
    // (the owner's rule: a hull is shown as bars and a line of words, never as figures. The telling of the daybook
    //  does not so much as read them.)
    const src = readFileSync(new URL('../src/ui/daybook.ts', import.meta.url), 'utf8');
    expect(src).not.toMatch(/capacity|baseSpeed|sturdy|maxCrew/);
    const { w } = fleet(3);
    days(w, 12);
    const from = markNow(w);
    days(w, 6);
    say(w, 'en');
    const all = read(gazetteFleetHtml(w) + fleetWeekHtml(w) + awayHtml(w, from));
    for (const s of ownShips(w)) expect(all).not.toContain(String(s.baseSpeed));
  }, 30000);
});
