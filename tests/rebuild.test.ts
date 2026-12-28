// Timber for the rebuilding (2026-12-26, second turn — src/sim/calamity.ts `dailyMend`). Measured before it was
// written: a burnt town had its quays back in one to three days; "building again" was no story and no ship's
// business. Now a great fire leaves the town so many crates of timber to put back, taken from its own warehouse a
// few a day; it cannot rise again until the last is in; and in its first weeks it puts up a bounty for timber.
// (What that comes to over 3,000 days is measured by scripts/firecheck.ts.)
import { afterEach, describe, expect, it } from 'vitest';
import { CALAMITY, burn, dailyMend, mendDraw, mending, rebuilt, timberOwed } from '../src/sim/calamity';
import { openPorts } from '../src/sim/data';
import { RANK_CAP, refreshPrices } from '../src/sim/economy';
import { dailyGrowth, rankOutlook, worksCost, worksNeeded } from '../src/sim/growth';
import { ORDER, bountyOn, claim, dailyOrders, orderAt } from '../src/sim/orders';
import { deserialize, serialize } from '../src/sim/save';
import { advance } from '../src/sim/sim';
import { SAVE_VERSION, createWorld } from '../src/sim/world';
import { almanacHtml } from '../src/ui/almanac';
import { seaEvents } from '../src/ui/daybook';
import { bindWorld, eventHtml, setLang } from '../src/ui/i18n';
import { coverNow, inspectorHtml, portOrderHtml } from '../src/ui/inspector';
import { consRate } from '../src/sim/economy';
import { en } from '../src/ui/lang/en';
import { ko } from '../src/ui/lang/ko';
import { NEWS } from '../src/ui/news';
import type { PortState, World } from '../src/sim/types';

const KEPT = { ...CALAMITY };
const ORDERS = { ...ORDER };
afterEach(() => { Object.assign(CALAMITY, KEPT); Object.assign(ORDER, ORDERS); });

const read = (html: string) => html.replace(/<[^>]+>/g, ' ').replace(/\s+/g, ' ');
const told = (w: World, type: string) => w.chronicle.filter((e) => e.type === type);
const LATE = 24 * (KEPT.apart + 50);

/** a crowded town with a full chest and so much timber in its warehouse, burnt just now */
function burnt(seed = 11, id = 'tidewick', timber = 0, chest = 20000): { w: World; p: PortState } {
  const w = createWorld(seed);
  w.t = LATE;
  const p = w.ports[id];
  p.rank = Math.max(CALAMITY.rank, p.rank0);
  p.pop = RANK_CAP[p.rank] * 0.97;
  p.works = 5;
  p.unrest = 0;
  p.prosperity = 0.9;
  p.festivalUntil = -1;
  delete p.feastAt;
  p.treasury = chest;
  burn(w, p);
  // (the fire has burnt half of what lay there: the test says what is left)
  p.stock.timber = timber;
  refreshPrices(p);
  return { w, p };
}

describe('a great fire leaves timber to put back', () => {
  it('so many crates for each rank the town held, and until they are in the town has not rebuilt', () => {
    const { p } = burnt();
    const was = p.fire!.rank;
    expect(timberOwed(p)).toEqual({ left: CALAMITY.wood * was, of: CALAMITY.wood * was });
    expect(rebuilt(p)).toBe(false);
    expect(rankOutlook(p).rebuilt).toBe(false);
  });

  it('a town that never burnt has nothing to put back', () => {
    const w = createWorld(11);
    for (const d of openPorts(w)) {
      expect(timberOwed(w.ports[d.id])).toBeNull();
      expect(rankOutlook(w.ports[d.id]).rebuilt).toBe(true);
    }
  });

  it('with `wood` at 0 a fire asks for no timber and cries no order: the fire of the morning of 2026-12-26', () => {
    CALAMITY.wood = 0;
    const { w, p } = burnt();
    expect(timberOwed(p)).toBeNull();
    expect(rebuilt(p)).toBe(true);
    expect(p.fire).toEqual({ t: w.t, rank: p.fire!.rank });
    const before = serialize(w);
    dailyMend(w, p);
    expect(serialize(w)).toBe(before);
  });

  it('a fire from before timber was asked (an old save) has none to put back', () => {
    const { w, p } = burnt();
    delete p.fire!.wood;
    delete p.fire!.wood0;
    expect(rebuilt(p)).toBe(true);
    expect(timberOwed(p)).toBeNull();
    const before = serialize(w);
    dailyMend(w, p);
    expect(serialize(w)).toBe(before);
  });
});

