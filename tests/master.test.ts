// The master of a house, and the charters the houses buy off one another (2026-12-28, src/sim/master.ts).
// Measured before it was written: from day 750 to day 3,000 the four houses kept the very same fleets (8/7/7/7),
// and one house was the poorest in seventeen windows of eighteen. Now a house is led by somebody — most often an
// old captain of its own — and the keenest master buys charters, each with its ship, off the least keen.
// (What it comes to over 3,000 days is measured by scripts/housecheck.ts: too long a run for a test.)
import { readFileSync, readdirSync } from 'node:fs';
import { join } from 'node:path';
import { afterEach, describe, expect, it } from 'vitest';
import { FACTION, FACTIONS, OWN_FACTION } from '../src/sim/data';
import { FLAG, flagHouse, flagShare, joinHouse } from '../src/sim/flag';
import { demote } from '../src/sim/growth';
import { LED, MASTER, boughtOf, cameAshore, dailyMasters, driveOf, drivesOf, fleetOf, granted, masterAge, masterOf, pastMasters, seatMasters, temperOf, yearsKept } from '../src/sim/master';
import { deserialize, serialize } from '../src/sim/save';
import { advance } from '../src/sim/sim';
import { SUCCESSION, dailySuccession } from '../src/sim/succession';
import { SAVE_VERSION, createWorld } from '../src/sim/world';
import { seaEvents } from '../src/ui/daybook';
import { bindWorld, eventHtml, setLang } from '../src/ui/i18n';
import { inspectorHtml, masterChip, masterHtml } from '../src/ui/inspector';
import { en } from '../src/ui/lang/en';
import { ko } from '../src/ui/lang/ko';
import { NEWS } from '../src/ui/news';
import { grantShip } from '../scripts/grant';
import type { Ship, World } from '../src/sim/types';

const KEPT = { ...MASTER };
const KEPT_S = { ...SUCCESSION };
afterEach(() => { Object.assign(MASTER, KEPT); Object.assign(SUCCESSION, KEPT_S); });

const read = (html: string) => html.replace(/<[^>]+>/g, ' ').replace(/\s+/g, ' ');
const told = (w: World, type: string) => w.chronicle.filter((e) => e.type === type);
const today = (w: World) => Math.floor(w.t / 24 + 1e-6);
const fleet = (w: World, id: string) => w.ships.filter((s) => s.alive && s.kind === 'merchant' && !s.own && s.factionId === id);
const HOUSES = LED.map((f) => f.id);

/**
 * A sea old enough for charters to be sold (the clock only), its masters in mid-term, every chest full, every
 * house holding two charters — and the drives as given (compact, freesails, saffron, lowwater).
 */
function sea(drives: number[] = [0.9, 0.5, 0.5, 0.1], seed = 11): World {
  const w = createWorld(seed);
  w.t = 24 * (KEPT.from + 3);
  HOUSES.forEach((id, i) => {
    const fs = w.factions[id];
    fs.treasury = 26000;
    fs.charter = 2;
    fs.master!.drive = drives[i];
    fs.master!.until = today(w) + 2000;
  });
  return w;
}

describe('every merchant house has a master', () => {
  it('from the first day — the four houses, and nobody else', () => {
    const w = createWorld(7);
    for (const f of FACTIONS) {
      const led = f.kind === 'merchant' && !f.player;
      expect(!!masterOf(w, f.id), f.id).toBe(led);
    }
    for (const id of HOUSES) {
      const m = masterOf(w, id)!;
      expect(m.name.en).toMatch(/\S+ \S+/);
      expect(m.name.ko.length).toBeGreaterThan(1);
      expect(m.drive).toBeGreaterThanOrEqual(0.05);
      expect(m.drive).toBeLessThanOrEqual(0.95);
      // they have kept their houses some years already, and none makes way before charters may be sold
      expect(yearsKept(w, m)).toBeGreaterThanOrEqual(2);
      expect(m.until).toBeGreaterThanOrEqual(KEPT.from);
      expect(m.until).toBeLessThanOrEqual(KEPT.from + KEPT.first * KEPT.year);
      expect(masterAge(w, m)).toBe(m.age + yearsKept(w, m));
    }
    // …and not all in the same season
    expect(new Set(HOUSES.map((id) => masterOf(w, id)!.until)).size).toBe(HOUSES.length);
  });

  it('read off the world’s seed, not the dice: the same sea has the same masters, another sea others', () => {
    const a = createWorld(7), b = createWorld(7), c = createWorld(8);
    expect(HOUSES.map((id) => masterOf(a, id))).toEqual(HOUSES.map((id) => masterOf(b, id)));
    expect(HOUSES.map((id) => masterOf(a, id)!.name.en)).not.toEqual(HOUSES.map((id) => masterOf(c, id)!.name.en));
    // seating them again changes nothing, and throws no die
    const rng = a.rng, before = serialize(a);
    seatMasters(a);
    expect(a.rng).toBe(rng);
    expect(serialize(a)).toBe(before);
  });

  it('a captain’s drive is taken by the measure of his own house: the house’s usual captain is of two minds', () => {
    for (const f of LED) {
      const usual = { bold: 0.5 + (f.bias.bold ?? 0), greed: 0.5 + (f.bias.greed ?? 0), cunning: 0.5, honor: 0.5, wander: 0.5 };
      expect(driveOf(usual, f.bias)).toBeCloseTo(0.5, 6);
      expect(driveOf({ ...usual, bold: usual.bold + 0.2, greed: usual.greed + 0.1 }, f.bias)).toBeGreaterThan(0.65);
      expect(driveOf({ ...usual, bold: usual.bold - 0.2, greed: usual.greed - 0.1 }, f.bias)).toBeLessThan(0.35);
    }
    expect([temperOf(0.1), temperOf(0.5), temperOf(0.9)]).toEqual([0, 1, 2]);
  });
});

