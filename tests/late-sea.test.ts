// The late sea (2026-12-13): a town takes newcomers in only as fast as its larder allows, so that grown harbours
// do not live at the edge of an empty shelf and rise in uproar year after year; and the merchant houses do not all
// end at one another's throats for good — slights weigh less, good turns are remembered, friends forgive, a feud
// that has run its course ends in a weary peace, and an alliance is sworn and lapses.
// (What all this comes to over 1,500 days is measured by scripts/latecheck.ts: it is too long a run for a test.)
import { describe, expect, it } from 'vitest';
import { FACTION, GOOD, GOOD_IDS, HOUSES, OWN_FACTION, PORT } from '../src/sim/data';
import { GROWTH, RANK_CAP, consRate, dailyPort } from '../src/sim/economy';
import { dailyIncidents } from '../src/sim/incidents';
import { merchantArrive } from '../src/sim/merchants';
import { REGARD, allied, driftRelations, fedHome, feuding, relation, shiftRelation, standingFeuds, undercut, wearyPeace } from '../src/sim/relations';
import { deserialize, serialize } from '../src/sim/save';
import { advance } from '../src/sim/sim';
import { createWorld } from '../src/sim/world';
import { almanacHtml } from '../src/ui/almanac';
import { bindWorld, eventHtml, setLang, t } from '../src/ui/i18n';
import { inspectorHtml, standLevel } from '../src/ui/inspector';
import { en } from '../src/ui/lang/en';
import { ko } from '../src/ui/lang/ko';
import { grantShip } from '../scripts/grant';
import type { ChronicleEvent, GoodId, World } from '../src/sim/types';

const STAPLES = GOOD_IDS.filter((g) => GOOD[g].cls === 'staple');
const MERCHANT_HOUSES = HOUSES.filter((f) => f.kind === 'merchant').map((f) => f.id);
const told = (w: World, type: string) => w.chronicle.filter((e) => e.type === type);

/** a thriving town with room to grow, and so many days of each staple on its shelves */
function town(w: World, id: string, days: Partial<Record<GoodId, number>>) {
  const p = w.ports[id];
  p.pop = RANK_CAP[p.rank] * 0.5;
  p.prosperity = 0.9;
  p.unrest = 0;
  p.festivalUntil = -1;
  for (const g of GOOD_IDS) p.stock[g] = consRate(w, p, g) * (days[g] ?? 20);
  return p;
}
/** how much a day adds to (or takes from) the town's people, as a share */
function dayOfGrowth(w: World, id: string, days: Partial<Record<GoodId, number>>) {
  const p = town(w, id, days);
  const before = p.pop;
  dailyPort(w, p);
  return p.pop / before - 1;
}

describe('a town grows as its larder allows', () => {
  it('a well-fed town takes people in; a town whose shelves are thin does not', () => {
    const w = createWorld(11);
    const full = dayOfGrowth(w, 'wren', { grain: GROWTH.full + 4, fish: GROWTH.full + 4 });
    expect(full).toBeGreaterThan(0.001);
    // at `bare` days of the thinnest staple, and below, nobody new settles
    for (const thin of [GROWTH.bare, GROWTH.bare - 1, 0.5, 0]) {
      expect(dayOfGrowth(createWorld(11), 'wren', { grain: thin, fish: 30 }), `grain for ${thin} days`).toBeLessThanOrEqual(0);
      expect(dayOfGrowth(createWorld(11), 'wren', { grain: 30, fish: thin }), `fish for ${thin} days`).toBeLessThanOrEqual(0);
    }
  });

  it('between bare and full the newcomers come in proportion, and a full barn of one staple does not make up for the other', () => {
    const at = (grain: number, fish = 40) => dayOfGrowth(createWorld(11), 'wren', { grain, fish });
    const full = at(GROWTH.full);
    const mid = at((GROWTH.bare + GROWTH.full) / 2);
    // (no hunger at these covers, so nothing else is taken off)
    expect((GROWTH.bare + GROWTH.full) / 2).toBeGreaterThanOrEqual(5);
    expect(mid / full).toBeGreaterThan(0.45);
    expect(mid / full).toBeLessThan(0.55);
    expect(at(GROWTH.full + 10)).toBeCloseTo(full, 10); // more than enough is enough
    expect(at((GROWTH.bare + GROWTH.full) / 2, 400)).toBeCloseTo(mid, 10); // four hundred days of fish do not feed a town out of grain
    expect(at(GROWTH.full, (GROWTH.bare + GROWTH.full) / 2)).toBeCloseTo(mid, 6); // ...and the other way about
  });

  it('a town at the size its rank can hold, fed from hand to mouth, shrinks toward what the ships can feed instead of holding there', () => {
    const w = createWorld(11);
    const p = w.ports.wren;
    p.pop = RANK_CAP[p.rank] * 0.9;
    const start = p.pop;
    // a year of a larder that is never empty for long but never more than two days deep
    for (let d = 0; d < 96; d++) {
      p.prosperity = 0.8;
      for (const g of GOOD_IDS) p.stock[g] = consRate(w, p, g) * (GOOD[g].cls === 'staple' ? (d % 4 === 0 ? 0.5 : 2) : 20);
      dailyPort(w, p);
      p.unrest = 0; // (the mood is another rule: here only the people are counted)
    }
    expect(p.pop).toBeLessThan(start * 0.97);
    // and when the ships keep its shelves full again it grows back
    const low = p.pop;
    for (let d = 0; d < 40; d++) {
      p.prosperity = 0.8;
      for (const g of GOOD_IDS) p.stock[g] = consRate(w, p, g) * 20;
      dailyPort(w, p);
    }
    expect(p.pop).toBeGreaterThan(low * 1.02);
  });

  it('a bare larder stops the newcomers, not the leaving: a hungry town still loses people as it did', () => {
    // one larder empty: hunger 0.5, which takes half a part in a hundred of the people a day
    for (const days of [{ grain: 0, fish: 30 }, { grain: 30, fish: 0 }]) {
      const lost = dayOfGrowth(createWorld(11), 'wren', days);
      expect(lost).toBeLessThan(-0.004);
      expect(lost).toBeGreaterThan(-0.007);
    }
    // both empty: four times that
    expect(dayOfGrowth(createWorld(11), 'wren', { grain: 0, fish: 0 })).toBeLessThan(-0.018);
  });

  it('every harbour eats both staples (so "the thinnest staple" is never an empty word)', () => {
    const w = createWorld(11);
    for (const id of Object.keys(w.ports)) {
      const p = w.ports[id];
      if (PORT[id].hidden || p.vacant) continue;
      for (const g of STAPLES) expect(consRate(w, p, g), `${id} ${g}`).toBeGreaterThan(0.01);
    }
  });
});