describe('building again, day by day', () => {
  it('the builders take timber from the town’s own warehouse — `saw` crates a day at most, and never the last `keep`', () => {
    const { w, p } = burnt(11, 'tidewick', 100);
    p.fire!.cried = true; // (the order is another test's business)
    const owed = timberOwed(p)!.left;
    const price = p.price.timber;
    dailyMend(w, p);
    expect(p.stock.timber).toBeCloseTo(100 - CALAMITY.saw);
    expect(timberOwed(p)!.left).toBeCloseTo(owed - CALAMITY.saw - CALAMITY.salvage);
    expect(p.price.timber, 'the shelf is the thinner for it, and the price says so').toBeGreaterThan(price);

    p.stock.timber = CALAMITY.keep + 1;
    const left = timberOwed(p)!.left;
    dailyMend(w, p);
    expect(p.stock.timber).toBeCloseTo(CALAMITY.keep);
    expect(timberOwed(p)!.left).toBeCloseTo(left - 1 - CALAMITY.salvage);
  });

  it('with no timber on the shelf it builds all the same, slowly — no town waits on ships for ever', () => {
    const { w, p } = burnt(11, 'tidewick', 0);
    p.fire!.cried = true;
    const owed = timberOwed(p)!.left;
    let days = 0;
    while (!rebuilt(p) && days < 10000) { w.t += 24; dailyMend(w, p); days++; }
    expect(p.stock.timber).toBe(0);
    expect(days).toBe(Math.ceil(owed / CALAMITY.salvage - 1e-6));
  });

  it('throws no die, touches no ship and no chest, and tells the last crate once', () => {
    const { w, p } = burnt(11, 'tidewick', 500);
    p.fire!.cried = true;
    const rng = JSON.stringify(w.rng);
    const ships = JSON.stringify(w.ships);
    const chest = p.treasury;
    const day0 = w.t;
    let days = 0;
    while (!rebuilt(p)) { w.t += 24; dailyMend(w, p); days++; }
    for (let i = 0; i < 5; i++) { w.t += 24; dailyMend(w, p); }
    expect(JSON.stringify(w.rng)).toBe(rng);
    expect(JSON.stringify(w.ships)).toBe(ships);
    expect(p.treasury).toBe(chest);
    const said = told(w, 'ev.rebuilt');
    expect(said).toHaveLength(1);
    expect(said[0].data).toEqual({ days, qty: p.fire!.wood0 });
    expect(p.fire!.built).toBe(day0 + days * 24);
    expect(days).toBe(Math.ceil(p.fire!.wood0! / (CALAMITY.saw + CALAMITY.salvage) - 1e-6));
  });

  it('a town cannot rise again until the last crate is in — and can the day it is', () => {
    const { w, p } = burnt(11, 'tidewick', 0);
    p.fire!.cried = true;
    // everything else a rise asks for, and a long spell of it
    const ready = () => {
      p.pop = RANK_CAP[p.rank] * 0.97;
      p.prosperity = 0.9;
      p.unrest = 0;
      p.works = 5;
      p.history.trade = Array(60).fill(99999);
    };
    ready();
    expect(mending(p)).toBe(true);
    const o = rankOutlook(p);
    expect([o.full, o.well, o.built, o.busy, o.rebuilt]).toEqual([true, true, true, true, false]);
    const rank = p.rank;
    for (let i = 0; i < 120; i++) { ready(); dailyGrowth(w, p); }
    expect(p.rank, 'no rise while timber is owed').toBe(rank);
    expect(p.rise).toBeLessThan(0.01);

    p.fire!.wood = 0.1;
    dailyMend(w, p);
    expect(rebuilt(p)).toBe(true);
    for (let i = 0; i < 120 && p.rank === rank; i++) { ready(); dailyGrowth(w, p); }
    expect(p.rank).toBe(rank + 1);
    expect(mending(p)).toBe(false);
  });
});