describe('a charter changes hands', () => {
  it('the keenest master buys one off the least keen — the charter, and a ship with it', () => {
    const w = sea();
    const ships = w.ships.filter((s) => s.alive).length;
    const before = { c: fleet(w, 'compact').length, l: fleet(w, 'lowwater').length };
    const gold = w.factions.compact.treasury + w.factions.lowwater.treasury;
    const rng = w.rng;
    dailyMasters(w);
    const [e] = told(w, 'ev.charterSold');
    expect(e).toBeTruthy();
    expect(e.factions).toEqual(['compact', 'lowwater']);
    expect(w.factions.compact.charter).toBe(3);
    expect(w.factions.lowwater.charter).toBe(1);
    // the ship strikes one house's colours and hoists the other's; everything aboard is as it was
    const s = w.ships.find((x) => x.id === e.ships![0])!;
    expect(s.factionId).toBe('compact');
    expect(s.homePortId).toBe(FACTION.compact.homePortId);
    expect(boughtOf(s)).toEqual({ house: 'lowwater', day: today(w) });
    expect(fleet(w, 'compact').length).toBe(before.c + 1);
    expect(fleet(w, 'lowwater').length).toBe(before.l - 1);
    // the sea carries as many ships as before, gold is neither made nor lost, and no die is thrown
    expect(w.ships.filter((x) => x.alive).length).toBe(ships);
    const price = KEPT.price + KEPT.dearer * 2;
    expect(e.data.gold).toBe(price);
    expect(w.factions.compact.treasury).toBe(26000 - price);
    expect(w.factions.compact.treasury + w.factions.lowwater.treasury).toBe(gold);
    expect(w.rng).toBe(rng);
    // the ships each has afloat are told as they now stand (what a reader can count)
    expect(e.data.n).toBe(fleet(w, 'compact').length);
    expect(e.data.m).toBe(fleet(w, 'lowwater').length);
    // …and what each MAY keep has moved by one
    expect(fleetOf(w, 'compact')).toBe(FACTION.compact.crews + 3);
    expect(fleetOf(w, 'lowwater')).toBe(FACTION.lowwater.crews + 1);
  });

  it('nothing but her colours and her home changes aboard the ship that is sold', () => {
    const w = sea();
    const was = new Map(w.ships.map((s) => [s.id, JSON.stringify({ ...s, factionId: 0, homePortId: 0, boughtFrom: 0, log: 0 })]));
    dailyMasters(w);
    const id = told(w, 'ev.charterSold')[0].ships![0];
    for (const s of w.ships) expect(JSON.stringify({ ...s, factionId: 0, homePortId: 0, boughtFrom: 0, log: 0 }), s.id).toBe(was.get(s.id));
    expect(w.ships.find((s) => s.id === id)!.captain.name.en).toBeTruthy();
  });

  it('once, and then not again for a season', () => {
    const w = sea();
    dailyMasters(w);
    dailyMasters(w);
    w.t += 24 * (KEPT.every - 1);
    dailyMasters(w);
    expect(told(w, 'ev.charterSold').length).toBe(1);
    w.t += 24;
    dailyMasters(w);
    expect(told(w, 'ev.charterSold').length).toBe(2);
    // the second is dearer for the charter the buyer already bought
    expect(told(w, 'ev.charterSold')[1].data.gold).toBe(KEPT.price + KEPT.dearer * 3);
  });

  it('masters of like mind do not deal', () => {
    const w = sea([0.6, 0.55, 0.5, 0.5]);
    const before = serialize({ ...w, charters: undefined } as World);
    dailyMasters(w);
    expect(told(w, 'ev.charterSold').length).toBe(0);
    expect(serialize({ ...w, charters: undefined } as World)).toBe(before);
    // (the season passes all the same)
    expect(w.charters!.next).toBe(today(w) + KEPT.every);
  });

  it('no house is sold below the fleet it began with, and none buys beyond `most`', () => {
    const w = sea();
    w.factions.lowwater.charter = 0;
    w.factions.saffron.charter = 0;
    w.factions.freesails.charter = 0;
    const afloat = HOUSES.map((id) => fleet(w, id).length);
    dailyMasters(w);
    // (the keenest master of all, a full chest, three houses far less keen — and nothing to be had of them)
    expect(told(w, 'ev.charterSold').length).toBe(0);
    expect(HOUSES.map((id) => fleet(w, id).length)).toEqual(afloat);
    expect(HOUSES.map((id) => w.factions[id].charter)).toEqual([2, 0, 0, 0]);

    const v = sea();
    v.factions.compact.charter = KEPT.most;
    dailyMasters(v);
    // the Compact has all it may hold: the next keenest buys instead (and only off a house less keen than itself)
    const sold = told(v, 'ev.charterSold');
    expect(sold.every((e) => e.factions![0] !== 'compact')).toBe(true);
    expect(v.factions.compact.charter).toBe(KEPT.most);
  });

  it('a master who cannot pay does not buy — the next keenest may', () => {
    const w = sea([0.9, 0.6, 0.5, 0.1]);
    w.factions.compact.treasury = KEPT.price + KEPT.dearer * 2 + KEPT.keep - 1;
    dailyMasters(w);
    const [e] = told(w, 'ev.charterSold');
    expect(e.factions).toEqual(['freesails', 'lowwater']);
  });

  it('a ship is sold only in harbour with her accounts square: the sale waits for one, and after some days is let go', () => {
    const w = sea();
    for (const s of fleet(w, 'lowwater')) s.debt = 100;
    dailyMasters(w);
    expect(told(w, 'ev.charterSold').length).toBe(0);
    // (it waits: the day is still open)
    expect(w.charters!.next).toBeLessThanOrEqual(today(w));
    const one = fleet(w, 'lowwater')[0];
    one.debt = 0;
    w.t += 24;
    dailyMasters(w);
    expect(told(w, 'ev.charterSold')[0].ships).toEqual([one.id]);

    const v = sea();
    for (const s of fleet(v, 'lowwater')) { s.state = 'sailing'; s.portId = null; }
    dailyMasters(v);
    v.t += 24 * KEPT.wait;
    dailyMasters(v);
    expect(told(v, 'ev.charterSold').length).toBe(0);
    expect(v.charters!.next).toBe(today(v) + KEPT.every);
  });

  it('of the ships that may go, the newest hull goes', () => {
    const w = sea();
    const mine = fleet(w, 'lowwater');
    mine[2].bornT = 24 * 300;
    dailyMasters(w);
    expect(told(w, 'ev.charterSold')[0].ships).toEqual([mine[2].id]);
  });

  it('the player’s ships are never bought or sold — under a house’s flag neither', () => {
    const w = sea();
    const own = grantShip(w, 'lanthe')!;
    joinHouse(w, 'lowwater');
    expect(flagHouse(w)).toBe('lowwater');
    // (she is the newest hull in a Lowwater harbour, in harbour, owing nothing: were she the Kin's she would go)
    own.bornT = w.t;
    const was = JSON.stringify(own);
    dailyMasters(w);
    const [e] = told(w, 'ev.charterSold');
    expect(e.factions).toEqual(['compact', 'lowwater']);
    expect(e.ships).not.toContain(own.id);
    expect(JSON.stringify(own)).toBe(was);
    expect(own.factionId).toBe(OWN_FACTION);
    expect(masterOf(w, OWN_FACTION)).toBeUndefined();
    // what the sale does reach: the house's share is reckoned on the ships under its flag — one fewer now
    const share = flagShare(w, 'lowwater');
    w.t += 24 * KEPT.every;
    dailyMasters(w);
    expect(flagShare(w, 'lowwater')).toBeCloseTo(share - FLAG.share.perShip, 9);
  });

  it('the books of the charters close: what is sold is bought, and what the crown granted stays what it was', () => {
    const w = sea([0.9, 0.7, 0.3, 0.1]);
    for (let i = 0; i < 9; i++) {
      for (const id of HOUSES) w.factions[id].treasury = 40000;
      dailyMasters(w);
      w.t += 24 * KEPT.every;
      expect(HOUSES.reduce((a, id) => a + (w.factions[id].sold ?? 0), 0)).toBe(0);
      for (const id of HOUSES) {
        expect(granted(w.factions[id])).toBe(2);
        expect(w.factions[id].charter).toBeGreaterThanOrEqual(0);
        expect(w.factions[id].charter).toBeLessThanOrEqual(KEPT.most);
        expect(fleet(w, id).length).toBeGreaterThanOrEqual(FACTION[id].crews - 2);
      }
    }
    // the keenest holds all it may, the least keen nothing; eight charters in the sea, as before
    expect(HOUSES.map((id) => w.factions[id].charter)).toEqual([KEPT.most, 3, 0, 0]);
    expect(told(w, 'ev.charterSold').length).toBe(4);
  });

  it('a harbour that steps down takes back what the crown granted, not what the house bought', () => {
    const w = sea();
    // the Compact holds two charters and both are bought: nothing was ever granted it
    w.factions.compact.sold = -2;
    expect(granted(w.factions.compact)).toBe(0);
    demote(w, w.ports.auremar, true);
    expect(w.factions.compact.charter).toBe(2);
    expect(granted(w.factions.compact)).toBe(0);
    // one it was granted goes
    w.factions.compact.sold = -1;
    demote(w, w.ports.auremar, true);
    expect(w.factions.compact.charter).toBe(1);
    expect(granted(w.factions.compact)).toBe(0);
    // …and the crown never pays a house to take a charter (the price is of what was granted, never below one)
    const crew = readFileSync(join(__dirname, '../src/sim/crew.ts'), 'utf8');
    expect(crew).toMatch(/8000 \* \(Math\.max\(0, granted\(fs\)\) \+ 1\)/);
    expect(crew).not.toMatch(/8000 \* \(granted\(fs\) \+ 1\)/);
  });

  it('a charter the crown granted is counted whoever holds it now: selling one does not earn another', () => {
    const w = sea();
    const sum = HOUSES.reduce((a, id) => a + granted(w.factions[id]), 0);
    dailyMasters(w);
    expect(granted(w.factions.compact)).toBe(2);
    expect(granted(w.factions.lowwater)).toBe(2);
    expect(HOUSES.reduce((a, id) => a + granted(w.factions[id]), 0)).toBe(sum);
    // (the old rules of earning a charter ask `granted`, not the charters held)
    const crew = readFileSync(join(__dirname, '../src/sim/crew.ts'), 'utf8');
    const growth = readFileSync(join(__dirname, '../src/sim/growth.ts'), 'utf8');
    expect(crew).toMatch(/granted\(fs\) < 2/);
    expect(crew).not.toMatch(/fs\.charter < 2/);
    expect(growth).toMatch(/granted\(fs\) < CHARTER_MAX/);
  });

  it('the house that comes to keep more ships than any other is told — once', () => {
    const w = sea([0.9, 0.1, 0.5, 0.5]);
    // (compact and freesails began with five ships each: two charters apiece, nobody stands above the rest)
    dailyMasters(w);
    const [e] = told(w, 'ev.houseFirst');
    expect(e.factions).toEqual(['compact']);
    expect(e.data.n).toBe(fleetOf(w, 'compact'));
    w.t += 24 * KEPT.every;
    dailyMasters(w);
    expect(told(w, 'ev.charterSold').length).toBe(2);
    expect(told(w, 'ev.houseFirst').length).toBe(1);
  });

  it('…also when it is a charter its harbour earned it, between one sale and the next — and a house that was first on the first day is not cried', () => {
    const w = sea([0.5, 0.5, 0.5, 0.5]);
    w.factions.saffron.charter = 4;
    dailyMasters(w);
    // (the Circle may keep eight from the start: noted, not news)
    expect(told(w, 'ev.houseFirst').length).toBe(0);
    w.t += 24;
    w.factions.freesails.charter = 4;
    dailyMasters(w);
    const [e] = told(w, 'ev.houseFirst');
    expect(e.factions).toEqual(['freesails', 'saffron']);
    expect(e.data).toMatchObject({ n: 9, had: 1 });
    w.t += 24;
    dailyMasters(w);
    expect(told(w, 'ev.houseFirst').length).toBe(1);
  });
});

