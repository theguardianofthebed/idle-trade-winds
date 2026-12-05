// The player's own ships: at most three, they follow orders, they are never left idle
// for good, and they do not tip the sea.
import { describe, expect, it } from 'vitest';
import { MARKET_PORTS, OWN_FACTION } from '../src/sim/data';
import {
  AWAIT_HOURS, OWN_MAX, STRATEGIES, STRATEGY_IDS, canLaunch, cancelOrder, endowCost, endowFromPurse, launchCost, launchOwn, orderHold, orderSail,
  ownShips, purse, renameCaptain, renameOwn, retireOwn, setAuto, setCaptainFace, setStrategy,
} from '../src/sim/fleet';
import { FACES_PER_PAGE, faceChoices } from '../src/ui/fleet';
import { portraitSvg } from '../src/ui/portrait';
import { tradeOutlook } from '../src/sim/merchants';
import { deserialize, serialize } from '../src/sim/save';
import { TICK, advance } from '../src/sim/sim';
import { SAVE_VERSION, createWorld } from '../src/sim/world';
import { en } from '../src/ui/lang/en';
import type { Ship, World } from '../src/sim/types';

function withShip(seed = 11, port = 'auremar'): { w: World; s: Ship } {
  const w = createWorld(seed);
  advance(w, 24 * 2);
  w.player.favor = 100;
  return { w, s: launchOwn(w, port, 'favor')! };
}
const until = (w: World, ok: () => boolean, maxHours: number) => {
  for (let h = 0; h < maxHours / TICK && !ok(); h++) advance(w, TICK);
  return ok();
};