describe('the order for timber', () => {
  it('is cried once, out of the chest, for what the town’s own shelf will not give — gold neither made nor lost', () => {
    const { w, p } = burnt(11, 'tidewick', 0, 20000);
    const gold = p.treasury;
    dailyMend(w, p);
    const o = orderAt(w, p.id)!;
    expect(o).toBeTruthy();
    expect(o.why).toBe('fire');
    expect(o.good).toBe('timber');
    expect(o.qty).toBeGreaterThanOrEqual(ORDER.min);
    expect(o.qty).toBeLessThanOrEqual(Math.min(ORDER.max, timberOwed(p)!.of));
    expect(o.endT).toBeCloseTo(w.t + CALAMITY.cryDays * 24);
    expect(o.bounty).toBeLessThanOrEqual(gold * CALAMITY.chest);
    expect(p.treasury + o.purse).toBe(gold);
    expect(told(w, 'ev.orderFire')).toHaveLength(1);
    expect(bountyOn(w, p.id, 24)).toMatchObject({ good: 'timber' });

    // a ship brings some: paid by the crate, out of the purse
    const ship = w.ships.find((s) => s.alive && s.kind === 'merchant')!;
    const pay = claim(w, ship, p, 'timber', 8);
    expect(pay).toBeCloseTo((o.bounty / o.qty) * 8);
    expect(p.treasury + o.purse + pay).toBeCloseTo(gold);

    // it lapses: what is left goes back, the harbour does not rest, and no second order is cried for this fire
    w.t = o.endT;
    dailyOrders(w);
    expect(orderAt(w, p.id)).toBeUndefined();
    expect(p.treasury + pay).toBeCloseTo(gold);
    expect(p.orderRestUntil ?? 0).toBeLessThanOrEqual(w.t);
    const n = w.chronicle.length;
    dailyMend(w, p);
    expect(orderAt(w, p.id)).toBeUndefined();
    expect(w.chronicle.length).toBe(n);
  });

  it('stands beside the orders for bare shelves, not among them', () => {
    const { w, p } = burnt(11, 'tidewick', 0, 20000);
    dailyMend(w, p);
    expect(w.orders.filter((o) => !o.why)).toHaveLength(0);
    expect(w.orders.filter((o) => o.why === 'fire')).toHaveLength(1);
  });

  it('a timber town cries nothing: its own shelf holds what it needs', () => {
    const { w, p } = burnt(11, 'tidewick', 0, 20000);
    p.stock.timber = timberOwed(p)!.left + CALAMITY.keep + 5;
    dailyMend(w, p);
    expect(orderAt(w, p.id)).toBeUndefined();
    expect(p.fire!.cried).toBeUndefined();
  });

  it('a chest that does not run to an order worth crying cries none today — and may on a later day of the first weeks, but not after', () => {
    const { w, p } = burnt(11, 'tidewick', 0, 100);
    dailyMend(w, p);
    expect(orderAt(w, p.id)).toBeUndefined();
    expect(p.treasury).toBe(100);
    p.treasury = 20000;
    w.t += 24 * 5;
    dailyMend(w, p);
    expect(orderAt(w, p.id)?.why).toBe('fire');

    const late = burnt(11, 'tidewick', 0, 100);
    late.w.t += 24 * (CALAMITY.days + 1);
    late.p.treasury = 20000;
    dailyMend(late.w, late.p);
    expect(orderAt(late.w, late.p.id)).toBeUndefined();
  });

  it('with orders switched off none is cried, and the town builds all the same', () => {
    ORDER.atOnce = 0;
    const { w, p } = burnt(11, 'tidewick', 50, 20000);
    const owed = timberOwed(p)!.left;
    dailyMend(w, p);
    expect(w.orders).toHaveLength(0);
    expect(timberOwed(p)!.left).toBeLessThan(owed);
  });
});

