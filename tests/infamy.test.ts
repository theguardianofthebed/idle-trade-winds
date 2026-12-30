// A price on a pirate's head (2026-12-27, src/sim/infamy.ts). Measured before it was written: most pirate ships
// last seven weeks and win a raid or two, but one in thirty lives the better part of a year and wins twenty, forty,
// eighty — and the sea told of him in the same words as of the band that put out yesterday. Now the Harbour Wardens
// put a price on such a captain's head, sailors have a name for him, the cutters gather where he struck, and the
// chronicle tells the end of it.
// (What it comes to over 3,000 days is measured by scripts/wantedcheck.ts: too long a run for a test.)
import { readFileSync, readdirSync } from 'node:fs';
import { join } from 'node:path';
import { afterEach, describe, expect, it } from 'vitest';
import { resolveArrest, sinkShip } from '../src/sim/combat';
import { dailyCrews } from '../src/sim/crew';
import { WATERS } from '../src/sim/data';
import { INFAMY, dailyInfamy, fell, raidsOf, spotOf, trailIn, wantedOf, wantedShips } from '../src/sim/infamy';
import { fighting, visibility } from '../src/sim/sailing';
import { deserialize, serialize } from '../src/sim/save';
import { advance } from '../src/sim/sim';
import { stepWarden, wardenPlan } from '../src/sim/wardens';
import { SAVE_VERSION, createWorld } from '../src/sim/world';
import { seaEvents } from '../src/ui/daybook';
import { bindWorld, eventHtml, setLang, tx } from '../src/ui/i18n';
import { inspectorHtml, wantedChip, wantedHtml } from '../src/ui/inspector';
import { en } from '../src/ui/lang/en';
import { ko } from '../src/ui/lang/ko';
import { NEWS } from '../src/ui/news';
import { grantShip } from '../scripts/grant';
import type { Ship, World } from '../src/sim/types';

const KEPT = { ...INFAMY };
afterEach(() => { Object.assign(INFAMY, KEPT); });

const read = (html: string) => html.replace(/<[^>]+>/g, ' ').replace(/\s+/g, ' ');
const told = (w: World, type: string) => w.chronicle.filter((e) => e.type === type);
const chest = (w: World) => w.factions.wardens.treasury;
const pirates = (w: World) => w.ships.filter((s) => s.alive && s.kind === 'pirate');
const today = (w: World) => Math.floor(w.t / 24 + 1e-6);

/** a sea some weeks old (the clock only), its wardens in funds, and a pirate who has won `raids` raids */
function sea(seed = 11, raids = KEPT.raids): { w: World; p: Ship } {
  const w = createWorld(seed);
  w.t = 24 * 40;
  w.factions.wardens.treasury = 6000;
  const p = pirates(w)[0];
  p.stats.raidsWon = raids;
  p.stats.loot = raids * 300;
  return { w, p };
}
/** the same, and the price already cried */
function hunted(seed = 11, raids = KEPT.raids): { w: World; p: Ship; price: number } {
  const { w, p } = sea(seed, raids);
  dailyInfamy(w);
  return { w, p, price: wantedOf(p)!.price };
}