describe('what passes between the houses', () => {
  it('a slight weighs what REGARD says, and friends let it pass', () => {
    const w = createWorld(7);
    const set = (v: number) => { w.factions.compact.relations.lowwater = w.factions.lowwater.relations.compact = v; };
    set(0);
    undercut(w, 'compact', 'lowwater', 'auremar', 'grain');
    expect(relation(w, 'compact', 'lowwater')).toBeCloseTo(REGARD.undercut, 10);
    expect(relation(w, 'lowwater', 'compact')).toBeCloseTo(REGARD.undercut, 10);
    expect(REGARD.undercut).toBeLessThan(0);
    expect(REGARD.undercut).toBeGreaterThan(-1); // (it was -1.5: the slights alone drove every pair of houses to a feud)
    expect(w.factions.lowwater.relationNotes[0]).toMatchObject({ other: 'compact', key: 'rel.undercut' });
    // just short of friendship it still counts in full
    set(REGARD.forgiveAt - 0.01);
    undercut(w, 'compact', 'lowwater', 'auremar', 'grain');
    expect(relation(w, 'compact', 'lowwater')).toBeCloseTo(REGARD.forgiveAt - 0.01 + REGARD.undercut, 10);
    // between friends it counts for `forgive` of that (nothing, if they forgive it wholly — and then no note is written)
    set(REGARD.forgiveAt);
    const notes = w.factions.compact.relationNotes.length;
    undercut(w, 'compact', 'lowwater', 'auremar', 'grain');
    expect(relation(w, 'compact', 'lowwater')).toBeCloseTo(REGARD.forgiveAt + REGARD.undercut * REGARD.forgive, 10);
    expect(REGARD.forgive).toBeLessThan(1);
    if (REGARD.forgive === 0) expect(w.factions.compact.relationNotes.length).toBe(notes);
  });

  it('bread brought to another house\'s home when its larder was thin is remembered — once a day between two houses', () => {
    const w = createWorld(7);
    const r0 = relation(w, 'saffron', 'compact');
    fedHome(w, 'saffron', 'compact', 'auremar', 'grain', REGARD.fedBelow - 0.1);
    expect(relation(w, 'saffron', 'compact')).toBeCloseTo(r0 + REGARD.fed, 10);
    expect(w.factions.compact.relationNotes[0]).toMatchObject({ other: 'saffron', key: 'rel.fed', params: { port: 'auremar', good: 'grain' } });
    expect(w.factions.saffron.relationNotes[0]).toMatchObject({ other: 'compact', key: 'rel.fed' });
    // a second cargo the same day adds nothing between the same two (whichever staple, whoever was host)
    fedHome(w, 'saffron', 'compact', 'auremar', 'fish', 0);
    expect(relation(w, 'saffron', 'compact')).toBeCloseTo(r0 + REGARD.fed, 10);
    // (nor when other things have passed between them since, and the thanks is no longer the freshest note)
    undercut(w, 'saffron', 'compact', 'auremar', 'grain');
    shiftRelation(w, 'saffron', 'compact', 6, 'rel.rescue', { water: 'ashen' });
    const mid = relation(w, 'saffron', 'compact');
    fedHome(w, 'saffron', 'compact', 'auremar', 'grain', 0);
    expect(relation(w, 'saffron', 'compact')).toBeCloseTo(mid, 10);
    const sofar = mid - r0 - REGARD.fed; // (what the slight and the rescue came to)
    // ...but another house's cargo is its own good turn
    const f0 = relation(w, 'freesails', 'compact');
    fedHome(w, 'freesails', 'compact', 'auremar', 'grain', 0);
    expect(relation(w, 'freesails', 'compact')).toBeCloseTo(f0 + REGARD.fed, 10);
    // and tomorrow is another day
    w.t += 24;
    fedHome(w, 'saffron', 'compact', 'auremar', 'grain', 0);
    expect(relation(w, 'saffron', 'compact')).toBeCloseTo(r0 + 2 * REGARD.fed + sofar, 10);
  });

  it('no thanks for filling a full larder, for feeding one\'s own, or between any but two merchant houses', () => {
    const w = createWorld(7);
    const before = JSON.stringify(Object.values(w.factions).map((f) => [f.relations, f.relationNotes]));
    fedHome(w, 'saffron', 'compact', 'auremar', 'grain', REGARD.fedBelow); // enough on the shelves
    fedHome(w, 'saffron', 'compact', 'auremar', 'grain', 30);
    fedHome(w, 'compact', 'compact', 'auremar', 'grain', 0); // their own harbour
    fedHome(w, OWN_FACTION, 'compact', 'auremar', 'grain', 0); // the player's ships stand outside the houses' reckonings
    fedHome(w, 'compact', OWN_FACTION, 'auremar', 'grain', 0);
    const pirates = HOUSES.find((f) => f.kind === 'pirate')!.id;
    const wardens = HOUSES.find((f) => f.kind === 'warden')!.id;
    fedHome(w, pirates, 'compact', 'auremar', 'grain', 0);
    fedHome(w, 'compact', pirates, 'auremar', 'grain', 0);
    fedHome(w, wardens, 'compact', 'auremar', 'grain', 0);
    expect(JSON.stringify(Object.values(w.factions).map((f) => [f.relations, f.relationNotes]))).toBe(before);
  });

  it('a house ship that lands grain at another house\'s hungry home earns its house the thanks; a ship of the player\'s moves nothing', () => {
    const land = (mine: boolean, good: GoodId = 'grain', daysLeft = 0.5, units = 20) => {
      const w = createWorld(7);
      advance(w, 24 * 3);
      const home = FACTION.compact.homePortId!;
      expect(PORT[home].homeFaction).toBe('compact');
      const s = mine ? grantShip(w, home)! : w.ships.find((x) => x.alive && x.kind === 'merchant' && x.factionId === 'saffron')!;
      const port = w.ports[home];
      port.stock[good] = consRate(w, port, good) * daysLeft; // (half a day of bread left, unless told otherwise)
      delete port.lastSale?.[good]; // (nobody sold it here lately: no slight to muddy the count)
      s.cargo = { [good]: units };
      s.state = 'sailing';
      if (s.merchant) s.merchant.trip = undefined; // (bound for nowhere else: else she would only be sheltering here)
      const before = JSON.stringify(MERCHANT_HOUSES.map((h) => w.factions[h].relations));
      const r0 = relation(w, 'saffron', 'compact');
      merchantArrive(w, s, home);
      return { w, moved: JSON.stringify(MERCHANT_HOUSES.map((h) => w.factions[h].relations)) !== before, gain: relation(w, 'saffron', 'compact') - r0 };
    };
    const house = land(false);
    expect(house.w.factions.compact.relationNotes.some((n) => n.other === 'saffron' && n.key === 'rel.fed' && n.params?.good === 'grain')).toBe(true);
    // (the same call may also have been taken as a slight, if another house sold grain there within the day)
    expect(house.gain).toBeGreaterThanOrEqual(REGARD.fed + REGARD.undercut - 1e-9);
    // the larder is counted as it stood before she opened her hatches: a great cargo that fills it is thanked all the same...
    const great = land(false, 'grain', REGARD.fedBelow - 0.5, 150);
    expect(consRate(great.w, great.w.ports.auremar, 'grain') * 2).toBeLessThan(150); // (it did fill it: more than two days' eating)
    expect(great.gain).toBeCloseTo(REGARD.fed, 10);
    // ...and one landed where there was enough is not
    expect(land(false, 'grain', REGARD.fedBelow + 0.5).gain).toBeCloseTo(0, 10);
    expect(land(false, 'fish').gain).toBeCloseTo(REGARD.fed, 10);
    // only bread and fish feed a town: no thanks for wine or ore, however short
    for (const g of GOOD_IDS.filter((x) => GOOD[x].cls !== 'staple')) expect(land(false, g, 0).gain, g).toBeCloseTo(0, 10);
    const own = land(true);
    expect(own.moved).toBe(false);
    for (const h of MERCHANT_HOUSES) expect(own.w.factions[h].relationNotes.some((n) => n.key === 'rel.fed')).toBe(false);
  });

  it('regard between two houses fades more slowly than between others', () => {
    const w = createWorld(7);
    const base: Record<string, Record<string, number>> = {};
    for (const a in w.factions) { base[a] = {}; for (const b in w.factions[a].relations) base[a][b] = 0; }
    const pirates = HOUSES.find((f) => f.kind === 'pirate')!.id;
    for (const [a, b] of [['compact', 'saffron'], ['compact', pirates], ['compact', OWN_FACTION]]) w.factions[a].relations[b] = w.factions[b].relations[a] = -50;
    driftRelations(w, base);
    expect(relation(w, 'compact', 'saffron')).toBeCloseTo(-50 * (1 - REGARD.fade), 10);
    expect(relation(w, 'saffron', 'compact')).toBeCloseTo(-50 * (1 - REGARD.fade), 10);
    expect(relation(w, 'compact', pirates)).toBeCloseTo(-50 * (1 - 0.012), 10);
    expect(relation(w, 'compact', OWN_FACTION)).toBeCloseTo(-50 * (1 - 0.012), 10); // (the player's standing with a house heals as it always did)
    expect(REGARD.fade).toBeLessThan(0.012);
  });
});

