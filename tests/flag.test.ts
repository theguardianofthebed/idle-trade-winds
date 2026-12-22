// The flag over the player's ships: a merchant house's to begin with, their own once three ships are afloat.
// What the flag does is decided in sim/flag.ts and nowhere else; these tests hold it to its promises.
import { readFileSync, readdirSync } from 'node:fs';
import { afterEach, describe, expect, it } from 'vitest';
import { FACTION, OWN_FACTION, PORT, PORTS } from '../src/sim/data';
import { resolveRaid } from '../src/sim/combat';
import { plainDues, tariffFor } from '../src/sim/economy';
import {
  FLAG, FLAG_HOUSES, canFound, canJoin, duesOf, edgeOf, flagCount, flagHouse, flagShare, flagShips, flagWait, fleetDues, fleetName, foundFleet, hasFlag,
  houseHomes, houseShare, joinHouse, kinHarbour, knownAs, nameFleet, standingOf,
} from '../src/sim/flag';
import { ownShips, purse, sponsor, sponsorCost } from '../src/sim/fleet';
import { merchantArrive, tradeOutlook } from '../src/sim/merchants';
import { PATRON, patronEdge, patronGain, patronStep } from '../src/sim/patron';
import { stepPirate } from '../src/sim/pirates';
import { rand } from '../src/sim/rng';
import { deserialize, serialize } from '../src/sim/save';
import { advance } from '../src/sim/sim';
import { SAVE_VERSION, createWorld } from '../src/sim/world';
import { grantShip } from '../scripts/grant';
import type { Ship, World } from '../src/sim/types';
import { firstFlagHtml, flagChooserHtml, flagHtml, foundBlocks, foundingOpen } from '../src/ui/flag';
import { fleetDockHtml, keeperHtml, newFleetUi, portFleetHtml } from '../src/ui/fleet';
import { bindWorld, eventHtml, factionName, setLang } from '../src/ui/i18n';
import { inspectorHtml } from '../src/ui/inspector';
import { en } from '../src/ui/lang/en';
import { ko } from '../src/ui/lang/ko';

/** a world with so many of the player's ships afloat (each hull paid for exactly) and, if named, a house's flag over them */
function fleet(n: number, house: string | null = null, seed = 7): { w: World; ships: Ship[] } {
  const w = createWorld(seed);
  advance(w, 24 * 2);
  if (house) expect(joinHouse(w, house)).toBe(true);
  const homes = ['auremar', 'tidewick', 'corran', 'saffron', 'mistral'];
  const ships = Array.from({ length: n }, (_, i) => grantShip(w, homes[i % homes.length])!);
  return { w, ships };
}
const twin = (w: World) => deserialize(serialize(w))!;
const days = (w: World, n: number) => { w.t += 24 * n; };
const read = (html: string) => html.replace(/<[^>]*>/g, '');
/** no key or placeholder left unfilled (tags become spaces, so that the end of one sentence does not run into the next) */
const whole = (html: string) => expect(html.replace(/<[^>]*>/g, ' ')).not.toMatch(/\{\w+\}|(?:ev|own|flag|why)\.[a-z]+[.\w]*/i);

afterEach(() => setLang('ko'));