describe('the player’s own ships', () => {
  it('can be launched with Favour, three at most', () => {
    const w = createWorld(3);
    w.player.favor = 100;
    expect(ownShips(w)).toHaveLength(0);
    expect(launchCost(w).favor).toBe(30);
    const a = launchOwn(w, 'auremar', 'favor')!;
    expect(a.own).toBeTruthy();
    expect(a.factionId).toBe(OWN_FACTION);
    expect(w.player.favor).toBe(70);
    w.player.favor = 100;
    expect(launchOwn(w, 'tidewick', 'favor', 'daring')).toBeTruthy();
    w.player.favor = 100;
    expect(launchOwn(w, 'corran', 'favor', 'provider')).toBeTruthy();
    expect(ownShips(w)).toHaveLength(OWN_MAX);
    w.player.favor = 100;
    expect(canLaunch(w, 'auremar', 'favor')).toEqual({ ok: false, why: 'own.full' });
    expect(launchOwn(w, 'auremar', 'favor')).toBeNull();
    expect(ownShips(w)).toHaveLength(OWN_MAX);
    expect(w.player.launched).toBe(3);
  });

  it('cannot be launched without the means, nor from a lair or an empty shore', () => {
    const w = createWorld(3);
    w.player.favor = 10;
    expect(canLaunch(w, 'auremar', 'favor').why).toBe('deed.noFavor');
    expect(canLaunch(w, 'auremar', 'gold').why).toBe('own.noGold');
    w.player.favor = 100;
    expect(canLaunch(w, 'bell', 'favor').ok).toBe(false);
    expect(canLaunch(w, 'hook', 'favor').ok).toBe(false);
    expect(canLaunch(w, 'gullrock', 'favor').ok).toBe(false);
  });

  it('take on the temperament of the chosen strategy', () => {
    const { w, s } = withShip();
    for (const id of STRATEGY_IDS) {
      expect(setStrategy(w, s.id, id)).toBe(true);
      expect(s.own!.strategy).toBe(id);
      expect(s.captain.traits.bold).toBe(STRATEGIES[id].bold);
      expect(s.captain.traits.wander).toBe(STRATEGIES[id].wander);
    }
  });

  it('sail where they are told, from harbour', () => {
    const { w, s } = withShip();
    expect(orderSail(w, s.id, 'auremar')).toBe(false); // already there
    expect(orderSail(w, s.id, 'wren')).toBe(true);
    expect(until(w, () => s.state === 'sailing', 12)).toBe(true);
    expect(s.destPortId).toBe('wren');
    expect(s.decision!.key).toBe('goal.order');
    expect(until(w, () => s.state === 'docked', 24 * 12)).toBe(true);
    expect(s.portId).toBe('wren');
    expect(s.own!.order).toBeNull();
  });

  it('turn at once when told at sea', () => {
    const { w, s } = withShip(21);
    expect(until(w, () => s.state === 'sailing', 24 * 6)).toBe(true);
    const target = MARKET_PORTS.find((p) => p.id !== s.destPortId && p.kind !== 'haven')!.id;
    expect(orderSail(w, s.id, target)).toBe(true);
    expect(s.destPortId).toBe(target);
    expect(s.merchant!.trip!.to).toBe(target);
    expect(until(w, () => s.state === 'docked' || !s.alive, 24 * 14)).toBe(true);
    if (s.alive && !s.pursuerId) expect(s.portId === target || s.own!.order?.port === target).toBe(true);
  });

  it('hold when told, but not for ever', () => {
    const { w, s } = withShip();
    expect(orderHold(w, s.id)).toBe(true);
    advance(w, 24);
    expect(s.state).toBe('docked');
    expect(s.decision!.key).toBe('goal.holdOrder');
    expect(cancelOrder(w, s.id)).toBe(true);
    expect(s.own!.order).toBeNull();
    orderHold(w, s.id);
    expect(until(w, () => s.state !== 'docked', AWAIT_HOURS + 24 * 6)).toBe(true);
  });

  it('are never left idle for good when awaiting orders', () => {
    const { w, s } = withShip(5);
    setAuto(w, s.id, false);
    let docked = 0, longest = 0, trips0 = s.stats.trips;
    for (let h = 0; h < 24 * 120 && s.alive; h++) {
      advance(w, 1);
      docked = s.state === 'docked' ? docked + 1 : 0;
      longest = Math.max(longest, docked);
    }
    expect(s.alive).toBe(true);
    expect(s.own!.auto).toBe(false);
    expect(longest).toBeLessThan(24 * 12);
    expect(s.stats.trips - trips0).toBeGreaterThan(20);
  });

  it('can be renamed and paid off; the purse can raise a harbour', () => {
    const { w, s } = withShip();
    expect(renameOwn(w, s.id, '  <b>Morning Star</b>  ')).toBe(true);
    expect(s.name.en).toBe('bMorning Star/b');
    expect(renameOwn(w, s.id, '   ')).toBe(false);
    w.factions[OWN_FACTION].treasury = 9000;
    const works = w.ports.wren.works;
    const cost = endowCost(w, 'wren');
    expect(endowFromPurse(w, 'wren')).toBe(true);
    expect(w.ports.wren.works).toBeCloseTo(Math.min(5, works + 0.5));
    expect(purse(w)).toBe(9000 - cost);
    const before = purse(w);
    expect(retireOwn(w, s.id)).toBe(true);
    expect(s.alive).toBe(false);
    expect(purse(w)).toBeGreaterThan(before);
    expect(ownShips(w)).toHaveLength(0);
    expect(w.graveyard.some((g) => g.id === s.id && g.fate === 'retired')).toBe(true);
    // the next one can be bought with the purse
    expect(launchOwn(w, 'auremar', 'gold')).toBeTruthy();
  });

  it('let the player name the captain and pick a face, and nobody else’s', () => {
    const { w, s } = withShip();
    const born = { ...s.captain.name };
    expect(renameCaptain(w, s.id, '  <b>윤슬</b>  ')).toBe(true);
    expect(s.captain.name).toEqual({ en: 'b윤슬/b', ko: 'b윤슬/b' });
    expect(renameCaptain(w, s.id, '   ')).toBe(false); // an empty name keeps the old one
    expect(renameCaptain(w, s.id, 'x'.repeat(60))).toBe(true);
    expect(s.captain.name.en).toHaveLength(24);
    expect(born.en).not.toBe(s.captain.name.en);
    // 24 characters, not 24 code units: an emoji at the cut is kept whole
    expect(renameCaptain(w, s.id, 'x'.repeat(23) + '⛵🌊')).toBe(true);
    expect(Array.from(s.captain.name.en)).toHaveLength(24);
    expect(s.captain.name.en.endsWith('⛵')).toBe(true);
    expect(renameCaptain(w, s.id, 'y'.repeat(23) + '🌊🌊')).toBe(true);
    expect(s.captain.name.en.endsWith('🌊')).toBe(true);
    // faces: the same choices every time, all different, the first page beginning with the face they came with
    const page0 = faceChoices(s, 0);
    expect(page0).toEqual(faceChoices(s, 0));
    expect(page0[0]).toBe(s.captain.portraitSeed);
    const many = [0, 1, 2, 3].flatMap((pg) => faceChoices(s, pg));
    expect(new Set(many).size).toBe(4 * FACES_PER_PAGE);
    for (const f of many) expect(Number.isInteger(f) && f >= 0 && f < 1e9).toBe(true);
    // picking one changes the picture and nothing else
    const before = portraitSvg(s.captain, s.factionId, s.kind);
    const seed = s.captain.portraitSeed;
    expect(setCaptainFace(w, s.id, page0[3])).toBe(true);
    expect(s.captain.face).toBe(page0[3]);
    expect(s.captain.portraitSeed).toBe(seed);
    expect(portraitSvg(s.captain, s.factionId, s.kind)).not.toBe(before);
    expect(setCaptainFace(w, s.id, 1.5)).toBe(false);
    expect(setCaptainFace(w, s.id, -4)).toBe(false);
    expect(s.captain.face).toBe(page0[3]);
    // it survives a save
    const back = deserialize(serialize(w))!;
    const again = back.ships.find((x) => x.id === s.id)!;
    expect(again.captain.face).toBe(page0[3]);
    expect(again.captain.name.ko).toBe(s.captain.name.ko);
    // and going back to the first face forgets the choice
    expect(setCaptainFace(w, s.id, page0[0])).toBe(true);
    expect(s.captain.face).toBeUndefined();
    expect(portraitSvg(s.captain, s.factionId, s.kind)).toBe(before);
    // other people's captains are not the player's to rename or repaint
    const other = w.ships.find((x) => !x.own && x.alive)!;
    expect(renameCaptain(w, other.id, 'Mine')).toBe(false);
    expect(setCaptainFace(w, other.id, 7)).toBe(false);
  });

  it('sail the same sea whatever their captain is called or looks like', () => {
    const run = (dress: boolean) => {
      const { w, s } = withShip(23);
      if (dress) {
        renameCaptain(w, s.id, 'Somebody Else');
        setCaptainFace(w, s.id, 123456789);
      }
      advance(w, 24 * 30);
      const me = w.ships.find((x) => x.id === s.id)!;
      return { gold: me.gold, pos: me.pos, trips: me.stats.trips, t: w.t, ships: w.ships.length, rng: w.rng };
    };
    expect(run(true)).toEqual(run(false));
  });

  it('offer an outlook for every other open harbour', () => {
    const { w, s } = withShip();
    const rng = w.rng;
    const look = tradeOutlook(w, s);
    expect(w.rng).toBe(rng); // looking costs nothing and changes nothing
    expect(look.length).toBeGreaterThan(8);
    expect(look.some((o) => o.port === 'auremar')).toBe(false);
    for (const o of look) expect(o.days).toBeGreaterThan(0);
  });

  it('survive a save and load, and an older save gains the fleet', () => {
    const { w, s } = withShip();
    orderSail(w, s.id, 'wren');
    advance(w, 24 * 3);
    const b = deserialize(serialize(w))!;
    expect(b.ships.find((x) => x.id === s.id)!.own).toEqual(s.own);
    advance(w, 24 * 4);
    advance(b, 24 * 4);
    expect(b.rng).toBe(w.rng);
    // a version-5 save: no fleet faction, no launch counter
    const old = JSON.parse(serialize(createWorld(9)));
    old.version = 5;
    delete old.factions[OWN_FACTION];
    for (const f of Object.values(old.factions) as { relations: Record<string, number> }[]) delete f.relations[OWN_FACTION];
    for (const p of Object.values(old.ports) as { standing: Record<string, number> }[]) delete p.standing[OWN_FACTION];
    delete old.player.launched;
    const up = deserialize(JSON.stringify(old))!;
    expect(up).toBeTruthy();
    expect(up.version).toBe(SAVE_VERSION);
    expect(up.factions[OWN_FACTION].treasury).toBe(0);
    expect(up.player.launched).toBe(0);
    up.player.favor = 100;
    expect(launchOwn(up, 'auremar', 'favor')).toBeTruthy();
    advance(up, 24 * 20);
    expect(ownShips(up).length + up.graveyard.filter((g) => g.factionId === OWN_FACTION).length).toBe(1);
  });

  it('do not tip the sea, and every sentence about them exists', () => {
    const base = createWorld(77);
    const w = createWorld(77);
    advance(base, 24 * 150);
    advance(w, 24 * 3);
    const mine: Ship[] = [];
    for (const [port, strat] of [['auremar', 'steady'], ['tidewick', 'daring'], ['corran', 'pathfinder']] as const) {
      w.player.favor = 100;
      mine.push(launchOwn(w, port, 'favor', strat)!);
    }
    setAuto(w, mine[2].id, false);
    const missing = new Set<string>();
    for (let d = 3; d < 150; d++) {
      advance(w, 24);
      if (d % 9 === 0 && mine[1].alive) orderSail(w, mine[1].id, MARKET_PORTS[d % MARKET_PORTS.length].id);
      if (d % 14 === 0 && mine[0].alive) orderHold(w, mine[0].id);
      for (const s of mine) {
        if (!s.decision) continue;
        for (const k of [s.decision.key, ...s.decision.reasons.map((r) => r.key)]) if (!(k in en)) missing.add(k);
      }
    }
    for (const e of w.chronicle) if (!(e.type in en)) missing.add(e.type);
    for (const g of w.graveyard) if (!('alm.fate.' + g.fate in en)) missing.add('alm.fate.' + g.fate);
    expect([...missing]).toEqual([]);
    const count = (x: World) => x.ships.filter((s) => s.alive && s.kind === 'merchant' && !s.own).length;
    const pop = (x: World) => MARKET_PORTS.reduce((a, p) => a + x.ports[p.id].pop, 0);
    // the other houses are still there and the towns are no smaller for the player's trade
    expect(count(w)).toBeGreaterThanOrEqual(count(base) - 4);
    expect(pop(w)).toBeGreaterThan(pop(base) * 0.85);
    // and the player's ships earned an ordinary living, not a fortune
    for (const s of mine) expect(s.stats.profit).toBeLessThan(60000);
    expect(mine.filter((s) => s.alive).length).toBeGreaterThanOrEqual(2);
  });
});
