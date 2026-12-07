// The strategy of the player's own ships: four dials and five switches, with the four
// temperaments as ready-made settings. Whatever the settings, a ship is never laid up for good.
import { describe, expect, it } from 'vitest';
import { emit } from '../src/sim/chronicle';
import { OWN_FACTION, PORT, WATERS } from '../src/sim/data';
import {
  DIALS, IDLE_HOURS, RULE_IDS, STRATEGIES, STRATEGY_IDS, STRATEGY_RULES, launchOwn, orderSail, setDial, setRule, setStrategy,
} from '../src/sim/fleet';
import { grantShip } from '../scripts/grant';
import { SHUN_RISK, merchantArrive, merchantPlan, tradeOutlook } from '../src/sim/merchants';
import { deserialize, serialize } from '../src/sim/save';
import { advance } from '../src/sim/sim';
import { spawnCell } from '../src/sim/weather';
import { SAVE_VERSION, createWorld } from '../src/sim/world';
import { en } from '../src/ui/lang/en';
import { ko } from '../src/ui/lang/ko';
import type { Ship, World } from '../src/sim/types';

function withShip(seed = 11, port = 'auremar'): { w: World; s: Ship } {
  const w = createWorld(seed);
  advance(w, 24 * 2);
  w.player.favor = 100;
  return { w, s: launchOwn(w, port, 'favor')! };
}
/** put the ship back alongside, empty and in funds, ready to choose again */
function dock(w: World, s: Ship, port: string) {
  s.state = 'docked';
  s.portId = port;
  s.destPortId = null;
  s.pos = { ...PORT[port].dock };
  s.path = [];
  s.cargo = {};
  s.gold = 2000;
  s.hull = 100;
  s.morale = 0.8;
  s.merchant!.trip = undefined;
  s.own!.idleT = 0;
  s.busyUntil = w.t;
}
const fearAll = (s: Ship, d: number) => { for (const wd of WATERS) s.merchant!.danger[wd.id] = d; };