describe('a master makes way', () => {
  it('for the latest of the house’s old captains still fit to lead — who brings his own temper', () => {
    const w = sea();
    const fs = w.factions.saffron;
    const old = fs.master!;
    const day = today(w);
    fs.elders = [
      { name: { en: 'Old One', ko: '옛 사람' }, seed: 5, age: 66, day: day - 300, drive: 0.2, ship: { en: 'The First', ko: '첫째호' } },
      { name: { en: 'Late One', ko: '늦은 사람' }, seed: 6, age: 64, day: day - 100, drive: 0.88, ship: { en: 'The Second', ko: '둘째호' } },
    ];
    old.until = day;
    const rng = w.rng;
    dailyMasters(w);
    const m = masterOf(w, 'saffron')!;
    expect(m.name.en).toBe('Late One');
    expect(m.ship!.en).toBe('The Second');
    expect(m.drive).toBe(0.88);
    expect(m.age).toBe(65);
    expect(m.n).toBe(old.n + 1);
    expect(m.since).toBe(day);
    expect(m.until - day).toBeGreaterThanOrEqual(KEPT.term * KEPT.year);
    expect(m.until - day).toBeLessThanOrEqual((KEPT.term + KEPT.span) * KEPT.year);
    // the house remembers the one before, keeps the other old captain in mind, and no die was thrown
    expect(pastMasters(w, 'saffron').map((p) => p.name.en)).toEqual([old.name.en]);
    expect(fs.elders!.map((e) => e.name.en)).toEqual(['Old One']);
    expect(w.rng).toBe(rng);
    const [e] = told(w, 'ev.master');
    expect(e.factions).toEqual(['saffron']);
    expect(e.data).toMatchObject({ old: old.name.en, heir: 'Late One', captain: 1, helm: 'The Second', temper: 2 });
  });

  it('one too old is passed over; with nobody fit, somebody from the counting-house', () => {
    const w = sea();
    const fs = w.factions.saffron;
    const day = today(w);
    fs.elders = [{ name: { en: 'Ancient One', ko: '아주 옛 사람' }, seed: 5, age: 70, day: day - KEPT.year * 6, drive: 0.2, ship: { en: 'The First', ko: '첫째호' } }];
    fs.master!.until = day;
    dailyMasters(w);
    const m = masterOf(w, 'saffron')!;
    expect(m.name.en).not.toBe('Ancient One');
    expect(m.ship).toBeUndefined();
    expect(told(w, 'ev.master')[0].data).toMatchObject({ captain: 0, helm: '' });
    // the same sea would have had the same stranger
    const v = sea();
    v.factions.saffron.master!.until = day;
    dailyMasters(v);
    expect(masterOf(v, 'saffron')).toEqual(m);
  });

  it('a house keeps in mind the captains of its own who come ashore — not the wardens’, not the player’s', () => {
    const w = createWorld(11);
    w.t = 24 * 200;
    const s = fleet(w, 'freesails')[0];
    const old = s.captain;
    old.age = 71;
    old.since = 0;
    dailySuccession(w);
    expect(s.captain).not.toBe(old);
    const kept = w.factions.freesails.elders!;
    expect(kept.length).toBe(1);
    expect(kept[0]).toMatchObject({ name: old.name, seed: old.portraitSeed, ship: s.name, day: 200 });
    expect(kept[0].drive).toBe(driveOf(old.traits, FACTION.freesails.bias));
    // a captain who came with a bought ship learned the trade under her old house, and is measured by it
    const bought = fleet(w, 'saffron')[0];
    const cap = bought.captain;
    cap.since = 0;
    cap.age = 71;
    bought.factionId = 'lowwater';
    bought.boughtFrom = { house: 'saffron', day: 150 };
    dailySuccession(w);
    const mine = w.factions.lowwater.elders!.find((e) => e.name.en === cap.name.en)!;
    expect(mine.drive).toBe(driveOf(cap.traits, FACTION.saffron.bias));
    expect(mine.drive).not.toBe(driveOf(cap.traits, FACTION.lowwater.bias));
    // …but the mate who took her after the sale is the new house's own
    const mate = bought.captain;
    mate.age = 71;
    mate.since = 160;
    w.t += 24 * SUCCESSION.serve;
    dailySuccession(w);
    const next = w.factions.lowwater.elders!.find((e) => e.name.en === mate.name.en)!;
    expect(next.drive).toBe(driveOf(mate.traits, FACTION.lowwater.bias));
    // the wardens have no master to want
    const cutter = w.ships.find((x) => x.kind === 'warden')!;
    cameAshore(w, cutter, cutter.captain);
    expect(w.factions.wardens.elders).toBeUndefined();
    // and only the last few are kept
    for (let i = 0; i < 5; i++) cameAshore(w, s, { ...old, name: { en: `Cap ${i}`, ko: `선장 ${i}` } });
    expect(kept.length).toBe(KEPT.elders);
    expect(w.factions.freesails.elders).toBe(kept);
    expect(kept[kept.length - 1].name.en).toBe('Cap 4');
  });

  it('a master grows older with the years of keeping the house', () => {
    const w = sea();
    const m = masterOf(w, 'compact')!;
    const age = masterAge(w, m), years = yearsKept(w, m);
    w.t += 24 * KEPT.year * 3;
    expect(masterAge(w, m)).toBe(age + 3);
    expect(yearsKept(w, m)).toBe(years + 3);
  });
});

