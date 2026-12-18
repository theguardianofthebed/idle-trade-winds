// Regulars: a harbour a ship of the player's keeps coming back to sells to it a little cheaper and pays it a little
// more (src/sim/regular.ts). Only the player's ships, no dice; it comes on top of a patron's or kin's price.
import { readFileSync, readdirSync } from 'node:fs';
import { join } from 'node:path';
import { describe, expect, it } from 'vitest';
import { OWN_FACTION, PORT as PORTS_BY_ID } from '../src/sim/data';
import { plainDues } from '../src/sim/economy';
import { FLAG, FLAG_HOUSES, edgeOf, joinHouse, kinPrice, noteEdgeGain, regularPart } from '../src/sim/flag';
import { STRATEGIES, launchOwn, setDial, setStrategy, sponsor, sponsorCost } from '../src/sim/fleet';
import { merchantArrive, sailByOrder } from '../src/sim/merchants';
import { PATRON, patronEdge, patronGain, patronStep } from '../src/sim/patron';
import { REGULAR, callsAt, isRegular, keeps, noteCall, regularEdge, regularGain, regularPorts, regularRate } from '../src/sim/regular';
import { deserialize, serialize } from '../src/sim/save';
import { advance } from '../src/sim/sim';
import { SAVE_VERSION, createWorld } from '../src/sim/world';
import { bindWorld, setLang } from '../src/ui/i18n';
import { ko } from '../src/ui/lang/ko';
import { en } from '../src/ui/lang/en';
import { ownBookHtml, regularsHtml } from '../src/ui/shipbook';
import { grantShip } from '../scripts/grant';
import type { Ship, World } from '../src/sim/types';

function withShip(seed = 11, port = 'auremar'): { w: World; s: Ship } {
  const w = createWorld(seed);
  advance(w, 24 * 2);
  w.player.favor = 100;
  const s = launchOwn(w, port, 'favor')!;
  // (a captain set to 'near and often': the only kind a harbour treats as a regular)
  setDial(w, s.id, 'greed', 0);
  return { w, s };
}
const twin = (w: World) => deserialize(serialize(w))!;
/** the ship comes into `port` `n` times, `gap` hours apart (the clock is moved, the world is not run) */
function call(w: World, s: Ship, port: string, n: number, gap = 24) {
  for (let i = 0; i < n; i++) { w.t += gap; noteCall(w, s, port); }
}
const read = (html: string) => html.replace(/<[^>]+>/g, '');