describe('the strategy of the player’s ships', () => {
  it('a temperament sets every dial and switch; turning one makes the strategy the player’s own', () => {
    const { w, s } = withShip();
    for (const id of STRATEGY_IDS) {
      expect(setStrategy(w, s.id, id)).toBe(true);
      expect(s.own!.strategy).toBe(id);
      for (const d of DIALS) expect(s.captain.traits[d]).toBe(STRATEGIES[id][d]);
      expect(s.own!.rules).toEqual(STRATEGY_RULES[id]);
    }
    const cunning = s.captain.traits.cunning;
    setStrategy(w, s.id, 'steady');
    expect(setDial(w, s.id, 'bold', 0.75)).toBe(true);
    expect(s.captain.traits.bold).toBe(0.75);
    expect(s.own!.strategy).toBe('custom');
    // back on the temperament's own value: it is that temperament again
    setDial(w, s.id, 'bold', STRATEGIES.steady.bold);
    expect(s.own!.strategy).toBe('steady');
    expect(setRule(w, s.id, 'waitStorm', false)).toBe(true);
    expect(s.own!.rules.waitStorm).toBe(false);
    expect(s.own!.strategy).toBe('custom');
    setRule(w, s.id, 'waitStorm', true);
    expect(s.own!.strategy).toBe('steady');
    // out-of-range values are brought into range; nonsense is refused; skill is not for the choosing
    setDial(w, s.id, 'wander', 7);
    expect(s.captain.traits.wander).toBe(1);
    setDial(w, s.id, 'wander', -3);
    expect(s.captain.traits.wander).toBe(0);
    expect(setDial(w, s.id, 'wander', NaN)).toBe(false);
    expect(setDial(w, s.id, 'cunning' as never, 1)).toBe(false);
    expect(setRule(w, s.id, 'turnPirate' as never, true)).toBe(false);
    expect(s.captain.traits.cunning).toBe(cunning);
    // nobody else's ship can be tuned
    const other = w.ships.find((x) => x.alive && x.kind === 'merchant' && !x.own)!;
    const before = { ...other.captain.traits };
    expect(setDial(w, other.id, 'bold', 1)).toBe(false);
    expect(setRule(w, other.id, 'refit', false)).toBe(false);
    expect(other.captain.traits).toEqual(before);
  });

  it('every dial, switch and reason has its words in both languages', () => {
    const keys = [
      'own.strat.custom', 'own.strat.custom.tip', 'own.tune', 'own.tune.never', 'own.dial.cunning', 'why.idleLong', 'why.shunned', 'why.noSafeRoad',
      ...DIALS.flatMap((d) => ['trait.' + d, `own.dial.${d}.lo`, `own.dial.${d}.hi`, `own.dial.${d}.tip`]),
      ...RULE_IDS.flatMap((r) => ['own.rule.' + r, `own.rule.${r}.tip`]),
    ];
    expect(keys.filter((k) => !(k in en) || !(k in ko))).toEqual([]);
  });

  it('waits out a storm in harbour only when told to', () => {
    for (const wait of [true, false]) {
      const { w, s } = withShip(11);
      setRule(w, s.id, 'waitStorm', wait);
      w.cells = [];
      const cell = spawnCell(w, 'storm', { ...PORT.auremar.dock }, 1);
      cell.vel = { x: 0, y: 0 };
      dock(w, s, 'auremar');
      merchantPlan(w, s);
      if (wait) {
        expect(s.state).toBe('docked');
        expect(s.decision?.key).toBe('goal.waitStorm');
      } else expect(s.state).toBe('sailing');
      // the Keeper's own word to sail is held to the same rule
      dock(w, s, 'auremar');
      expect(orderSail(w, s.id, 'wren')).toBe(true);
      merchantPlan(w, s);
      if (wait) {
        expect(s.state).toBe('docked');
        expect(s.decision?.key).toBe('goal.waitStorm');
        expect(s.own!.order?.port).toBe('wren'); // the order stands until the storm has passed
      } else {
        expect(s.state).toBe('sailing');
        expect(s.destPortId).toBe('wren');
      }
    }
  });

  it('every dial changes how the roads are weighed, all along its range', () => {
    const { w, s } = withShip(11); // home: Auremar
    setStrategy(w, s.id, 'provider');
    for (const d of DIALS) setDial(w, s.id, d, 0.5);
    advance(w, 24 * 3); // long enough to have notes on every harbour
    const base = serialize(w);
    /** the same ship, the same harbour, the same dice: only the dial differs */
    const weigh = (dial: (typeof DIALS)[number], v: number) => {
      const c = deserialize(base)!;
      const ship = c.ships.find((x) => x.id === s.id)!;
      setDial(c, ship.id, dial, v);
      dock(c, ship, 'tidewick');
      fearAll(ship, 0.3);
      merchantPlan(c, ship);
      return JSON.stringify(ship.decision!.options.map((o) => [o.params.port, o.score]));
    };
    for (const d of DIALS) {
      expect(weigh(d, 0.5)).toBe(weigh(d, 0.5)); // the comparison is fair: same in, same out
      expect(weigh(d, 0)).not.toBe(weigh(d, 0.4));
      expect(weigh(d, 0.6)).not.toBe(weigh(d, 1));
    }
  });

  it('keeps its dials and switches when the crew puts a new captain in charge, and never turns pirate', () => {
    const { w, s } = withShip(11);
    setDial(w, s.id, 'bold', 1);
    setDial(w, s.id, 'honor', 0.1); // bold and faithless: any other crew like this would turn pirate
    setDial(w, s.id, 'greed', 0.77);
    setRule(w, s.id, 'waitStorm', false);
    setRule(w, s.id, 'refit', false);
    const rules = { ...s.own!.rules };
    const first = s.captain.name.en;
    for (let h = 0; h < 24 * 120 && s.alive && s.captain.name.en === first; h++) {
      s.morale = 0.02; // a crew at the end of its patience
      advance(w, 1);
    }
    expect(s.alive).toBe(true);
    expect(s.captain.name.en).not.toBe(first);
    expect(s.kind).toBe('merchant');
    expect(s.factionId).toBe(OWN_FACTION);
    expect(s.captain.traits.bold).toBe(1);
    expect(s.captain.traits.honor).toBe(0.1);
    expect(s.captain.traits.greed).toBe(0.77);
    expect(s.own!.rules).toEqual(rules);
    expect(s.own!.strategy).toBe('custom');
  });

  it('told to shun danger, leaves the dangerous roads aside while a safer one is open', () => {
    const { w, s } = withShip(11);
    setStrategy(w, s.id, 'daring'); // bold enough to take any road, were it not for the switch
    const risky = () => {
      // half the waters are believed deadly, the rest quiet
      WATERS.forEach((wd, i) => (s.merchant!.danger[wd.id] = i % 2 ? 0.95 : 0.02));
      dock(w, s, 'auremar');
      return Object.fromEntries(tradeOutlook(w, s).map((o) => [o.port, o.risk]));
    };
    const risk0 = risky();
    const all = Object.values(risk0);
    // the test only means something if some roads are dangerous and some are not
    expect(all.some((r) => r > SHUN_RISK)).toBe(true);
    expect(all.some((r) => r <= SHUN_RISK)).toBe(true);

    let dangerousTaken = 0;
    for (let i = 0; i < 25; i++) {
      const risk = risky();
      merchantPlan(w, s);
      if (s.state === 'sailing' && risk[s.destPortId!] > SHUN_RISK) dangerousTaken++;
    }
    expect(dangerousTaken).toBeGreaterThan(0); // without the switch, the daring do go that way

    setRule(w, s.id, 'shunDanger', true);
    let sailed = 0;
    for (let i = 0; i < 25; i++) {
      const risk = risky();
      merchantPlan(w, s);
      if (s.state !== 'sailing') continue;
      sailed++;
      expect(risk[s.destPortId!]).toBeLessThanOrEqual(SHUN_RISK);
      expect(s.decision!.reasons.some((r) => r.key === 'why.shunned')).toBe(true);
      // the roads left aside are not shown among the choices weighed
      for (const o of s.decision!.options) expect(o.score).toBeGreaterThan(-50000);
    }
    expect(sailed).toBeGreaterThan(20);

    // every road dangerous: the switch does not keep the ship in harbour
    fearAll(s, 0.95);
    dock(w, s, 'auremar');
    expect(tradeOutlook(w, s).every((o) => o.risk > SHUN_RISK)).toBe(true);
    merchantPlan(w, s);
    expect(s.state).toBe('sailing');
    expect(s.decision!.reasons.some((r) => r.key === 'why.noSafeRoad')).toBe(true);
  });

  it('a ship too timid to find any voyage worth it sails anyway after a few days', () => {
    const { w, s } = withShip(11);
    for (const d of DIALS) setDial(w, s.id, d, 0);
    for (const r of RULE_IDS) setRule(w, s.id, r, false);
    dock(w, s, 'auremar');
    let left = -1;
    const t0 = w.t;
    for (let h = 0; h < IDLE_HOURS + 48 && left < 0; h++) {
      // a chest too light to buy a cargo, and every sea terrifying (harbour talk would calm the captain: keep it so)
      // and a tired crew on a worn hull, glad of any excuse to stay
      fearAll(s, 1);
      s.gold = -250;
      s.morale = 0.35;
      s.hull = 45;
      advance(w, 1);
      if (s.state !== 'docked') left = w.t - t0;
    }
    // it did sit for days (so this really was a ship that would have stayed), and then it went
    expect(left).toBeGreaterThanOrEqual(IDLE_HOURS);
    expect(left).toBeLessThan(IDLE_HOURS + 24);
    expect(s.decision!.reasons[0].key).toBe('why.idleLong');
    expect(s.own!.idleT).toBe(0);
  });

  it('is never laid up for good, whatever the dials and switches say', () => {
    for (const seed of [5, 23]) {
      const w = createWorld(seed);
      advance(w, 24 * 2);
      const mine = ['auremar', 'tidewick', 'corran'].map((home, i) => {
        const s = grantShip(w, home)!;
        // ship 0: every dial at 0, every switch on · ship 1: every dial at 100, every switch off · ship 2: at odds with itself
        DIALS.forEach((d, k) => setDial(w, s.id, d, i === 0 ? 0 : i === 1 ? 1 : k % 2));
        RULE_IDS.forEach((r, k) => setRule(w, s.id, r, i === 0 ? true : i === 1 ? false : k % 2 === 0));
        return s;
      });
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
        // whatever the dials say, it stays a merchant of the player's
        expect(s.kind).toBe('merchant');
        expect(s.factionId).toBe(OWN_FACTION);
      }
      expect(w.ships.filter((x) => x.kind === 'pirate' && x.own).length).toBe(0);
      // the sea may take a ship that sails into storms, but not the whole fleet
      expect(mine.filter((s) => s.alive).length).toBeGreaterThanOrEqual(2);
    }
  });

  it('hires guards and enlarges the hold only when told to', () => {
    for (const on of [true, false]) {
      const { w, s } = withShip(11);
      setRule(w, s.id, 'hireGuards', on);
      setRule(w, s.id, 'refit', on);
      s.own!.packed = 0.5; // the hold has been sailing full of late (see tests/yard.test.ts for the ship whose hold has not)
      const arms0 = s.arms;
      const cap0 = s.capacity;
      for (let i = 0; i < 12; i++) {
        // just attacked, with coin in the chest, coming alongside
        s.stats.attacked = 1;
        s.merchant!.ledger.unshift({ from: 'tidewick', to: 'auremar', day: 1, profit: 10, expected: 10 });
        emit(w, { type: 'ev.plunder', tag: 'piracy', weight: 1, ships: [s.id], data: {} });
        s.gold = 2500;
        s.arms = arms0;
        merchantArrive(w, s, 'auremar');
        if (on) expect(s.arms).toBeGreaterThan(arms0);
        else expect(s.arms).toBe(arms0);
      }
      if (on) expect(s.capacity).toBeGreaterThan(cap0);
      else expect(s.capacity).toBe(cap0);
    }
  });

  it('survives a save, and a ship from an older save gets the switches of its temperament', () => {
    const { w, s } = withShip();
    setDial(w, s.id, 'greed', 0.2);
    setRule(w, s.id, 'feedHungry', false);
    const b = deserialize(serialize(w))!;
    const again = b.ships.find((x) => x.id === s.id)!;
    expect(again.own).toEqual(s.own);
    expect(again.captain.traits).toEqual(s.captain.traits);
    advance(w, 24 * 4);
    advance(b, 24 * 4);
    expect(b.rng).toBe(w.rng);

    // a version-6 save: ships of the player's with a temperament but no switches
    const { w: w6, s: s6 } = withShip(9, 'tidewick');
    setStrategy(w6, s6.id, 'daring');
    const old = JSON.parse(serialize(w6));
    old.version = 6;
    for (const x of old.ships) if (x.own) { delete x.own.rules; delete x.own.idleT; }
    const up = deserialize(JSON.stringify(old))!;
    expect(up.version).toBe(SAVE_VERSION);
    const mine = up.ships.find((x) => x.id === s6.id)!;
    expect(mine.own!.strategy).toBe('daring');
    expect(mine.own!.rules).toEqual(STRATEGY_RULES.daring);
    expect(mine.own!.idleT).toBe(0);
    advance(up, 24 * 20);
    expect(mine.alive ? mine.stats.trips : 1).toBeGreaterThan(0);
  });
});