describe('feuds end, alliances are sworn and lapse', () => {
  it('a feud breaks out once, and is made up when tempers cool', () => {
    const w = createWorld(7);
    shiftRelation(w, 'compact', 'saffron', REGARD.feudAt - relation(w, 'compact', 'saffron') - 1, 'rel.dispute', { port: 'auremar' });
    expect(feuding(w, 'compact', 'saffron')).toBe(true);
    expect(feuding(w, 'saffron', 'compact')).toBe(true);
    shiftRelation(w, 'compact', 'saffron', -20, 'rel.dispute', { port: 'auremar' });
    shiftRelation(w, 'compact', 'saffron', 20, 'rel.rescue', { water: 'ashen' });
    shiftRelation(w, 'compact', 'saffron', -20, 'rel.dispute', { port: 'auremar' });
    expect(told(w, 'ev.feud').length).toBe(1);
    expect(w.incidents.filter((i) => i.kind === 'feud').length).toBe(1);
    // tempers cool to above the mark where it broke out, but not to peace — and then sour again: still the one feud
    shiftRelation(w, 'compact', 'saffron', (REGARD.feudAt + REGARD.peaceAt) / 2 - relation(w, 'compact', 'saffron'), 'rel.rescue', { water: 'ashen' });
    expect(feuding(w, 'compact', 'saffron')).toBe(true);
    shiftRelation(w, 'compact', 'saffron', -30, 'rel.dispute', { port: 'auremar' });
    expect(told(w, 'ev.feud').length).toBe(1);
    expect(w.incidents.filter((i) => i.kind === 'feud').length).toBe(1);
    shiftRelation(w, 'compact', 'saffron', REGARD.peaceAt - relation(w, 'compact', 'saffron'), 'rel.rescue', { water: 'ashen' });
    expect(feuding(w, 'compact', 'saffron')).toBe(false);
    expect(told(w, 'ev.reconcile').length).toBe(1);
  });

  it('time heals: with no act of peace at all, a feud is made up the day regard has faded back to the mark', () => {
    const w = createWorld(7);
    shiftRelation(w, 'compact', 'saffron', REGARD.feudAt - 5 - relation(w, 'compact', 'saffron'), 'rel.dispute', { port: 'auremar' });
    const base: Record<string, Record<string, number>> = {};
    for (const a in w.factions) { base[a] = {}; for (const b in w.factions[a].relations) base[a][b] = 12; }
    let days = 0;
    while (feuding(w, 'compact', 'saffron') && days < 1000) { driftRelations(w, base); days++; }
    expect(days).toBeLessThan(REGARD.wearyDays); // (sooner than weariness would have ended it)
    expect(days).toBeGreaterThan(30);
    expect(relation(w, 'compact', 'saffron')).toBeGreaterThanOrEqual(REGARD.peaceAt);
    expect(relation(w, 'compact', 'saffron')).toBeLessThan(REGARD.peaceAt + 1);
    expect(told(w, 'ev.reconcile').length).toBe(1);
    for (let d = 0; d < 30; d++) driftRelations(w, base);
    expect(told(w, 'ev.reconcile').length).toBe(1);
  });

  it('a world grown under the old rules: houses left at one another\'s throats are counted as at feud when it is opened, and soon make a weary peace', () => {
    const w = createWorld(7);
    advance(w, 24 * 5);
    // as the old rules left them: far below the mark, the feud long forgotten
    const set = (a: string, b: string, v: number) => { w.factions[a].relations[b] = w.factions[b].relations[a] = v; };
    set('compact', 'saffron', -92);
    set('compact', 'lowwater', -61);
    set('freesails', 'saffron', REGARD.feudAt); // on the mark counts
    set('freesails', 'lowwater', REGARD.feudAt + 1); // above it does not
    set('compact', OWN_FACTION, -80); // (the player's fleet is no house: left alone)
    w.incidents = w.incidents.filter((i) => i.kind !== 'feud');
    const events = w.chronicle.length;
    const rng = JSON.stringify(w.rng);
    const back = deserialize(serialize(w))!;
    expect(feuding(back, 'compact', 'saffron')).toBe(true);
    expect(feuding(back, 'compact', 'lowwater')).toBe(true);
    expect(feuding(back, 'freesails', 'saffron')).toBe(true);
    expect(feuding(back, 'freesails', 'lowwater')).toBe(false);
    expect(feuding(back, 'compact', OWN_FACTION)).toBe(false);
    // nothing is told of it, no die is thrown, the houses' regard is as it was
    expect(back.chronicle.length).toBe(events);
    expect(JSON.stringify(back.rng)).toBe(rng);
    expect(relation(back, 'compact', 'saffron')).toBe(-92);
    // ids stay unique, and opening it again adds nothing
    const ids = back.incidents.map((i) => i.id);
    expect(new Set(ids).size).toBe(ids.length);
    const again = deserialize(serialize(back))!;
    expect(again.incidents.filter((i) => i.kind === 'feud').length).toBe(3);
    standingFeuds(again);
    expect(again.incidents.filter((i) => i.kind === 'feud').length).toBe(3);
    // they have been at it a long while: the weary peaces come within a hundred days, one after another, each told
    const ends = back.incidents.filter((i) => i.kind === 'feud').map((i) => (i.endT - back.t) / 24).sort((a, b) => a - b);
    expect(ends[0]).toBeGreaterThanOrEqual(30);
    expect(ends[2]).toBeLessThanOrEqual(100);
    expect(new Set(ends).size).toBe(3);
    back.t += 24 * 101;
    dailyIncidents(back);
    expect(back.incidents.some((i) => i.kind === 'feud')).toBe(false);
    expect(told(back, 'ev.reconcile').length).toBe(3);
    expect(told(back, 'ev.feud').length).toBe(told(w, 'ev.feud').length);
    for (const [a, b] of [['compact', 'saffron'], ['compact', 'lowwater'], ['freesails', 'saffron']]) expect(relation(back, a, b)).toBeCloseTo(REGARD.peaceAt, 10);
  });

  it('a world that has always run under these rules has no undeclared feud for the opening to find', { timeout: 120000 }, () => {
    const w = createWorld(13);
    for (let d = 0; d < 300; d++) {
      advance(w, 24);
      if (d % 10) continue;
      for (let i = 0; i < MERCHANT_HOUSES.length; i++) for (let j = i + 1; j < MERCHANT_HOUSES.length; j++) {
        const [a, b] = [MERCHANT_HOUSES[i], MERCHANT_HOUSES[j]];
        if (relation(w, a, b) <= REGARD.feudAt) expect(feuding(w, a, b), `${a}-${b} day ${d}`).toBe(true);
      }
      const n = w.incidents.length;
      standingFeuds(w);
      expect(w.incidents.length).toBe(n);
    }
  });

  it('a feud that has run its course ends in a weary peace, however low the houses still held one another', () => {
    const w = createWorld(7);
    shiftRelation(w, 'compact', 'saffron', -90 - relation(w, 'compact', 'saffron'), 'rel.dispute', { port: 'auremar' });
    expect(feuding(w, 'compact', 'saffron')).toBe(true);
    // the day before its days are up nothing happens
    w.t += 24 * (REGARD.wearyDays - 1);
    dailyIncidents(w);
    expect(feuding(w, 'compact', 'saffron')).toBe(true);
    expect(told(w, 'ev.reconcile').length).toBe(0);
    w.t += 24 * 2;
    dailyIncidents(w);
    expect(feuding(w, 'compact', 'saffron')).toBe(false);
    expect(told(w, 'ev.reconcile').length).toBe(1);
    expect(relation(w, 'compact', 'saffron')).toBeCloseTo(REGARD.peaceAt, 10);
    expect(relation(w, 'saffron', 'compact')).toBeCloseTo(REGARD.peaceAt, 10);
    expect(w.factions.compact.relationNotes[0]).toMatchObject({ other: 'saffron', key: 'rel.weary' });
    // and it is over: another day tells nothing more
    w.t += 24;
    dailyIncidents(w);
    expect(told(w, 'ev.reconcile').length).toBe(1);
    // the same houses can fall out again
    shiftRelation(w, 'compact', 'saffron', -40, 'rel.dispute', { port: 'auremar' });
    expect(feuding(w, 'compact', 'saffron')).toBe(true);
    expect(told(w, 'ev.feud').length).toBe(2);
  });

  it('a weary peace asked of houses that are not at feud, or already at peace, does nothing', () => {
    const w = createWorld(7);
    const before = JSON.stringify([w.factions.compact.relations, w.incidents, w.chronicle.length]);
    wearyPeace(w, 'compact', 'lowwater');
    expect(JSON.stringify([w.factions.compact.relations, w.incidents, w.chronicle.length])).toBe(before);
  });

  it('an alliance is sworn once, stands through the years, and lapses when regard has sunk', () => {
    const w = createWorld(7);
    shiftRelation(w, 'freesails', 'lowwater', REGARD.allyAt - relation(w, 'freesails', 'lowwater'), 'rel.rescue', { water: 'ashen' });
    expect(allied(w, 'freesails', 'lowwater')).toBe(true);
    expect(allied(w, 'lowwater', 'freesails')).toBe(true);
    expect(allied(w, 'freesails', 'compact')).toBe(false);
    // wavering about the mark swears nothing anew
    shiftRelation(w, 'freesails', 'lowwater', -5, 'rel.undercut', { port: 'auremar', good: 'grain' });
    shiftRelation(w, 'freesails', 'lowwater', 8, 'rel.rescue', { water: 'ashen' });
    expect(told(w, 'ev.alliance').length).toBe(1);
    expect(w.incidents.filter((i) => i.kind === 'alliance').length).toBe(1);
    // the daily sweep of spent troubles leaves it standing, a lifetime on
    w.t += 24 * 2000;
    dailyIncidents(w);
    expect(allied(w, 'freesails', 'lowwater')).toBe(true);
    // ...and it has no last day: past any date written on it, it stands
    const far = deserialize(serialize(w))!;
    far.t = Math.max(...far.incidents.filter((i) => i.kind === 'alliance').map((i) => i.endT)) + 24 * 10;
    dailyIncidents(far);
    expect(allied(far, 'freesails', 'lowwater')).toBe(true);
    // it survives a save
    const back = deserialize(serialize(w))!;
    expect(allied(back, 'freesails', 'lowwater')).toBe(true);
    expect(back.incidents.every((i) => Number.isFinite(i.endT))).toBe(true);
    // with nothing to remember it by, regard fades and one day it lapses — told once
    const base: Record<string, Record<string, number>> = {};
    for (const a in w.factions) { base[a] = {}; for (const b in w.factions[a].relations) base[a][b] = w.factions[a].relations[b]; }
    base.freesails.lowwater = base.lowwater.freesails = 12;
    let days = 0;
    while (allied(w, 'freesails', 'lowwater') && days < 2000) { driftRelations(w, base); days++; }
    expect(days).toBeLessThan(2000);
    expect(relation(w, 'freesails', 'lowwater')).toBeLessThan(REGARD.lapseAt);
    expect(relation(w, 'freesails', 'lowwater')).toBeGreaterThan(REGARD.lapseAt - 1);
    expect(told(w, 'ev.allianceEnd').length).toBe(1);
    for (let d = 0; d < 50; d++) driftRelations(w, base);
    expect(told(w, 'ev.allianceEnd').length).toBe(1);
  });

  it('a quarrel breaks an alliance at once; friendship that never reached the mark ends untold', () => {
    const w = createWorld(7);
    shiftRelation(w, 'freesails', 'lowwater', REGARD.allyAt - relation(w, 'freesails', 'lowwater'), 'rel.rescue', { water: 'ashen' });
    shiftRelation(w, 'freesails', 'lowwater', REGARD.lapseAt - REGARD.allyAt - 1, 'rel.dispute', { port: 'tidewick' });
    expect(allied(w, 'freesails', 'lowwater')).toBe(false);
    expect(told(w, 'ev.allianceEnd').length).toBe(1);
    // good friends, never allies: falling back below the mark is no news
    shiftRelation(w, 'compact', 'lowwater', REGARD.allyAt - 5 - relation(w, 'compact', 'lowwater'), 'rel.rescue', { water: 'ashen' });
    shiftRelation(w, 'compact', 'lowwater', -40, 'rel.dispute', { port: 'auremar' });
    expect(told(w, 'ev.alliance').length).toBe(1);
    expect(told(w, 'ev.allianceEnd').length).toBe(1);
  });

  it('one great turn that crosses two marks tells both', () => {
    const w = createWorld(7);
    shiftRelation(w, 'compact', 'saffron', -70 - relation(w, 'compact', 'saffron'), 'rel.dispute', { port: 'auremar' });
    shiftRelation(w, 'compact', 'saffron', REGARD.allyAt + 70, 'rel.rescue', { water: 'ashen' });
    expect(feuding(w, 'compact', 'saffron')).toBe(false);
    expect(allied(w, 'compact', 'saffron')).toBe(true);
    expect([told(w, 'ev.feud').length, told(w, 'ev.reconcile').length, told(w, 'ev.alliance').length]).toEqual([1, 1, 1]);
    shiftRelation(w, 'compact', 'saffron', -REGARD.allyAt - 70, 'rel.dispute', { port: 'auremar' });
    expect(allied(w, 'compact', 'saffron')).toBe(false);
    expect(feuding(w, 'compact', 'saffron')).toBe(true);
    expect([told(w, 'ev.feud').length, told(w, 'ev.allianceEnd').length]).toEqual([2, 1]);
  });

  it('the marks stand in the right order', () => {
    expect(REGARD.feudAt).toBeLessThan(REGARD.peaceAt);
    expect(REGARD.peaceAt).toBeLessThan(0);
    expect(REGARD.forgiveAt).toBeGreaterThan(12); // houses begin as acquaintances (12), not yet as friends
    expect(REGARD.forgiveAt).toBeLessThan(REGARD.lapseAt);
    expect(REGARD.lapseAt).toBeLessThan(REGARD.allyAt);
    expect(REGARD.fed).toBeGreaterThan(0);
  });
});

