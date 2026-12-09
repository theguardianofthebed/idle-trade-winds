// The shipyard: the player's ships are built for money, to one of four designs, and no two hulls
// come out alike. The player sees three bars and a line of words, never the figures.
import { describe, expect, it } from 'vitest';
import { OWN_FACTION, PORT } from '../src/sim/data';
import { emit } from '../src/sim/chronicle';
import { canLaunch, cheapestHull, launchCost, launchOwn, purse, setRule } from '../src/sim/fleet';
import { depart, merchantArrive } from '../src/sim/merchants';
import { deserialize, serialize } from '../src/sim/save';
import { advance } from '../src/sim/sim';
import { spawnCell } from '../src/sim/weather';
import { SAVE_VERSION, createWorld } from '../src/sim/world';
import {
  BUILD_STATS, DESIGNS, DESIGN_IDS, PACKED_ENOUGH, VERDICT_KEYS, YARD_SPREAD, batter, buildBars, buildVerdict, canWiden, holdLimit, isDesign, yardHull,
} from '../src/sim/yard';
import { buildHtml, newFleetUi, ownBuildHtml, portFleetHtml } from '../src/ui/fleet';
import { setLang } from '../src/ui/i18n';
import { inspectorHtml } from '../src/ui/inspector';
import { en } from '../src/ui/lang/en';
import { ko } from '../src/ui/lang/ko';
import type { DesignId, Ship, World } from '../src/sim/types';

function world(seed = 11): World {
  const w = createWorld(seed);
  advance(w, 24 * 2);
  w.player.favor = 100;
  return w;
}
/** build one hull with exactly the gold it costs */
function build(w: World, port: string, design: DesignId): Ship {
  w.factions[OWN_FACTION].treasury += launchCost(w, design).gold;
  return launchOwn(w, port, 'gold', 'steady', design)!;
}

