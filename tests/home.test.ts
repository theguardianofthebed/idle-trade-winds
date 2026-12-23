// The harbour's own ship: a ship of the player's whose captain is set to hold to home (the 'honor' dial) is made
// much of in its home harbour whenever it comes home to trade — for that stay it buys a little cheaper there and
// sells a little dearer (src/sim/home.ts). Only the player's ships, no dice; on top of a patron's or kin's price,
// and never together with a regular's or a long-absent sail's.
import { readFileSync, readdirSync } from 'node:fs';
import { join } from 'node:path';
import { describe, expect, it } from 'vitest';
import { OWN_FACTION } from '../src/sim/data';
import { edgeOf, homePart, noteEdgeGain, ownEdges, regularPart, roamPart } from '../src/sim/flag';
import { STRATEGIES, launchOwn, orderSail, setDial, setRule, setStrategy, sponsor, sponsorCost } from '../src/sim/fleet';
import { HOME, daysFromHome, holds, homeCalls, homeDue, homeEdge, homeGain, homePull, homeRate, isHome, noteHomeLanding, noteHomeLeaving, pullTold } from '../src/sim/home';
import { depart, merchantArrive, merchantPlan } from '../src/sim/merchants';
import { PATRON, patronEdge, patronGain, patronStep } from '../src/sim/patron';
import { REGULAR, noteCall, regularEdge, regularGain } from '../src/sim/regular';
import { ROAM, noteLanding, roamEdge, roamGain } from '../src/sim/roam';
import { deserialize, serialize } from '../src/sim/save';
import { advance } from '../src/sim/sim';
import { SAVE_VERSION, createWorld } from '../src/sim/world';
import { bindWorld, setLang } from '../src/ui/i18n';
import { ko } from '../src/ui/lang/ko';
import { en } from '../src/ui/lang/en';
import { logbookHtml } from '../src/ui/logbook';
import { homeHtml, ownBookHtml, roamHtml } from '../src/ui/shipbook';
import { grantShip } from '../scripts/grant';
import type { Ship, World } from '../src/sim/types';

const HOMEPORT = 'auremar';
function withShip(seed = 11, port = HOMEPORT): { w: World; s: Ship } {
  const w = createWorld(seed);
  advance(w, 24 * 2);
  w.player.favor = 100;
  const s = launchOwn(w, port, 'favor')!;
  // (a captain set to hold to home: the only kind a home harbour makes much of)
  setDial(w, s.id, 'honor', 1);
  return { w, s };
}
/** the ship has been to sea and comes home to trade */
function comeHome(w: World, s: Ship) {
  // (it has traded in another harbour — whatever it was promised for the voyage there is over — and puts to sea for home)
  s.state = 'docked'; s.portId = 'wren';
  noteHomeLanding(w, s, 'wren');
  noteHomeLeaving(w, s, s.homePortId);
  s.portId = s.homePortId;
  noteHomeLanding(w, s, s.homePortId);
}
const twin = (w: World) => deserialize(serialize(w))!;
const read = (html: string) => html.replace(/<[^>]+>/g, '');
const DAY = 24;
/** try other figures for the rule, and put them back */
function withRule<T>(figures: Partial<typeof HOME>, run: () => T): T {
  const keep = { ...HOME };
  Object.assign(HOME, figures);
  try { return run(); } finally { Object.assign(HOME, keep); }
}

