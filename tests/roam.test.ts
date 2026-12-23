// A sail long unseen: a harbour a ship of the player's has not come into for a long while turns out for it — for
// that stay it sells to it a little cheaper and pays it a little more (src/sim/roam.ts). Only ships whose captain is
// set to roam (the 'wander' dial), only the player's, no dice; it comes on top of a patron's or kin's price.
import { readFileSync, readdirSync } from 'node:fs';
import { join } from 'node:path';
import { describe, expect, it } from 'vitest';
import { OWN_FACTION } from '../src/sim/data';
import { edgeOf, noteEdgeGain, regularPart, roamPart } from '../src/sim/flag';
import { STRATEGIES, launchOwn, setDial, setStrategy, sponsor, sponsorCost } from '../src/sim/fleet';
import { depart, merchantArrive } from '../src/sim/merchants';
import { PATRON, patronEdge, patronGain, patronStep } from '../src/sim/patron';
import { REGULAR, noteCall, regularEdge, regularGain } from '../src/sim/regular';
import { ROAM, daysAway, isGuest, longAway, noteLanding, noteLeaving, welcomingPorts, roamCalls, roamEdge, roamGain, roamRate, roams } from '../src/sim/roam';
import { deserialize, serialize } from '../src/sim/save';
import { advance } from '../src/sim/sim';
import { SAVE_VERSION, createWorld } from '../src/sim/world';
import { bindWorld, setLang } from '../src/ui/i18n';
import { ko } from '../src/ui/lang/ko';
import { en } from '../src/ui/lang/en';
import { logbookHtml } from '../src/ui/logbook';
import { ownBookHtml, roamHtml } from '../src/ui/shipbook';
import { grantShip } from '../scripts/grant';
import type { Ship, World } from '../src/sim/types';

function withShip(seed = 11, port = 'auremar'): { w: World; s: Ship } {
  const w = createWorld(seed);
  advance(w, 24 * 2);
  w.player.favor = 100;
  const s = launchOwn(w, port, 'favor')!;
  // (a captain set to roam: the only kind a harbour turns out for)
  setDial(w, s.id, 'wander', 1);
  return { w, s };
}
const twin = (w: World) => deserialize(serialize(w))!;
const read = (html: string) => html.replace(/<[^>]+>/g, '');
const DAY = 24;