describe('the shipyard', () => {
  it('shows the very hull it will build, and never touches the world\'s dice to do so', () => {
    const w = world();
    const rng = w.rng;
    const shown = DESIGN_IDS.map((d) => yardHull(w, 'tidewick', d));
    expect(DESIGN_IDS.map((d) => yardHull(w, 'tidewick', d))).toEqual(shown);
    expect(w.rng).toBe(rng);
    // the same world again shows the same hulls
    const twin = world();
    expect(DESIGN_IDS.map((d) => yardHull(twin, 'tidewick', d))).toEqual(shown);
    // what is launched is what was on the slip
    const s = build(w, 'tidewick', 'hauler');
    expect({ capacity: s.capacity, baseSpeed: s.baseSpeed, sturdy: s.sturdy, crew: s.maxCrew }).toEqual({ capacity: shown[1].capacity, baseSpeed: shown[1].baseSpeed, sturdy: shown[1].sturdy, crew: shown[1].crew });
    expect(s.own!.design).toBe('hauler');
    expect(s.homePortId).toBe('tidewick');
    // …and so it is for a ship launched with Favour (a first ship: Favour launches no other), and for the one after it
    const w2 = world();
    const slip = yardHull(w2, 'corran', 'trader');
    const f = launchOwn(w2, 'corran', 'favor')!;
    expect({ capacity: f.capacity, baseSpeed: f.baseSpeed, sturdy: f.sturdy, crew: f.maxCrew }).toEqual({ capacity: slip.capacity, baseSpeed: slip.baseSpeed, sturdy: slip.sturdy, crew: slip.crew });
    const next = yardHull(w, 'auremar', 'stout');
    const g = build(w, 'auremar', 'stout');
    expect([g.capacity, g.baseSpeed, g.sturdy]).toEqual([next.capacity, next.baseSpeed, next.sturdy]);
    // another world's yards build other hulls
    const far = world(5);
    const all = (x: World) => Object.keys(x.ports).flatMap((id) => DESIGN_IDS.map((d) => { const h = yardHull(x, id, d); return `${h.capacity}/${h.baseSpeed}/${h.sturdy}`; })).join(' ');
    expect(all(far)).not.toBe(all(world()));
  });

  it('builds no two hulls alike: every yard, and every launch, differs a little — but stays near the design', () => {
    const w = world();
    const yards = Object.keys(w.ports).filter((id) => canLaunch(w, id, 'favor').ok);
    expect(yards.length).toBeGreaterThan(8);
    for (const d of DESIGN_IDS) {
      const hulls = yards.map((id) => yardHull(w, id, d));
      expect(new Set(hulls.map((h) => `${h.capacity}/${h.baseSpeed}/${h.sturdy}`)).size).toBeGreaterThan(yards.length / 2);
      for (const h of hulls) {
        expect(Math.abs(h.capacity - DESIGNS[d].hold)).toBeLessThanOrEqual(DESIGNS[d].hold * YARD_SPREAD + 2); // (rounded to whole chunks of four)
        expect(Math.abs(h.baseSpeed / DESIGNS[d].speed - 1)).toBeLessThanOrEqual(YARD_SPREAD / 3 + 0.005);
        expect(h.capacity % 4).toBe(0); // whole chunks of cargo
        // whatever the yard, a hull is still what its design says it is
        const b = buildBars(h);
        if (d === 'runner') expect(buildVerdict(b)).toMatch(/sum\.(hi\.speed|speed\.)/);
        if (d === 'hauler') expect(buildVerdict(b)).toMatch(/sum\.(hi\.hold|hold\.)/);
        if (d === 'stout') expect(buildVerdict(b)).toMatch(/sum\.(hi\.sturdy|sturdy\.)/);
        if (d === 'trader') expect(buildVerdict(b)).not.toMatch(/sum\.lo\./);
        expect(Math.abs(h.sturdy / DESIGNS[d].sturdy - 1)).toBeLessThanOrEqual(YARD_SPREAD + 0.01);
      }
    }
    // after a launch the same yard has another hull on the slip
    const before = yardHull(w, 'auremar', 'runner');
    build(w, 'auremar', 'trader');
    expect(yardHull(w, 'auremar', 'runner')).not.toEqual(before);
  });

  it('builds for gold from the purse; Favour launches the plain trader only', () => {
    const w = world();
    // an empty purse builds nothing
    for (const d of DESIGN_IDS) expect(canLaunch(w, 'auremar', 'gold', d)).toEqual({ ok: false, why: 'own.noGold' });
    expect(launchOwn(w, 'auremar', 'gold', 'steady', 'runner')).toBeNull();
    // Favour: the plain trader, and nothing else
    expect(canLaunch(w, 'auremar', 'favor', 'trader').ok).toBe(true);
    for (const d of DESIGN_IDS.filter((x) => x !== 'trader')) {
      expect(canLaunch(w, 'auremar', 'favor', d)).toEqual({ ok: false, why: 'own.favorPlain' });
      expect(launchOwn(w, 'auremar', 'favor', 'steady', d)).toBeNull();
    }
    const first = launchOwn(w, 'auremar', 'favor')!;
    expect(first.own!.design).toBe('trader');
    // …and only a first ship: with one afloat, the yards want gold
    w.player.favor = 100;
    expect(canLaunch(w, 'corran', 'favor', 'trader')).toEqual({ ok: false, why: 'own.favorFirst' });
    // gold: the price is taken from the purse, and a dearer design costs more than the plain trader
    const cost = launchCost(w, 'stout').gold;
    expect(cost).toBeGreaterThan(launchCost(w, 'trader').gold);
    w.factions[OWN_FACTION].treasury = cost + 50;
    const favor = w.player.favor;
    const s = launchOwn(w, 'corran', 'gold', 'steady', 'stout')!;
    expect(s.own!.design).toBe('stout');
    expect(purse(w)).toBe(50);
    expect(w.player.favor).toBe(favor);
    // a design that does not exist is not built — nor one named after something every object has
    w.factions[OWN_FACTION].treasury = 99999;
    for (const bad of ['galleon', '', 'constructor', 'toString', '__proto__']) {
      expect(isDesign(bad)).toBe(false);
      expect(canLaunch(w, 'corran', 'gold', bad as DesignId)).toEqual({ ok: false, why: 'own.badDesign' });
      expect(launchOwn(w, 'corran', 'gold', 'steady', bad as DesignId)).toBeNull();
    }
    expect(purse(w)).toBe(99999);
    // "from … gold" is the cheapest hull, which is not the plain trader
    expect(cheapestHull(w)).toBe(launchCost(w, 'hauler').gold);
    expect(cheapestHull(w)).toBeLessThan(launchCost(w, 'trader').gold);
  });

  it('gives each design something it is best at and something it is worst at', () => {
    const bars = Object.fromEntries(DESIGN_IDS.map((d) => [d, buildBars({ capacity: DESIGNS[d].hold, baseSpeed: DESIGNS[d].speed, sturdy: DESIGNS[d].sturdy })]));
    const best = (k: (typeof BUILD_STATS)[number]) => DESIGN_IDS.reduce((a, b) => (bars[b][k] > bars[a][k] ? b : a));
    const worst = (k: (typeof BUILD_STATS)[number]) => DESIGN_IDS.reduce((a, b) => (bars[b][k] < bars[a][k] ? b : a));
    expect(best('hold')).toBe('hauler');
    expect(best('speed')).toBe('runner');
    expect(best('sturdy')).toBe('stout');
    expect(worst('hold')).toBe('runner');
    expect(worst('sturdy')).toBe('hauler');
    expect(worst('speed')).toBe('stout');
    // the plain trader sits in the middle of every bar, and is called even
    expect(bars.trader).toEqual({ hold: 0.5, speed: 0.5, sturdy: 0.5 });
    expect(buildVerdict(bars.trader)).toBe('own.build.sum.even');
    // the others are named for what they are: "a wide hold, but weak" and so on
    expect(buildVerdict(bars.hauler)).toBe('own.build.sum.hold.sturdy');
    expect(buildVerdict(bars.runner)).toBe('own.build.sum.speed.hold');
    expect(buildVerdict(bars.stout)).toBe('own.build.sum.sturdy.speed');
    // no design beats another on all three counts
    for (const a of DESIGN_IDS) for (const b of DESIGN_IDS) {
      if (a !== b) expect(BUILD_STATS.every((k) => bars[a][k] >= bars[b][k])).toBe(false);
    }
    // every hull any yard can build gets a line that exists in both languages
    const w = world(5);
    for (const id of Object.keys(w.ports)) for (const d of DESIGN_IDS) {
      const key = buildVerdict(buildBars(yardHull(w, id, d)));
      expect(VERDICT_KEYS).toContain(key);
    }
    for (const k of VERDICT_KEYS) { expect(k in en).toBe(true); expect(k in ko).toBe(true); }
    for (const d of DESIGN_IDS) expect(`own.design.${d}` in en && `own.design.${d}.tip` in ko).toBe(true);
  });

  it('a sturdier hull takes less of every blow, and only the hull', () => {
    const w = world();
    const weak = build(w, 'auremar', 'hauler');
    const tough = build(w, 'tidewick', 'stout');
    const other = w.ships.find((s) => s.kind === 'merchant' && !s.own)!;
    weak.hull = tough.hull = other.hull = 100;
    expect(batter(other, 20)).toBe(20); // every other ship: as before
    expect(other.hull).toBe(80);
    const a = batter(weak, 20);
    const b = batter(tough, 20);
    expect(a).toBeGreaterThan(20);
    expect(b).toBeLessThan(15);
    expect(weak.hull).toBeCloseTo(100 - a);
    expect(tough.hull).toBeCloseTo(100 - b);
    // an old ship with no figure, or a nonsense figure, is not sunk by it
    delete tough.sturdy;
    expect(batter(tough, 10)).toBe(10);
    weak.sturdy = 0;
    expect(Number.isFinite(batter(weak, 10))).toBe(true);
  });

  it('a sturdier hull comes through the same storm with less damage', () => {
    // the same world twice, the same ship in the same storm: only the timbers differ
    const hurt = (sturdy: number) => {
      const w = world(7);
      const s = build(w, 'auremar', 'trader');
      s.sturdy = sturdy;
      s.captain.traits.cunning = 0.5;
      w.cells = [];
      const at = { x: PORT.auremar.dock.x + 60, y: PORT.auremar.dock.y + 60 };
      const cell = spawnCell(w, 'storm', at, 1);
      cell.vel = { x: 0, y: 0 };
      let lost = 0;
      for (let h = 0; h < 30; h++) {
        // held in the storm's eye, hour after hour
        s.state = 'sailing';
        s.portId = null;
        s.pos = { ...at };
        s.path = [];
        s.busyUntil = w.t + 99;
        const before = s.hull = 100;
        advance(w, 1);
        if (!s.alive) break;
        lost += before - s.hull;
      }
      return lost;
    };
    const plain = hurt(1);
    const oak = hurt(1.5);
    const light = hurt(0.75);
    expect(plain).toBeGreaterThan(5);
    expect(oak).toBeLessThan(plain * 0.8);
    expect(light).toBeGreaterThan(plain * 1.15);
  });

  it('widens the hold only when it has been sailing full, and never past what the hull allows', () => {
    const w = world();
    const s = build(w, 'auremar', 'runner');
    const arrive = (times: number) => {
      for (let i = 0; i < times; i++) { s.gold = 2500; merchantArrive(w, s, 'auremar'); }
    };
    const cap0 = s.capacity;
    // told to enlarge itself, but the hold has never been full: the captain keeps the coin
    expect(s.own!.rules.refit).toBe(true);
    expect(s.own!.packed).toBe(0);
    arrive(15);
    expect(s.capacity).toBe(cap0);
    // putting to sea with a full hold, again and again, is remembered…
    for (let i = 0; i < 6; i++) {
      s.cargo = { grain: s.capacity };
      s.state = 'docked';
      s.portId = 'auremar';
      depart(w, s, 'tidewick');
    }
    expect(s.own!.packed).toBeGreaterThan(PACKED_ENOUGH);
    s.cargo = {};
    s.state = 'docked';
    s.portId = 'auremar';
    // …and now the hold is widened, but a runner never becomes a hauler
    arrive(40);
    expect(s.capacity).toBeGreaterThan(cap0);
    expect(s.capacity).toBeLessThanOrEqual(holdLimit(s));
    expect(canWiden(s)).toBe(false);
    expect(s.capacity).toBeLessThan(DESIGNS.trader.hold);
    // the chronicle says so without the figure (other crews' refits still print theirs)
    const refits = w.chronicle.filter((e) => e.ships?.[0] === s.id && e.type.endsWith('refit'));
    expect(refits.length).toBeGreaterThan(0);
    expect(refits.every((e) => e.type === 'ev.own.refit')).toBe(true);
    for (const lang of [en, ko] as Record<string, string>[]) {
      expect(lang['ev.own.refit']).not.toMatch(/\{cap\}|\{qty\}/);
      expect(lang['ev.refit']).toContain('{cap}');
    }
    // …and not at all when the switch is off
    const t = build(w, 'tidewick', 'trader');
    t.own!.packed = 1;
    setRule(w, t.id, 'refit', false);
    const capT = t.capacity;
    for (let i = 0; i < 15; i++) { t.gold = 2500; merchantArrive(w, t, 'tidewick'); }
    expect(t.capacity).toBe(capT);
    // empty sailings let the memory fade again
    for (let i = 0; i < 30; i++) { s.state = 'docked'; s.portId = 'auremar'; depart(w, s, 'tidewick'); }
    expect(s.own!.packed).toBeLessThan(PACKED_ENOUGH);
  });

  it('every design trades for 120 days without being laid up, turning pirate, or sinking the whole fleet', () => {
    for (const seed of [5, 23]) {
      const w = world(seed);
      const mine = DESIGN_IDS.filter((d) => d !== 'trader').map((d, i) => build(w, ['auremar', 'tidewick', 'corran'][i], d));
      const yardBuilt = mine.map((s) => s.capacity);
      // (told to widen the hold whenever it can: the limit must hold all the same)
      const docked = [0, 0, 0];
      const longest = [0, 0, 0];
      for (let h = 0; h < 24 * 120; h++) {
        advance(w, 1);
        mine.forEach((s, i) => {
          if (!s.alive) return;
          docked[i] = s.state === 'docked' ? docked[i] + 1 : 0;
          longest[i] = Math.max(longest[i], docked[i]);
        });
      }
      for (const [i, s] of mine.entries()) {
        expect(longest[i]).toBeLessThan(24 * 5);
        if (s.alive) expect(s.stats.trips).toBeGreaterThan(30);
        expect(s.kind).toBe('merchant');
        expect(s.factionId).toBe(OWN_FACTION);
        expect(s.capacity).toBeLessThanOrEqual(Math.max(holdLimit(s), yardBuilt[i]));
      }
      expect(mine.filter((s) => s.alive).length).toBeGreaterThanOrEqual(2);
    }
  });

  it('survives a save, and a ship from an older save is the plain trader it always was', () => {
    const w = world();
    const s = build(w, 'auremar', 'stout');
    const b = deserialize(serialize(w))!;
    const again = b.ships.find((x) => x.id === s.id)!;
    expect(again.own).toEqual(s.own);
    expect(again.sturdy).toBe(s.sturdy);
    expect(DESIGN_IDS.map((d) => yardHull(b, 'corran', d))).toEqual(DESIGN_IDS.map((d) => yardHull(w, 'corran', d)));
    advance(w, 24 * 4);
    advance(b, 24 * 4);
    expect(b.rng).toBe(w.rng);

    // a version-7 save: the player's ships have no design, no sturdiness, no memory of full holds
    const w7 = world(9);
    const s7 = launchOwn(w7, 'tidewick', 'favor')!;
    const old = JSON.parse(serialize(w7));
    old.version = 7;
    for (const x of old.ships) if (x.own) { delete x.own.design; delete x.own.packed; delete x.sturdy; x.capacity = 84; x.baseSpeed = 13.3; }
    const up = deserialize(JSON.stringify(old))!;
    expect(up.version).toBe(SAVE_VERSION);
    const mine = up.ships.find((x) => x.id === s7.id)!;
    expect(mine.own!.design).toBe('trader');
    expect(mine.own!.packed).toBe(0);
    expect(mine.capacity).toBe(84);
    expect(buildBars(mine)).toEqual({ hold: 0.5, speed: 0.5, sturdy: 0.5 });
    advance(up, 24 * 20);
    expect(mine.alive ? mine.stats.trips : 1).toBeGreaterThan(0);
  });

  it('never tells the player the figures of their own hulls', () => {
    setLang('en');
    const w = world();
    w.factions[OWN_FACTION].treasury = 99999;
    w.player.flag.house = 'compact'; // (a flag is chosen before the yard shows its hulls: tests/flag.test.ts)
    const ui = { ...newFleetUi(), yard: true };
    // what a person reads: the text and the tooltips, without the widths the bars are drawn at
    const read = (html: string) => html.replace(/ style="[^"]*"/g, '').replace(/<svg[\s\S]*?<\/svg>/g, '');
    const figures = (h: { capacity: number; baseSpeed: number; sturdy?: number }) =>
      new RegExp(`(^|[^\\d.,])(${h.capacity}|${h.baseSpeed}|${h.baseSpeed.toFixed(1)}|${h.sturdy})([^\\d.,]|$)`);
    // the yard: four hulls, bars and words, prices — but not what they hold, how fast they go or how much they take
    const yard = portFleetHtml(w, 'auremar', ui);
    for (const d of DESIGN_IDS) {
      expect(yard).toContain(`data-design="${d}"`);
      const h = yardHull(w, 'auremar', d);
      expect(yard).toContain(en[buildVerdict(buildBars(h))]);
      expect(read(yard)).not.toMatch(figures(h));
      expect(read(buildHtml(h))).not.toMatch(/\d/); // bars and words: not a single digit
    }
    expect((yard.match(/data-pay="favor"/g) ?? []).length).toBe(1); // Favour: the plain trader only
    // folded away until asked for
    expect(portFleetHtml(w, 'auremar', newFleetUi())).not.toContain('data-design');
    // the ship's own panel: bars; no total under the hold, no speed figure, no sturdiness
    const s = launchOwn(w, 'auremar', 'gold', 'steady', 'hauler')!;
    s.cargo = { grain: 40 };
    const panel = inspectorHtml(w, { kind: 'ship', id: s.id }, false, newFleetUi());
    expect(panel).toContain(ownBuildHtml(s));
    expect(panel).toContain(en['own.design.hauler']);
    expect(read(panel)).not.toMatch(figures(s));
    expect(panel).not.toContain('hold-n');
    // …and the bar of the cargo is drawn to whole hundredths (the exact share would give the hold away)
    expect(panel).toMatch(/hold-bar"><i style="width:\d+%;/);
    // (another crew's panel still shows the figures)
    const other = w.ships.find((x) => x.kind === 'merchant' && !x.own && x.alive)!;
    expect(inspectorHtml(w, { kind: 'ship', id: other.id }, false, newFleetUi())).toContain(`/ ${other.capacity}`);
    // every sentence the panels can ask for exists (a missing one would show its key)
    for (const html of [yard, panel]) expect(read(html)).not.toMatch(/\b(own|insp|ev)\.[a-z]+\.[a-zA-Z.]+/);
    void emit;
  });
});