describe('found in review', () => {
  it('the quays come first: the bounty leaves in the chest what the next level of harbour works costs', () => {
    const { w, p } = burnt(11, 'tidewick', 0, 20000);
    expect(p.works).toBeLessThan(worksNeeded(p.rank));
    p.treasury = worksCost(p) + 200; // (a quarter of 200 gold is no order worth crying)
    dailyMend(w, p);
    expect(orderAt(w, p.id)).toBeUndefined();
    p.treasury = worksCost(p) + 8000;
    const gold = p.treasury;
    dailyMend(w, p);
    const o = orderAt(w, p.id)!;
    expect(o.why).toBe('fire');
    expect(o.bounty).toBeLessThanOrEqual(8000 * CALAMITY.chest);
    expect(p.treasury).toBeGreaterThanOrEqual(worksCost(p));
    expect(p.treasury + o.purse).toBe(gold);
  });

  it('a town where another order stands cries none that day, and does when that one is over', () => {
    const { w, p } = burnt(11, 'tidewick', 0, 20000);
    w.orders.push({ id: w.nextId++, portId: p.id, good: 'ore', qty: 20, filled: 0, bounty: 400, purse: 400, startT: w.t, endT: w.t + 48 });
    dailyMend(w, p);
    expect(orderAt(w, p.id)!.good).toBe('ore');
    expect(p.fire!.cried).toBeUndefined();
    w.t += 48;
    dailyOrders(w);
    dailyMend(w, p);
    expect(orderAt(w, p.id)?.why).toBe('fire');
  });

  it('a second fire asks for its own timber and may cry its own order', () => {
    const { w, p } = burnt(11, 'tidewick', 0, 20000);
    dailyMend(w, p);
    expect(p.fire!.cried).toBe(true);
    p.fire!.wood = 0;
    w.t += 24 * (CALAMITY.spare + 1);
    w.orders = [];
    p.rank = p.fire!.rank;
    p.pop = RANK_CAP[p.rank] * 0.97;
    burn(w, p);
    expect(timberOwed(p)).toEqual({ left: CALAMITY.wood * p.fire!.rank, of: CALAMITY.wood * p.fire!.rank });
    expect(p.fire!.cried).toBeUndefined();
  });

  it('the panel does not say the town is on the rise while timber is owed', () => {
    const { w, p } = burnt(11, 'tidewick', 0);
    p.fire!.cried = true;
    p.pop = RANK_CAP[p.rank] * 0.97;
    p.prosperity = 0.9;
    p.unrest = 0;
    p.works = 5;
    p.history.trade = Array(60).fill(99999);
    bindWorld(w);
    setLang('ko');
    expect(read(inspectorHtml(w, { kind: 'port', id: p.id }, false))).not.toContain(ko['port.growth.rising']);
    p.fire!.wood = 0;
    expect(read(inspectorHtml(w, { kind: 'port', id: p.id }, false))).toContain(ko['port.growth.rising']);
  });
});

describe('the sea with it', () => {
  it('a sea hard pressed by fires keeps living, every order’s gold is accounted for, and burnt towns rebuild', () => {
    Object.assign(CALAMITY, { daily: 0.2, apart: 20, spare: 200 });
    const w = createWorld(7);
    advance(w, 24 * 420);
    const fires = told(w, 'ev.fire').length;
    expect(fires).toBeGreaterThan(3);
    expect(told(w, 'ev.orderFire').length, 'towns cry for timber').toBeGreaterThan(0);
    expect(told(w, 'ev.rebuilt').length, 'and build again').toBeGreaterThan(0);
    for (const o of w.orders) {
      expect(o.purse).toBeGreaterThanOrEqual(0);
      // (what is left of the purse is what the crates still wanted will be paid)
      expect(o.purse).toBeCloseTo((o.bounty / o.qty) * Math.max(0, o.qty - o.filled), 4);
    }
    for (const d of openPorts(w)) {
      const p = w.ports[d.id];
      expect(p.treasury).toBeGreaterThanOrEqual(0);
      expect(p.stock.timber).toBeGreaterThanOrEqual(0);
      const owed = timberOwed(p);
      if (owed) expect(owed.left).toBeLessThanOrEqual(owed.of);
    }
    const again = deserialize(serialize(w))!;
    expect(serialize(again)).toBe(serialize(w));
  }, 120000);
});