describe('a price is put on a pirate’s head', () => {
  it('when he has won enough raids — the gold set aside from the wardens’ chest, and told to the whole sea', () => {
    const { w, p } = sea();
    for (const o of pirates(w)) if (o !== p) o.stats.raidsWon = KEPT.raids - 1;
    const before = chest(w);
    dailyInfamy(w);
    const price = wantedOf(p)!;
    expect(price.price).toBe(KEPT.price * KEPT.raids);
    expect(chest(w)).toBe(before - price.price);
    expect(price.day).toBe(today(w));
    expect(price.raids).toBe(KEPT.raids);
    expect(price.byname).toBeGreaterThanOrEqual(0);
    expect(price.byname).toBeLessThan(KEPT.names);
    expect(wantedShips(w)).toEqual([p]);
    const ev = told(w, 'ev.wanted');
    expect(ev).toHaveLength(1);
    expect(ev[0].weight).toBe(3);
    expect(ev[0].ships).toEqual([p.id]);
    expect(ev[0].data).toMatchObject({ price: price.price, raids: KEPT.raids, byname: price.byname, captain: p.captain.name.en, captainKo: p.captain.name.ko });
    // …once: the next day nothing more is cried, nothing more set aside
    w.t += 24;
    dailyInfamy(w);
    expect(told(w, 'ev.wanted')).toHaveLength(1);
    expect(chest(w)).toBe(before - price.price);
  });

  it('not before: a pirate one raid short has no price, and no gold moves', () => {
    const { w, p } = sea(11, KEPT.raids - 1);
    for (const o of pirates(w)) if (o !== p) o.stats.raidsWon = 0;
    const before = serialize(w);
    dailyInfamy(w);
    expect(serialize(w)).toBe(before);
  });

  it('the price is never more than a share of the chest, and is not cried at all while the chest is too thin', () => {
    const { w, p } = sea(11, 60);
    for (const o of pirates(w)) if (o !== p) o.stats.raidsWon = 0;
    w.factions.wardens.treasury = 4000;
    dailyInfamy(w);
    expect(wantedOf(p)!.price).toBe(4000 * KEPT.chest);
    expect(chest(w)).toBe(4000 - 4000 * KEPT.chest);

    const thin = sea(11, 60);
    for (const o of pirates(thin.w)) if (o !== thin.p) o.stats.raidsWon = 0;
    thin.w.factions.wardens.treasury = KEPT.least / KEPT.chest - 40;
    const before = serialize(thin.w);
    dailyInfamy(thin.w);
    expect(serialize(thin.w)).toBe(before);
    // …and he is named on the day the chest can put it up
    thin.w.factions.wardens.treasury = 5000;
    dailyInfamy(thin.w);
    expect(wantedOf(thin.p)).toBeTruthy();
  });

  it('so many prices stand at once and no more: the pirate with the most raids first', () => {
    const { w } = sea();
    const all = pirates(w);
    expect(all.length).toBeGreaterThan(KEPT.atOnce);
    all.forEach((o, i) => { o.stats.raidsWon = KEPT.raids + i; });
    dailyInfamy(w);
    const named = wantedShips(w);
    expect(named).toHaveLength(KEPT.atOnce);
    expect(named.map((o) => o.stats.raidsWon).sort((a, b) => b - a)).toEqual(all.map((o) => o.stats.raidsWon).sort((a, b) => b - a).slice(0, KEPT.atOnce));
    // one of them gone, and the next is named
    fell(w, named[0], 'storm');
    named[0].alive = false;
    dailyInfamy(w);
    expect(wantedShips(w)).toHaveLength(KEPT.atOnce);
  });

  it('the name is read off the captain’s face, not the dice: the same sea names him the same, and no die is thrown', () => {
    const a = sea(23);
    const b = sea(23);
    // (a captain the dice gave no epithet: one who has a name of his own keeps it — tests/names.test.ts)
    for (const o of [a, b]) o.p.captain.name = { en: 'Tamsin Vane', ko: '탬신 베인' };
    const rng = JSON.stringify(a.w.rng);
    dailyInfamy(a.w);
    dailyInfamy(b.w);
    expect(JSON.stringify(a.w.rng)).toBe(rng);
    expect(wantedOf(a.p)!.byname).toBe(wantedOf(b.p)!.byname);
    expect(wantedOf(a.p)!.byname).toBe(a.p.captain.portraitSeed % KEPT.names);
  });

  it('two captains hunted at once never bear the same name', () => {
    const { w } = sea();
    const [a, b] = pirates(w);
    a.captain.name = { en: 'Tamsin Vane', ko: '탬신 베인' };
    b.captain.name = { en: 'Bram Dusk', ko: '브람 더스크' };
    b.captain.portraitSeed = a.captain.portraitSeed + KEPT.names * 3;
    a.stats.raidsWon = KEPT.raids + 5;
    b.stats.raidsWon = KEPT.raids;
    for (const o of pirates(w)) if (o !== a && o !== b) o.stats.raidsWon = 0;
    dailyInfamy(w);
    expect(wantedOf(a)!.byname).toBe(a.captain.portraitSeed % KEPT.names);
    expect(wantedOf(b)!.byname).toBe((a.captain.portraitSeed + 1) % KEPT.names);
  });

  it('nothing about the pirate himself changes: not his ship, his crew, his strength', () => {
    const { w, p } = sea();
    const strength = fighting(p);
    const before = JSON.stringify({ ...p, pirate: { ...p.pirate, wanted: undefined }, log: [] });
    expect(raidsOf(p)).toBe(p.stats.raidsWon);
    dailyInfamy(w);
    expect(wantedOf(p)).toBeTruthy();
    expect(fighting(p)).toBe(strength);
    expect(JSON.stringify({ ...p, pirate: { ...p.pirate, wanted: undefined }, log: [] })).toBe(before);
  });
});

