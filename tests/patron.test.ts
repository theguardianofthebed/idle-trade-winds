// Patronage: the purse gives a harbour gold; the harbour remembers, grants the fleet's ships a patron's due while
// it remembers, and forgets a little every day.
import { describe, expect, it } from 'vitest';
import { OWN_FACTION, PORT, openPorts } from '../src/sim/data';
import { plainDues, tariffFor } from '../src/sim/economy';
import { canSponsor, launchOwn, ownShips, purse, setPledge, sponsor, sponsorCost } from '../src/sim/fleet';
import { merchantArrive, tradeOutlook } from '../src/sim/merchants';
import { PATRON, daysToFade, giftSize, patronEdge, patronGain, patronGifts, patronGiven, patronPledge, patronPoints, patronStep } from '../src/sim/patron';
import { deserialize, serialize } from '../src/sim/save';
import { advance } from '../src/sim/sim';
import { SAVE_VERSION, createWorld } from '../src/sim/world';
import { grantShip } from '../scripts/grant';
import type { Ship, World } from '../src/sim/types';

function withShip(seed = 11, port = 'auremar'): { w: World; s: Ship } {
  const w = createWorld(seed);
  advance(w, 24 * 2);
  w.player.favor = 100;
  return { w, s: launchOwn(w, port, 'favor')! };
}
/** give until the fleet stands at `step` there (the gold is put into the purse first) */
function befriend(w: World, portId: string, step: number) {
  for (let n = 0; n < 12 && patronStep(w.ports[portId], OWN_FACTION) < step; n++) {
    w.factions[OWN_FACTION].treasury += sponsorCost(w, portId);
    if (!sponsor(w, portId)) break;
  }
}
const twin = (w: World) => deserialize(serialize(w))!;