describe('what it must not touch', () => {
  it('nothing happens before day `from`: not a master, not a charter, not a letter of the save', () => {
    const w = sea();
    w.t = 24 * (KEPT.from - 1);
    for (const id of HOUSES) w.factions[id].master!.until = 0;
    const before = serialize(w);
    dailyMasters(w);
    expect(serialize(w)).toBe(before);
  });

  it('with the rule off the houses have no history: no master makes way, no charter is sold', () => {
    MASTER.year = 0;
    const w = sea();
    for (const id of HOUSES) w.factions[id].master!.until = 0;
    const before = serialize(w);
    dailyMasters(w);
    w.t += 24 * 500;
    dailyMasters(w);
    expect(serialize({ ...w, t: 0 } as World)).toBe(serialize({ ...(JSON.parse(before) as World), t: 0 } as World));
  });

  it('a young sea is die for die the sea it was', () => {
    const on = createWorld(23);
    MASTER.year = 0;
    const off = createWorld(23);
    Object.assign(MASTER, KEPT);
    advance(on, 24 * 12);
    MASTER.year = 0;
    advance(off, 24 * 12);
    expect(serialize(on)).toBe(serialize(off));
  });

  it('…but for the old captains a house keeps in mind: a retirement before day `from` writes that list and nothing else', () => {
    const make = () => {
      const w = createWorld(23);
      w.t = 24 * 200;
      const s = fleet(w, 'saffron')[0];
      s.captain.age = 71;
      s.captain.since = 0;
      return w;
    };
    const on = make();
    dailySuccession(on);
    dailyMasters(on);
    MASTER.year = 0;
    const off = make();
    dailySuccession(off);
    dailyMasters(off);
    expect(on.factions.saffron.elders!.length).toBe(1);
    expect(off.factions.saffron.elders).toBeUndefined();
    expect(on.rng).toBe(off.rng);
    expect(on.nextId).toBe(off.nextId);
    delete on.factions.saffron.elders;
    expect(serialize(on)).toBe(serialize(off));
  });

  it('it runs as the very last thing of the day, in the day’s own reckoning', () => {
    const sim = readFileSync(join(__dirname, '../src/sim/sim.ts'), 'utf8');
    expect(sim.indexOf('dailyMasters(w);')).toBeGreaterThan(sim.indexOf('dailyInfamy(w);'));
    expect(sim.indexOf('dailyMasters(w);')).toBeLessThan(sim.indexOf('// --- close the day'));
    // …and a sale does happen on a sea that is simply let run
    const w = sea();
    w.t = 24 * (KEPT.from + 3) - 0.5;
    // (the ships put out the moment the clock is let run: the sale waits for one to lie in harbour again)
    for (let d = 0; d < KEPT.wait && !told(w, 'ev.charterSold').length; d++) advance(w, 24);
    expect(told(w, 'ev.charterSold').length).toBe(1);
  });

  it('the masters, the old captains, the sales and the ship’s old house are written and read in master.ts and nowhere else in the simulation', () => {
    const dir = join(__dirname, '../src/sim');
    for (const f of readdirSync(dir)) {
      if (!f.endsWith('.ts') || f === 'master.ts' || f === 'types.ts') continue;
      const code = readFileSync(join(dir, f), 'utf8').split('\n').filter((l) => !/^\s*(\/\/|\*|\/\*)/.test(l)).join('\n');
      expect(code, f).not.toMatch(/\.(master|elders|past|sold|boughtFrom|charters)\b/);
    }
  });

  it('the screen only reads: the house’s panel and the almanac’s line leave the save as it was', () => {
    const w = sea();
    dailyMasters(w);
    bindWorld(w);
    const before = serialize(w);
    for (const id of HOUSES) { masterHtml(w, id); masterChip(w, id); inspectorHtml(w, { kind: 'faction', id }, false); }
    expect(serialize(w)).toBe(before);
  });
});