describe('the tale ends', () => {
  it('taken by a cutter: the price goes back into the chest, and the end is told as the day’s great news', () => {
    // (a fight has dice in it: try seas until a cutter takes him)
    for (let seed = 1; seed < 40; seed++) {
      const { w, p, price } = hunted(seed, 31);
      const start = chest(w) + price;
      const cutter = w.ships.find((s) => s.alive && s.kind === 'warden')!;
      p.hull = 20; p.crew = 4; p.morale = 0.05; p.cargo = {};
      w.t += 24 * 12;
      resolveArrest(w, cutter, p);
      if (p.alive) continue;
      expect(wantedOf(p)).toBeUndefined();
      expect(chest(w)).toBe(start + 150); // (the chest's usual reward for a capture, and the price back)
      const end = told(w, 'ev.wantedEnd');
      expect(end).toHaveLength(1);
      expect(end[0].weight).toBe(3);
      expect(end[0].ships).toEqual([p.id, cutter.id]);
      expect(end[0].data).toMatchObject({ how: 0, prize: 0, price, days: 13, raids: 31 });
      // …and the capture itself is told more quietly beside it (one banner, not two)
      expect(told(w, 'ev.captured')[0].weight).toBe(2);
      return;
    }
    throw new Error('no cutter took him in forty seas');
  });

  it('a capture of a pirate with no price on him is told as loudly as ever', () => {
    for (let seed = 1; seed < 40; seed++) {
      const { w, p } = sea(seed, 3);
      const cutter = w.ships.find((s) => s.alive && s.kind === 'warden')!;
      p.hull = 20; p.crew = 4; p.morale = 0.05;
      resolveArrest(w, cutter, p);
      if (p.alive) continue;
      expect(told(w, 'ev.captured')[0].weight).toBe(3);
      expect(told(w, 'ev.wantedEnd')).toHaveLength(0);
      return;
    }
    throw new Error('no cutter took him in forty seas');
  });

  it('sunk in a fight by a merchantman: the price is hers', () => {
    const { w, p, price } = hunted();
    const m = w.ships.find((s) => s.alive && s.kind === 'merchant' && !s.own)!;
    const before = { gold: m.gold, chest: chest(w) };
    sinkShip(w, p, 'fight', m);
    expect(m.gold).toBe(before.gold + price);
    expect(chest(w)).toBe(before.chest);
    expect(told(w, 'ev.wantedEnd')[0].data).toMatchObject({ how: 1, prize: 1, price });
    expect(told(w, 'ev.sunk.fight')[0].weight).toBe(2);
  });

  it('…but not if she is going down in the same fight: the price goes back into the chest, and nobody is told she has it', () => {
    const { w, p, price } = hunted();
    const m = w.ships.find((s) => s.alive && s.kind === 'merchant' && !s.own)!;
    m.hull = 0;
    const before = { gold: m.gold, chest: chest(w) };
    sinkShip(w, p, 'fight', m);
    expect(m.gold).toBe(before.gold);
    expect(chest(w)).toBe(before.chest + price);
    expect(told(w, 'ev.wantedEnd')[0].data).toMatchObject({ how: 1, prize: 0 });
  });

  it('…one of the player’s own too: the gold is the ship’s, and the fleet’s book counts a stroke of luck', () => {
    const { w, p, price } = hunted();
    const mine = grantShip(w, 'tidewick')!;
    const before = { gold: mine.gold, finds: w.player.book.total.finds, purse: w.factions.keeper.treasury };
    sinkShip(w, p, 'fight', mine);
    expect(mine.gold).toBe(before.gold + price);
    expect(w.player.book.total.finds).toBe(before.finds + 1);
    expect(w.factions.keeper.treasury).toBe(before.purse);
  });

  it('sunk in a fight by a cutter, lost in a storm, his band broken up: the price goes back into the chest', () => {
    for (const [how, n, by] of [['fight', 1, true], ['storm', 2, false]] as [string, number, boolean][]) {
      const { w, p, price } = hunted();
      const cutter = w.ships.find((s) => s.alive && s.kind === 'warden')!;
      const before = chest(w);
      sinkShip(w, p, how, by ? cutter : undefined);
      expect(chest(w)).toBe(before + price);
      expect(told(w, 'ev.wantedEnd')[0].data).toMatchObject({ how: n, prize: 0 });
      expect(wantedOf(p)).toBeUndefined();
    }
    // a band that cannot pay its hands breaks up in its haven (crew.ts)
    const { w, p, price } = hunted();
    const before = chest(w);
    p.state = 'docked';
    p.gold = -5000;
    p.morale = 0.9;
    dailyCrews(w);
    expect(p.alive).toBe(false);
    expect(told(w, 'ev.wantedEnd')[0].data).toMatchObject({ how: 3, prize: 0, price });
    // (the chest has had its day's income as well: the price is in it)
    expect(chest(w)).toBeGreaterThanOrEqual(before + price);
  });

  it('his crew rises against him: the price was on the captain, not the ship — she sails on under another, unhunted', () => {
    const { w, p, price } = hunted();
    const before = chest(w);
    const old = p.captain.name.en;
    fell(w, p, 'mutiny');
    expect(p.alive).toBe(true);
    expect(wantedOf(p)).toBeUndefined();
    expect(chest(w)).toBe(before + price);
    expect(told(w, 'ev.wantedEnd')[0].data).toMatchObject({ how: 4, captain: old, raids: KEPT.raids });
    // …and the next captain is not hunted for what the old one did: his own count of raids begins that day
    expect(raidsOf(p)).toBe(0);
    w.t += 24;
    dailyInfamy(w);
    expect(wantedOf(p)).toBeUndefined();
    p.stats.raidsWon += KEPT.raids - 1;
    dailyInfamy(w);
    expect(wantedOf(p)).toBeUndefined();
    p.stats.raidsWon++;
    dailyInfamy(w);
    expect(wantedOf(p)!.raids).toBe(KEPT.raids);
    // (a mutiny aboard a pirate with no price yet starts the new captain's count too)
    const plain = sea(11, 12);
    fell(plain.w, plain.p, 'mutiny');
    expect(raidsOf(plain.p)).toBe(0);
    expect(told(plain.w, 'ev.wantedEnd')).toHaveLength(0);
    // …and a mutiny aboard a pirate does go through `fell` before the captain is replaced
    const crew = readFileSync(join(__dirname, '../src/sim/crew.ts'), 'utf8');
    expect(crew.indexOf("fell(w, s, 'mutiny')")).toBeGreaterThan(0);
    expect(crew.indexOf("fell(w, s, 'mutiny')")).toBeLessThan(crew.indexOf("'mutiny');", crew.indexOf("fell(w, s, 'mutiny')") + 30));
  });

  it('a mutiny in the day’s own reckoning ends the hunt, is told beside it more quietly, and the ship sails on', () => {
    const { w, p, price } = hunted();
    const old = p.captain.name.en;
    const start = chest(w);
    p.captain.traits.honor = 0.1;
    let rose = false;
    for (let i = 0; i < 400 && !rose; i++) {
      // (a crew at the end of its patience, at sea and in funds: the dice decide the morning it rises)
      p.morale = 0.02; p.gold = 5000; p.state = 'lurking'; p.crew = Math.max(p.crew, 12);
      w.t += 24;
      dailyCrews(w);
      rose = told(w, 'ev.mutiny').some((e) => e.ships?.[0] === p.id);
    }
    expect(rose).toBe(true);
    expect(p.alive).toBe(true);
    expect(p.captain.name.en).not.toBe(old);
    expect(wantedOf(p)).toBeUndefined();
    expect(raidsOf(p)).toBe(0);
    const end = told(w, 'ev.wantedEnd');
    expect(end).toHaveLength(1);
    expect(end[0].data).toMatchObject({ how: 4, captain: old, price });
    expect(chest(w)).toBeGreaterThanOrEqual(start + price);
    expect(told(w, 'ev.mutiny').find((e) => e.ships?.[0] === p.id)!.weight).toBe(2);
    // …a mutiny aboard a ship with no price is the great news it always was
    const plain = sea(11, 3);
    plain.p.captain.traits.honor = 0.1;
    for (let i = 0; i < 400 && !told(plain.w, 'ev.mutiny').some((e) => e.ships?.[0] === plain.p.id); i++) {
      plain.p.morale = 0.02; plain.p.gold = 5000; plain.p.state = 'lurking'; plain.p.crew = Math.max(plain.p.crew, 12);
      plain.w.t += 24;
      dailyCrews(plain.w);
    }
    expect(told(plain.w, 'ev.mutiny').find((e) => e.ships?.[0] === plain.p.id)!.weight).toBe(3);
  });

  it('a ship with no price on her: nothing is told and no gold moves, however she goes', () => {
    const { w, p } = sea(11, 3);
    const before = chest(w);
    fell(w, p, 'captured');
    fell(w, w.ships.find((s) => s.kind === 'merchant')!, 'storm');
    expect(chest(w)).toBe(before);
    expect(told(w, 'ev.wantedEnd')).toHaveLength(0);
  });

  it('gold is neither made nor lost: over a year of a real sea every price cried is standing or told, and the books close', () => {
    // (a sea in which prices come early: five raids are enough)
    INFAMY.raids = 5;
    const w = createWorld(7);
    let cried = 0, paidBack = 0, toShips = 0, seen = 0;
    for (let d = 0; d < 380; d++) {
      advance(w, 24);
      for (const e of w.chronicle) {
        if (e.id <= seen) continue;
        if (e.type === 'ev.wanted') cried += e.data.price as number;
        if (e.type === 'ev.wantedEnd') { if (e.data.prize) toShips += e.data.price as number; else paidBack += e.data.price as number; }
      }
      seen = w.chronicle[w.chronicle.length - 1]?.id ?? seen;
      expect(wantedShips(w).length).toBeLessThanOrEqual(INFAMY.atOnce);
    }
    const standing = wantedShips(w).reduce((a, s) => a + wantedOf(s)!.price, 0);
    expect(told(w, 'ev.wanted').length + told(w, 'ev.wantedEnd').length).toBeGreaterThan(4);
    expect(cried).toBe(paidBack + toShips + standing);
    // no dead ship still carries a price, and none but a pirate ever does
    for (const s of w.ships) if (wantedOf(s)) expect(s.alive && s.kind === 'pirate').toBe(true);
  }, 120_000);
});

