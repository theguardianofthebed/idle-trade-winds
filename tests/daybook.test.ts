// The daybook of the player's ships: the simulation keeps count of what they did and met with, and the interface
// tells it — in the Dawn Ledger, in the fleet's panel, and to a player who comes back after leaving the game alone.
import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import { BOON, turnsAside } from '../src/sim/boon';
import { resolveRaid, sinkShip } from '../src/sim/combat';
import { settleDebts } from '../src/sim/crew';
import { OWN_FACTION } from '../src/sim/data';
import { DAYBOOK_DAYS, TALLY_KEYS, dailyTallies, emptyTally, lastDays, note, noteVoyage, purseIn, purseOut, tallyBetween, tallyEmpty } from '../src/sim/daybook';
import { launchCost, launchOwn, ownShips, purse, retireOwn, setPledge, settleAshore, sponsor } from '../src/sim/fleet';
import { joinHouse } from '../src/sim/flag';
import { merchantArrive } from '../src/sim/merchants';
import { doDeed } from '../src/sim/player';
import { deserialize, serialize } from '../src/sim/save';
import { advance } from '../src/sim/sim';
import { SAVE_VERSION, createWorld } from '../src/sim/world';
import type { FleetTally, Ship, World } from '../src/sim/types';
import { gazetteHtml } from '../src/ui/almanac';
import { AWAY, awayEvents, awayHtml, befellParts, fleetWeekHtml, gazetteFleetHtml, markNow, wasAway } from '../src/ui/daybook';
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
      for (let d = 0; d < 220; d++) {
        days(w, 1);
        // a ship in trouble now and then, so that the purse has to lend (and is paid back)
        if (d % 40 === 5) for (const s of ownShips(w)) if (s.state === 'docked') { s.gold = -500; break; }
        if (d === 150) {
          // pay one off and build another
          const s = ownShips(w).find((x) => x.state === 'docked');
          if (s && retireOwn(w, s.id)) {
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
      expect(t.hulls).toBeGreaterThanOrEqual(granted);
      // what is in the purse = what was put there from outside + what came in − what went out
      expect(purse(w)).toBeCloseTo(granted + gifted + purseIn(t) - purseOut(t), 3);
      // (a house's share is not out of the purse: it never reached it)
      if (seed === 7) expect(t.share).toBeGreaterThan(0);
      else expect(t.share).toBe(0);
      expect(t.share).toBeCloseTo(w.player.flag.dues, 6);
    }
  }, 120000);

  it('a voyage brought to an end is one voyage, with the profit the ship’s own log shows', () => {
    const { w, ships } = fleet(1);
    const s = ships[0];
    // sail until the ship has a cargo and a harbour to bring it to, then bring it there
    for (let h = 0; h < 24 * 30 && !(s.merchant!.trip && s.state === 'sailing'); h++) advance(w, 1);
    expect(s.merchant!.trip).toBeTruthy();
    const before = { ...total(w) };
    const paid = s.own!.paid;
    const to = s.merchant!.trip!.to;
    merchantArrive(w, s, to);
    const d = tallyBetween(before, total(w));
    expect(d.voyages).toBe(1);
    expect(Math.round(d.profit)).toBe(s.merchant!.ledger[0].profit);
    expect(d.losing).toBe(d.profit < 0 ? 1 : 0);
    // what the ship paid into the purse on that call is what the book says reached the purse
    expect(d.earned).toBeCloseTo(s.own!.paid - paid, 6);
    // …and over a long run the book has every voyage of every ship
    days(w, 80);
    expect(total(w).voyages).toBe(ownShips(w).reduce((a, x) => a + x.stats.trips, 0));
  }, 30000);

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
    // (it was either beaten off, or it cost the ship something)
    expect(d.beaten === 1 || d.robbed > 0).toBe(true);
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

    days(w, 12);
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

    // never more than a month of pages, however long the world runs; and the spans stay right
    days(w, DAYBOOK_DAYS + 9);
    expect(w.player.book.days.length).toBe(DAYBOOK_DAYS);
    const month = lastDays(w, 999)!;
    expect(month.days).toBe(DAYBOOK_DAYS - 1);
    expect(month.tally).toEqual(tallyBetween(w.player.book.days[0].tally, w.player.book.days[DAYBOOK_DAYS - 1].tally));
    // the count itself is never trimmed: it has every voyage since the first ship
    expect(total(w).voyages).toBe(ownShips(w).reduce((a, s) => a + s.stats.trips, 0));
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
      if (y.tally.voyages > 0) expect(text).toContain(lang === 'ko' ? `항해 ${y.tally.voyages}번` : `${y.tally.voyages} voyages`);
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
    const { w, ships } = fleet(3, 7);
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
      expect(text).toContain(`${Math.round(from.purse).toLocaleString(loc)} → ${Math.round(back.purse).toLocaleString(loc)}`);
      // the ships then and now (one was lost)
      expect(text).toContain('3 → 2');
      expect(text).toContain(lang === 'ko' ? '배 1척을 잃음' : 'ships lost: 1');
      expect(text).toContain(lang === 'ko' ? `항해 ${tl.voyages}번` : `${tl.voyages} voyages`);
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
