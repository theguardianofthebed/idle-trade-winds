// "Like another ship": one of the player's ships takes on the dials and switches of another, or gives its own to
// all the rest. Nothing but the strategy moves, no dice are thrown, and the ship's book begins a new stretch.
import { describe, expect, it } from 'vitest';
import { DIALS, RULE_IDS, STRATEGIES, copyStrategy, sameStrategy, setDial, setRule, setStrategy, strategyOdd } from '../src/sim/fleet';
import { grantShip } from '../scripts/grant';
import { serialize } from '../src/sim/save';
import { advance } from '../src/sim/sim';
import { createWorld } from '../src/sim/world';
import { newFleetUi, strategyHtml } from '../src/ui/fleet';
import { en } from '../src/ui/lang/en';
import { ko } from '../src/ui/lang/ko';
import type { Ship, World } from '../src/sim/types';

function fleet(n: number, seed = 11): { w: World; ships: Ship[] } {
  const w = createWorld(seed);
  advance(w, 24 * 2);
  const ships: Ship[] = [];
  for (let i = 0; i < n; i++) ships.push(grantShip(w, 'auremar')!);
  expect(ships.every(Boolean)).toBe(true);
  return { w, ships };
}

describe('like another ship', () => {
  it('takes the four dials and the switches, and nothing else', () => {
    const { w, ships: [a, b] } = fleet(2);
    setStrategy(w, a.id, 'daring');
    setDial(w, a.id, 'greed', 0.12);
    setRule(w, a.id, 'shunDanger', true);
    const before = { cunning: b.captain.traits.cunning, name: b.captain.name, gold: b.gold, auto: b.own!.auto, design: b.own!.design };
    expect(sameStrategy(a, b)).toBe(false);
    expect(copyStrategy(w, a.id, b.id)).toBe(true);
    for (const d of DIALS) expect(b.captain.traits[d]).toBe(a.captain.traits[d]);
    for (const r of RULE_IDS) expect(b.own!.rules[r]).toBe(a.own!.rules[r]);
    expect(b.own!.rules).not.toBe(a.own!.rules); // a copy: turning one ship's switch later leaves the other alone
    expect(b.own!.strategy).toBe('custom');
    expect(sameStrategy(a, b)).toBe(true);
    expect({ cunning: b.captain.traits.cunning, name: b.captain.name, gold: b.gold, auto: b.own!.auto, design: b.own!.design }).toEqual(before);
    setRule(w, a.id, 'waitStorm', true);
    expect(b.own!.rules.waitStorm).toBe(false);
  });

  it('a ready-made temperament is still called by its name on the ship that takes it', () => {
    const { w, ships: [a, b] } = fleet(2);
    setStrategy(w, a.id, 'pathfinder');
    expect(copyStrategy(w, a.id, b.id)).toBe(true);
    expect(b.own!.strategy).toBe('pathfinder');
    expect(b.captain.traits.wander).toBe(STRATEGIES.pathfinder.wander);
  });

  it('does nothing where there is nothing to do', () => {
    const { w, ships: [a, b] } = fleet(2);
    const other = w.ships.find((s) => !s.own && s.merchant)!;
    const was = serialize(w);
    expect(copyStrategy(w, a.id, b.id)).toBe(false); // both launched alike
    expect(copyStrategy(w, a.id, a.id)).toBe(false);
    expect(copyStrategy(w, a.id, other.id)).toBe(false); // not the player's
    expect(copyStrategy(w, other.id, a.id)).toBe(false);
    expect(copyStrategy(w, a.id, 'nobody')).toBe(false);
    expect(serialize(w)).toBe(was);
  });

  it('throws no dice and touches no other ship', () => {
    const { w, ships: [a, b, c] } = fleet(3);
    setStrategy(w, a.id, 'daring');
    const rng = JSON.stringify(w.rng);
    const cWas = JSON.stringify(c);
    const othersWas = JSON.stringify(w.ships.filter((s) => !s.own));
    expect(copyStrategy(w, a.id, b.id)).toBe(true);
    expect(JSON.stringify(w.rng)).toBe(rng);
    expect(JSON.stringify(c)).toBe(cWas);
    expect(JSON.stringify(w.ships.filter((s) => !s.own))).toBe(othersWas);
  });

  it('begins a new stretch in the book of the ship that changed, as turning its dials by hand would', () => {
    const { w, ships: [a, b] } = fleet(2);
    advance(w, 24 * 6);
    setStrategy(w, a.id, 'daring');
    const n = b.own!.stretches.length;
    b.merchant!.trip = undefined; // alongside with no voyage under way: the new stretch begins at once
    expect(copyStrategy(w, a.id, b.id)).toBe(true);
    expect(b.own!.stretches.length).toBe(n + 1);
    expect(b.own!.stretches[b.own!.stretches.length - 1].strategy).toBe('daring');
  });

  it('the ships that differ are the ones offered, and giving to all leaves none', () => {
    const { w, ships } = fleet(4);
    const [a, b, c, d] = ships;
    setStrategy(w, b.id, 'daring');
    setDial(w, c.id, 'bold', 0.77);
    expect(strategyOdd(w, a.id).map((s) => s.id)).toEqual([b.id, c.id]); // d trades as a does
    expect(strategyOdd(w, b.id).length).toBe(3);
    for (const o of strategyOdd(w, b.id)) expect(copyStrategy(w, b.id, o.id)).toBe(true);
    for (const s of ships) { expect(s.own!.strategy).toBe('daring'); expect(strategyOdd(w, s.id)).toEqual([]); }
    expect(d.captain.traits.bold).toBe(STRATEGIES.daring.bold);
  });

  it('the panel offers it only when another ship trades differently', () => {
    const { w, ships: [a, b] } = fleet(2);
    const ui = newFleetUi();
    expect(strategyHtml(w, a, ui)).not.toContain('data-own="like"');
    setStrategy(w, b.id, 'provider');
    const html = strategyHtml(w, a, ui);
    expect(html).toContain(`data-own="like" data-from="${b.id}" data-ship="${a.id}"`);
    expect(html).toContain('data-own="like-all"');
    // a lone ship is never offered it
    const one = fleet(1);
    setStrategy(one.w, one.ships[0].id, 'daring');
    expect(strategyHtml(one.w, one.ships[0], ui)).not.toContain('likes');
  });

  it('is worded in both tongues, and never calls the ships a fleet', () => {
    for (const k of ['own.like', 'own.like.tip', 'own.like.all', 'own.like.all.tip', 'own.like.all.confirm', 'own.like.toast', 'own.like.all.toast']) {
      expect(ko[k as keyof typeof ko], k).toBeTruthy();
      expect(en[k as keyof typeof en], k).toBeTruthy();
      expect(ko[k as keyof typeof ko]).not.toContain('선단');
      expect(en[k as keyof typeof en]).not.toMatch(/fleet/i);
    }
  });
});