describe('what the player is shown of it', () => {
  it('the harbour’s panel shows the timber as a fifth condition, says what it is for, and lays the order open', () => {
    const { w, p } = burnt(11, 'tidewick', 0, 20000);
    dailyMend(w, p);
    bindWorld(w);
    for (const lang of ['ko', 'en'] as const) {
      setLang(lang);
      const dict = lang === 'ko' ? ko : en;
      const html = read(inspectorHtml(w, { kind: 'port', id: p.id }, false));
      expect(html).toContain(dict['port.growth.timber']);
      const owed = timberOwed(p)!;
      expect(html).toContain(`${Math.floor(owed.of - owed.left)} / ${owed.of}`);
      const order = read(portOrderHtml(w, p.id));
      expect(order).toContain(read(dict['port.order.hint.fire']));
      expect(read(almanacHtml(w, 'trade', null, { tags: new Set(), notable: false }))).toContain(dict['alm.orders.fire']);
      expect(read(eventHtml(told(w, 'ev.orderFire')[0]))).not.toMatch(/\{|\[/);
    }
    setLang('ko');
  });

  it('once the timber is in the row is ticked and the note is gone; the chronicle says how long it took', () => {
    const { w, p } = burnt(11, 'tidewick', 500);
    p.fire!.cried = true;
    while (!rebuilt(p)) { w.t += 24; dailyMend(w, p); }
    bindWorld(w);
    setLang('ko');
    const html = inspectorHtml(w, { kind: 'port', id: p.id }, false);
    expect(read(html)).toContain(`${p.fire!.wood0} / ${p.fire!.wood0}`);
    expect(html).not.toContain('growth-timber');
    const line = read(eventHtml(told(w, 'ev.rebuilt')[0]));
    expect(line).not.toMatch(/\{|\[/);
    const all = seaEvents(w, 0);
    expect([...all.open, ...all.rest].map((e) => e.type)).toContain('ev.rebuilt');
  });

  it('the game says so under "what is new"', () => {
    const at = NEWS.findIndex((x) => x.id === 'timber');
    const last = NEWS[at];
    expect(at).toBeGreaterThan(0);
    expect(last.n).toBe(NEWS[at - 1].n + 1);
    for (const dict of [ko, en]) {
      expect(dict['news.timber']).toBeTruthy();
      expect(dict['news.timber.how']).toContain('{growth}');
    }
  });
});

describe('the save', () => {
  it('keeps the timber and the order; a world of yesterday with a town mid-mend opens, and that town owes no timber', () => {
    const { w, p } = burnt(11, 'tidewick', 0, 20000);
    dailyMend(w, p);
    const again = deserialize(serialize(w))!;
    expect(timberOwed(again.ports[p.id])).toEqual(timberOwed(p));
    expect(orderAt(again, p.id)?.why).toBe('fire');

    // yesterday's world: version 22, a fire with no timber asked
    const old = JSON.parse(serialize(w));
    old.version = 22;
    old.orders = [];
    old.ports[p.id].fire = { t: p.fire!.t, rank: p.fire!.rank };
    const opened = deserialize(JSON.stringify(old))!;
    expect(opened).toBeTruthy();
    expect(opened.version).toBe(SAVE_VERSION);
    expect(SAVE_VERSION).toBeGreaterThanOrEqual(23);
    expect(mending(opened.ports[p.id])).toBe(true);
    expect(rebuilt(opened.ports[p.id])).toBe(true);
    expect(timberOwed(opened.ports[p.id])).toBeNull();
  });
});

describe('how long a rebuilding town\'s timber lasts counts what the builders take (polishing night, 2026-12-28)', () => {
  it('the panel\'s days of timber are the shelf over what the people burn and the builders saw, and what `dailyMend` takes is what was counted', () => {
    const { w, p } = burnt(11, 'tidewick', 40);
    const eaten = consRate(w, p, 'timber');
    expect(mendDraw(p)).toBe(CALAMITY.saw);
    expect(coverNow(w, p, 'timber')).toBeCloseTo(40 / (eaten + CALAMITY.saw), 9);
    // (by the people's own burning alone the panel said several times as long)
    if (eaten > 0.01) expect(coverNow(w, p, 'timber')).toBeLessThan(40 / eaten);
    const draw = mendDraw(p);
    dailyMend(w, p);
    expect(p.stock.timber).toBeCloseTo(40 - draw, 9);
  });
  it('a town that never burnt, one that has rebuilt, and a shelf down to what the town keeps back are counted as before', () => {
    const w = createWorld(11);
    const q = w.ports.tidewick;
    expect(mendDraw(q)).toBe(0);
    const { w: w2, p } = burnt(11, 'tidewick', CALAMITY.keep);
    expect(mendDraw(p)).toBe(0);
    const eaten = consRate(w2, p, 'timber');
    if (eaten > 0.01) expect(coverNow(w2, p, 'timber')).toBeCloseTo(CALAMITY.keep / eaten, 9);
    p.fire!.wood = 0;
    p.stock.timber = 40;
    expect(mendDraw(p)).toBe(0);
    // (other goods are never touched)
    expect(coverNow(w2, p, 'grain')).toBeCloseTo(consRate(w2, p, 'grain') > 0.01 ? p.stock.grain / consRate(w2, p, 'grain') : 30, 9);
  });
});