describe('the houses over a year and more', () => {
  it('after 400 days the houses are not all at odds: some pairs stand well, none is sunk in hatred, and good turns are on record', { timeout: 120000 }, () => {
    const w = createWorld(7);
    const seen = new Set<string>();
    for (let d = 0; d < 400; d++) {
      advance(w, 24);
      for (const h of MERCHANT_HOUSES) for (const n of w.factions[h].relationNotes) if (MERCHANT_HOUSES.includes(n.other)) seen.add(n.key);
    }
    const pairs: number[] = [];
    for (let i = 0; i < MERCHANT_HOUSES.length; i++) for (let j = i + 1; j < MERCHANT_HOUSES.length; j++) pairs.push(relation(w, MERCHANT_HOUSES[i], MERCHANT_HOUSES[j]));
    // (under the old rule every one of the six pairs was below -30 by now, most below -60, and stayed there)
    expect(pairs.filter((r) => r >= -8).length).toBeGreaterThanOrEqual(2);
    expect(Math.min(...pairs)).toBeGreaterThan(-75);
    expect(seen.has('rel.undercut')).toBe(true);
    expect(seen.has('rel.fed')).toBe(true);
    // nothing the houses did to one another touched the player's standing
    expect(w.factions[OWN_FACTION].relationNotes.length).toBe(0);
  });
});