describe('the cutters hunt him', () => {
  it('his trail is fresh in the water of his latest raid, for some days', () => {
    const { w, p } = hunted();
    p.pirate!.raids.unshift({ day: today(w) - 2, water: 'glasswater', victim: 'x', loot: 100, outcome: 'won' });
    expect(trailIn(w, 'glasswater')).toBe(true);
    for (const wd of WATERS) if (wd.id !== 'glasswater') expect(trailIn(w, wd.id)).toBe(false);
    w.t += 24 * (KEPT.trail - 2);
    expect(trailIn(w, 'glasswater')).toBe(true); // the raid is `trail` days old today
    w.t += 24;
    expect(trailIn(w, 'glasswater')).toBe(false);
    // (a raid he lost leaves a trail as well: the cutters hear where he struck, not how it went)
    p.pirate!.raids.unshift({ day: today(w), water: 'ashen', victim: 'x', loot: 0, outcome: 'lost' });
    expect(trailIn(w, 'ashen')).toBe(true);
    // …and the player's call to the wardens comes first: while any water is under their ward, no trail draws a cutter
    w.waters.glasswater.wardUntil = w.t + 24;
    expect(trailIn(w, 'ashen')).toBe(false);
    // …and a pirate with no price leaves no such trail
    const plain = sea(11, 3);
    plain.p.pirate!.raids.unshift({ day: today(plain.w), water: 'glasswater', victim: 'x', loot: 100, outcome: 'won' });
    dailyInfamy(plain.w);
    expect(trailIn(plain.w, 'glasswater')).toBe(false);
  });

  it('a cutter choosing its patrol is drawn there, and says why', () => {
    const go = (priced: boolean) => {
      let there = 0, said = 0;
      for (let seed = 1; seed <= 60; seed++) {
        const { w, p } = sea(seed, priced ? KEPT.raids : 3);
        dailyInfamy(w);
        p.pirate!.raids.unshift({ day: today(w), water: 'glasswater', victim: 'x', loot: 100, outcome: 'won' });
        const cutter = w.ships.find((s) => s.alive && s.kind === 'warden' && s.state === 'docked')!;
        wardenPlan(w, cutter);
        if (cutter.destWaterId === 'glasswater') there++;
        if (cutter.decision!.reasons.some((r) => r.key === 'why.trail')) { said++; expect(cutter.destWaterId).toBe('glasswater'); }
      }
      return { there, said };
    };
    const hunt = go(true);
    const plain = go(false);
    expect(plain.said).toBe(0);
    expect(hunt.there).toBeGreaterThan(plain.there + 8);
    expect(hunt.said).toBe(hunt.there);
  });

  it('the player’s ward is obeyed as it always was: a cutter called to a water goes there as often with a trail elsewhere as without', () => {
    const go = (priced: boolean) => {
      let there = 0;
      for (let seed = 1; seed <= 60; seed++) {
        const { w, p } = sea(seed, priced ? KEPT.raids : 3);
        dailyInfamy(w);
        p.pirate!.raids.unshift({ day: today(w), water: 'glasswater', victim: 'x', loot: 100, outcome: 'won' });
        const called = WATERS.find((x) => x.id !== 'glasswater')!.id;
        w.waters[called].wardUntil = w.t + 48;
        const cutter = w.ships.find((s) => s.alive && s.kind === 'warden' && s.state === 'docked')!;
        wardenPlan(w, cutter);
        if (cutter.destWaterId === called) there++;
        expect(cutter.decision!.reasons.some((r) => r.key === 'why.trail')).toBe(false);
      }
      return there;
    };
    expect(go(true)).toBe(go(false));
  });

  it('their lookouts know his sails from further off — his and nobody else’s', () => {
    const { w, p } = hunted();
    expect(spotOf(p)).toBe(KEPT.spot);
    for (const o of w.ships) if (o !== p) expect(spotOf(o)).toBe(1);
    // a cutter on patrol sights him from beyond where it would sight any other pirate
    const sights = (priced: boolean) => {
      const x = priced ? hunted() : sea(11, 3);
      const cutter = x.w.ships.find((s) => s.alive && s.kind === 'warden')!;
      for (const o of pirates(x.w)) if (o !== x.p) o.state = 'docked';
      cutter.state = 'patrolling'; cutter.portId = null; cutter.destWaterId = 'glasswater'; cutter.cooldownUntil = 0; cutter.phaseT = x.w.t;
      cutter.pos = { x: 300, y: 100 }; cutter.path = [{ x: 320, y: 100 }]; cutter.pathIdx = 0;
      const R = 150 * (0.5 + 0.5 * visibility(x.w, cutter.pos));
      x.p.state = 'lurking'; x.p.portId = null;
      x.p.pos = { x: 300 + R * 1.15, y: 100 };
      stepWarden(x.w, cutter, 0.01);
      return (cutter.state as string) === 'hunting' && cutter.targetShipId === x.p.id;
    };
    expect(sights(false)).toBe(false);
    expect(sights(true)).toBe(true);
  });
});