describe('a sail long unseen', () => {
  it('a harbour the ship has never come into, or not for long, counts it long away — the one it was launched in does not', () => {
    const { w, s } = withShip();
    expect(longAway(w, s, 'auremar')).toBe(false);
    expect(daysAway(w, s, 'auremar')).toBe(0);
    expect(longAway(w, s, 'wren')).toBe(true);
    expect(daysAway(w, s, 'wren')).toBe(null);
    noteLanding(w, s, 'wren');
    expect(isGuest(s, 'wren')).toBe(true);
    expect(roamCalls(s)).toBe(1);
    expect(longAway(w, s, 'wren')).toBe(false);
    // the days pass: one hour short of the mark it is still a caller like any other…
    w.t += ROAM.days * DAY - 1;
    expect(longAway(w, s, 'wren')).toBe(false);
    // …but a captain weighing a road of two hours knows what he will be when he is there
    expect(longAway(w, s, 'wren', 2)).toBe(true);
    expect(roamEdge(w, s, 'wren', 2)).toBe(ROAM.edge);
    w.t += 1;
    expect(longAway(w, s, 'wren')).toBe(true);
    expect(daysAway(w, s, 'wren')).toBeCloseTo(ROAM.days, 9);
    // (for its book: never called at first, then the longest away)
    expect(welcomingPorts(w, s, ['wren', 'auremar', 'tidewick'])).toEqual(['tidewick', 'auremar', 'wren']);
  });

  it('the welcome is for the stay: it holds while the ship lies there, and is gone when it comes in again too soon', () => {
    const { w, s } = withShip();
    expect(roamEdge(w, s, 'wren')).toBe(0);
    noteLanding(w, s, 'wren');
    expect(roamEdge(w, s, 'wren')).toBe(ROAM.edge);
    // (lying there for days does not end it, and it is no guest anywhere else)
    w.t += 5 * DAY;
    expect(roamEdge(w, s, 'wren')).toBe(ROAM.edge);
    expect(roamEdge(w, s, 'tidewick')).toBe(0);
    // away and back within the month: a caller like any other, and no welcome counted
    noteLanding(w, s, 'tidewick');
    expect(isGuest(s, 'wren')).toBe(false);
    expect(isGuest(s, 'tidewick')).toBe(true);
    w.t += 3 * DAY;
    noteLanding(w, s, 'wren');
    expect(isGuest(s, 'wren')).toBe(false);
    expect(isGuest(s, 'tidewick')).toBe(false);
    expect(roamEdge(w, s, 'wren')).toBe(0);
    expect(roamCalls(s)).toBe(2);
    // …and that call began the month anew
    w.t += (ROAM.days - 1) * DAY;
    expect(longAway(w, s, 'wren')).toBe(false);
    expect(longAway(w, s, 'tidewick')).toBe(true);
  });

  it('only a captain set to roam, and more the higher the dial: the ready-made steady and daring get nothing', () => {
    const { w, s } = withShip();
    noteLanding(w, s, 'wren');
    for (const [v, k] of [[1, 1], [ROAM.full, 1], [(ROAM.full + ROAM.from) / 2, 0.5], [ROAM.from, 0], [0.5, 0], [0, 0]]) {
      setDial(w, s.id, 'wander', v);
      expect(roams(s)).toBeCloseTo(k, 9);
      expect(roamRate(s)).toBeCloseTo(ROAM.edge * k, 9);
      expect(roamEdge(w, s, 'wren')).toBeCloseTo(ROAM.edge * k, 9);
      expect(roamEdge(w, s, 'tidewick', 30)).toBeCloseTo(ROAM.edge * k, 9);
    }
    // (the owner's tenth between the careful and the bold setting rests on these two being left alone)
    expect(STRATEGIES.steady.wander).toBeLessThanOrEqual(ROAM.from);
    expect(STRATEGIES.daring.wander).toBeLessThanOrEqual(ROAM.from);
    expect(STRATEGIES.provider.wander).toBeLessThanOrEqual(ROAM.from);
    expect(STRATEGIES.pathfinder.wander).toBeGreaterThanOrEqual(ROAM.full);
    for (const p of ['steady', 'daring', 'provider'] as const) { setStrategy(w, s.id, p); expect(roamRate(s)).toBe(0); }
    setStrategy(w, s.id, 'pathfinder');
    expect(roamRate(s)).toBe(ROAM.edge);
    // a welcome is not counted for a captain who is given none (the landing is remembered all the same)
    setStrategy(w, s.id, 'steady');
    const n = roamCalls(s);
    noteLanding(w, s, 'corran');
    expect(roamCalls(s)).toBe(n);
    expect(longAway(w, s, 'corran')).toBe(false);
  });

  it('a harbour cannot be both: where the ship is a regular it has not been long away', () => {
    expect(ROAM.days).toBeGreaterThanOrEqual(REGULAR.days);
    const { w, s } = withShip();
    setDial(w, s.id, 'greed', 0);
    for (let i = 0; i < REGULAR.calls; i++) { w.t += DAY; noteCall(w, s, 'wren'); noteLanding(w, s, 'wren'); }
    expect(regularEdge(w, s, 'wren')).toBe(REGULAR.edge);
    expect(roamEdge(w, s, 'wren')).toBe(0);
    expect(edgeOf(w, w.ports.wren, s)).toBe(REGULAR.edge);
  });

  it('only the player’s ships, and no dice', () => {
    const { w, s } = withShip();
    const other = w.ships.find((x) => x.alive && !x.own && x.kind === 'merchant')!;
    other.captain.traits.wander = 1;
    const before = serialize(w);
    noteLanding(w, other, 'wren');
    expect(serialize(w)).toBe(before);
    expect(longAway(w, other, 'wren')).toBe(false);
    expect(roamEdge(w, other, 'wren', 0)).toBe(0);
    expect(edgeOf(w, w.ports.wren, other, 0)).toBe(0);
    const rng = JSON.stringify(w.rng);
    noteLanding(w, s, 'wren');
    welcomingPorts(w, s, ['wren', 'tidewick']);
    noteLeaving(w, s, 'tidewick', 20);
    roamEdge(w, s, 'wren');
    expect(JSON.stringify(w.rng)).toBe(rng);
    // (a harbour's name that is no harbour finds nothing)
    expect(daysAway(w, s, 'constructor')).toBe(null);
  });

  it('seas whose ships of the player’s are not set to roam are the same seas, whatever the welcome is worth', () => {
    const run = (edge: number, own: boolean) => {
      const keep = ROAM.edge;
      ROAM.edge = edge;
      try {
        const w = createWorld(23);
        advance(w, 24 * 3);
        if (own) for (const [h, p] of [['auremar', 'steady'], ['tidewick', 'daring'], ['corran', 'provider']] as const) grantShip(w, h, p);
        advance(w, 24 * 30);
        return serialize(w);
      } finally { ROAM.edge = keep; }
    };
    expect(run(0.2, false)).toBe(run(0, false));
    expect(run(0.2, true)).toBe(run(0, true));
  });

  it('the same cargo on the same quay: the sail long unseen is paid the better price, and the ship’s book says what it came to', () => {
    const { w: a, s: sa } = withShip(11, 'auremar');
    a.ports.wren.standing[OWN_FACTION] = 0;
    const b = twin(a);
    const sb = b.ships.find((x) => x.id === sa.id)!;
    // (b was in only the other day)
    sb.own!.seen.wren = b.t - 2 * DAY;
    const arrive = (w: World, s: Ship) => {
      s.cargo = { grain: 24 };
      s.gold = 2000;
      s.merchant!.trip = { from: 'auremar', to: 'wren', startT: w.t - 30, expected: 0, spent: 300, goods: { grain: 24 }, incident: false };
      const trade = w.ports.wren.tradeToday;
      merchantArrive(w, s, 'wren');
      return w.ports.wren.tradeToday - trade;
    };
    const ra = arrive(a, sa);
    const rb = arrive(b, sb);
    expect(isGuest(sa, 'wren')).toBe(true);
    expect(isGuest(sb, 'wren')).toBe(false);
    expect(ra / rb).toBeCloseTo(1 + ROAM.edge, 6);
    expect(roamGain(sa)).toBeCloseTo(sa.gold - sb.gold, 6);
    expect(roamGain(sb)).toBe(0);
    expect(roamCalls(sa)).toBe(1);
    expect(roamCalls(sb)).toBe(0);
    // the voyage's line in the logbook is marked with what the welcome added to the sale — and only that one
    expect(sa.own!.logbook[0].welcome).toBe(Math.round(roamGain(sa)));
    expect(sb.own!.logbook[0].welcome).toBeUndefined();
    for (const [lang, dict] of [['ko', ko], ['en', en]] as const) {
      setLang(lang);
      bindWorld(a);
      const mark = dict['lb.mark.guest'].split('+')[0].trim();
      expect(read(logbookHtml(sa, true))).toContain(mark);
      expect(read(logbookHtml(sb, true))).not.toContain(mark);
    }
    setLang('ko');
    // no harbour's book of patrons, no regular's book and no flag's ledger was written for it
    expect(patronGain(a.ports.wren, OWN_FACTION)).toBe(0);
    expect(regularGain(sa)).toBe(0);
    expect(a.player.flag.gain).toBe(b.player.flag.gain);
  });

  it('the welcome ends when the ship leaves: driven back in, or in for shelter, it is a caller like any other', () => {
    const { w, s } = withShip(11, 'auremar');
    w.ports.wren.standing[OWN_FACTION] = 0;
    s.state = 'docked'; s.portId = 'wren';
    noteLanding(w, s, 'wren');
    expect(roamEdge(w, s, 'wren')).toBe(ROAM.edge);
    // it puts to sea for another harbour…
    s.cargo = { grain: 24 };
    s.merchant!.trip = { from: 'wren', to: 'tidewick', startT: w.t, expected: 0, spent: 300, goods: { grain: 24 }, incident: false };
    depart(w, s, 'tidewick');
    expect(isGuest(s, 'wren')).toBe(false);
    // …and comes back into the one it left (chased, or for shelter), however often: no landing, no welcome, no better price
    const calls = roamCalls(s);
    const gain = roamGain(s);
    for (let i = 0; i < 12; i++) {
      s.state = 'docked'; s.portId = 'wren';
      merchantArrive(w, s, 'wren');
      expect(isGuest(s, 'wren')).toBe(false);
      expect(edgeOf(w, w.ports.wren, s)).toBe(0);
      if (!s.cargo.grain) break; // (it sold there after all — at a caller's price)
    }
    expect(roamCalls(s)).toBe(calls);
    expect(roamGain(s)).toBe(gain);
    expect(s.own!.logbook[0]?.welcome).toBeUndefined();
  });

  it('the dial as it stood when the ship put to sea is the most the welcome is worth: turning it up on the way or at the quay buys nothing', () => {
    // set low when the road was chosen, turned up at sea: no welcome
    const { w, s } = withShip();
    setDial(w, s.id, 'wander', 0.3);
    s.state = 'docked'; s.portId = 'auremar';
    depart(w, s, 'wren');
    setDial(w, s.id, 'wander', 1);
    noteLanding(w, s, 'wren');
    expect(isGuest(s, 'wren')).toBe(false);
    expect(roamCalls(s)).toBe(0);
    // lying in a harbour it came into with the dial low, and turned up there: nothing
    setDial(w, s.id, 'wander', 1);
    expect(roamEdge(w, s, 'wren')).toBe(0);
    // set half way, turned up at sea: the half it sailed with — and turned down at the quay, what the dial says now
    const half = (ROAM.from + ROAM.full) / 2;
    setDial(w, s.id, 'wander', half);
    s.state = 'docked'; s.portId = 'wren';
    depart(w, s, 'tidewick');
    setDial(w, s.id, 'wander', 1);
    noteLanding(w, s, 'tidewick');
    expect(roamEdge(w, s, 'tidewick')).toBeCloseTo(ROAM.edge / 2, 9);
    setDial(w, s.id, 'wander', 0);
    expect(roamEdge(w, s, 'tidewick')).toBe(0);
  });

  it('what the captain reckoned with when he put to sea is what he gets, should he come in sooner than he thought', () => {
    const { w, s } = withShip();
    noteLanding(w, s, 'wren');
    // a day short of the mark, with a road he reckons at two days: he counts on the welcome…
    w.t += (ROAM.days - 1) * DAY;
    s.state = 'docked'; s.portId = 'auremar';
    expect(roamEdge(w, s, 'wren', 2 * DAY)).toBe(ROAM.edge);
    noteLeaving(w, s, 'wren', 2 * DAY);
    // …and the wind is kind: he is in after half a day, and is welcomed all the same
    w.t += DAY / 2;
    expect(longAway(w, s, 'wren')).toBe(false);
    noteLanding(w, s, 'wren');
    expect(roamEdge(w, s, 'wren')).toBe(ROAM.edge);
    // one who did not count on it and is not long away gets none
    const { w: v, s: r } = withShip();
    noteLanding(v, r, 'wren');
    v.t += 5 * DAY;
    noteLeaving(v, r, 'wren', DAY);
    v.t += DAY;
    noteLanding(v, r, 'wren');
    expect(roamEdge(v, r, 'wren')).toBe(0);
  });

  it('on top of a patron’s price, and each is booked to its own', () => {
    const { w: a, s: sa } = withShip(11, 'auremar');
    const port = a.ports.wren;
    for (let n = 0; n < 12 && patronStep(port, OWN_FACTION) < 3; n++) {
      a.factions[OWN_FACTION].treasury += sponsorCost(a, 'wren');
      sponsor(a, 'wren');
    }
    expect(patronEdge(port, OWN_FACTION)).toBe(PATRON.edge[3]);
    expect(edgeOf(a, port, sa)).toBe(PATRON.edge[3]);
    expect(edgeOf(a, port, sa, 24)).toBeCloseTo(PATRON.edge[3] + ROAM.edge, 12);
    noteLanding(a, sa, 'wren');
    expect(edgeOf(a, port, sa)).toBeCloseTo(PATRON.edge[3] + ROAM.edge, 12);
    expect(roamPart(a, port, sa, 90)).toBeCloseTo((90 * ROAM.edge) / (ROAM.edge + PATRON.edge[3]), 9);
    expect(regularPart(a, port, sa, 90)).toBe(0);
    const was = patronGain(port, OWN_FACTION);
    noteEdgeGain(a, port, sa, 90);
    expect(roamGain(sa)).toBeCloseTo((90 * ROAM.edge) / (ROAM.edge + PATRON.edge[3]), 9);
    expect(patronGain(port, OWN_FACTION) - was).toBeCloseTo((90 * PATRON.edge[3]) / (ROAM.edge + PATRON.edge[3]), 9);
  });

  it('the rule can be taken out: with the price at nothing no harbour turns out and nothing is said of it', () => {
    const { w, s } = withShip();
    noteLanding(w, s, 'wren');
    const keep = ROAM.edge;
    ROAM.edge = 0;
    try {
      expect(roamEdge(w, s, 'wren')).toBe(0);
      expect(roamEdge(w, s, 'tidewick', 10)).toBe(0);
      expect(edgeOf(w, w.ports.wren, s)).toBe(0);
      expect(roamHtml(w, s)).toBe('');
    } finally { ROAM.edge = keep; }
  });

  it('what a long absence is worth is decided in roam.ts alone: no other rule reads a ship’s landings', () => {
    const dir = join(__dirname, '..', 'src', 'sim');
    const allowed = new Set(['roam.ts', 'types.ts', 'fleet.ts', 'save.ts']);
    const readers = readdirSync(dir).filter((f) => f.endsWith('.ts') && /\.seen\b|\bseen:|\.guest\b|\.bound\b|roamGain\b(?!\()|roamCalls\b(?!\()/.test(readFileSync(join(dir, f), 'utf8').replace(/import \{[^}]*\} from '\.\/roam';/g, '')));
    expect(readers.filter((f) => !allowed.has(f))).toEqual([]);
    // (the price itself is asked for in flag.ts alone, and the captain's word and the landing in merchants.ts)
    const users = readdirSync(dir).filter((f) => f.endsWith('.ts') && /from '\.\/roam'/.test(readFileSync(join(dir, f), 'utf8')));
    expect(users.sort()).toEqual(['flag.ts', 'merchants.ts']);
  });

  it('a ship in a living sea is welcomed so, its captain says why he goes, and what he says is true when he lands', () => {
    const w = createWorld(7);
    advance(w, 24 * 5);
    const mine = ['auremar', 'tidewick', 'corran'].map((h) => grantShip(w, h, 'pathfinder')!);
    let told = 0;
    let kept = 0;
    let arrived = 0;
    const bound: Record<string, string | null> = {};
    for (let h = 0; h < 24 * 80; h += 1) {
      advance(w, 1);
      for (const s of mine) {
        if (!s.alive) continue;
        const d = s.decision;
        if (s.state !== 'docked' && d?.key === 'goal.trade' && d.reasons.some((r) => r.key === 'why.longAway')) {
          if (bound[s.id] !== String(d.params?.port)) told++;
          bound[s.id] = String(d.params?.port);
        } else if (s.state === 'docked' && bound[s.id]) {
          // (a ship that ran into another harbour on the way has not come in yet — or never will: not counted)
          if (s.portId !== bound[s.id]) { if (s.merchant?.trip?.to !== bound[s.id]) bound[s.id] = null; continue; }
          arrived++;
          if (isGuest(s, s.portId!)) kept++;
          bound[s.id] = null;
        } else if (s.state !== 'docked' && d?.key !== 'goal.trade') bound[s.id] = null;
      }
    }
    expect(told).toBeGreaterThan(5);
    // every one that came into the harbour he named was that harbour's guest — and most did come in
    expect(kept).toBe(arrived);
    expect(arrived).toBeGreaterThan(told * 0.7);
    expect(mine.reduce((a, s) => a + roamCalls(s), 0)).toBeGreaterThan(5);
    expect(mine.reduce((a, s) => a + roamGain(s), 0)).toBeGreaterThan(0);
  });

  it('an old world is read: its ships remember the calls of their last days, and are long away everywhere else', () => {
    const { w, s } = withShip();
    w.t += DAY;
    noteCall(w, s, 'wren');
    const old = JSON.parse(serialize(w));
    old.version = 18;
    for (const x of old.ships) if (x.own) { delete x.own.seen; delete x.own.guest; delete x.own.roamCalls; delete x.own.roamGain; }
    const up = deserialize(JSON.stringify(old))!;
    expect(up.version).toBe(SAVE_VERSION);
    const us = up.ships.find((x) => x.id === s.id)!;
    expect(us.own!.seen.wren).toBe(w.t);
    expect(us.own!.roamCalls).toBe(0);
    expect(us.own!.roamGain).toBe(0);
    expect(longAway(up, us, 'wren')).toBe(false);
    expect(longAway(up, us, 'tidewick')).toBe(true);
    expect(us.portId ?? us.destPortId).toBeTruthy();
    if (us.portId) expect(longAway(up, us, us.portId)).toBe(false);
    advance(up, 24);
  });

  it('the ship’s book says where it stands, in both tongues, with the rule’s own figures', () => {
    for (const [lang, dict] of [['ko', ko], ['en', en]] as const) {
      setLang(lang);
      const { w, s } = withShip();
      bindWorld(w);
      const pct = String(+(ROAM.edge * 100).toFixed(2));
      // a roaming captain not yet anywhere: the harbours that would turn out for him today, the first few by name
      let html = read(roamHtml(w, s));
      expect(html).toContain(dict['sb.roam']);
      expect(html).toContain(String(ROAM.days));
      expect(html).toContain(pct + '%');
      expect(html).not.toContain('{');
      expect(ownBookHtml(w, s)).toContain('sb-roam');
      // lying in a harbour as its guest
      s.state = 'docked'; s.portId = 'wren';
      noteLanding(w, s, 'wren');
      noteEdgeGain(w, w.ports.wren, s, 40);
      html = read(roamHtml(w, s));
      expect(html).toContain(dict['sb.roam.now'].split('{port}')[0].trim());
      expect(html).toContain(dict['sb.roam.gain.one'].split('{gold}')[0].trim().split(' ')[0]);
      expect(html).toMatch(/\b40\b/);
      expect(html).not.toContain('{');
      // a captain who keeps to his roads: told which dial would change it, with its mark
      setDial(w, s.id, 'wander', 0.3);
      html = read(roamHtml(w, s));
      expect(html).toContain(String(Math.round(ROAM.from * 100)));
      expect(html).toContain(pct + '%');
      expect(html).not.toContain('{');
    }
    setLang('ko');
  });
});