describe('a world from before houses had masters', () => {
  const older = (w: World) => {
    const o = JSON.parse(serialize(w)) as World;
    o.version = 25;
    for (const id of Object.keys(o.factions)) { delete o.factions[id].master; delete o.factions[id].elders; delete o.factions[id].past; delete o.factions[id].sold; }
    delete o.charters;
    return JSON.stringify(o);
  };

  it('opens as it was, with masters seated — and the first charter may change hands a season on', () => {
    const src = createWorld(31);
    src.t = 24 * 900;
    const w = deserialize(older(src))!;
    expect(w.version).toBe(SAVE_VERSION);
    for (const id of HOUSES) {
      const m = masterOf(w, id)!;
      expect(m).toBeTruthy();
      expect(m.until).toBeGreaterThanOrEqual(900);
      expect(m.since).toBeLessThan(900);
    }
    expect(w.charters).toEqual({ next: 900 + KEPT.every });
    expect(w.ships.length).toBe(src.ships.length);
    // nothing is sold the day it is opened
    for (const id of HOUSES) { w.factions[id].charter = 2; w.factions[id].treasury = 26000; }
    w.factions.compact.master!.drive = 0.9;
    w.factions.lowwater.master!.drive = 0.1;
    dailyMasters(w);
    expect(told(w, 'ev.charterSold').length).toBe(0);
  });

  it('with the rule off, and however old: masters are seated all the same, and nothing ever moves', () => {
    MASTER.year = 0;
    const src = createWorld(31);
    src.t = 24 * 2400;
    const w = deserialize(older(src))!;
    expect(HOUSES.every((id) => !!masterOf(w, id))).toBe(true);
    for (const id of HOUSES) {
      const m = masterOf(w, id)!;
      expect(m.until).toBeGreaterThanOrEqual(2400);
      expect(Number.isFinite(masterAge(w, m))).toBe(true);
    }
    const before = serialize(w);
    dailyMasters(w);
    expect(serialize(w)).toBe(before);
  });

  it('a young one too: masters seated, and nothing set in motion', () => {
    const src = createWorld(31);
    const w = deserialize(older(src))!;
    expect(HOUSES.every((id) => !!masterOf(w, id))).toBe(true);
    expect(w.charters).toBeUndefined();
  });

  it('masters, old captains and a bought ship are kept through a save', () => {
    const w = sea();
    dailyMasters(w);
    const back = deserialize(serialize(w))!;
    expect(HOUSES.map((id) => masterOf(back, id))).toEqual(HOUSES.map((id) => masterOf(w, id)));
    expect(back.charters).toEqual(w.charters);
    expect(back.ships.filter((s) => boughtOf(s)).length).toBe(1);
  });
});