describe('regulars', () => {
  it('a harbour knows a ship that has come in often of late — and forgets one that stays away', () => {
    const { w, s } = withShip();
    expect(s.own!.calls).toEqual([]);
    expect(regularPorts(w, s)).toEqual([]);
    call(w, s, 'wren', REGULAR.calls - 1);
    expect(callsAt(w, s, 'wren')).toBe(REGULAR.calls - 1);
    expect(isRegular(w, s, 'wren')).toBe(false);
    expect(regularEdge(w, s, 'wren')).toBe(0);
    // (a captain weighing the road counts the call he would make)
    expect(isRegular(w, s, 'wren', 24)).toBe(true);
    expect(isRegular(w, s, 'tidewick', 24)).toBe(false);
    // …but not the calls that will be too old by the time he is there (the review's finding)
    const longWay = (REGULAR.days - (REGULAR.calls - 2)) * 24 + 1;
    expect(isRegular(w, s, 'wren', longWay - 2)).toBe(true);
    expect(isRegular(w, s, 'wren', longWay)).toBe(false);
    call(w, s, 'wren', 1);
    expect(isRegular(w, s, 'wren')).toBe(true);
    expect(regularEdge(w, s, 'wren')).toBe(REGULAR.edge);
    expect(regularPorts(w, s)).toEqual(['wren']);
    // calls elsewhere make it no regular here, and none there until there are enough
    call(w, s, 'tidewick', 1, 2);
    expect(regularPorts(w, s)).toEqual(['wren']);
    // the days pass: the oldest calls are no longer counted
    w.t += 24 * (REGULAR.days - REGULAR.calls + 1);
    expect(isRegular(w, s, 'wren')).toBe(false);
    w.t += 24 * REGULAR.days;
    expect(callsAt(w, s, 'wren')).toBe(0);
    noteCall(w, s, 'wren');
    // (what is too old to count is not kept either)
    expect(s.own!.calls).toEqual([{ p: 'wren', t: w.t }]);
    for (let i = 0; i < REGULAR.keep * 2; i++) noteCall(w, s, 'wren');
    expect(s.own!.calls.length).toBe(REGULAR.keep);
  });

  it('only the player’s ships: no other ship is a regular anywhere, and counting a call throws no dice', () => {
    const { w, s } = withShip();
    const other = w.ships.find((x) => x.alive && !x.own && x.kind === 'merchant')!;
    const before = serialize(w);
    for (let i = 0; i < 9; i++) noteCall(w, other, 'wren');
    expect(serialize(w)).toBe(before);
    expect(isRegular(w, other, 'wren', 0)).toBe(false);
    expect(edgeOf(w, w.ports.wren, other)).toBe(0);
    const rng = JSON.stringify(w.rng);
    call(w, s, 'wren', REGULAR.calls, 0);
    regularPorts(w, s);
    expect(JSON.stringify(w.rng)).toBe(rng);
  });

  it('a sea without ships of the player’s is the same sea, whatever the regular’s price', () => {
    const run = (edge: number) => {
      const keep = REGULAR.edge;
      REGULAR.edge = edge;
      try { const w = createWorld(23); advance(w, 24 * 25); return serialize(w); } finally { REGULAR.edge = keep; }
    };
    expect(run(0.2)).toBe(run(0));
  });

  it('the same cargo on the same quay: the regular is paid the regular’s price, and the ship’s book says what it came to', () => {
    const { w: a, s: sa } = withShip(11, 'auremar');
    a.ports.wren.standing[OWN_FACTION] = 0;
    const b = twin(a);
    const sb = b.ships.find((x) => x.id === sa.id)!;
    // (one call short: the arrival itself is the one that makes it a regular)
    call(a, sa, 'wren', REGULAR.calls - 1, 0);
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
    expect(isRegular(a, sa, 'wren')).toBe(true);
    expect(isRegular(b, sb, 'wren')).toBe(false);
    expect(callsAt(b, sb, 'wren')).toBe(1);
    expect(ra / rb).toBeCloseTo(1 + REGULAR.edge, 6);
    // (the dues are the same in both worlds: they cancel in the ratio)
    // the book says by how much the regular is the richer: what is left of the better price after the harbour's dues
    expect(plainDues(a.ports.wren, OWN_FACTION)).toBeGreaterThan(0.01);
    expect(regularGain(sa)).toBeCloseTo(sa.gold - sb.gold, 6);
    expect(regularGain(sb)).toBe(0);
    // no harbour's book of patrons and no flag's ledger was written for it
    expect(patronGain(a.ports.wren, OWN_FACTION)).toBe(0);
    expect(a.player.flag.gain).toBe(b.player.flag.gain);
  });

  it('only a captain set to near roads, and more the lower the dial: the ready-made steady and daring trade as they did', () => {
    const { w, s } = withShip();
    call(w, s, 'wren', REGULAR.calls, 0);
    for (const [g, k] of [[0, 1], [REGULAR.full, 1], [(REGULAR.full + REGULAR.from) / 2, 0.5], [REGULAR.from, 0], [0.5, 0], [1, 0]]) {
      setDial(w, s.id, 'greed', g);
      expect(keeps(s)).toBeCloseTo(k, 9);
      expect(regularRate(s)).toBeCloseTo(REGULAR.edge * k, 9);
      expect(isRegular(w, s, 'wren')).toBe(k > 0);
      expect(edgeOf(w, w.ports.wren, s)).toBeCloseTo(REGULAR.edge * k, 9);
    }
    // (were these two to move, what was measured of them — and what the screen says of them — would no longer hold:
    //  the side that takes the risk makes about a tenth more, docs/owner-decisions.md)
    expect(STRATEGIES.steady.greed).toBeGreaterThanOrEqual(REGULAR.from);
    expect(STRATEGIES.daring.greed).toBeGreaterThanOrEqual(REGULAR.from);
    const run = (edge: number) => {
      const keep = REGULAR.edge;
      REGULAR.edge = edge;
      try {
        const sea = createWorld(31);
        advance(sea, 24 * 3);
        const a = grantShip(sea, 'auremar', 'steady')!;
        const b = grantShip(sea, 'tidewick', 'daring')!;
        advance(sea, 24 * 40);
        expect(a.own!.calls.length + b.own!.calls.length).toBeGreaterThan(0);
        return serialize(sea);
      } finally { REGULAR.edge = keep; }
    };
    expect(run(0.2)).toBe(run(0));
    // the book of such a ship says so, and names the dial
    setStrategy(w, s.id, 'daring');
    for (const [lang, dict] of [['ko', ko], ['en', en]] as const) {
      setLang(lang); bindWorld(w);
      const say = read(regularsHtml(w, s));
      expect(say).toContain(read(dict['sb.reg.far']).slice(0, 8));
      expect(say).toContain(String(Math.round(REGULAR.from * 100)));
      expect(say).toContain(+(REGULAR.edge * 100).toFixed(2) + '%');
    }
    setLang('ko');
  });

  it('a ship that did not come to trade has made no call: sheltering with its cargo, or chased back empty', () => {
    for (const cargo of [{ grain: 24 }, {}]) {
      const { w, s } = withShip(11, 'auremar');
      s.cargo = { ...cargo };
      s.merchant!.trip = { from: 'auremar', to: 'wren', startT: w.t - 5, expected: 0, spent: 0, goods: { ...cargo }, incident: false };
      merchantArrive(w, s, 'auremar');
      expect(callsAt(w, s, 'auremar')).toBe(0);
      s.merchant!.trip = { from: 'auremar', to: 'wren', startT: w.t - 5, expected: 0, spent: 0, goods: {}, incident: false };
      s.cargo = {};
      merchantArrive(w, s, 'wren');
      expect(callsAt(w, s, 'wren')).toBe(1);
    }
  });

  it('the regular buys cheaper too, the captain reckons with the price he will get, and the book holds exactly what was saved', () => {
    const { w: a, s: sa } = withShip(11, 'auremar');
    const b = twin(a);
    const sb = b.ships.find((x) => x.id === sa.id)!;
    call(a, sa, 'auremar', REGULAR.calls, 0);
    const load = (w: World, s: Ship) => {
      s.gold = 5000;
      s.cargo = {};
      const before = s.gold;
      sailByOrder(w, s, 'tidewick', true);
      return { paid: before - s.gold, cargo: JSON.stringify(s.cargo), expected: s.merchant!.trip!.expected };
    };
    const la = load(a, sa);
    const lb = load(b, sb);
    expect(lb.paid).toBeGreaterThan(100);
    if (la.cargo === lb.cargo) {
      expect(la.paid / lb.paid).toBeCloseTo(1 - REGULAR.edge, 6);
      expect(regularGain(sa)).toBeCloseTo(lb.paid - la.paid, 6);
    } else {
      // (the cheaper price let the captain load a crate the stranger would not: the book still says what the price saved)
      expect(regularGain(sa)).toBeCloseTo((la.paid * REGULAR.edge) / (1 - REGULAR.edge), 6);
    }
    expect(regularGain(sb)).toBe(0);
    // and where he will be a regular on coming in, he expects the better price for what he carries
    const { w: c, s: sc } = withShip(11, 'auremar');
    const d = twin(c);
    const sd = d.ships.find((x) => x.id === sc.id)!;
    call(c, sc, 'tidewick', REGULAR.calls - 1, 0);
    const lc = load(c, sc);
    const ld = load(d, sd);
    expect(lc.expected).toBeGreaterThan(ld.expected);
  });

  it('on top of a patron’s or kin’s price, and each is booked to its own: the gifts and the flag are worth what they were', () => {
    const { w: a, s: sa } = withShip(11, 'auremar');
    const port = a.ports.wren;
    for (let n = 0; n < 12 && patronStep(port, OWN_FACTION) < 3; n++) {
      a.factions[OWN_FACTION].treasury += sponsorCost(a, 'wren');
      sponsor(a, 'wren');
    }
    expect(patronEdge(port, OWN_FACTION)).toBe(PATRON.edge[3]);
    const b = twin(a);
    const sb = b.ships.find((x) => x.id === sa.id)!;
    call(a, sa, 'wren', REGULAR.calls - 1, 0);
    expect(edgeOf(a, port, sa)).toBe(PATRON.edge[3]);
    expect(edgeOf(a, port, sa, 24)).toBeCloseTo(PATRON.edge[3] + REGULAR.edge, 12);
    const arrive = (w: World, s: Ship) => {
      s.cargo = { grain: 24 };
      s.gold = 2000;
      s.hull = 100;
      s.merchant!.trip = { from: 'auremar', to: 'wren', startT: w.t - 30, expected: 0, spent: 300, goods: { grain: 24 }, incident: false };
      const trade = w.ports.wren.tradeToday;
      merchantArrive(w, s, 'wren');
      return w.ports.wren.tradeToday - trade;
    };
    const ra = arrive(a, sa);
    const rb = arrive(b, sb);
    expect(ra / rb).toBeCloseTo((1 + PATRON.edge[3] + REGULAR.edge) / (1 + PATRON.edge[3]), 6);
    // the harbour's book of its patron says what it said before there were regulars; the rest is in the ship's book
    expect(patronGain(a.ports.wren, OWN_FACTION)).toBeCloseTo(patronGain(b.ports.wren, OWN_FACTION), 4);
    expect(regularGain(sa)).toBeCloseTo(ra - rb, 4);
    expect(regularPart(a, a.ports.wren, sa, 90)).toBeCloseTo((90 * REGULAR.edge) / (REGULAR.edge + PATRON.edge[3]), 9);
    expect(regularPart(b, b.ports.wren, sb, 90)).toBe(0);

    // kin: under a house's flag, at one of its homes
    const { w: k, s: sk } = withShip(11, 'auremar');
    const house = FLAG_HOME(k);
    expect(joinHouse(k, house.id)).toBe(true);
    const home = k.ports[house.home];
    expect(edgeOf(k, home, sk)).toBe(FLAG.edge);
    call(k, sk, house.home, REGULAR.calls, 0);
    expect(edgeOf(k, home, sk)).toBeCloseTo(FLAG.edge + REGULAR.edge, 12);
    expect(kinPrice(k, home, sk)).toBe(true);
    const flagGain = k.player.flag.gain;
    noteEdgeGain(k, home, sk, 80);
    expect(k.player.flag.gain - flagGain).toBeCloseTo((80 * FLAG.edge) / (FLAG.edge + REGULAR.edge), 9);
    expect(regularGain(sk)).toBeCloseTo((80 * REGULAR.edge) / (FLAG.edge + REGULAR.edge), 9);
  });

  it('the rule can be taken out: with the price at nothing no ship is a regular and nothing is said of it', () => {
    const { w, s } = withShip();
    call(w, s, 'wren', REGULAR.calls + 2, 0);
    const keep = REGULAR.edge;
    REGULAR.edge = 0;
    try {
      expect(isRegular(w, s, 'wren')).toBe(false);
      expect(regularPorts(w, s)).toEqual([]);
      expect(edgeOf(w, w.ports.wren, s)).toBe(0);
      expect(regularsHtml(w, s)).toBe('');
    } finally { REGULAR.edge = keep; }
  });

  it('what regulars are is decided in regular.ts alone: no other rule reads a ship’s calls', () => {
    const dir = join(__dirname, '..', 'src', 'sim');
    const allowed = new Set(['regular.ts', 'types.ts', 'fleet.ts', 'save.ts']);
    const readers = readdirSync(dir).filter((f) => f.endsWith('.ts') && /\.calls\b|\bcalls:|regularGain/.test(readFileSync(join(dir, f), 'utf8')));
    expect(readers.filter((f) => !allowed.has(f))).toEqual([]);
    // (fleet.ts and save.ts only lay the empty book)
    for (const f of ['fleet.ts', 'save.ts']) expect(readFileSync(join(dir, f), 'utf8')).not.toMatch(/\.calls\.(length|filter|some|find|map)/);
  });

  it('a ship in a living sea does become a regular somewhere, and its captain says so', () => {
    const w = createWorld(7);
    advance(w, 24 * 5);
    const mine = ['auremar', 'tidewick', 'corran'].map((h) => { const s = grantShip(w, h, 'steady')!; setDial(w, s.id, 'greed', 0.1); return s; });
    let told = false;
    let most = 0;
    for (let h = 0; h < 24 * 60; h += 6) {
      advance(w, 6);
      for (const s of mine) {
        if (!s.alive) continue;
        most = Math.max(most, regularPorts(w, s).length);
        if (JSON.stringify(s.decision ?? {}).includes('why.regular')) told = true;
      }
    }
    expect(most).toBeGreaterThan(0);
    expect(told).toBe(true);
    expect(mine.reduce((a, s) => a + regularGain(s), 0)).toBeGreaterThan(0);
  });

  it('a world saved before ships remembered their calls opens with ships that are regulars nowhere yet', () => {
    const { w, s } = withShip();
    call(w, s, 'wren', REGULAR.calls, 0);
    s.own!.regularGain = 12;
    const back = twin(w);
    expect(back.version).toBe(SAVE_VERSION);
    expect(regularPorts(back, back.ships.find((x) => x.id === s.id)!)).toEqual(['wren']);
    const old = JSON.parse(serialize(w)) as World;
    old.version = 14;
    for (const x of old.ships) if (x.own) { delete (x.own as Partial<typeof x.own>).calls; delete (x.own as Partial<typeof x.own>).regularGain; }
    const up = deserialize(JSON.stringify(old))!;
    expect(up.version).toBe(SAVE_VERSION);
    const seen = up.ships.find((x) => x.id === s.id)!;
    expect(seen.own!.calls).toEqual([]);
    expect(regularGain(seen)).toBe(0);
    expect(regularPorts(up, seen)).toEqual([]);
    advance(up, 24 * 3);
    expect(seen.alive).toBe(true);
  });

  it('the ship’s book names the harbours and gives the rule’s own figures', () => {
    const { w, s } = withShip();
    for (const [lang, dict] of [['ko', ko], ['en', en]] as const) {
      setLang(lang); bindWorld(w);
      const none = read(regularsHtml(w, s));
      expect(none).toContain(dict['sb.reg']);
      expect(none).toContain(String(REGULAR.calls));
      expect(none).toContain(String(REGULAR.days));
      expect(none).toContain(+(REGULAR.edge * 100).toFixed(2) + '%');
      expect(ownBookHtml(w, s)).toContain('sb-reg');
    }
    call(w, s, 'wren', REGULAR.calls, 0);
    s.own!.regularGain = 1234.4;
    const keep = REGULAR.edge;
    try {
      REGULAR.edge = 0.0725;
      setLang('ko'); bindWorld(w);
      const at = read(regularsHtml(w, s));
      expect(at).toContain('7.25%');
      expect(at).toContain('1,234');
      expect(at).not.toContain(read(ko['sb.reg.none']).slice(0, 6));
      setLang('en'); bindWorld(w);
      expect(read(regularsHtml(w, s))).toContain('Wren');
      // a ship that was a regular and is one nowhere today: not "not yet", and what it came to is still said
      w.t += 24 * REGULAR.days * 2;
      const lapsed = read(regularsHtml(w, s));
      expect(lapsed).toContain('1,234');
      expect(lapsed).not.toContain('no harbour yet');
      expect(lapsed).toContain('no harbour just now');
    } finally { REGULAR.edge = keep; setLang('ko'); }
  });
});

/** a merchant house and one of its home harbours */
function FLAG_HOME(w: World): { id: string; home: string } {
  for (const p of Object.values(w.ports)) {
    const def = PORTS_BY_ID[p.id];
    if (def?.homeFaction && FLAG_HOUSE_IDS.has(def.homeFaction)) return { id: def.homeFaction, home: p.id };
  }
  throw new Error('no house has a home');
}
const FLAG_HOUSE_IDS = new Set(FLAG_HOUSES.map((f) => f.id));