describe('the flag over the player’s ships', () => {
  it('a new world has no flag; the houses to choose from are the four merchant houses, each with its home harbours', () => {
    const w = createWorld(3);
    expect(w.player.flag).toEqual({ house: null, founded: false, since: 0, dues: 0, gain: 0 });
    expect(hasFlag(w)).toBe(false);
    expect(flagHouse(w)).toBeNull();
    expect(FLAG_HOUSES.map((f) => f.id).sort()).toEqual(['compact', 'freesails', 'lowwater', 'saffron']);
    for (const f of FLAG_HOUSES) {
      expect(f.kind).toBe('merchant');
      expect(f.player).toBeFalsy();
      expect(houseHomes(f.id)).toContain(f.homePortId);
    }
    expect(houseHomes('lowwater').length).toBeGreaterThan(1); // (the village kin are at home in several small harbours)
    // not the pirates' colours, nor the wardens', nor a flag that does not exist
    for (const id of ['gulls', 'lanterns', 'wardens', OWN_FACTION, 'nobody', '']) {
      expect(canJoin(w, id)).toEqual({ ok: false, why: 'flag.badHouse' });
      expect(joinHouse(w, id)).toBe(false);
    }
    expect(hasFlag(w)).toBe(false);
  });

  it('the first flag is chosen freely and may be changed once at once; after that a flag holds for a month', () => {
    const { w } = fleet(1);
    expect(joinHouse(w, 'saffron')).toBe(true);
    expect(flagHouse(w)).toBe('saffron');
    expect(hasFlag(w)).toBe(true);
    expect(flagWait(w)).toBe(0);
    expect(canJoin(w, 'saffron')).toEqual({ ok: false, why: 'flag.already' });
    // chosen in haste: once more, at once
    expect(joinHouse(w, 'lowwater')).toBe(true);
    expect(flagHouse(w)).toBe('lowwater');
    expect(flagWait(w)).toBe(FLAG.changeDays);
    expect(canJoin(w, 'compact')).toEqual({ ok: false, why: 'flag.tooSoon' });
    expect(joinHouse(w, 'compact')).toBe(false);
    days(w, FLAG.changeDays - 1);
    expect(flagWait(w)).toBe(1);
    expect(joinHouse(w, 'compact')).toBe(false);
    days(w, 1);
    expect(flagWait(w)).toBe(0);
    expect(joinHouse(w, 'compact')).toBe(true);
    expect(flagHouse(w)).toBe('compact');
    // the change is told in the chronicle, as the player's doing, naming both the fleet and the house
    const told = w.chronicle.filter((e) => e.type === 'ev.own.join');
    expect(told.length).toBe(3);
    expect(told[2].factions).toEqual([OWN_FACTION, 'compact']);
    expect(told[2].tag).toBe('player');
  });

  it('under a house’s flag the ships stay the player’s own: their house, their purse, their patronage', () => {
    const { w, ships } = fleet(2, 'freesails');
    for (const s of ships) {
      expect(s.factionId).toBe(OWN_FACTION);
      expect(knownAs(w, s)).toBe('freesails');
    }
    expect(ownShips(w).length).toBe(2);
    // a ship of the house itself, and any other, is known by its own house
    const theirs = w.ships.find((s) => s.alive && s.factionId === 'compact')!;
    expect(knownAs(w, theirs)).toBe('compact');
    // the gift of a patron is the player's fleet's, not the house's
    w.factions[OWN_FACTION].treasury += sponsorCost(w, 'corran');
    expect(sponsor(w, 'corran')).toBe(true);
    expect(patronStep(w.ports.corran, OWN_FACTION)).toBe(1);
    expect(patronStep(w.ports.corran, 'freesails')).toBe(0);
    expect(duesOf(w, w.ports.corran, ships[0])).toBe(0);
  });

  it('the house’s name: a harbour asks the dues it would ask of the house — never more than of the ship’s own name', () => {
    const { w, ships } = fleet(1, 'compact');
    const s = ships[0];
    const port = w.ports.tidewick;
    port.treasury = 0; // (a poor harbour asks its full dues)
    port.standing[OWN_FACTION] = 0;
    port.standing.compact = 50;
    expect(plainDues(port, 'compact')).toBeLessThan(plainDues(port, OWN_FACTION));
    expect(duesOf(w, port, s)).toBe(plainDues(port, 'compact'));
    expect(standingOf(w, port, s)).toBe(50);
    // a house in disgrace there does not drag the ship down: it is asked what its own name is asked
    port.standing.compact = -60;
    expect(duesOf(w, port, s)).toBe(plainDues(port, OWN_FACTION));
    expect(standingOf(w, port, s)).toBe(0);
    // and a ship that flies no house's flag has only its own name — everything is as it was before there were flags
    const lone = fleet(1).w;
    const mine = ownShips(lone)[0];
    lone.ports.tidewick.treasury = 0;
    lone.ports.tidewick.standing.compact = 50;
    lone.ports.tidewick.standing[OWN_FACTION] = 7;
    for (let k = 0; k < 12 && patronStep(lone.ports.corran, OWN_FACTION) < 2; k++) { lone.factions[OWN_FACTION].treasury += sponsorCost(lone, 'corran'); sponsor(lone, 'corran'); }
    for (const p of PORTS) {
      const port = lone.ports[p.id];
      if (!port) continue;
      expect(duesOf(lone, port, mine)).toBe(tariffFor(port, OWN_FACTION));
      expect(fleetDues(lone, port)).toBe(tariffFor(port, OWN_FACTION));
      expect(standingOf(lone, port, mine)).toBe(port.standing[OWN_FACTION] ?? 0);
      expect(edgeOf(lone, port, mine)).toBe(patronEdge(port, OWN_FACTION));
    }
    // (and so is every ship that is not the player's, whatever flag the player flies)
    const theirs = w.ships.find((x) => x.alive && x.factionId === 'saffron')!;
    expect(duesOf(w, port, theirs)).toBe(tariffFor(port, 'saffron'));
    expect(standingOf(w, port, theirs)).toBe(port.standing.saffron ?? 0);
    // the harbour's panel is told what the fleet's ships are asked there now
    port.standing.compact = 50;
    expect(fleetDues(w, port)).toBe(plainDues(port, 'compact'));
  });

  it('kin at the house’s home harbours: kin’s price there and nowhere else; a patron’s better price is not lost', () => {
    const { w, ships } = fleet(1, 'lowwater');
    const s = ships[0];
    for (const p of PORTS) {
      if (!w.ports[p.id]) continue;
      const home = p.homeFaction === 'lowwater';
      expect(kinHarbour(w, s, p.id)).toBe(home);
      expect(edgeOf(w, w.ports[p.id], s)).toBe(home ? FLAG.edge : 0);
    }
    // the first seat of a patron is worth more than kin's price, and is what the ship then gets
    expect(PATRON.edge[3]).toBeGreaterThan(FLAG.edge);
    const home = houseHomes('lowwater')[0];
    for (let k = 0; k < 12 && patronStep(w.ports[home], OWN_FACTION) < 3; k++) { w.factions[OWN_FACTION].treasury += sponsorCost(w, home); sponsor(w, home); }
    expect(edgeOf(w, w.ports[home], s)).toBe(PATRON.edge[3]);
    // a ship of another house, and one of the player's under no house's flag, is nobody's kin
    const other = w.ships.find((x) => x.alive && x.factionId === 'compact')!;
    expect(kinHarbour(w, other, 'auremar')).toBe(false);
    expect(kinHarbour(fleet(1).w, fleet(1).ships[0], 'auremar')).toBe(false);
  });

  it('a call at a home harbour: the hull is mended at half the price, the sale is at kin’s price, and the ledger says what it came to', () => {
    const call = (house: string | null) => {
      const { w, ships } = fleet(1, house, 11);
      const s = ships[0];
      const port = w.ports.auremar;
      port.standing[OWN_FACTION] = port.standing.compact = 0;
      s.hull = 50;
      s.gold = 1200; // (enough to mend it all, and too little for the call to leave a surplus that goes on to the purse)
      s.cargo = { spice: 30 };
      s.merchant!.trip = { from: 'saffron', to: 'auremar', startT: w.t - 30, expected: 100, spent: 100, goods: { spice: 30 }, incident: false };
      const before = s.gold;
      merchantArrive(w, s, 'auremar');
      return { w, s, got: s.gold - before, hull: s.hull, rest: s.busyUntil - w.t };
    };
    const plain = call(null);
    const kin = call('compact');
    const away = call('saffron'); // (under a flag, but this is not that house's harbour)
    expect(kin.hull).toBe(plain.hull); // (all had the coin to mend all there was to mend)
    expect(kin.got).toBeGreaterThan(plain.got);
    // the mending: 2.2 gold a point elsewhere, half of that for kin — and half the time on the slip
    const mended = kin.hull - 50;
    expect(mended).toBeGreaterThan(20);
    // (the same dice were thrown for the length of the stay, so what differs is the time on the slip)
    expect(plain.rest - kin.rest).toBeCloseTo(mended * 0.22 * (1 - FLAG.repair), 6);
    expect(away.rest).toBeCloseTo(plain.rest, 6);
    // the crew rests as at home (this ship's own home is Auremar in every case here, so compare a call elsewhere)
    // the ledger holds exactly: the cheaper mending, and kin's price on what was sold
    const sold = (x: typeof kin) => x.got + (x.hull - 50) * 2.2 * (x === kin ? FLAG.repair : 1);
    expect(sold(kin)).toBeGreaterThan(sold(plain));
    expect(kin.w.player.flag.gain).toBeGreaterThan(mended * 2.2 * (1 - FLAG.repair) + 1);
    expect(away.w.player.flag.gain).toBe(0); // (the same welcome for both names here, and no kin: nothing to write down)
    expect(kin.w.player.flag.gain).toBeGreaterThan(0);
    expect(plain.w.player.flag.gain).toBe(0);
    // the ledger says what the flag came to on the call: all but the tithe on it is in the ship's chest
    const more = kin.got - plain.got;
    expect(more).toBeLessThanOrEqual(kin.w.player.flag.gain + 1e-6);
    expect(more).toBeGreaterThan(kin.w.player.flag.gain * 0.8);
    // …and the house took its share of the voyage's profit out of what the purse would have had
    expect(kin.w.player.flag.dues).toBeGreaterThan(0);
    expect(purse(kin.w) + kin.w.player.flag.dues).toBeGreaterThan(purse(plain.w));
    expect(kin.w.factions.compact.treasury - plain.w.factions.compact.treasury).toBeCloseTo(kin.w.player.flag.dues);
  });

  it('a profitable voyage: the tithe is the same twelfth-and-a-bit as ever, and the house’s share comes out of it', () => {
    // the same call at a harbour that is no kin's and where both names are as welcome: the sale is the same to the coin
    const call = (house: string | null) => {
      const { w, ships } = fleet(1, house, 11);
      const s = ships[0];
      const port = w.ports.corran;
      port.standing[OWN_FACTION] = port.standing.saffron = 0;
      s.cargo = { spice: 30 };
      s.gold = 300;
      s.merchant!.trip = { from: 'saffron', to: 'corran', startT: w.t - 30, expected: 100, spent: 100, goods: { spice: 30 }, incident: false };
      merchantArrive(w, s, 'corran');
      return { w, s, chest: w.factions.saffron.treasury };
    };
    const plain = call(null);
    const flag = call('saffron');
    const tithe = purse(plain.w);
    expect(tithe).toBeGreaterThan(10);
    expect(plain.s.own!.paid).toBeCloseTo(tithe);
    expect(flag.s.gold).toBeCloseTo(plain.s.gold); // the ship's own chest is not touched by the share
    const dues = flag.w.player.flag.dues;
    expect(dues).toBeCloseTo((tithe / 0.12) * flagShare(flag.w, 'saffron'));
    // the house has the share, and the purse has the tithe less the share — no gold made, none lost
    expect(purse(flag.w)).toBeCloseTo(tithe - dues);
    expect(flag.s.own!.paid).toBeCloseTo(tithe - dues);
    expect(flag.chest - plain.chest).toBeCloseTo(dues);
    expect(flag.w.player.flag.gain).toBe(0);
  });

  it('the dues the flag spares are written in the flag’s ledger — and not there where the fleet is the harbour’s patron', () => {
    const call = (patron: boolean) => {
      const { w, ships } = fleet(1, 'compact', 11);
      const s = ships[0];
      const port = w.ports.corran; // (no home of the Compact's)
      if (patron) for (let k = 0; k < 4 && patronStep(port, OWN_FACTION) < 1; k++) { w.factions[OWN_FACTION].treasury += sponsorCost(w, 'corran'); sponsor(w, 'corran'); }
      port.treasury = 0; // (a poor harbour asks its full dues)
      port.standing[OWN_FACTION] = 0;
      port.standing.compact = 50;
      s.cargo = { spice: 30 };
      s.merchant!.trip = { from: 'saffron', to: 'corran', startT: w.t - 30, expected: 100, spent: 100, goods: { spice: 30 }, incident: false };
      // (what each name would be asked, as the harbour stands when the ship comes in)
      const before = { book: patronGain(port, OWN_FACTION), chest: port.treasury, mine: plainDues(port, OWN_FACTION), theirs: plainDues(port, 'compact') };
      merchantArrive(w, s, 'corran');
      return { w, port, taxed: port.treasury - before.chest, book: patronGain(port, OWN_FACTION) - before.book, mine: before.mine, theirs: before.theirs };
    };
    const kin = call(false);
    expect(kin.mine).toBeGreaterThan(kin.theirs);
    expect(kin.taxed).toBeGreaterThan(0); // the house's dues were paid…
    // …and the difference to what the ship's own name would have been asked is in the ledger
    expect(kin.w.player.flag.gain).toBeCloseTo((kin.taxed / kin.theirs) * (kin.mine - kin.theirs), 4);
    expect(kin.book).toBe(0);
    // a patron's ships are asked nothing: that is the patronage's doing, and it is written in the harbour's book only
    const pat = call(true);
    expect(pat.taxed).toBe(0);
    expect(pat.book).toBeGreaterThan(0);
    expect(pat.w.player.flag.gain).toBe(0);
  });

  it('kin’s price holds when buying too, and the crew of a ship from elsewhere rests at the house’s harbour as at home', () => {
    const load = (house: string | null) => {
      const { w, ships } = fleet(2, house, 11);
      const s = ships[1]; // (launched at Tidewick: Auremar is not its own home)
      expect(s.homePortId).toBe('tidewick');
      s.state = 'docked';
      s.portId = 'auremar';
      s.pos = { ...PORT.auremar.dock };
      s.gold = 5000;
      s.cargo = {};
      s.morale = 0.5;
      const m = s.merchant!;
      m.trip = { from: 'tidewick', to: 'auremar', startT: w.t - 30, expected: 0, spent: 0, goods: {}, incident: false };
      merchantArrive(w, s, 'auremar');
      const rested = s.morale;
      const gain = w.player.flag.gain;
      const out = tradeOutlook(w, s).find((o) => o.port === 'saffron')!;
      return { w, s, rested, gain, profit: out.profit ?? 0 };
    };
    const plain = load(null);
    const kin = load('compact');
    expect(kin.rested - plain.rested).toBeCloseTo(0.06); // 0.10 at home, 0.04 elsewhere
    // the captain reckons a cargo bought here at kin's price as worth more
    expect(plain.profit).toBeGreaterThan(0);
    expect(kin.profit).toBeGreaterThan(plain.profit);
    // and the reason is given when the captain weighs a road to the house's harbour
    const back = fleet(1, 'compact', 11);
    const b = back.ships[0];
    back.w.t += 2;
    b.state = 'docked'; b.portId = 'corran'; b.pos = { ...PORT.corran.dock }; b.busyUntil = 0;
    advance(back.w, 1);
    const seen = JSON.stringify(b.decision ?? {});
    const lone = fleet(1, null, 11);
    const l = lone.ships[0];
    lone.w.t += 2;
    l.state = 'docked'; l.portId = 'corran'; l.pos = { ...PORT.corran.dock }; l.busyUntil = 0;
    advance(lone.w, 1);
    expect(JSON.stringify(l.decision ?? {})).not.toContain('why.kin');
    // (the option of Auremar carries the reason whenever it is a cargo run that is weighed)
    if (seen.includes('"auremar"') && seen.includes('opt.trade')) expect(seen.includes('why.kin') || !/"key":"opt.trade","params":\{"port":"auremar"/.test(seen)).toBe(true);
  });

  it('a raid on a ship under a house’s flag: the house’s friends stand by it, its rivals do not, and the house’s dealings are left alone', () => {
    const raid = (house: string | null, feud: boolean) => {
      const { w, ships } = fleet(1, house, 9);
      const s = ships[0];
      const pirate = w.ships.find((x) => x.alive && x.kind === 'pirate')!;
      const helper = w.ships.find((x) => x.alive && x.factionId === 'saffron')!;
      if (feud) w.factions.compact.relations.saffron = w.factions.saffron.relations.compact = -30;
      else w.factions.compact.relations.saffron = w.factions.saffron.relations.compact = 20;
      const at = { x: PORT.auremar.dock.x + 300, y: PORT.auremar.dock.y + 300 };
      for (const o of w.ships) if (o !== s && o !== pirate && o !== helper) o.state = 'docked';
      for (const x of [s, helper, pirate]) { x.state = 'sailing'; x.portId = null; }
      s.pos = { ...at };
      helper.pos = { x: at.x + 10, y: at.y };
      helper.captain.traits.honor = 0.9;
      pirate.pos = { x: at.x - 5, y: at.y };
      pirate.state = 'hunting';
      s.cargo = { grain: 30 };
      const before = JSON.stringify(w.factions.compact.relations);
      resolveRaid(w, pirate, s);
      const told = w.chronicle[w.chronicle.length - 1];
      return { helped: !!told.ships?.includes(helper.id), same: JSON.stringify(w.factions.compact.relations) === before, w };
    };
    expect(raid(null, true).helped).toBe(true); // the player's own name has no quarrel with anyone
    expect(raid('compact', false).helped).toBe(true);
    expect(raid('compact', true).helped).toBe(false); // the Circle does not stand by the Compact's flag in a feud
    // whatever came of the raid, it is the fleet's own affair with the band: the house's dealings did not move
    for (let k = 0; k < 12; k++) {
      const r = raid('compact', k % 2 === 0);
      for (let n = 0; n < k; n++) rand(r.w);
      expect(r.same).toBe(true);
    }
  });

  it('the house takes its share of a profit — out of what the purse would have had — and nothing of a loss', () => {
    const { w, ships } = fleet(2, 'saffron');
    const s = ships[0];
    const chest = w.factions.saffron.treasury;
    const share = flagShare(w, 'saffron');
    expect(share).toBeCloseTo(FLAG.share.perShip * flagShips(w, 'saffron'));
    expect(flagShips(w, 'saffron')).toBe(w.ships.filter((x) => x.alive && x.factionId === 'saffron').length + 2);
    expect(houseShare(w, s, 1000)).toBeCloseTo(1000 * share);
    expect(w.factions.saffron.treasury).toBeCloseTo(chest + 1000 * share);
    expect(w.player.flag.dues).toBeCloseTo(1000 * share);
    expect(houseShare(w, s, 0)).toBe(0);
    expect(houseShare(w, s, -500)).toBe(0);
    expect(w.factions.saffron.treasury).toBeCloseTo(chest + 1000 * share);
    // every other ship pays no house through here, and neither does the player's under no house's flag
    const theirs = w.ships.find((x) => x.alive && x.factionId === 'compact')!;
    expect(houseShare(w, theirs, 1000)).toBe(0);
    const lone = fleet(1);
    expect(houseShare(lone.w, lone.ships[0], 1000)).toBe(0);
    expect(lone.w.player.flag.dues).toBe(0);
  });

  it('a crowded flag is a dear one: the share grows with every ship under it, up to a ceiling', () => {
    const one = fleet(1, 'compact');
    const five = fleet(5, 'compact');
    expect(flagShare(five.w, 'compact')).toBeGreaterThan(flagShare(one.w, 'compact'));
    expect(flagShare(five.w, 'compact') - flagShare(one.w, 'compact')).toBeCloseTo(4 * FLAG.share.perShip);
    // a player looking at another flag is told what they would pay there with the ships they have
    expect(flagShare(five.w, 'saffron')).toBeCloseTo(FLAG.share.perShip * (flagShips(five.w, 'saffron') + 5));
    const none = createWorld(3);
    expect(flagShare(none, 'saffron')).toBeCloseTo(FLAG.share.perShip * (flagShips(none, 'saffron') + 1));
    const perShip = FLAG.share.perShip;
    try {
      FLAG.share.perShip = 1;
      expect(flagShare(five.w, 'compact')).toBe(FLAG.share.max);
      // …and the share never takes more than the tithe the purse would have had (merchants.ts caps it there)
      expect(FLAG.share.max).toBeLessThanOrEqual(0.12);
    } finally {
      FLAG.share.perShip = perShip;
    }
  });

  it('pirates take the ship for the house’s: a band with an understanding with the house lets it pass', () => {
    const hunt = (house: string | null, pact: boolean) => {
      const { w, ships } = fleet(1, house, 9);
      const s = ships[0];
      const pirate = w.ships.find((x) => x.alive && x.kind === 'pirate')!;
      if (pact) w.factions[pirate.factionId].relations.compact = w.factions.compact.relations[pirate.factionId] = 40;
      const at = { x: PORT.auremar.dock.x + 300, y: PORT.auremar.dock.y + 300 };
      for (const o of w.ships) if (o !== s && o !== pirate) o.state = 'docked';
      w.cells = [];
      s.state = 'sailing';
      s.portId = null;
      s.pos = { ...at };
      s.cargo = { spice: 60 };
      s.gold = 3000;
      s.crew = 4;
      s.cooldownUntil = 0;
      pirate.state = 'lurking';
      pirate.portId = null;
      pirate.pos = { x: at.x + 20, y: at.y };
      pirate.cooldownUntil = 0;
      pirate.cargo = {};
      pirate.crew = pirate.maxCrew;
      pirate.pirate!.lookT = -1;
      stepPirate(w, pirate, 0.1);
      return pirate.targetShipId === s.id && (pirate.state as string) === 'hunting';
    };
    expect(hunt(null, false)).toBe(true); // (a fat prize, near and weak)
    expect(hunt('compact', false)).toBe(true); // the flag alone turns nobody away
    expect(hunt(null, true)).toBe(true); // the understanding is the house's, not the player's
    expect(hunt('compact', true)).toBe(false);
    expect(hunt('saffron', true)).toBe(true); // …and it is with that house, not with every flag
  });

  it('what the ships do is remembered against their own name: the house’s welcome and dealings are not touched', () => {
    const { w, ships } = fleet(1, 'compact', 11);
    const s = ships[0];
    const port = w.ports.corran;
    const before = { theirs: port.standing.compact, mine: port.standing[OWN_FACTION] ?? 0, rel: JSON.stringify(w.factions.compact.relations) };
    s.cargo = { grain: 20 };
    s.merchant!.trip = { from: 'auremar', to: 'corran', startT: w.t - 20, expected: 50, spent: 60, goods: { grain: 20 }, incident: false };
    merchantArrive(w, s, 'corran');
    expect(port.standing.compact).toBe(before.theirs);
    expect(port.standing[OWN_FACTION]).toBeGreaterThan(before.mine);
    // (a house's dealings with the others move only by what its own ships do)
    const rel = JSON.parse(before.rel) as Record<string, number>;
    for (const k in rel) if (k !== OWN_FACTION) expect(w.factions.compact.relations[k]).toBe(rel[k]);
    // the same at the house's own harbour, where the ship is kin
    const home = w.ports.auremar;
    const was = { theirs: home.standing.compact, mine: home.standing[OWN_FACTION] ?? 0 };
    s.cargo = { ore: 20 };
    s.merchant!.trip = { from: 'corran', to: 'auremar', startT: w.t - 20, expected: 50, spent: 60, goods: { ore: 20 }, incident: false };
    merchantArrive(w, s, 'auremar');
    expect(home.standing.compact).toBe(was.theirs);
    expect(home.standing[OWN_FACTION]).toBeGreaterThan(was.mine);
  });

  it('a fleet of one’s own wants three ships afloat; founding it leaves the house, with a name, a banner and no more share', () => {
    const { w, ships } = fleet(2, 'lowwater');
    expect(canFound(w)).toEqual({ ok: false, why: 'flag.fewShips' });
    expect(foundFleet(w, 'Dawn Company')).toBe(false);
    expect(nameFleet(w, 'Dawn Company')).toBe(false); // (there is no fleet to name yet)
    expect(fleetName(w)).toBeUndefined();
    ships.push(grantShip(w, 'corran')!);
    expect(ownShips(w).length).toBe(FLAG.foundShips);
    days(w, FLAG.changeDays);
    expect(canFound(w)).toEqual({ ok: true });
    expect(foundFleet(w, '  <b>새벽 상회</b>\n  ')).toBe(true);
    expect(w.player.flag.founded).toBe(true);
    expect(flagHouse(w)).toBeNull();
    expect(hasFlag(w)).toBe(true);
    expect(fleetName(w)).toBe('b새벽 상회/b'); // (no markup survives in a name)
    const ev = w.chronicle.filter((e) => e.type === 'ev.own.found');
    expect(ev.length).toBe(1);
    expect(ev[0].weight).toBe(3);
    expect(ev[0].factions).toEqual([OWN_FACTION, 'lowwater']);
    expect(ev[0].data.n).toBe(3);
    // (a fleet that never flew a house's flag may be founded as well — the sentence does not say it left one)
    const lone = fleet(3);
    expect(foundFleet(lone.w, 'Dawn Company')).toBe(true);
    expect(lone.w.chronicle.find((e) => e.type === 'ev.own.found')!.factions).toEqual([OWN_FACTION]);
    // under their own colours: their own name everywhere, kin nowhere, no share to anyone
    for (const s of ships) {
      expect(knownAs(w, s)).toBe(OWN_FACTION);
      expect(kinHarbour(w, s, 'lanthe')).toBe(false);
      expect(houseShare(w, s, 1000)).toBe(0);
    }
    expect(canFound(w)).toEqual({ ok: false, why: 'flag.already' });
    // the name can be changed whenever the player likes; an empty one gives back the name the fleet always had
    expect(nameFleet(w, 'Dawn Company')).toBe(true);
    expect(fleetName(w)).toBe('Dawn Company');
    expect(nameFleet(w, 'x'.repeat(60))).toBe(true);
    expect(fleetName(w)!.length).toBe(24);
    expect(nameFleet(w, '   ')).toBe(true);
    expect(fleetName(w)).toBeUndefined();
    // the name the fleet always had is not a name the player gave: it is not frozen in the language it was shown in
    for (const lang of ['en', 'ko'] as const) {
      expect(nameFleet(w, 'Dawn Company')).toBe(true);
      expect(nameFleet(w, ` ${FACTION[OWN_FACTION].name[lang]} `)).toBe(true);
      expect(fleetName(w)).toBeUndefined();
    }
  });

  it('a founded fleet may go back under a house and raise its colours again, however few ships are left — a month apart', () => {
    const { w, ships } = fleet(3, 'compact');
    days(w, FLAG.changeDays);
    expect(foundFleet(w, 'Dawn Company')).toBe(true);
    expect(canJoin(w, 'saffron')).toEqual({ ok: false, why: 'flag.tooSoon' });
    days(w, FLAG.changeDays);
    expect(joinHouse(w, 'saffron')).toBe(true);
    expect(w.player.flag.founded).toBe(true);
    expect(fleetName(w)).toBe('Dawn Company'); // (the fleet keeps its name while it sails under a house)
    expect(knownAs(w, ships[0])).toBe('saffron');
    // two ships lost meanwhile
    ships[1].alive = ships[2].alive = false;
    expect(canFound(w)).toEqual({ ok: false, why: 'flag.tooSoon' });
    days(w, FLAG.changeDays);
    expect(canFound(w)).toEqual({ ok: true });
    expect(foundFleet(w)).toBe(true);
    expect(flagHouse(w)).toBeNull();
    expect(fleetName(w)).toBe('Dawn Company');
    const again = w.chronicle.filter((e) => e.type === 'ev.own.colours');
    expect(again.length).toBe(1);
    expect(again[0].weight).toBe(2);
    expect(w.chronicle.filter((e) => e.type === 'ev.own.found').length).toBe(1);
  });

  it('choosing a flag throws none of the world’s dice, and a world with no house’s flag runs as it always did', () => {
    const { w } = fleet(3);
    const dice = w.rng;
    expect(joinHouse(w, 'compact')).toBe(true);
    days(w, FLAG.changeDays);
    expect(foundFleet(w, 'Dawn Company')).toBe(true);
    expect(nameFleet(w, 'Other')).toBe(true);
    expect(w.rng).toBe(dice);
    // a fleet of the player's own (an old world's, or one founded) and a fleet with no flag at all: the same sea
    const a = fleet(3, null, 5).w;
    const b = fleet(3, null, 5).w;
    b.player.flag.founded = true;
    b.player.flag.name = 'Dawn Company';
    advance(a, 24 * 40);
    advance(b, 24 * 40);
    const sea = (x: World) => JSON.stringify({ ...JSON.parse(serialize(x)), player: 0 });
    expect(sea(b)).toBe(sea(a));
  });

  it('only flag.ts reads the flag: no other part of the simulation decides what a flag does', () => {
    for (const file of readdirSync('src/sim')) {
      if (!file.endsWith('.ts') || ['flag.ts', 'types.ts', 'world.ts', 'save.ts'].includes(file)) continue;
      const src = readFileSync('src/sim/' + file, 'utf8');
      expect(src, file).not.toMatch(/player\.flag/);
    }
  });

  it('under any flag the ships keep sailing, and the fleet is told the truth in its ledger', () => {
    for (const house of FLAG_HOUSES.map((f) => f.id)) {
      const { w, ships } = fleet(3, house, 5);
      advance(w, 24 * 60);
      for (const s of ships) if (s.alive) expect(s.stats.trips, house).toBeGreaterThan(3);
      expect(w.player.flag.dues).toBeGreaterThan(0);
      expect(w.player.flag.gain).toBeGreaterThanOrEqual(0);
      expect(Number.isFinite(w.factions[house].treasury)).toBe(true);
      expect(flagHouse(w)).toBe(house);
    }
  }, 60000);

  it('a saved world keeps its flag; an old world’s fleet stays the player’s own, and one never begun has no flag', () => {
    const { w } = fleet(3, 'saffron');
    days(w, FLAG.changeDays);
    foundFleet(w, '새벽 상회');
    const back = twin(w);
    expect(back.version).toBe(SAVE_VERSION);
    expect(back.player.flag).toEqual(w.player.flag);
    expect(fleetName(back)).toBe('새벽 상회');
    // version 10: no flag in the save
    const old = JSON.parse(serialize(fleet(2).w));
    old.version = 10;
    delete old.player.flag;
    const up = deserialize(JSON.stringify(old))!;
    expect(up.version).toBe(SAVE_VERSION);
    expect(up.player.flag).toEqual({ house: null, founded: true, since: 0, dues: 0, gain: 0 });
    expect(hasFlag(up)).toBe(true);
    expect(fleetName(up)).toBeUndefined();
    advance(up, 24 * 3); // (and it runs)
    const fresh = JSON.parse(serialize(createWorld(3)));
    fresh.version = 10;
    delete fresh.player.flag;
    const none = deserialize(JSON.stringify(fresh))!;
    expect(none.player.flag.founded).toBe(false);
    expect(hasFlag(none)).toBe(false);
  });
});

describe('the flag in the interface', () => {
  const ui = newFleetUi();

  it('a new player is asked for a flag in the shipyard before any hull is shown', () => {
    for (const lang of ['ko', 'en'] as const) {
      setLang(lang);
      const dict = lang === 'ko' ? ko : en;
      const w = createWorld(3);
      bindWorld(w);
      w.player.favor = 100;
      const html = portFleetHtml(w, 'tidewick', { ...ui, yard: true });
      expect(html).toContain(dict['flag.choose']);
      expect(html).not.toContain('data-own="launch"');
      for (const f of FLAG_HOUSES) {
        expect(html).toContain(`data-own="flag-join" data-house="${f.id}"`);
        expect(read(html)).toContain(f.name[lang]);
      }
      expect(html).not.toMatch(/data-house="(gulls|lanterns|wardens|keeper)"/);
      whole(html);
      expect(firstFlagHtml(w)).toContain(String(FLAG.foundShips));
      // once a flag is chosen the yard shows its hulls
      joinHouse(w, 'lowwater');
      const yard = portFleetHtml(w, 'tidewick', { ...ui, yard: true });
      expect(yard).toContain('data-own="launch"');
      expect(yard).not.toContain(dict['flag.choose']);
    }
  });

  it('the houses are listed with the smallest share first, each with its homes, its ships and its share', () => {
    setLang('en');
    const w = createWorld(3);
    bindWorld(w);
    const html = flagChooserHtml(w);
    const order = [...html.matchAll(/data-house="(\w+)"/g)].map((m) => m[1]);
    const shares = order.map((id) => flagShare(w, id));
    expect([...shares].sort((a, b) => a - b)).toEqual(shares);
    // "the smallest share" is said once, of the first — and of nobody when two flags are as small
    const badges = (x: World) => flagChooserHtml(x).split(en['flag.card.small']).length - 1;
    expect(badges(w)).toBe(shares[0] < shares[1] ? 1 : 0);
    const tied = createWorld(3);
    for (const f of FLAG_HOUSES) tied.ships.filter((x) => x.factionId === f.id).forEach((x, k) => { x.alive = k < 2; });
    expect(badges(tied)).toBe(0);
    tied.ships.find((x) => x.alive && x.factionId === 'compact')!.alive = false;
    expect(badges(tied)).toBe(1);
    expect(flagChooserHtml(tied).indexOf('data-house="compact"')).toBeLessThan(flagChooserHtml(tied).indexOf('data-house="saffron"'));
    // the ships named on a card are the ships its share is reckoned on (with the player's own)
    for (const f of FLAG_HOUSES) expect(flagShare(w, f.id)).toBeCloseTo(FLAG.share.perShip * flagCount(w, f.id));
    expect(read(html)).toContain(en['flag.card.ships.with']);
    for (const f of FLAG_HOUSES) {
      expect(read(html)).toContain(`${+(flagShare(w, f.id) * 100).toFixed(1)}% of profit`);
      for (const home of houseHomes(f.id)) expect(read(html)).toContain(PORT[home].name.en);
    }
    // a band of pirates with an understanding with a house is named on that house's card
    w.factions.gulls.relations.saffron = w.factions.saffron.relations.gulls = 30;
    expect(read(flagChooserHtml(w))).toContain(FACTION.gulls.name.en);
    expect(read(html)).not.toContain(FACTION.gulls.name.en);
  });

  it('the fleet page says whose flag the ships fly, what it gives and takes, and what the ledger has come to', () => {
    for (const lang of ['ko', 'en'] as const) {
      setLang(lang);
      const dict = lang === 'ko' ? ko : en;
      const { w, ships } = fleet(2, 'compact');
      bindWorld(w);
      let html = keeperHtml(w, ui);
      expect(read(html)).toContain(FACTION.compact.name[lang]);
      expect(read(html)).toContain(PORT.auremar.name[lang]);
      expect(read(html)).toContain(`${+(flagShare(w, 'compact') * 100).toFixed(1)}%`);
      whole(html);
      // no ledger before anything was paid or spared
      expect(html).not.toContain('patron-books');
      houseShare(w, ships[0], 2000);
      w.player.flag.gain = 77;
      html = keeperHtml(w, ui);
      expect(read(html)).toContain('77');
      expect(read(html)).toContain(String(Math.round(w.player.flag.dues)));
      // two ships: the fleet cannot be founded yet, and the page says why in words
      expect(html).toMatch(/data-own="found" disabled/);
      expect(read(html)).toContain(dict['flag.fewShips'].replace('{n}', String(FLAG.foundShips)));
      // the chooser unfolds on the page, with the flag in use marked and not offered again
      const open = keeperHtml(w, { ...ui, flags: true });
      expect(open).not.toContain('data-house="compact"');
      expect(open).toContain('data-house="saffron"');
      expect(read(open)).toContain(dict['flag.join.now']);
      // the ship's own panel names the flag beside the fleet
      const panel = inspectorHtml(w, { kind: 'ship', id: ships[0].id }, false, ui);
      expect(read(panel)).toContain(read(dict['flag.under'].replace('{house}', FACTION.compact.name[lang])));
    }
  });

  it('with three ships the fleet can be founded: the name is asked, and from then on the fleet goes by it everywhere', () => {
    setLang('ko');
    const { w, ships } = fleet(3, 'freesails');
    bindWorld(w);
    days(w, FLAG.changeDays);
    let html = keeperHtml(w, ui);
    expect(html).toMatch(/data-own="found"\s+title/);
    expect(html).not.toMatch(/data-own="found" disabled/);
    html = keeperHtml(w, { ...ui, founding: true });
    expect(html).toContain('data-own-fleet');
    expect(html).toContain('data-own="found-ok"');
    expect(read(html)).toContain(String(FLAG.changeDays));
    // (not founded yet: no fleet, so no fleet's name — and the name offered in the field is the one a fleet would have)
    expect(factionName(OWN_FACTION)).toBe(ko['own.group']);
    expect(html).toContain(`value="${FACTION[OWN_FACTION].name.ko}"`);
    foundFleet(w, '새벽 "상회" & 벗');
    expect(factionName(OWN_FACTION)).toBe('새벽 "상회" & 벗');
    html = keeperHtml(w, ui);
    expect(html).toContain('새벽 &quot;상회&quot; &amp; 벗'); // (typed by the player: escaped wherever it is shown)
    expect(read(html)).toContain(ko['flag.own.perk']);
    expect(html).toContain(ko['flag.rename']);
    expect(html).toContain(ko['flag.choose.join']);
    whole(html);
    // the house's page, the ship's panel and the chronicle all use the name
    const page = inspectorHtml(w, { kind: 'faction', id: OWN_FACTION }, false, ui);
    expect(page).toContain('<h2>새벽 &quot;상회&quot; &amp; 벗</h2>');
    const panel = inspectorHtml(w, { kind: 'ship', id: ships[0].id }, false, ui);
    expect(panel).toContain('새벽 &quot;상회&quot; &amp; 벗');
    expect(read(panel)).not.toContain(FACTION.freesails.name.ko);
    const ev = w.chronicle.find((e) => e.type === 'ev.own.found')!;
    expect(eventHtml(ev)).toContain('새벽 &quot;상회&quot; &amp; 벗');
    whole(eventHtml(ev));
    // while the flag cannot be changed, the page says for how long
    expect(read(html)).toContain(ko['flag.wait'].replace('{days}', String(FLAG.changeDays)));
  });

  it('every sentence of the flag reads whole in both languages', () => {
    const { w } = fleet(3, 'compact');
    bindWorld(w);
    days(w, FLAG.changeDays);
    joinHouse(w, 'saffron');
    days(w, FLAG.changeDays);
    foundFleet(w, 'Dawn Company');
    days(w, FLAG.changeDays);
    joinHouse(w, 'lowwater');
    days(w, FLAG.changeDays);
    foundFleet(w);
    for (const lang of ['ko', 'en'] as const) {
      setLang(lang);
      for (const type of ['ev.own.join', 'ev.own.found', 'ev.own.colours']) {
        const evs = w.chronicle.filter((e) => e.type === type);
        expect(evs.length, type).toBeGreaterThan(0);
        for (const e of evs) {
          whole(eventHtml(e));
          expect(read(eventHtml(e)).length, type).toBeGreaterThan(8);
        }
      }
      whole(flagHtml(w, { flags: true, founding: false }));
      whole(flagHtml(w, { flags: false, founding: true }));
    }
  });

  it('until a fleet is founded the player’s ships are not called one — and a fleet from before the flags keeps its name', () => {
    for (const [lang, dict, word] of [['ko', ko, /선단/], ['en', en, /fleet/i]] as const) {
      setLang(lang);
      const { w, ships } = fleet(2, 'compact');
      bindWorld(w);
      sponsor(w, 'tidewick') || (w.factions[OWN_FACTION].treasury += sponsorCost(w, 'tidewick'), sponsor(w, 'tidewick'));
      advance(w, 24 * 3); // (some days of trade: the chronicle and the fleet's worth have something to show)
      const group = dict['own.group'];
      const fleetsName = FACTION[OWN_FACTION].name[lang];
      expect(factionName(OWN_FACTION)).toBe(group);
      // the ship's panel, the harbour's panel (yard open, patronage, the list of dues) and the dock: no fleet anywhere
      const ship = inspectorHtml(w, { kind: 'ship', id: ships[0].id }, false, ui);
      const port = inspectorHtml(w, { kind: 'port', id: 'tidewick' }, false, { ...ui, yard: true });
      const dock = fleetDockHtml(w, null);
      // (what a person reads: the text and the tips; a tip that greys out a button may name the fleet to be founded)
      const seen = (html: string) => read(html.replace(/ title="([^"]*)"/g, '>$1<'));
      for (const html of [ship, port, dock]) {
        expect(seen(html)).not.toContain(fleetsName);
        expect(seen(html)).not.toMatch(word);
        whole(html);
      }
      expect(read(/<div class="kicker">([^]*?)<\/div>/.exec(ship)![1])).toBe(`${dict['own.kicker.ship']} · ${read(dict['flag.under'].replace('{house}', FACTION.compact.name[lang]))}`);
      expect(read(port)).toContain(group); // (the row of dues the player's ships pay)
      // the page of the ships themselves: titled "my ships"; the only fleet spoken of is the one that may be founded
      const page = inspectorHtml(w, { kind: 'faction', id: OWN_FACTION }, false, ui);
      expect(page).toContain(`<h2>${group}</h2>`);
      expect(read(page)).not.toContain(fleetsName);
      const founding = [dict['flag.found'], dict['flag.fewShips'].replace('{n}', String(FLAG.foundShips))];
      expect(founding.reduce((text, said) => text.split(said).join(''), read(page))).not.toMatch(word);
      whole(page);
      // every line of the chronicle about the player's ships
      for (const e of w.chronicle.filter((x) => x.factions?.includes(OWN_FACTION))) expect(read(eventHtml(e)), e.type).not.toMatch(word);
      // founded: a fleet, by its name, wherever the ships were "my ships"
      grantShip(w, 'corran');
      days(w, FLAG.changeDays);
      expect(foundFleet(w)).toBe(true);
      expect(factionName(OWN_FACTION)).toBe(fleetsName);
      expect(inspectorHtml(w, { kind: 'faction', id: OWN_FACTION }, false, ui)).toContain(`<h2>${fleetsName}</h2>`);
      expect(read(inspectorHtml(w, { kind: 'ship', id: ships[0].id }, false, ui))).toContain(fleetsName);
      expect(read(keeperHtml(w, ui))).toContain(dict['own.purse']);
      expect(dict['own.purse.loose']).toBeTruthy();
      // a fleet from before there were flags was the player's own from the first day: it looks as it always did
      const old = JSON.parse(serialize(fleet(1).w));
      old.version = 10;
      delete old.player.flag;
      const up = deserialize(JSON.stringify(old))!;
      bindWorld(up);
      expect(factionName(OWN_FACTION)).toBe(fleetsName);
      expect(read(keeperHtml(up, ui))).toContain(dict['own.purse']);
      const mine = ownShips(up)[0];
      expect(read(/<div class="kicker">([^]*?)<\/div>/.exec(inspectorHtml(up, { kind: 'ship', id: mine.id }, false, ui))![1])).toBe(`${dict['own.kicker.ship']} · ${fleetsName}`); // ("my ship", not "a merchant house": 2026-12-23)
    }
  });

  it('the player’s own page is not a merchant house’s: nothing said twice, and no "merchant house · home"', () => {
    setLang('en');
    const { w } = fleet(2, 'compact');
    bindWorld(w);
    advance(w, 24 * 4);
    const page = inspectorHtml(w, { kind: 'faction', id: OWN_FACTION }, false, ui);
    const kicker = (html: string) => read(/<div class="kicker">([^]*?)<\/div>/.exec(html)![1]);
    expect(kicker(page)).toBe(read(en['flag.under'].replace('{house}', FACTION.compact.name.en)));
    for (const k of ['fkind.merchant', 'fac.home', 'fac.treasury', 'fac.worth', 'fac.crews']) expect(read(page), k).not.toContain(en[k]);
    // the purse and the ships are said once, in the fleet's own block…
    expect(page.split(`<span>${en['own.purse.loose']}</span>`).length - 1).toBe(1);
    for (const s of ownShips(w)) expect(page.split(`<a class="ent ent-ship mine" data-sel="ship:${s.id}"`).length - 1).toBe(1);
    expect(page).not.toContain('<li class="k-merchant">'); // (the house's list of crews: the same ships a second time)
    // …and what the house's blocks had beyond that is kept: the worth of purse and ships over time, how it stands with others, its news
    expect(w.factions[OWN_FACTION].worth.length).toBeGreaterThan(1);
    expect(read(page)).toContain(en['own.worth']);
    expect(read(page)).toContain(en['fac.relations']);
    expect(read(page)).toContain(en['fac.events']);
    // a founded fleet under its own colours says so; back under a house, both
    grantShip(w, 'corran');
    days(w, FLAG.changeDays);
    foundFleet(w, 'Dawn Company');
    expect(kicker(inspectorHtml(w, { kind: 'faction', id: OWN_FACTION }, false, ui))).toBe(en['own.kicker.fleet']);
    days(w, FLAG.changeDays);
    joinHouse(w, 'saffron');
    expect(kicker(inspectorHtml(w, { kind: 'faction', id: OWN_FACTION }, false, ui))).toBe(`${en['own.kicker.fleet']} · ${read(en['flag.under'].replace('{house}', FACTION.saffron.name.en))}`);
    // a merchant house's page is as it was
    const house = inspectorHtml(w, { kind: 'faction', id: 'compact' }, false, ui);
    for (const k of ['fkind.merchant', 'fac.home', 'fac.treasury', 'fac.worth', 'fac.crews', 'fac.relations']) expect(read(house), k).toContain(en[k]);
  });

  it('the ledger is told as sums over the whole game, and under the player’s own colours as a thing of the past', () => {
    for (const [lang, dict] of [['ko', ko], ['en', en]] as const) {
      setLang(lang);
      const { w, ships } = fleet(3, 'compact');
      bindWorld(w);
      houseShare(w, ships[0], 4000);
      w.player.flag.gain = 77;
      const books = (html: string) => read(/<p class="patron-books">([^]*?)<\/p>/.exec(html)![1]);
      const sum = (key: string, gold: number) => dict[key].replace('{gold}', String(Math.round(gold)));
      expect(books(flagHtml(w, ui))).toBe(sum('flag.books.dues', w.player.flag.dues) + sum('flag.books.gain', 77));
      expect(dict['flag.books.dues']).toMatch(lang === 'ko' ? /지금까지/ : /so far/);
      days(w, FLAG.changeDays);
      foundFleet(w);
      // "no share to anyone" stands right above: the sums below it are what was paid while under houses' flags
      const html = flagHtml(w, ui);
      expect(read(html)).toContain(dict['flag.own.perk']);
      expect(books(html)).toBe(sum('flag.books.dues.past', w.player.flag.dues) + sum('flag.books.gain.past', 77));
      expect(books(html)).not.toContain(sum('flag.books.dues', w.player.flag.dues));
      // a fleet that has no name of the player's is not introduced as "my fleet, the Keeper's fleet"
      const line = (x: World) => read(/<p class="flag-line"[^>]*>([^]*?)<\/p>/.exec(flagHtml(x, ui))![1]);
      const own = FACTION[OWN_FACTION].name[lang];
      expect(line(w)).toBe(dict['flag.now.own.plain'].replace('{name}', own));
      if (lang === 'ko') expect(line(w)).not.toMatch(/선단.*선단/);
      nameFleet(w, 'Dawn Company');
      expect(line(w)).toBe(dict['flag.now.own'].replace('{name}', 'Dawn Company'));
      nameFleet(w, ''); // (the name cleared again)
      expect(line(w)).toBe(dict['flag.now.own.plain'].replace('{name}', own));
    }
  });

  it('every reason that keeps a fleet from being founded is said in words, not only the first', () => {
    for (const [lang, dict] of [['ko', ko], ['en', en]] as const) {
      setLang(lang);
      const { w } = fleet(2, 'compact');
      bindWorld(w);
      const few = `${dict['flag.fewShips'].replace('{n}', String(FLAG.foundShips))} ${dict['flag.fewShips.now'].replace('{have}', '2')}`;
      const wait = (key: string, n = FLAG.changeDays) => dict[key].replace('{days}', String(n));
      // two ships, the flag free to change: too few ships is the only reason
      expect(foundBlocks(w)).toEqual([few]);
      expect(foundingOpen(w)).toBe(false);
      // the one free change of flag used up: now the wait stands in the way as well, and both are said
      expect(joinHouse(w, 'saffron')).toBe(true);
      expect(joinHouse(w, 'lowwater')).toBe(false);
      days(w, 1);
      w.player.flag.since = w.t; // (as after any later change of flag)
      expect(foundBlocks(w)).toEqual([few, wait('flag.found.wait')]);
      let html = flagHtml(w, ui);
      expect(html).toMatch(/data-own="found" disabled/);
      for (const said of [few, wait('flag.found.wait'), wait('flag.wait')]) expect(read(html)).toContain(said);
      // the third ship: the wait is still said (it was the reason that vanished from the page)
      grantShip(w, 'corran');
      expect(canFound(w)).toEqual({ ok: false, why: 'flag.tooSoon' });
      expect(foundBlocks(w)).toEqual([wait('flag.found.wait')]);
      expect(foundingOpen(w)).toBe(false); // (three ships, but the wait still stands in the way)
      html = flagHtml(w, ui);
      expect(html).toMatch(/data-own="found" disabled/);
      expect(read(html)).toContain(wait('flag.found.wait'));
      expect(read(html)).not.toContain(dict['flag.fewShips'].replace('{n}', String(FLAG.foundShips)));
      days(w, 10);
      expect(foundBlocks(w)).toEqual([wait('flag.found.wait', FLAG.changeDays - 10)]);
      // nothing in the way: nothing said, and the button is live
      days(w, FLAG.changeDays);
      expect(foundBlocks(w)).toEqual([]);
      expect(flagHtml(w, ui)).not.toContain('found-why');
      expect(flagHtml(w, ui)).not.toMatch(/data-own="found" disabled/);
      // the asking says what the wait is on: going back under a house — the name may be changed at any time
      const ask = read(/<p class="note">([^]*?)<\/p>/.exec(flagHtml(w, { ...ui, founding: true }))![1]);
      expect(ask).toBe(dict['flag.found.ask'].replace('{days}', String(FLAG.changeDays)));
      expect(ask).toMatch(lang === 'ko' ? /이름은 언제든/ : /name can be changed/);
      expect(ask).toMatch(lang === 'ko' ? /상단의 깃발 아래로 돌아갈 수 없습니다/ : /back under a house/);
      // (this is the moment the interface announces: founding has become possible — and only the first time)
      expect(foundingOpen(w)).toBe(true);
      // founded, then back under a house: raising the fleet's own colours again waits too, and says so in its own words
      foundFleet(w);
      expect(foundingOpen(w)).toBe(false);
      expect(foundBlocks(w)).toEqual([]);
      days(w, FLAG.changeDays);
      joinHouse(w, 'compact');
      expect(foundBlocks(w)).toEqual([wait('flag.again.wait')]);
      expect(read(flagHtml(w, ui))).toContain(wait('flag.again.wait'));
    }
  });
});