describe('what the player is shown of it', () => {
  const read = (html: string) => html.replace(/<[^>]+>/g, ' ').replace(/\s+/g, ' ');

  it('a harbour\'s panel says how its larder stands and what that means for its people', () => {
    for (const [lang, dict] of [['ko', ko], ['en', en]] as const) {
      setLang(lang);
      const w = createWorld(11);
      bindWorld(w);
      const panel = (grain: number) => {
        const p = w.ports.wren;
        for (const g of GOOD_IDS) p.stock[g] = consRate(w, p, g) * (g === 'grain' ? grain : 40);
        return read(inspectorHtml(w, { kind: 'port', id: 'wren' }, false));
      };
      const head = (k: string) => dict[k as keyof typeof dict].split(' (')[0];
      expect(panel(GROWTH.full + 2), lang).toContain(head('port.growth.larder.full'));
      expect(panel((GROWTH.bare + GROWTH.full) / 2), lang).toContain(head('port.growth.larder.thin'));
      expect(panel(GROWTH.bare - 1), lang).toContain(head('port.growth.larder.bare'));
      // it names the staple that is short, and for how many days it will last
      const bare = panel(1.5);
      expect(bare).toContain(lang === 'ko' ? GOOD.grain.name.ko : GOOD.grain.name.en);
      expect(bare).toContain('1.5');
      expect(bare).not.toMatch(/\{\w+\}/);
    }
    setLang('en');
  });

  it('the almanac lists a feud and an alliance for as long as they stand, not by where the number is today', () => {
    setLang('en');
    const w = createWorld(7);
    bindWorld(w);
    const houses = () => read(almanacHtml(w, 'houses', null, { tags: new Set(), mine: false } as never));
    const say = (k: string, a: string, b: string) => en[k as keyof typeof en].replace('{f0}', FACTION[a].name.en).replace('{f1}', FACTION[b].name.en);
    expect(houses()).not.toContain(say('alm.feud', 'compact', 'saffron'));
    shiftRelation(w, 'compact', 'saffron', -70 - relation(w, 'compact', 'saffron'), 'rel.dispute', { port: 'auremar' });
    expect(houses()).toContain(say('alm.feud', 'compact', 'saffron'));
    // tempers cool a little: still at feud, still listed (the old list dropped it above -60)
    shiftRelation(w, 'compact', 'saffron', 30, 'rel.rescue', { water: 'ashen' });
    expect(feuding(w, 'compact', 'saffron')).toBe(true);
    expect(houses()).toContain(say('alm.feud', 'compact', 'saffron'));
    wearyPeace(w, 'compact', 'saffron');
    expect(houses()).not.toContain(say('alm.feud', 'compact', 'saffron'));
    // an alliance stands in the list until it lapses, though regard has dipped below the mark it was sworn at
    shiftRelation(w, 'freesails', 'lowwater', REGARD.allyAt - relation(w, 'freesails', 'lowwater'), 'rel.rescue', { water: 'ashen' });
    shiftRelation(w, 'freesails', 'lowwater', -(REGARD.allyAt - REGARD.lapseAt) / 2, 'rel.undercut', { port: 'tidewick', good: 'grain' });
    expect(houses()).toContain(say('alm.ally', 'freesails', 'lowwater'));
    shiftRelation(w, 'freesails', 'lowwater', -(REGARD.allyAt - REGARD.lapseAt), 'rel.dispute', { port: 'tidewick' });
    expect(houses()).not.toContain(say('alm.ally', 'freesails', 'lowwater'));
  });

  it('between two houses the word "allied" follows the declaration, not the number; between others it is the number', () => {
    const w = createWorld(7);
    const set = (a: string, b: string, v: number) => { w.factions[a].relations[b] = w.factions[b].relations[a] = v; };
    // close friends who have sworn nothing are friends, however high the number just short of the oath
    set('freesails', 'lowwater', REGARD.allyAt - 1);
    expect(standLevel(w, 'freesails', 'lowwater')).toBe(1);
    shiftRelation(w, 'freesails', 'lowwater', 1, 'rel.rescue', { water: 'ashen' });
    expect(standLevel(w, 'freesails', 'lowwater')).toBe(2);
    expect(standLevel(w, 'lowwater', 'freesails')).toBe(2);
    // sworn allies whose regard has sagged, but not lapsed, are allies still
    shiftRelation(w, 'freesails', 'lowwater', REGARD.lapseAt + 1 - relation(w, 'freesails', 'lowwater'), 'rel.undercut', { port: 'tidewick', good: 'grain' });
    expect(allied(w, 'freesails', 'lowwater')).toBe(true);
    expect(standLevel(w, 'freesails', 'lowwater')).toBe(2);
    shiftRelation(w, 'freesails', 'lowwater', -2, 'rel.undercut', { port: 'tidewick', good: 'grain' });
    expect(standLevel(w, 'freesails', 'lowwater')).toBe(1);
    // the low end, and every pair that is not two houses, goes by the number as before
    set('compact', 'saffron', -70);
    expect(standLevel(w, 'compact', 'saffron')).toBe(-3);
    const wardens = HOUSES.find((f) => f.kind === 'warden')!.id;
    set('compact', wardens, 58);
    expect(standLevel(w, 'compact', wardens)).toBe(2);
    set('compact', OWN_FACTION, 58);
    expect(standLevel(w, 'compact', OWN_FACTION)).toBe(2);
    // and the houses' page and the almanac say the same thing
    setLang('en');
    bindWorld(w);
    set('compact', 'lowwater', REGARD.allyAt - 2);
    const page = read(inspectorHtml(w, { kind: 'faction', id: 'compact' }, false));
    expect(page).not.toContain(en['rel.2'] + ' ▲');
    const matrix = almanacHtml(w, 'houses', null, { tags: new Set(), mine: false } as never);
    const cells = (lvl: number) => (matrix.match(new RegExp(`class="rc rel${lvl}" title`, 'g')) ?? []).length;
    // (allied cells: the Compact and the wardens, both ways — not the Compact and Lowwater, two short of the oath,
    //  nor Free Sails and Lowwater, whose alliance has lapsed)
    expect(cells(2)).toBe(2);
    shiftRelation(w, 'compact', 'lowwater', 2, 'rel.rescue', { water: 'ashen' });
    const sworn = almanacHtml(w, 'houses', null, { tags: new Set(), mine: false } as never);
    expect((sworn.match(/class="rc rel2" title/g) ?? []).length).toBe(4);
  });

  it('the new lines read rightly in both tongues', () => {
    const w = createWorld(7);
    bindWorld(w);
    const ev = (type: string, factions: string[]): ChronicleEvent => ({ id: 1, t: 30, type, tag: 'faction', weight: 2, factions, data: {} });
    const plain = (html: string) => html.replace(/<[^>]+>/g, '');
    setLang('ko');
    expect(plain(eventHtml(ev('ev.allianceEnd', ['freesails', 'lowwater'])))).toMatch(/타이드윅 자유돛과 낮은물 일가의 동맹이 느슨해져/);
    expect(plain(eventHtml(ev('ev.allianceEnd', ['saffron', 'compact'])))).toMatch(/사프란 회와 금빛 맹약의 동맹/);
    expect(t('rel.fed', { port: '오레마르', good: '곡물' })).toBe('곳간이 비어 가던 오레마르에 곡물을 실어다 줌');
    expect(t('rel.fed', { port: '오레마르', good: '생선' })).toBe('곳간이 비어 가던 오레마르에 생선을 실어다 줌');
    setLang('en');
    expect(read(eventHtml(ev('ev.allianceEnd', ['freesails', 'lowwater'])))).toContain('has loosened');
    for (const k of ['rel.fed', 'rel.weary', 'ev.allianceEnd', 'port.growth.larder', 'port.growth.larder.full', 'port.growth.larder.thin', 'port.growth.larder.bare']) {
      expect(ko[k as keyof typeof ko], k).toBeTruthy();
      expect(en[k as keyof typeof en], k).toBeTruthy();
    }
  });
});
