// What the loss of a ship would cost: the line under a ship's blessings (ui/fleet.ts, ownStakeHtml).
// The yard prices a hull by how many ships are afloat, so the place of any ship lost costs what the newest hull did.
// The line is held against the yard itself — a ship is really lost, and the yard asked — and against the daybook.
import { describe, expect, it } from 'vitest';
import { sinkShip } from '../src/sim/combat';
import { lastDays } from '../src/sim/daybook';
import { OWN_FACTION } from '../src/sim/data';
import { FIRST_FAVOR, HULL_PRICE, OWN_MAX, canLaunch, cheapestHull, hullAfterLoss, launchCost, ownShips, retireOwn, settleAshore } from '../src/sim/fleet';
import { deserialize, serialize } from '../src/sim/save';
import { advance } from '../src/sim/sim';
import { createWorld } from '../src/sim/world';
import type { Ship, World } from '../src/sim/types';
import { STAKE, ownBoonHtml, ownStakeHtml, purseADay, retireAsk } from '../src/ui/fleet';
import { bindWorld, fmt, setLang } from '../src/ui/i18n';
import { en } from '../src/ui/lang/en';
import { ko } from '../src/ui/lang/ko';
import { grantShip } from '../scripts/grant';

const PORTS = ['auremar', 'wren', 'saffron', 'tidewick', 'corran'];
/** `n` of the player's ships just launched; `asked`: the least the yard asked for the last of them, before it was built */
function fleet(n: number, seed = 5): { w: World; ships: Ship[]; asked: number } {
  const w = createWorld(seed);
  advance(w, 24 * 2);
  const ships: Ship[] = [];
  let asked = 0;
  for (let i = 0; i < n; i++) {
    asked = cheapestHull(w);
    ships.push(grantShip(w, PORTS[i])!);
  }
  setLang('en');
  bindWorld(w);
  return { w, ships, asked };
}
const twin = (w: World) => deserialize(serialize(w))!;
const read = (html: string) => html.replace(/<[^>]*>/g, '');
const fill = (s: string, p: Record<string, string | number>) => s.replace(/\{(\w+)\}/g, (_, k) => String(p[k]));
const raw = /\{\w+\}|(?:ev|own|why|deed)\.[a-z]+[.\w]*/i;