describe('what it does not do', () => {
  it('with the rule off nobody is named, no gold moves, no cutter turns', () => {
    INFAMY.raids = 0;
    const { w, p } = sea(11, 80);
    p.pirate!.raids.unshift({ day: today(w), water: 'glasswater', victim: 'x', loot: 100, outcome: 'won' });
    const before = serialize(w);
    dailyInfamy(w);
    expect(serialize(w)).toBe(before);
    expect(trailIn(w, 'glasswater')).toBe(false);
    expect(spotOf(p)).toBe(1);
    // …and a mutiny writes nothing into the ship
    fell(w, p, 'mutiny');
    expect(serialize(w)).toBe(before);
  });

  it('a young sea is die for die the sea it was: nothing differs until the first price is cried', () => {
    const a = createWorld(5);
    INFAMY.raids = 0;
    const b = createWorld(5);
    let same = 0;
    for (let d = 0; d < 70; d++) {
      Object.assign(INFAMY, KEPT);
      advance(a, 24);
      INFAMY.raids = 0;
      advance(b, 24);
      if (told(a, 'ev.wanted').length) break;
      expect(serialize(a)).toBe(serialize(b));
      same++;
    }
    expect(same).toBeGreaterThan(30);
  }, 120_000);

  it('`pirate.wanted` is written and read in infamy.ts and nowhere else in the simulation', () => {
    const dir = join(__dirname, '../src/sim');
    for (const f of readdirSync(dir)) {
      if (!f.endsWith('.ts') || f === 'infamy.ts' || f === 'types.ts') continue;
      const code = readFileSync(join(dir, f), 'utf8').split('\n').filter((l) => !/^\s*(\/\/|\*|\/\*)/.test(l)).join('\n');
      expect(/\.wanted\b|\.helmRaids\b/.test(code), f).toBe(false);
    }
    // …and the screens ask `wantedOf`
    for (const at of ['../src/ui', '../src/render']) {
      for (const f of readdirSync(join(__dirname, at))) {
        if (!f.endsWith('.ts')) continue;
        const code = readFileSync(join(__dirname, at, f), 'utf8').replace(/'[^'\n]*'/g, "''");
        expect(/pirate!?\??\.wanted\b/.test(code), f).toBe(false);
      }
    }
  });

  it('every way a pirate leaves the sea, or loses his captain, goes through `fell`', () => {
    const combat = readFileSync(join(__dirname, '../src/sim/combat.ts'), 'utf8');
    const crew = readFileSync(join(__dirname, '../src/sim/crew.ts'), 'utf8');
    // sunk (storm, fight), taken, paid off or broken up
    expect(/export function sinkShip[\s\S]*?fell\(w, s, cause, by\)/.test(combat)).toBe(true);
    expect(/\/\/ taken[\s\S]*?fell\(w, pirate, 'captured', warden\)/.test(combat)).toBe(true);
    expect(/function retire\(w: World, s: Ship, fate: string\) \{\s*(\/\/[^\n]*\n\s*)*fell\(w, s, fate\)/.test(crew)).toBe(true);
    // …and nothing else in the simulation ends a ship: `alive = false` is written in those places and for cutters paid off
    const dir = join(__dirname, '../src/sim');
    const enders = readdirSync(dir).filter((f) => f.endsWith('.ts') && /\.alive = false/.test(readFileSync(join(dir, f), 'utf8'))).sort();
    expect(enders).toEqual(['combat.ts', 'crew.ts', 'fleet.ts']);
  });
});

describe('an old world', () => {
  it('opens as it was: no price stands, and the next day the rule begins', () => {
    const { w, p } = sea();
    const old = JSON.parse(serialize(w));
    old.version = 24;
    const back = deserialize(JSON.stringify(old))!;
    expect(back.version).toBe(SAVE_VERSION);
    expect(wantedShips(back)).toHaveLength(0);
    dailyInfamy(back);
    expect(wantedOf(back.ships.find((s) => s.id === p.id)!)).toBeTruthy();
  });

  it('a pirate ship of an old world that has had a mutiny begins her present captain’s count the day she is opened', () => {
    const { w, p } = sea();
    p.former = [{ name: { en: 'Old Hand', ko: '옛 선장' }, title: p.captain.title, from: 1, to: 20, age: 40, how: 'mutiny' }];
    const other = pirates(w).find((o) => o !== p)!;
    other.stats.raidsWon = KEPT.raids + 2;
    const old = JSON.parse(serialize(w));
    old.version = 24;
    const back = deserialize(JSON.stringify(old))!;
    const mine = back.ships.find((s) => s.id === p.id)!;
    expect(raidsOf(mine)).toBe(0);
    dailyInfamy(back);
    expect(wantedOf(mine)).toBeUndefined();
    // (a ship with no mutiny behind her is counted whole)
    expect(wantedOf(back.ships.find((s) => s.id === other.id)!)).toBeTruthy();
  });

  it('a price is kept through a save', () => {
    const { w, p, price } = hunted();
    const back = deserialize(serialize(w))!;
    expect(wantedOf(back.ships.find((s) => s.id === p.id)!)!.price).toBe(price);
  });
});

describe('the screens', () => {
  it('the chronicle tells the price and every ending, in both tongues, with the name sailors gave him', () => {
    const { w, p } = hunted();
    const m = w.ships.find((s) => s.alive && s.kind === 'merchant' && !s.own)!;
    const cutter = w.ships.find((s) => s.alive && s.kind === 'warden')!;
    bindWorld(w);
    const cry = told(w, 'ev.wanted')[0];
    const ends = [0, 1, 2, 3, 4].map((how) => ({ ...cry, type: 'ev.wantedEnd', ships: how < 2 ? [p.id, cutter.id] : [p.id], waterId: 'glasswater', data: { ...cry.data, how, prize: 0, days: 13, raids: 31 } }));
    ends.push({ ...ends[1], ships: [p.id, m.id], data: { ...ends[1].data, prize: 1 } });
    for (const lang of ['ko', 'en'] as const) {
      setLang(lang);
      const dict = lang === 'ko' ? ko : en;
      const name = dict['byname.' + wantedOf(p)!.byname];
      const texts = [cry, ...ends].map((e) => read(eventHtml(e)));
      for (const s of texts) {
        expect(s).not.toMatch(/[{}[\]]/);
        expect(s).toContain(name);
        expect(s).toContain(lang === 'ko' ? p.captain.name.ko : p.captain.name.en);
      }
      // six different endings
      expect(new Set(texts.slice(1)).size).toBe(6);
      expect(texts[0]).toContain('800');
      for (const s of texts.slice(1)) { expect(s).toContain('13'); expect(s).toContain('31'); }
    }
    setLang('en');
    expect(read(eventHtml(ends[5]))).toContain(m.name.en);
    for (let n = 0; n < KEPT.names; n++) { expect(ko['byname.' + n]).toBeTruthy(); expect(en['byname.' + n]).toBeTruthy(); }
    expect(new Set(Array.from({ length: KEPT.names }, (_, n) => ko['byname.' + n])).size).toBe(KEPT.names);
    expect(ko['byname.' + KEPT.names]).toBeUndefined();
  });

  it('the pirate’s panel shows the price, says what it changes, and says no more than the rule does', () => {
    const { w, p, price } = hunted();
    bindWorld(w);
    for (const lang of ['ko', 'en'] as const) {
      setLang(lang);
      const panel = read(inspectorHtml(w, { kind: 'ship', id: p.id }, false));
      expect(panel).toContain((lang === 'ko' ? ko : en)['insp.wanted']);
      expect(read(wantedChip(p))).toContain(String(price));
      expect(read(wantedHtml(p))).toContain(String(today(w) + 1));
      expect(read(wantedHtml(p))).not.toMatch(/[{}[\]]/);
    }
    // a ship with no price: nothing
    const other = pirates(w).find((o) => o !== p)!;
    expect(wantedChip(other)).toBe('');
    expect(wantedHtml(other)).toBe('');
    setLang('en');
    expect(read(inspectorHtml(w, { kind: 'ship', id: other.id }, false))).not.toContain(en['insp.wanted']);
    // the words lean on the rule: the cutters are drawn and know his sails (pull, spot), and he is no stronger
    expect(KEPT.pull).toBeGreaterThan(0);
    expect(KEPT.spot).toBeLessThan(1);
  });

  it('“meanwhile on the sea” counts a price cried and a hunt ended among the sea’s great news — and tells the end once', () => {
    const { w, p } = hunted();
    const since = w.t - 1;
    sinkShip(w, p, 'storm');
    const { open, rest } = seaEvents(w, since);
    const types = [...open, ...rest].map((e) => e.type);
    expect(open.map((e) => e.type)).toEqual(expect.arrayContaining(['ev.wanted', 'ev.wantedEnd']));
    // (the sinking it ended in is the same news: not told again beside it)
    expect(types).not.toContain('ev.sunk.storm');
    // …while the sinking of a ship nobody was hunting is told as ever
    const other = pirates(w).find((o) => o !== p)!;
    w.t += 1;
    sinkShip(w, other, 'storm');
    const after = seaEvents(w, since);
    expect([...after.open, ...after.rest].map((e) => e.type)).toContain('ev.sunk.storm');
  });

  it('a cutter says why it goes where the wanted pirate struck, in both tongues', () => {
    for (const lang of ['ko', 'en'] as const) {
      setLang(lang);
      const said = read(tx('why.trail', { water: 'glasswater' }));
      expect(said).not.toMatch(/[{}[\]]/);
      expect(said.length).toBeGreaterThan(10);
    }
    // (the words say "struck", not "robbed": a raid he lost leaves the trail too — and nobody is called "he")
    expect(ko['why.trail']).not.toMatch(/털/);
    for (const k of Object.keys(ko)) if (/wanted|why\.trail/.test(k)) expect(ko[k], k).not.toMatch(/그[를가는의] |그에게/);
    for (const k of Object.keys(en)) if (/wanted|why\.trail/.test(k)) expect(en[k], k).not.toMatch(/\b(he|him|his)\b/i);
  });

  it('the game says what is new', () => {
    const last = NEWS[NEWS.length - 1];
    expect(NEWS.some((x) => x.id === 'wanted')).toBe(true);
    expect(last.n).toBe(NEWS.length);
    for (const dict of [ko, en]) {
      expect(dict['news.wanted']).toBeTruthy();
      expect(dict['news.wanted.how']).toBeTruthy();
      expect(dict['news.wanted.how']).not.toMatch(/fleet|선단/);
    }
    // the sentence says "twenty": so must the rule
    expect(KEPT.raids).toBe(20);
  });
});