describe('patronage', () => {
  it('a gift goes from the purse into the harbour’s chest, and the harbour remembers it step by step', () => {
    const { w } = withShip();
    const port = w.ports.wren;
    const gift = giftSize(port);
    expect(gift).toBe(PATRON.gift * (port.rank + 1));
    expect(sponsorCost(w, 'wren')).toBe(gift);
    expect(patronStep(port, OWN_FACTION)).toBe(0);
    expect(daysToFade(port, OWN_FACTION)).toBe(Infinity);

    // an empty purse gives nothing
    w.factions[OWN_FACTION].treasury = gift - 1;
    expect(canSponsor(w, 'wren')).toEqual({ ok: false, why: 'own.noGold' });
    expect(sponsor(w, 'wren')).toBe(false);

    w.factions[OWN_FACTION].treasury = gift * 10;
    const chest = port.treasury;
    const dice = w.rng;
    expect(sponsor(w, 'wren')).toBe(true);
    expect(purse(w)).toBe(gift * 9);
    expect(port.treasury).toBe(chest + gift);
    expect(patronPoints(port, OWN_FACTION)).toBe(gift);
    expect(patronGiven(port, OWN_FACTION)).toBe(gift);
    expect(patronStep(port, OWN_FACTION)).toBe(1); // one gift makes a patron
    expect(w.rng).toBe(dice); // (a gift is not a roll of the world's dice)
    expect(w.chronicle.some((e) => e.type === 'ev.own.patron' && e.portId === 'wren' && e.data?.step === 1)).toBe(true);

    // the steps come at the standings PATRON.steps names, and no gift is taken that would not all be remembered
    const reached: number[] = [];
    let given = 1;
    while (canSponsor(w, 'wren').ok) {
      sponsor(w, 'wren');
      given++;
      reached[given] = patronStep(port, OWN_FACTION);
    }
    expect(reached[Math.ceil(PATRON.steps[1])]).toBe(2);
    expect(reached[Math.ceil(PATRON.steps[2])]).toBe(3);
    expect(given).toBe(PATRON.cap);
    expect(canSponsor(w, 'wren')).toEqual({ ok: false, why: 'own.patronFull' });
    expect(patronGifts(port, OWN_FACTION)).toBeLessThanOrEqual(PATRON.cap);
    expect(patronGiven(port, OWN_FACTION)).toBe(gift * PATRON.cap);
    expect(purse(w)).toBe(gift * (10 - PATRON.cap));

    // a great harbour expects more of its patrons than a village
    expect(giftSize(w.ports.auremar)).toBeGreaterThan(giftSize(w.ports.wren));
    // the Keeper's gold does not go to the pirates' anchorage, nor to a shore nobody lives on
    const haven = Object.keys(w.ports).find((id) => PORT[id].kind === 'haven')!;
    const empty = Object.keys(w.ports).find((id) => w.ports[id].vacant)!;
    w.factions[OWN_FACTION].treasury = 99999;
    expect(canSponsor(w, haven)).toEqual({ ok: false, why: 'own.badPort' });
    expect(canSponsor(w, empty)).toEqual({ ok: false, why: 'own.badPort' });
    expect(sponsor(w, haven)).toBe(false);
  });

  it('fades a little every day: a patron who gives no more is a stranger again, and the harbour says so', () => {
    const { w } = withShip();
    const port = w.ports.saffron;
    befriend(w, 'saffron', 3);
    expect(patronStep(port, OWN_FACTION)).toBe(3);
    const given = patronGiven(port, OWN_FACTION);
    // (the chronicle forgets old pages, so the word is looked for on the day it was given)
    const told = (to: number) => w.chronicle.some((e) => e.type === 'ev.own.patronFade' && e.portId === 'saffron' && e.data?.step === to && w.t - e.t < 48);
    let step = 3;
    let days = 0;
    // (the town may rise a rank meanwhile and expect more of its patrons: only the fading is looked at here)
    const rank = port.rank;
    while (step > 0 && days < PATRON.fadeDays * 12) {
      const promised = daysToFade(port, OWN_FACTION);
      let waited = 0;
      while (patronStep(port, OWN_FACTION) === step && waited < PATRON.fadeDays * 12) { advance(w, 24); port.rank = rank; waited++; }
      // the days the harbour's panel promised are the days it took (give or take the day the gift was made)
      expect(Math.abs(waited - promised)).toBeLessThanOrEqual(1);
      expect(patronStep(port, OWN_FACTION)).toBe(step - 1);
      step--;
      days += waited;
      expect(told(step)).toBe(true);
    }
    expect(step).toBe(0);
    // half of a standing is gone in about 0.7 × fadeDays days, so the whole climb down takes a few times that
    expect(days).toBeGreaterThan(PATRON.fadeDays);
    expect(tariffFor(port, OWN_FACTION)).toBe(plainDues(port, OWN_FACTION));
    // what was given stays in the books, and a new gift makes a patron again
    expect(patronGiven(port, OWN_FACTION)).toBe(given);
    befriend(w, 'saffron', 1);
    expect(patronStep(port, OWN_FACTION)).toBe(1);
  });

  it('a pledge keeps the step: the purse gives again by itself when the standing slips, skips a day it cannot pay, and makes it good later', () => {
    const { w } = withShip();
    const port = w.ports.corran;
    // nothing to keep where the fleet is a stranger
    expect(setPledge(w, 'corran', true)).toBe(false);
    befriend(w, 'corran', 2);
    expect(setPledge(w, 'corran', true)).toBe(true);
    expect(patronPledge(port, OWN_FACTION)).toBe(2);
    const rank = port.rank;
    const hold = (days: number) => { for (let d = 0; d < days; d++) { advance(w, 24); port.rank = rank; } };
    // with gold in the purse the step holds for as long as one likes, and the purse pays what a patron would by hand
    w.factions[OWN_FACTION].treasury = 50000;
    const given = patronGiven(port, OWN_FACTION);
    hold(PATRON.fadeDays * 2);
    expect(patronStep(port, OWN_FACTION)).toBe(2);
    const paid = patronGiven(port, OWN_FACTION) - given;
    expect(paid).toBeGreaterThan(0);
    // (keeping a standing of 2 to 3 gifts costs that standing ÷ fadeDays a day)
    const perDay = paid / (PATRON.fadeDays * 2);
    expect(perDay).toBeGreaterThan((2 * giftSize(port)) / PATRON.fadeDays * 0.8);
    expect(perDay).toBeLessThan((3 * giftSize(port)) / PATRON.fadeDays * 1.2);
    // a gift by hand that climbs higher takes the pledge up with it
    befriend(w, 'corran', 3);
    expect(patronPledge(port, OWN_FACTION)).toBe(3);
    // an empty purse cannot keep it: the step slips (and the harbour says so), but the pledge stands…
    const fleetGold = () => w.factions[OWN_FACTION].treasury;
    w.factions[OWN_FACTION].treasury = 0;
    let slipped = false;
    for (let d = 0; d < PATRON.fadeDays * 2 && !slipped; d++) {
      w.factions[OWN_FACTION].treasury = Math.min(fleetGold(), giftSize(port) - 1); // (the ships keep paying in: hold the purse short)
      advance(w, 24);
      port.rank = rank;
      slipped = patronStep(port, OWN_FACTION) < 3;
    }
    expect(slipped).toBe(true);
    expect(patronPledge(port, OWN_FACTION)).toBe(3);
    expect(w.chronicle.some((e) => e.type === 'ev.own.patronFade' && e.portId === 'corran' && w.t - e.t < 48)).toBe(true);
    // …and is made good the day there is gold again
    w.factions[OWN_FACTION].treasury = 50000;
    hold(1);
    expect(patronStep(port, OWN_FACTION)).toBe(3);
    // called off, the standing fades as it will
    expect(setPledge(w, 'corran', false)).toBe(true);
    expect(patronPledge(port, OWN_FACTION)).toBe(0);
    const before = patronGiven(port, OWN_FACTION);
    hold(PATRON.fadeDays);
    expect(patronGiven(port, OWN_FACTION)).toBe(before);
    expect(patronStep(port, OWN_FACTION)).toBeLessThan(3);
  }, 60000);

  it('grants the patron’s ships no dues, cheap repairs, a rested crew and (from the second step) a better price', () => {
    const { w: a, s: sa } = withShip(11, 'auremar');
    // a harbour where the fleet is not yet known: full dues for a stranger
    a.ports.wren.standing[OWN_FACTION] = 0;
    const b = twin(a);
    const sb = b.ships.find((x) => x.id === sa.id)!;
    befriend(a, 'wren', 3);
    // (the gifts filled the chest in one world only; even them out so that only the patronage differs)
    b.ports.wren.treasury = a.ports.wren.treasury;
    b.ports.wren.standing[OWN_FACTION] = a.ports.wren.standing[OWN_FACTION] = 0;
    expect(plainDues(b.ports.wren, OWN_FACTION)).toBeGreaterThan(0.01);
    expect(tariffFor(a.ports.wren, OWN_FACTION)).toBe(0);
    expect(tariffFor(b.ports.wren, OWN_FACTION)).toBe(plainDues(b.ports.wren, OWN_FACTION));
    // no other house is the harbour's patron
    expect(tariffFor(a.ports.wren, 'gilded')).toBe(tariffFor(b.ports.wren, 'gilded'));
    expect(patronEdge(a.ports.wren, OWN_FACTION)).toBe(PATRON.edge[3]);
    expect(patronEdge(a.ports.wren, 'gilded')).toBe(0);

    const arrive = (w: World, s: Ship) => {
      s.cargo = { grain: 24 };
      s.hull = 50;
      s.gold = 2000;
      s.morale = 0.5;
      s.merchant!.trip = { from: 'auremar', to: 'wren', startT: w.t - 30, expected: 0, spent: 300, goods: { grain: 24 }, incident: false };
      const trade = w.ports.wren.tradeToday;
      merchantArrive(w, s, 'wren');
      return { sold: w.ports.wren.tradeToday - trade, hull: s.hull, rest: s.busyUntil - w.t, morale: s.morale };
    };
    const dues = plainDues(b.ports.wren, OWN_FACTION);
    const ra = arrive(a, sa);
    const rb = arrive(b, sb);
    // the same cargo on the same quay: the patron's ship is paid the patron's price and asked no dues
    expect(ra.sold / rb.sold).toBeCloseTo((1 + PATRON.edge[3]) / (1 - dues), 6);
    // both are mended to the same hull, the patron's at half the price and in less time
    expect(ra.hull).toBe(rb.hull);
    expect(ra.rest).toBeLessThan(rb.rest);
    expect(ra.morale).toBeGreaterThan(rb.morale);
    // the harbour's books say what it came to: the better price, the dues not asked and the half of the repairs
    const mended = (ra.hull - 50) * 2.2 * (1 - PATRON.repair);
    const gross = ra.sold; // (no dues were taken from it)
    expect(patronGain(a.ports.wren, OWN_FACTION)).toBeCloseTo((gross * PATRON.edge[3]) / (1 + PATRON.edge[3]) + gross * dues + mended, 4);
    expect(patronGain(b.ports.wren, OWN_FACTION)).toBe(0);
    // …and that is the gold by which the patron's ship is the richer (the house's tithe on the better profit aside)
    expect(sa.gold - sb.gold).toBeGreaterThan(patronGain(a.ports.wren, OWN_FACTION) * 0.8);
    expect(sa.gold - sb.gold).toBeLessThanOrEqual(patronGain(a.ports.wren, OWN_FACTION) + 0.01);

    // a patron of the first step is asked no dues but is paid the plain price
    const { w: c, s: sc } = withShip(11, 'auremar');
    befriend(c, 'wren', 1);
    expect(patronStep(c.ports.wren, OWN_FACTION)).toBe(1);
    expect(patronEdge(c.ports.wren, OWN_FACTION)).toBe(0);
    expect(tariffFor(c.ports.wren, OWN_FACTION)).toBe(0);
    expect(sc.alive).toBe(true);
  });

  it('is reckoned with by the captains: a cargo for a befriended harbour is worth more, and one bought there costs less', () => {
    const { w: a, s: sa } = withShip(11, 'auremar');
    advance(a, 24 * 3);
    // wait for the ship to lie in harbour with time to think
    for (let h = 0; h < 24 * 20 && sa.state !== 'docked'; h++) advance(a, 1);
    expect(sa.state).toBe('docked');
    const here = sa.portId!;
    const b = twin(a);
    const sb = b.ships.find((x) => x.id === sa.id)!;
    const others = openPorts(a).filter((p) => p.id !== here && p.kind !== 'haven').map((p) => p.id);
    for (const id of others) befriend(a, id, 3);
    const la = tradeOutlook(a, sa);
    const lb = tradeOutlook(b, sb);
    let better = 0;
    for (const id of others) {
      const pa = la.find((x) => x.port === id)!;
      const pb = lb.find((x) => x.port === id)!;
      // never worth less; and where there is a cargo to carry, worth more
      expect(pa.profit!).toBeGreaterThanOrEqual(pb.profit!);
      if (pb.qty > 0 && pa.profit! > pb.profit!) better++;
    }
    expect(better).toBeGreaterThan(0);
    // and from a befriended harbour the same cargoes cost less
    const c = twin(b);
    const sc = c.ships.find((x) => x.id === sa.id)!;
    befriend(c, here, 3);
    const lc = tradeOutlook(c, sc);
    const sum = (l: typeof lc) => l.reduce((x, o) => x + (o.profit ?? 0), 0);
    expect(sum(lc)).toBeGreaterThan(sum(lb));
  });

  it('a fleet befriended with every harbour trades on for months; no other house gains by it', () => {
    const w = createWorld(7);
    advance(w, 24 * 3);
    const mine = ['auremar', 'tidewick', 'corran'].map((h) => grantShip(w, h)!);
    for (let day = 0; day < 120; day++) {
      for (const p of openPorts(w)) if (p.kind !== 'haven') befriend(w, p.id, 3);
      advance(w, 24);
    }
    expect(ownShips(w).length).toBeGreaterThanOrEqual(2);
    for (const s of mine) expect(s.stats.trips).toBeGreaterThan(s.alive ? 25 : 0);
    let gained = 0;
    for (const port of Object.values(w.ports)) {
      expect(Object.keys(port.patron).every((f) => f === OWN_FACTION)).toBe(true);
      gained += patronGain(port, OWN_FACTION);
      if (PORT[port.id].kind === 'haven' || port.vacant) expect(patronGiven(port, OWN_FACTION)).toBe(0);
    }
    expect(gained).toBeGreaterThan(500);
    // the standing never passes what a harbour remembers
    for (const p of openPorts(w)) expect(patronGifts(w.ports[p.id], OWN_FACTION)).toBeLessThanOrEqual(PATRON.cap + 1e-9);
    // it survives a save
    const again = twin(w);
    expect(patronStep(again.ports.corran, OWN_FACTION)).toBe(patronStep(w.ports.corran, OWN_FACTION));
    expect(patronGain(again.ports.corran, OWN_FACTION)).toBe(patronGain(w.ports.corran, OWN_FACTION));
  }, 60000);

  it('reads a save from before patronage (version 8): no harbour has a patron yet, and gifts can be given', () => {
    const { w } = withShip(9, 'tidewick');
    advance(w, 24 * 5);
    const old = JSON.parse(serialize(w));
    old.version = 8;
    for (const p of Object.values(old.ports) as Record<string, unknown>[]) delete p.patron;
    const up = deserialize(JSON.stringify(old))!;
    expect(up.version).toBe(SAVE_VERSION);
    for (const p of Object.values(up.ports)) expect(p.patron).toEqual({});
    expect(patronStep(up.ports.tidewick, OWN_FACTION)).toBe(0);
    befriend(up, 'tidewick', 2);
    expect(patronStep(up.ports.tidewick, OWN_FACTION)).toBe(2);
    advance(up, 24 * 10);
    expect(ownShips(up).length).toBe(1);
  });
});