describe('what the loss of a ship would cost', () => {
  it('is what the yard asks once the ship is really gone — sunk, ruined or paid off — and the same whichever ship it was', () => {
    for (let n = 2; n <= OWN_MAX; n++) {
      const { w, ships, asked } = fleet(n);
      const said = ships.map((s) => hullAfterLoss(w, s.id));
      // (the place of any ship of n costs what the yard asked for the n-th hull: the price the player last saw)
      expect(new Set(said).size).toBe(1);
      expect(said[0]).toBe(asked);
      const ends: ((v: World, s: Ship) => void)[] = [
        (v, s) => sinkShip(v, s, 'storm'),
        (v, s) => settleAshore(v, s),
        (v, s) => { expect(retireOwn(v, s.id)).toBe(true); },
      ];
      for (const [i, end] of ends.entries()) {
        const v = twin(w);
        const gone = v.ships.find((x) => x.id === ships[i % n].id)!;
        end(v, gone);
        expect(ownShips(v).length).toBe(n - 1);
        expect(cheapestHull(v)).toBe(said[0]);
      }
    }
  });

  it('with one ship afloat it is the first hull’s price — and Favour launches a plain trader again, as the line says', () => {
    const { w, ships, asked } = fleet(1);
    const s = ships[0];
    expect(hullAfterLoss(w, s.id)).toBe(asked);
    for (const [lang, dict] of [['en', en], ['ko', ko]] as const) {
      setLang(lang);
      const line = read(ownStakeHtml(w, s));
      expect(line).toBe(fill(dict['own.stake.last'], { favor: FIRST_FAVOR, gold: fmt(asked) }));
      expect(line).not.toMatch(raw);
    }
    const v = twin(w);
    sinkShip(v, v.ships.find((x) => x.id === s.id)!, 'storm');
    v.player.favor = FIRST_FAVOR;
    v.factions[OWN_FACTION].treasury = 0;
    expect(canLaunch(v, 'auremar', 'favor').ok).toBe(true);
    expect(launchCost(v).favor).toBe(FIRST_FAVOR);
    v.player.favor = FIRST_FAVOR - 1;
    expect(canLaunch(v, 'auremar', 'favor').ok).toBe(false);
  });

  it('the line under a ship’s blessings names that price, the same on every ship, five times dearer with each ship more', () => {
    let before = 0;
    for (let n = 2; n <= OWN_MAX; n++) {
      const { w, ships } = fleet(n);
      const gold = hullAfterLoss(w, ships[0].id);
      if (before) expect(gold).toBe(before * HULL_PRICE.step);
      before = gold;
      for (const [lang, dict] of [['en', en], ['ko', ko]] as const) {
        setLang(lang);
        for (const s of ships) {
          const line = read(ownStakeHtml(w, s));
          // (a fleet just launched has no book to reckon days from: the price alone)
          expect(line).toBe(fill(dict['own.stake'], { gold: fmt(gold) }));
          expect(line).not.toMatch(raw);
          // it stands in the block of the blessings, outside the two boxes
          const block = ownBoonHtml(w, s);
          expect(block).toContain(ownStakeHtml(w, s));
          expect((block.match(/<button /g) ?? []).length).toBe(2);
        }
      }
    }
  });

  it('says how many days of the ships’ earnings that is — by the daybook’s own figures, and not before the book can say', () => {
    const { w, ships } = fleet(3);
    expect(purseADay(w)).toBeNull();
    advance(w, 24 * (STAKE.least - 2));
    // (too few days closed yet)
    expect(lastDays(w, STAKE.days)!.days).toBeLessThan(STAKE.least);
    expect(purseADay(w)).toBeNull();
    expect(read(ownStakeHtml(w, ships[0]))).toBe(fill(en['own.stake'], { gold: fmt(hullAfterLoss(w, ships[0].id)) }));
    advance(w, 24 * 60);
    const mine = ownShips(w);
    expect(mine.length).toBeGreaterThan(1);
    const span = lastDays(w, STAKE.days)!;
    expect(span.days).toBe(STAKE.days);
    const aDay = (span.tally.earned + span.tally.repaid - span.tally.bail) / span.days;
    expect(aDay).toBeGreaterThan(1);
    expect(purseADay(w)).toEqual({ days: STAKE.days, gold: aDay });
    const gold = hullAfterLoss(w, mine[0].id);
    for (const [lang, dict] of [['en', en], ['ko', ko]] as const) {
      setLang(lang);
      const line = read(ownStakeHtml(w, mine[0]));
      expect(line).toBe(fill(dict['own.stake'], { gold: fmt(gold) }) + ' ' + fill(dict['own.stake.days'], { n: STAKE.days, days: fmt(Math.ceil(gold / aDay)) }));
      expect(line).not.toMatch(raw);
    }
    // ships that brought the purse nothing over those days: no days are named (nothing divides by nothing)
    const idle = twin(w);
    bindWorld(idle);
    setLang('en');
    for (const p of idle.player.book.days) { p.tally.earned = 0; p.tally.repaid = 0; p.tally.bail = 0; }
    expect(purseADay(idle)).toBeNull();
    expect(read(ownStakeHtml(idle, ownShips(idle)[0]))).toBe(fill(en['own.stake'], { gold: fmt(gold) }));
    // …nor when the purse lent them more than they brought
    for (const p of idle.player.book.days) p.tally.bail = p.day * 100;
    expect(purseADay(idle)).toBeNull();
    bindWorld(w);
  });

  it('only reads the world, and shows none of the ship’s figures', () => {
    const { w, ships } = fleet(4);
    advance(w, 24 * 12);
    const mine = ownShips(w);
    const was = serialize(w);
    for (const s of mine) {
      const line = read(ownStakeHtml(w, s));
      for (const n of [s.capacity, s.baseSpeed, s.sturdy ?? 1]) expect(line).not.toContain(String(n));
    }
    expect(serialize(w)).toBe(was);
    expect(ships.length).toBe(4);
  });

  it('the question before a ship is paid off names the same price', () => {
    const { w, ships } = fleet(3);
    const s = ships[1];
    // (under a house's flag the ships are not yet called a fleet: the '.loose' wording)
    expect(retireAsk(w, s)).toBe(fill(en['own.retire.confirm.loose'], { ship: s.name.en, back: fmt(0), gold: fmt(hullAfterLoss(w, s.id)), favor: FIRST_FAVOR }));
    const only = fleet(1);
    expect(retireAsk(only.w, only.ships[0])).toBe(fill(en['own.retire.confirm.last.loose'], { ship: only.ships[0].name.en, back: fmt(0), gold: fmt(only.asked), favor: FIRST_FAVOR }));
  });
});