describe('what the player is told', () => {
  it('the chronicle tells a new master, a sale and the house that passes the rest, in both tongues', () => {
    const w = sea([0.9, 0.1, 0.5, 0.5]);
    const day = today(w);
    w.factions.saffron.elders = [{ name: { en: 'Late One', ko: '늦은 사람' }, seed: 6, age: 64, day: day - 100, drive: 0.88, ship: { en: 'The Second', ko: '둘째호' } }];
    w.factions.saffron.master!.until = day;
    w.factions.lowwater.master!.until = day;
    dailyMasters(w);
    bindWorld(w);
    for (const lang of ['ko', 'en'] as const) {
      setLang(lang);
      const said = ['ev.master', 'ev.charterSold', 'ev.houseFirst'].flatMap((type) => told(w, type).map((e) => read(eventHtml(e))));
      expect(said.length).toBe(4);
      for (const s of said) {
        expect(s, s).not.toMatch(/[{}[\]]/);
        expect(s, s).not.toMatch(/undefined|NaN/);
      }
      const captain = said.find((s) => s.includes(lang === 'ko' ? '늦은 사람' : 'Late One'))!;
      expect(captain).toContain(lang === 'ko' ? '둘째호' : 'The Second');
      expect(captain).toContain(lang === 'ko' ? '야심 찬 상단주' : 'an ambitious master');
      const clerk = said.find((s) => s.includes(lang === 'ko' ? '회계실' : 'counting-room'))!;
      expect(clerk).toBeTruthy();
    }
    setLang('ko');
  });

  it('a house that rises above another names it; one that rises where none stood first does not', () => {
    const w = sea([0.9, 0.1, 0.5, 0.5]);
    dailyMasters(w);
    // the Free Sails' new master buys all the way back past the Compact
    w.factions.compact.master!.drive = 0.1;
    w.factions.freesails.master!.drive = 0.9;
    for (let i = 0; i < 4; i++) { w.t += 24 * KEPT.every; w.factions.freesails.treasury = 30000; dailyMasters(w); }
    const firsts = told(w, 'ev.houseFirst');
    expect(firsts.map((e) => e.factions)).toEqual([['compact'], ['freesails', 'compact']]);
    bindWorld(w);
    setLang('en');
    expect(read(eventHtml(firsts[0]))).not.toMatch(/the place was/);
    expect(read(eventHtml(firsts[1]))).toMatch(/the place was/);
    setLang('ko');
  });

  it('the house’s panel shows who leads it, what that means, and the ships it may keep', () => {
    const w = sea();
    dailyMasters(w);
    bindWorld(w);
    for (const lang of ['ko', 'en'] as const) {
      setLang(lang);
      const dict = lang === 'ko' ? ko : en;
      for (const id of HOUSES) {
        const m = masterOf(w, id)!;
        const page = read(inspectorHtml(w, { kind: 'faction', id }, false));
        expect(page).toContain(m.name[lang]);
        expect(page.toLowerCase()).toContain(dict['fac.master.temper.' + temperOf(m.drive)].toLowerCase());
        expect(page, page).not.toMatch(/\{\w+\}|\[[^\]]*\/[^\]]*\]|undefined|NaN/);
        expect(read(masterChip(w, id))).toContain(m.name[lang]);
      }
      // the Compact began with five and now holds three charters
      const compact = read(masterHtml(w, 'compact'));
      expect(compact).toContain(String(fleetOf(w, 'compact')));
      expect(compact).toContain(String(KEPT.most));
      // whom it would deal with is said as the four stand: far keener than the Kin (0.9 against 0.1), who say the same of it
      expect(compact).toContain(read(dict['fac.master.buys']).split('{houses}')[0].trim().slice(0, 6));
      expect(read(masterHtml(w, 'compact'))).toContain(lang === 'ko' ? '낮은물 일가' : 'Lowwater Kin');
      expect(read(masterHtml(w, 'lowwater'))).toContain(lang === 'ko' ? '금빛 맹약' : 'Gilded Compact');
      // the two of like mind (0.5 and 0.5) do not name each other
      const peers = /<p class="note">(.*?)<\/p>/g;
      const notes = [...masterHtml(w, 'freesails').matchAll(peers)].map((x) => read(x[1])).slice(0, 2).join(' ');
      expect(notes).not.toContain(lang === 'ko' ? '사프란 회' : 'Saffron Circle');
      // the player's own page has no master
      expect(masterHtml(w, OWN_FACTION)).toBe('');
      // the ship that was sold says whose she was
      const s = w.ships.find((x) => boughtOf(x))!;
      const ship = read(inspectorHtml(w, { kind: 'ship', id: s.id }, false));
      expect(ship).toContain(lang === 'ko' ? '사 온 배' : 'Bought by');
      // (both houses are named, as links, and nothing of the markup shows)
      const line = /<p class="note bought">(.*?)<\/p>/.exec(inspectorHtml(w, { kind: 'ship', id: s.id }, false))![1];
      expect((line.match(/data-sel="faction:/g) ?? []).length).toBe(2);
      expect(read(line), line).not.toMatch(/[<>"{}[\]]|&lt;/);
      expect(read(line)).toContain(lang === 'ko' ? '금빛 맹약' : 'Gilded Compact');
      expect(read(line)).toContain(lang === 'ko' ? '낮은물 일가' : 'Lowwater Kin');
    }
    setLang('ko');
  });

  it('the panel says what the rule does, not what the names of the tempers suggest', () => {
    setLang('en');
    // four "cautious masters": the keenest of them buys all the same, and its panel says so
    const w = sea([0.34, 0.3, 0.2, 0.1]);
    bindWorld(w);
    expect(read(masterHtml(w, 'compact'))).toContain('A cautious master');
    expect(read(masterHtml(w, 'compact'))).toMatch(/may buy/);
    dailyMasters(w);
    expect(told(w, 'ev.charterSold')[0].factions).toEqual(['compact', 'lowwater']);
    // four near one another: nobody to deal with, and nothing is sold
    const v = sea([0.5, 0.45, 0.55, 0.5]);
    bindWorld(v);
    for (const id of HOUSES) expect(read(masterHtml(v, id))).toMatch(/nobody to buy from or sell to/);
    dailyMasters(v);
    expect(told(v, 'ev.charterSold').length).toBe(0);
    // a master in the second year is "a year" at the head, not "1 years"
    const m = masterOf(v, 'compact')!;
    m.since = today(v) - KEPT.year;
    expect(read(masterHtml(v, 'compact'))).toContain('a year at the head');
    expect(read(masterHtml(v, 'compact'))).not.toMatch(/\b1 years/);
    // a house that holds more than `most` (its harbour earned it one on top) is told with the number it holds
    v.factions.compact.charter = KEPT.most + 1;
    expect(read(masterHtml(v, 'compact'))).toContain(`holds ${KEPT.most + 1} charters`);
    // a ship that was bought and has since turned pirate is no house's purchase
    dailyMasters(w);
    const s = w.ships.find((x) => boughtOf(x))!;
    expect(inspectorHtml(w, { kind: 'ship', id: s.id }, false)).toContain('note bought');
    s.kind = 'pirate';
    s.factionId = 'gulls';
    s.merchant = undefined;
    expect(inspectorHtml(w, { kind: 'ship', id: s.id }, false)).not.toContain('note bought');
    setLang('ko');
  });

  it('the words hold to the rule’s own numbers, and call no captain or master “he”', () => {
    // "up to twice a year", "before the sea's sixth year"
    expect(MASTER.year / MASTER.every).toBe(2);
    expect(Math.floor(MASTER.from / MASTER.year) + 1).toBe(6);
    expect(ko['fac.master.rule']).toContain('두 번까지');
    expect(en['fac.master.rule']).toContain('twice a year');
    expect(ko['news.masters.how']).toContain('여섯 해째');
    expect(en['news.masters.how']).toContain('sixth year');
    for (const [k, v] of Object.entries(en)) {
      if (!/^(fac\.master|fac\.past|fac\.fleet|ev\.master|ev\.charterSold|ev\.houseFirst|master\.|news\.masters|insp\.bought)/.test(k)) continue;
      expect(v, k).not.toMatch(/\b(he|him|his|He|His)\b/);
      expect(ko[k], k).toBeTruthy();
    }
  });

  it('“meanwhile on the sea” counts a new master and a house passing the rest among the sea’s news', () => {
    const w = sea([0.9, 0.1, 0.5, 0.5]);
    const since = w.t - 1;
    w.factions.saffron.master!.until = today(w);
    dailyMasters(w);
    const news = seaEvents(w, since, w.t + 1);
    const kinds = [...news.open, ...news.rest].map((e) => e.type);
    expect(kinds).toContain('ev.master');
    expect(kinds).toContain('ev.houseFirst');
  });

  it('the game says what is new', () => {
    const item = NEWS[NEWS.length - 1];
    expect(item.id).toBe('masters');
    expect(item.n).toBe(NEWS[NEWS.length - 2].n + 1);
    for (const dict of [ko, en]) {
      expect(dict['news.masters']).toBeTruthy();
      expect(dict['news.masters.how']).toContain('{master}');
      expect(dict['news.masters.how']).not.toMatch(/선단|fleet/i);
    }
  });

  it('the drives are listed keenest first', () => {
    const w = sea([0.3, 0.9, 0.5, 0.1]);
    expect(drivesOf(w).map((d) => d.id)).toEqual(['freesails', 'saffron', 'compact', 'lowwater']);
  });
});