describe('the harbour’s own ship', () => {
  it('a ship is its home harbour’s own once it has come home to trade — not on the day it is launched there, and nowhere else', () => {
    const { w, s } = withShip();
    expect(s.homePortId).toBe(HOMEPORT);
    // just launched, lying at home: a caller like any other (it has not come home yet) — but its captain knows what coming home will be worth
    expect(isHome(s, HOMEPORT)).toBe(false);
    expect(homeEdge(w, s, HOMEPORT)).toBe(0);
    expect(homeEdge(w, s, HOMEPORT, 30)).toBe(HOME.edge);
    expect(homeCalls(s)).toBe(0);
    comeHome(w, s);
    expect(isHome(s, HOMEPORT)).toBe(true);
    expect(homeEdge(w, s, HOMEPORT)).toBe(HOME.edge);
    expect(homeCalls(s)).toBe(1);
    // (lying there for days does not end it)
    w.t += 5 * DAY;
    expect(homeEdge(w, s, HOMEPORT)).toBe(HOME.edge);
    // no other harbour is its home, lying there or weighing the road
    expect(homeEdge(w, s, 'wren')).toBe(0);
    expect(homeEdge(w, s, 'wren', 30)).toBe(0);
    expect(isHome(s, 'wren')).toBe(false);
    noteHomeLanding(w, s, 'wren');
    expect(isHome(s, HOMEPORT)).toBe(false);
    expect(homeCalls(s)).toBe(1);
  });

  it('only a captain set to hold to home, and more the higher the dial: the ready-made steady, daring and pathfinder get nothing', () => {
    const { w, s } = withShip();
    comeHome(w, s);
    for (const [v, k] of [[1, 1], [HOME.full, 1], [(HOME.full + HOME.from) / 2, 0.5], [HOME.from, 0], [0.5, 0], [0, 0]]) {
      setDial(w, s.id, 'honor', v);
      expect(holds(s)).toBeCloseTo(k, 9);
      expect(homeRate(s)).toBeCloseTo(HOME.edge * k, 9);
      expect(homeEdge(w, s, HOMEPORT)).toBeCloseTo(HOME.edge * k, 9);
      expect(homeEdge(w, s, HOMEPORT, 30)).toBeCloseTo(HOME.edge * k, 9);
    }
    // (the owner's tenth between the careful and the bold setting rests on these being left alone)
    expect(STRATEGIES.steady.honor).toBeLessThanOrEqual(HOME.from);
    expect(STRATEGIES.daring.honor).toBeLessThanOrEqual(HOME.from);
    expect(STRATEGIES.pathfinder.honor).toBeLessThanOrEqual(HOME.from);
    expect(STRATEGIES.provider.honor).toBeGreaterThanOrEqual(HOME.full);
    // (…and feel no pull, however long away: the ship is put far from home for this)
    s.state = 'docked'; s.portId = 'wren';
    s.own!.homeT = w.t - 40 * DAY;
    for (const p of ['steady', 'daring', 'pathfinder'] as const) { setStrategy(w, s.id, p); expect(homeRate(s)).toBe(0); expect(homePull(w, s, HOMEPORT)).toBe(0); expect(pullTold(w, s, HOMEPORT)).toBe(false); }
    setStrategy(w, s.id, 'provider');
    expect(homeRate(s)).toBe(HOME.edge);
    expect(homePull(w, s, HOMEPORT)).toBe(HOME.pull);
    // a homecoming is not counted for a captain who is given nothing for it
    setStrategy(w, s.id, 'steady');
    const n = homeCalls(s);
    comeHome(w, s);
    expect(homeCalls(s)).toBe(n);
    expect(isHome(s, HOMEPORT)).toBe(false);
  });

  it('only the player’s ships, and no dice', () => {
    const { w, s } = withShip();
    const other = w.ships.find((x) => x.alive && !x.own && x.kind === 'merchant')!;
    other.captain.traits.honor = 1;
    const before = serialize(w);
    noteHomeLeaving(w, other, other.homePortId);
    noteHomeLanding(w, other, other.homePortId);
    expect(serialize(w)).toBe(before);
    expect(homeEdge(w, other, other.homePortId, 0)).toBe(0);
    expect(homeEdge(w, other, other.homePortId)).toBe(0);
    expect(holds(other)).toBe(0);
    withRule({ pull: 50 }, () => expect(homePull(w, other, other.homePortId)).toBe(0));
    expect(edgeOf(w, w.ports[other.homePortId], other, 0)).toBe(0);
    const rng = JSON.stringify(w.rng);
    comeHome(w, s);
    homeEdge(w, s, HOMEPORT);
    withRule({ pull: 50 }, () => homePull(w, s, HOMEPORT));
    daysFromHome(w, s);
    expect(JSON.stringify(w.rng)).toBe(rng);
  });

  it('seas whose ships of the player’s are not set to hold to home are the same seas, whatever the rule is worth', () => {
    const run = (edge: number, pull: number, own: boolean) => withRule({ edge, pull }, () => {
      const w = createWorld(23);
      advance(w, 24 * 3);
      if (own) for (const [h, p] of [['auremar', 'steady'], ['tidewick', 'daring'], ['corran', 'pathfinder']] as const) grantShip(w, h, p);
      advance(w, 24 * 30);
      // (the ships' homecomings are remembered either way: only what they are worth is the rule's)
      return serialize(w);
    });
    expect(run(0.2, 300, false)).toBe(run(0, 0, false));
    expect(run(0.2, 300, true)).toBe(run(0, 0, true));
  });

  it('the same cargo on the same quay: the harbour’s own ship is paid the better price, and the ship’s book says what it came to', () => {
    const { w: a, s: sa } = withShip(11, HOMEPORT);
    a.ports[HOMEPORT].standing[OWN_FACTION] = 0;
    const b = twin(a);
    const sb = b.ships.find((x) => x.id === sa.id)!;
    // (b's captain goes his own way)
    setDial(b, sb.id, 'honor', 0.5);
    const arrive = (w: World, s: Ship) => {
      s.state = 'docked'; s.portId = 'wren';
      depart(w, s, HOMEPORT);
      s.cargo = { tea: 24 };
      s.gold = 2000;
      // (a voyage that lost money: no crew's share is taken of it, so the two ships' coin differs by the better price alone)
      s.merchant!.trip = { from: 'wren', to: HOMEPORT, startT: w.t - 30, expected: 0, spent: 50000, goods: { tea: 24 }, incident: false };
      const trade = w.ports[HOMEPORT].tradeToday;
      merchantArrive(w, s, HOMEPORT);
      return w.ports[HOMEPORT].tradeToday - trade;
    };
    const ra = arrive(a, sa);
    const rb = arrive(b, sb);
    expect(isHome(sa, HOMEPORT)).toBe(true);
    expect(isHome(sb, HOMEPORT)).toBe(false);
    expect(ra / rb).toBeCloseTo(1 + HOME.edge, 6);
    expect(homeGain(sa)).toBeCloseTo(sa.gold - sb.gold, 6);
    expect(homeGain(sb)).toBe(0);
    expect(homeCalls(sa)).toBe(1);
    expect(homeCalls(sb)).toBe(0);
    // the voyage's line in the logbook is marked with what the home harbour's price added to the sale — and only that one
    expect(sa.own!.logbook[0].home).toBe(Math.round(homeGain(sa)));
    expect(sb.own!.logbook[0].home).toBeUndefined();
    for (const [lang, dict] of [['ko', ko], ['en', en]] as const) {
      setLang(lang);
      bindWorld(a);
      const mark = dict['lb.mark.home'].split('+')[0].trim();
      expect(read(logbookHtml(sa, true)).toLowerCase()).toContain(mark.toLowerCase());
      expect(read(logbookHtml(sb, true)).toLowerCase()).not.toContain(mark.toLowerCase());
    }
    setLang('ko');
    // no harbour's book of patrons, no regular's or welcome's book and no flag's ledger was written for it
    expect(patronGain(a.ports[HOMEPORT], OWN_FACTION)).toBe(0);
    expect(regularGain(sa)).toBe(0);
    expect(roamGain(sa)).toBe(0);
    expect(a.player.flag.gain).toBe(b.player.flag.gain);
  });

  it('it ends when the ship leaves: driven back in, or in for shelter, it is a caller like any other', () => {
    const { w, s } = withShip(11, HOMEPORT);
    w.ports[HOMEPORT].standing[OWN_FACTION] = 0;
    comeHome(w, s);
    s.state = 'docked'; s.portId = HOMEPORT;
    expect(homeEdge(w, s, HOMEPORT)).toBe(HOME.edge);
    // it puts to sea for another harbour…
    s.cargo = { grain: 24 };
    s.merchant!.trip = { from: HOMEPORT, to: 'tidewick', startT: w.t, expected: 0, spent: 300, goods: { grain: 24 }, incident: false };
    depart(w, s, 'tidewick');
    expect(isHome(s, HOMEPORT)).toBe(false);
    // …and comes back into home (chased, or for shelter), however often: no homecoming, no better price
    const calls = homeCalls(s);
    const gain = homeGain(s);
    for (let i = 0; i < 12; i++) {
      s.state = 'docked'; s.portId = HOMEPORT;
      merchantArrive(w, s, HOMEPORT);
      expect(isHome(s, HOMEPORT)).toBe(false);
      expect(edgeOf(w, w.ports[HOMEPORT], s)).toBe(0);
      if (!s.cargo.grain) break; // (it sold there after all — at a caller's price)
    }
    expect(homeCalls(s)).toBe(calls);
    expect(homeGain(s)).toBe(gain);
    expect(s.own!.logbook[0]?.home).toBeUndefined();
    // chased back empty into home, the voyage for the other harbour ending there: it did not come home to trade
    comeHome(w, s);
    s.state = 'docked'; s.portId = HOMEPORT;
    s.cargo = {};
    s.merchant!.trip = { from: HOMEPORT, to: 'tidewick', startT: w.t, expected: 0, spent: 0, goods: {}, incident: false };
    depart(w, s, 'tidewick');
    const n = homeCalls(s);
    s.state = 'docked'; s.portId = HOMEPORT;
    merchantArrive(w, s, HOMEPORT);
    expect(s.merchant!.trip).toBeUndefined();
    expect(isHome(s, HOMEPORT)).toBe(false);
    expect(homeCalls(s)).toBe(n);
    expect(edgeOf(w, w.ports[HOMEPORT], s)).toBe(0);
  });

  it('a ship that put to sea for another harbour and is turned for home at sea is promised nothing, whatever the dial says', () => {
    for (const before of [0.3, 1]) {
      const { w, s } = withShip();
      w.ports[HOMEPORT].standing[OWN_FACTION] = 0;
      setDial(w, s.id, 'honor', before);
      s.state = 'docked'; s.portId = HOMEPORT;
      s.cargo = { tea: 24 };
      s.merchant!.trip = { from: HOMEPORT, to: 'wren', startT: w.t, expected: 0, spent: 300, goods: { tea: 24 }, incident: false };
      depart(w, s, 'wren');
      w.t += 6;
      // the player puts the helm over (this does not pass through `depart`) and turns the dial all the way up
      expect(orderSail(w, s.id, HOMEPORT)).toBe(true);
      setDial(w, s.id, 'honor', 1);
      expect(homeDue(s)).toBe(0);
      // (the book does not promise what it will not get)
      bindWorld(w);
      expect(read(homeHtml(w, s))).toContain(read(ko['sb.home.turned']).split('{port}')[1].split('{from}')[0].trim().slice(0, 12));
      const gain = homeGain(s);
      s.state = 'docked'; s.portId = HOMEPORT;
      merchantArrive(w, s, HOMEPORT);
      expect(s.cargo.tea ?? 0).toBe(0);
      expect(isHome(s, HOMEPORT)).toBe(false);
      expect(homeCalls(s)).toBe(0);
      expect(homeGain(s)).toBe(gain);
      expect(s.own!.logbook[0].home).toBeUndefined();
      // the next time it puts to sea for home, it is promised what the dial stands for
      s.state = 'docked'; s.portId = 'wren';
      depart(w, s, HOMEPORT);
      expect(homeDue(s)).toBe(HOME.edge);
      noteHomeLanding(w, s, HOMEPORT);
      expect(homeEdge(w, s, HOMEPORT)).toBe(HOME.edge);
    }
  });

  it('a voyage that ended astray takes its promise with it: the next putting to sea for home begins anew', () => {
    const { w, s } = withShip();
    setDial(w, s.id, 'honor', 0.3);
    s.state = 'docked'; s.portId = 'wren';
    s.cargo = {};
    s.merchant!.trip = { from: 'wren', to: HOMEPORT, startT: w.t, expected: 0, spent: 0, goods: {}, incident: false };
    depart(w, s, HOMEPORT);
    expect(homeDue(s)).toBe(0);
    // driven empty into another harbour: the voyage ends there
    s.state = 'docked'; s.portId = 'tidewick';
    merchantArrive(w, s, 'tidewick');
    expect(s.merchant!.trip).toBeUndefined();
    // the captain is told to hold to home, and sets out for it anew: he gets what he now reckons with
    setDial(w, s.id, 'honor', 1);
    s.state = 'docked'; s.portId = 'tidewick';
    depart(w, s, HOMEPORT);
    expect(homeDue(s)).toBe(HOME.edge);
    noteHomeLanding(w, s, HOMEPORT);
    expect(homeEdge(w, s, HOMEPORT)).toBe(HOME.edge);
  });

  it('the dial as it stood when the ship put to sea for home is the most the price is worth: turning it up on the way or at the quay buys nothing', () => {
    // set low when the road was chosen, turned up at sea: a caller like any other
    const { w, s } = withShip();
    setDial(w, s.id, 'honor', 0.3);
    s.state = 'docked'; s.portId = 'wren';
    depart(w, s, HOMEPORT);
    setDial(w, s.id, 'honor', 1);
    noteHomeLanding(w, s, HOMEPORT);
    expect(isHome(s, HOMEPORT)).toBe(false);
    expect(homeCalls(s)).toBe(0);
    // lying at home having come in with the dial low, and turned up there: nothing
    expect(homeEdge(w, s, HOMEPORT)).toBe(0);
    // set half way, turned up at sea: the half it sailed with — and turned down at the quay, what the dial says now
    const half = (HOME.from + HOME.full) / 2;
    setDial(w, s.id, 'honor', half);
    s.state = 'docked'; s.portId = 'wren';
    depart(w, s, HOMEPORT);
    setDial(w, s.id, 'honor', 1);
    noteHomeLanding(w, s, HOMEPORT);
    expect(homeEdge(w, s, HOMEPORT)).toBeCloseTo(HOME.edge / 2, 9);
    setDial(w, s.id, 'honor', 0);
    expect(homeEdge(w, s, HOMEPORT)).toBe(0);
    // (put back to sea for home after a run for shelter with the dial turned up meanwhile: what it stood for first)
    setDial(w, s.id, 'honor', half);
    s.state = 'docked'; s.portId = 'wren';
    depart(w, s, HOMEPORT);
    setDial(w, s.id, 'honor', 1);
    s.state = 'docked'; s.portId = 'tidewick';
    depart(w, s, HOMEPORT);
    noteHomeLanding(w, s, HOMEPORT);
    expect(homeEdge(w, s, HOMEPORT)).toBeCloseTo(HOME.edge / 2, 9);
  });

  it('of the prices that are the ship’s own doing only one is paid at home: its home harbour’s, unless a regular’s there is better', () => {
    const { w, s } = withShip();
    const port = w.ports[HOMEPORT];
    setDial(w, s.id, 'greed', 0);
    for (let i = 0; i < REGULAR.calls; i++) { w.t += DAY; noteCall(w, s, HOMEPORT); }
    comeHome(w, s);
    expect(regularEdge(w, s, HOMEPORT)).toBe(REGULAR.edge);
    expect(homeEdge(w, s, HOMEPORT)).toBe(HOME.edge);
    // (were the two added, a ship that shuttles home would be paid twice over for the same quay)
    expect(edgeOf(w, port, s)).toBe(Math.max(REGULAR.edge, HOME.edge));
    if (HOME.edge >= REGULAR.edge) {
      expect(ownEdges(w, port, s)).toEqual({ regular: 0, roam: 0, home: HOME.edge });
      expect(homePart(w, port, s, 80)).toBeCloseTo(80, 9);
      expect(regularPart(w, port, s, 80)).toBe(0);
    }
    // with the dial for home half way, the regular's price is the better one: that one is paid and booked, the home harbour's not
    setDial(w, s.id, 'honor', HOME.from + (HOME.full - HOME.from) * 0.25);
    expect(homeEdge(w, s, HOMEPORT)).toBeCloseTo(HOME.edge / 4, 9);
    if (HOME.edge / 4 < REGULAR.edge) {
      expect(ownEdges(w, port, s)).toEqual({ regular: REGULAR.edge, roam: 0, home: 0 });
      expect(edgeOf(w, port, s)).toBe(REGULAR.edge);
      const gain = homeGain(s);
      noteEdgeGain(w, port, s, 50);
      expect(homeGain(s)).toBe(gain);
      expect(regularGain(s)).toBeCloseTo(50, 9);
    }
    // a roaming captain home after a long absence: the one or the other, never both
    const { w: v, s: r } = withShip();
    setDial(v, r.id, 'wander', 1);
    v.t += (ROAM.days + 1) * DAY;
    comeHome(v, r);
    noteLanding(v, r, HOMEPORT);
    expect(roamEdge(v, r, HOMEPORT)).toBe(ROAM.edge);
    expect(edgeOf(v, v.ports[HOMEPORT], r)).toBe(Math.max(ROAM.edge, HOME.edge));
    const own = ownEdges(v, v.ports[HOMEPORT], r);
    expect([own.roam, own.home].filter((x) => x > 0).length).toBe(1);
    // (…and the ship's book claims only the one that is paid: the other line does not say "for this stay")
    r.state = 'docked'; r.portId = HOMEPORT;
    setLang('ko');
    bindWorld(v);
    const nowRoam = read(ko['sb.roam.now']).split('{port}')[0].trim();
    const nowHome = read(ko['sb.home.now']).split('{port}')[0].trim();
    expect(read(roamHtml(v, r)).includes(nowRoam)).toBe(own.roam > 0);
    expect(read(homeHtml(v, r)).includes(nowHome) && !read(homeHtml(v, r)).includes(read(ko['sb.home.other']).split('{what}')[1].trim().slice(0, 8))).toBe(own.home > 0);
    // …and away from home nothing of this file touches what the others are worth
    r.portId = 'wren';
    noteLanding(v, r, 'tidewick');
    expect(ownEdges(v, v.ports.tidewick, r)).toEqual({ regular: 0, roam: ROAM.edge, home: 0 });
  });

  it('on top of a patron’s price, and each is booked to its own', () => {
    const { w: a, s: sa } = withShip(11, HOMEPORT);
    const port = a.ports[HOMEPORT];
    for (let n = 0; n < 12 && patronStep(port, OWN_FACTION) < 3; n++) {
      a.factions[OWN_FACTION].treasury += sponsorCost(a, HOMEPORT);
      sponsor(a, HOMEPORT);
    }
    expect(patronEdge(port, OWN_FACTION)).toBe(PATRON.edge[3]);
    expect(edgeOf(a, port, sa)).toBe(PATRON.edge[3]);
    expect(edgeOf(a, port, sa, 24)).toBeCloseTo(PATRON.edge[3] + HOME.edge, 12);
    comeHome(a, sa);
    expect(edgeOf(a, port, sa)).toBeCloseTo(PATRON.edge[3] + HOME.edge, 12);
    expect(homePart(a, port, sa, 90)).toBeCloseTo((90 * HOME.edge) / (HOME.edge + PATRON.edge[3]), 9);
    expect(regularPart(a, port, sa, 90)).toBe(0);
    expect(roamPart(a, port, sa, 90)).toBe(0);
    const was = patronGain(port, OWN_FACTION);
    noteEdgeGain(a, port, sa, 90);
    expect(homeGain(sa)).toBeCloseTo((90 * HOME.edge) / (HOME.edge + PATRON.edge[3]), 9);
    expect(patronGain(port, OWN_FACTION) - was).toBeCloseTo((90 * PATRON.edge[3]) / (HOME.edge + PATRON.edge[3]), 9);
  });

  it('the pull of home grows with the days away, for such a captain and toward home alone', () => {
    withRule({ pull: 60 }, () => {
      const { w, s } = withShip();
      // lying at home: none
      expect(daysFromHome(w, s)).toBe(0);
      expect(homePull(w, s, HOMEPORT)).toBe(0);
      s.state = 'docked'; s.portId = HOMEPORT;
      depart(w, s, 'wren');
      w.t += 1;
      expect(homePull(w, s, HOMEPORT)).toBeGreaterThan(0);
      expect(pullTold(w, s, HOMEPORT)).toBe(false);
      w.t += (HOME.longing / 2) * DAY - 1;
      expect(daysFromHome(w, s)).toBeCloseTo(HOME.longing / 2, 9);
      expect(homePull(w, s, HOMEPORT)).toBeCloseTo(30, 9);
      expect(homePull(w, s, 'wren')).toBe(0);
      // (…and he says so once it weighs: not on the first day out)
      expect(pullTold(w, s, HOMEPORT)).toBe(true);
      expect(pullTold(w, s, 'wren')).toBe(false);
      w.t += HOME.longing * DAY;
      expect(homePull(w, s, HOMEPORT)).toBe(60);
      // by the dial, as the price is
      setDial(w, s.id, 'honor', (HOME.from + HOME.full) / 2);
      expect(homePull(w, s, HOMEPORT)).toBeCloseTo(30, 9);
      setDial(w, s.id, 'honor', HOME.from);
      expect(homePull(w, s, HOMEPORT)).toBe(0);
      // home again: it begins anew
      setDial(w, s.id, 'honor', 1);
      s.portId = null;
      noteHomeLanding(w, s, HOMEPORT);
      s.state = 'docked'; s.portId = HOMEPORT;
      expect(homePull(w, s, HOMEPORT)).toBe(0);
    });
    withRule({ pull: 0 }, () => {
      const { w, s } = withShip();
      w.t += 40 * DAY; s.state = 'sailing'; s.portId = null;
      expect(homePull(w, s, HOMEPORT)).toBe(0);
    });
  });

  it('the pull decides roads, and the captain says so — in the six reasons he gives, never the one left out', () => {
    // the same captain in the same harbour, long away from home: with the pull strong enough he makes for home and
    // says why; without it he says nothing of the kind
    const plan = (pull: number) => withRule({ pull }, () => {
      const { w, s } = withShip(11, HOMEPORT);
      setRule(w, s.id, 'waitStorm', false);
      s.state = 'docked'; s.portId = 'wren';
      s.own!.homeT = w.t - 30 * DAY;
      s.gold = 3000;
      s.busyUntil = w.t;
      merchantPlan(w, s);
      return { dest: s.destPortId, said: s.decision!.reasons.map((r) => r.key), n: s.decision!.reasons.length };
    });
    const pulled = plan(1e6);
    expect(pulled.dest).toBe(HOMEPORT);
    expect(pulled.said).toContain('why.longing');
    expect(pulled.n).toBeLessThanOrEqual(6);
    expect(plan(0).said).not.toContain('why.longing');
    // in a living sea: every road home chosen under a pull that weighs names it, however many other reasons there were
    withRule({ pull: 400 }, () => {
      const w = createWorld(7);
      advance(w, 24 * 5);
      const mine = ['auremar', 'tidewick', 'corran'].map((h) => grantShip(w, h, 'provider')!);
      let homeward = 0;
      let full = 0;
      const seen: Record<string, number> = {};
      for (let h = 0; h < 24 * 60; h += 1) {
        advance(w, 1);
        for (const s of mine) {
          const d = s.decision;
          if (!s.alive || !d || seen[s.id] === d.t || (d.key !== 'goal.trade' && d.key !== 'goal.ballast')) continue;
          seen[s.id] = d.t;
          if (String(d.params?.port) !== s.homePortId) { expect(d.reasons.some((r) => r.key === 'why.longing' || r.key === 'why.homeShip')).toBe(false); continue; }
          homeward++;
          if (d.reasons.length >= 6) full++;
          expect(d.reasons.length).toBeLessThanOrEqual(6);
          // (he left at least an hour ago when this is read: the days away he named are those of the moment he chose)
          const named = d.reasons.find((r) => r.key === 'why.longing');
          if (d.key === 'goal.trade') expect(d.reasons.some((r) => r.key === 'why.homeShip' || r.key === 'why.regular' || r.key === 'why.longAway')).toBe(true);
          if (named) expect(Number(named.params?.days)).toBeGreaterThanOrEqual(1);
        }
      }
      expect(homeward).toBeGreaterThan(20);
      // (the case the rule is for: a captain with six reasons and more — the home ones were kept)
      expect(full).toBeGreaterThan(3);
    });
  });

  it('the rule can be taken out: with the price at nothing the home harbour does nothing and nothing is said of it', () => {
    const { w, s } = withShip();
    comeHome(w, s);
    withRule({ edge: 0, pull: 0 }, () => {
      expect(homeEdge(w, s, HOMEPORT)).toBe(0);
      expect(homeEdge(w, s, HOMEPORT, 10)).toBe(0);
      expect(homePull(w, s, HOMEPORT)).toBe(0);
      expect(edgeOf(w, w.ports[HOMEPORT], s)).toBe(0);
      expect(homeHtml(w, s)).toBe('');
    });
  });

  it('what a home harbour does for its own ship is decided in home.ts alone: no other rule reads a ship’s homecomings', () => {
    const dir = join(__dirname, '..', 'src', 'sim');
    const allowed = new Set(['home.ts', 'types.ts', 'fleet.ts', 'save.ts']);
    const readers = readdirSync(dir).filter((f) => f.endsWith('.ts') && /\.athome\b|\.homing\b|\.homeT\b|\bhomeT:|homeGain\b(?!\()|homeCalls\b(?!\()/.test(readFileSync(join(dir, f), 'utf8').replace(/import \{[^}]*\} from '\.\/home';/g, '')));
    expect(readers.filter((f) => !allowed.has(f))).toEqual([]);
    // (the price itself is asked for in flag.ts alone, and the captain's word, the pull and the landing in merchants.ts)
    const users = readdirSync(dir).filter((f) => f.endsWith('.ts') && /from '\.\/home'/.test(readFileSync(join(dir, f), 'utf8')));
    expect(users.sort()).toEqual(['flag.ts', 'merchants.ts']);
  });

  it('a ship in a living sea comes home so, its captain says why he goes, and what he says is true when he lands', () => {
    const w = createWorld(7);
    advance(w, 24 * 5);
    const mine = ['auremar', 'tidewick', 'corran'].map((h) => grantShip(w, h, 'provider')!);
    let told = 0;
    let kept = 0;
    let arrived = 0;
    const bound: Record<string, string | null> = {};
    for (let h = 0; h < 24 * 80; h += 1) {
      advance(w, 1);
      for (const s of mine) {
        if (!s.alive) continue;
        const d = s.decision;
        if (s.state !== 'docked' && d?.key === 'goal.trade' && d.reasons.some((r) => r.key === 'why.homeShip')) {
          // (he says it of his home harbour and of no other)
          expect(String(d.params?.port)).toBe(s.homePortId);
          // (…and then says nothing of being a regular or long away there: only one of the three is paid)
          expect(d.reasons.some((r) => r.key === 'why.regular' || r.key === 'why.longAway')).toBe(false);
          if (bound[s.id] !== s.homePortId) told++;
          bound[s.id] = s.homePortId;
        } else if (s.state === 'docked' && bound[s.id]) {
          // (a ship that ran into another harbour on the way has not come in yet — or never will: not counted)
          if (s.portId !== bound[s.id]) { if (s.merchant?.trip?.to !== bound[s.id]) bound[s.id] = null; continue; }
          arrived++;
          if (isHome(s, s.portId!) && ownEdges(w, w.ports[s.portId!], s).home > 0) kept++;
          bound[s.id] = null;
        } else if (s.state !== 'docked' && d?.key !== 'goal.trade') bound[s.id] = null;
      }
    }
    expect(told).toBeGreaterThan(5);
    // every one that came into home as he said was the harbour's own ship there — and most did come in
    expect(kept).toBe(arrived);
    expect(arrived).toBeGreaterThan(told * 0.7);
    expect(mine.reduce((a, s) => a + homeCalls(s), 0)).toBeGreaterThan(5);
    expect(mine.reduce((a, s) => a + homeGain(s), 0)).toBeGreaterThan(0);
  });

  it('an old world is read: its ships begin to count their homecomings now', () => {
    const { w, s } = withShip();
    comeHome(w, s);
    const old = JSON.parse(serialize(w));
    old.version = 19;
    for (const x of old.ships) if (x.own) { delete x.own.athome; delete x.own.homing; delete x.own.homeT; delete x.own.homeCalls; delete x.own.homeGain; }
    const up = deserialize(JSON.stringify(old))!;
    expect(up.version).toBe(SAVE_VERSION);
    const us = up.ships.find((x) => x.id === s.id)!;
    expect(us.own!.homeCalls).toBe(0);
    expect(us.own!.homeGain).toBe(0);
    // lying at home, it is a caller there until it has been away and come home again
    expect(isHome(us, HOMEPORT)).toBe(false);
    expect(homeEdge(up, us, HOMEPORT)).toBe(0);
    expect(daysFromHome(up, us)).toBe(0);
    advance(up, 24);
  });

  it('the ship’s book says where it stands, in both tongues, with the rule’s own figures', () => {
    for (const [lang, dict] of [['ko', ko], ['en', en]] as const) {
      setLang(lang);
      const { w, s } = withShip();
      bindWorld(w);
      const pct = String(+(HOME.edge * 100).toFixed(2));
      // just launched, lying at home: told what coming home will be worth
      s.state = 'docked'; s.portId = HOMEPORT;
      let html = read(homeHtml(w, s));
      expect(html).toContain(dict['sb.home']);
      expect(html).toContain(pct + '%');
      expect(html).not.toContain('{');
      expect(ownBookHtml(w, s)).toContain('sb-home');
      // away for a week: how long, and what coming home is worth
      depart(w, s, 'wren');
      w.t += 7 * DAY;
      html = read(homeHtml(w, s));
      expect(html).toMatch(/\b7\b/);
      expect(html).toContain(pct + '%');
      expect(html).not.toContain('{');
      // home again as the harbour's own
      s.state = 'docked'; s.portId = 'wren';
      noteHomeLanding(w, s, 'wren');
      depart(w, s, HOMEPORT);
      noteHomeLanding(w, s, HOMEPORT);
      s.state = 'docked'; s.portId = HOMEPORT;
      noteEdgeGain(w, w.ports[HOMEPORT], s, 40);
      html = read(homeHtml(w, s));
      expect(html).toContain(dict['sb.home.now'].split('{port}')[0].trim() || dict['sb.home.now'].split('{port}')[1].split('{pct}')[0].trim());
      expect(html).toMatch(/\b40\b/);
      expect(html).not.toContain('{');
      // a regular at home whose regular's price is the better one: the line says that one is paid, and does not promise the home price on top
      setDial(w, s.id, 'greed', 0);
      for (let i = 0; i < REGULAR.calls; i++) noteCall(w, s, HOMEPORT);
      if (REGULAR.edge > HOME.edge) {
        html = read(homeHtml(w, s));
        expect(html).toContain(dict['sb.reg']);
        expect(html).toContain(String(+(REGULAR.edge * 100).toFixed(2)) + '%');
        expect(html).not.toContain(dict['sb.home.now'].split('{pct}')[1].trim().slice(0, 10));
        expect(html).not.toContain('{');
      }
      setDial(w, s.id, 'greed', 0.5);
      // a captain who goes his own way: told which dial would change it, with its mark
      setDial(w, s.id, 'honor', 0.3);
      html = read(homeHtml(w, s));
      expect(html).toContain(String(Math.round(HOME.from * 100)));
      expect(html).toContain(pct + '%');
      expect(html).not.toContain('{');
    }
    setLang('ko');
  });
});
