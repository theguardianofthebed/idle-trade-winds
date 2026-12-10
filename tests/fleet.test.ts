// The player's own ships: at most five (each far dearer than the last), they follow orders, they are never left idle
// for good, and they do not tip the sea.
import { afterEach, describe, expect, it } from 'vitest';
import { MARKET_PORTS, OWN_FACTION, PORT } from '../src/sim/data';
import {
  AWAIT_HOURS, FIRST_FAVOR, HULL_PRICE, OWN_FLOAT, OWN_MAX, OWN_OVERDRAFT, STRATEGIES, STRATEGY_IDS, canLaunch, cancelOrder, launchCost, launchOwn, orderHold, orderSail,
  ownShips, purse, renameCaptain, renameOwn, retireOwn, setAuto, setCaptainFace, setDial, setStrategy,
} from '../src/sim/fleet';
import { dailyCrews } from '../src/sim/crew';
import { DESIGNS } from '../src/sim/yard';
import { grantShip } from '../scripts/grant';
import { awaitHours, awaiting, destRows, fleetDockHtml, keeperHtml, liveDecision, newFleetUi, ownOrdersHtml, portFleetHtml, retireAsk } from '../src/ui/fleet';
import { bindWorld, eventHtml, setLang } from '../src/ui/i18n';
import { inspectorHtml } from '../src/ui/inspector';
import { cheapestHull } from '../src/sim/fleet';
import { DESIGN_IDS } from '../src/sim/yard';
import { ko } from '../src/ui/lang/ko';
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
  afterEach(() => setLang('en')); // (a test that reads Korean must not leave the others reading it)

  it('the first is launched with Favour, the rest are built for gold, five at most', () => {
    const w = createWorld(3);
    w.player.favor = 100;
    expect(ownShips(w)).toHaveLength(0);
    expect(launchCost(w).favor).toBe(FIRST_FAVOR);
    const a = launchOwn(w, 'auremar', 'favor')!;
    expect(a.own).toBeTruthy();
    expect(a.factionId).toBe(OWN_FACTION);
    expect(w.player.favor).toBe(100 - FIRST_FAVOR);
    // with a ship afloat, Favour launches no more: the next hull is paid for by what the ships have earned
    w.player.favor = 100;
    expect(canLaunch(w, 'tidewick', 'favor')).toEqual({ ok: false, why: 'own.favorFirst' });
    expect(launchOwn(w, 'tidewick', 'favor', 'daring')).toBeNull();
    expect(w.player.favor).toBe(100);
    expect(OWN_MAX).toBe(5);
    for (const [port, strat] of [['tidewick', 'daring'], ['corran', 'provider'], ['saffron', 'steady'], ['mistral', 'pathfinder']] as const) {
      const cost = launchCost(w).gold;
      w.factions[OWN_FACTION].treasury = cost - 1;
      expect(canLaunch(w, port, 'gold')).toEqual({ ok: false, why: 'own.noGold' });
      w.factions[OWN_FACTION].treasury = cost;
      expect(launchOwn(w, port, 'gold', strat)).toBeTruthy();
      expect(purse(w)).toBe(0);
    }
    expect(ownShips(w)).toHaveLength(OWN_MAX);
    w.factions[OWN_FACTION].treasury = 1e9;
    expect(canLaunch(w, 'auremar', 'gold')).toEqual({ ok: false, why: 'own.full' });
    expect(canLaunch(w, 'auremar', 'favor')).toEqual({ ok: false, why: 'own.full' });
    expect(launchOwn(w, 'auremar', 'gold')).toBeNull();
    expect(ownShips(w)).toHaveLength(OWN_MAX);
    expect(w.player.launched).toBe(5);
  });

  it('cost far more with every ship afloat: each hull is several times the one before', () => {
    const w = createWorld(3);
    const prices: number[] = [];
    for (const port of ['auremar', 'tidewick', 'corran', 'saffron', 'mistral']) {
      prices.push(launchCost(w).gold);
      // every design climbs alike: a dearer design is dearer by the same share at every step
      for (const d of ['hauler', 'runner', 'stout'] as const) expect(launchCost(w, d).gold / launchCost(w).gold).toBeCloseTo(DESIGNS[d].price, 2);
      expect(grantShip(w, port)).toBeTruthy();
    }
    expect(prices[0]).toBe(HULL_PRICE.first);
    expect(HULL_PRICE.step).toBeGreaterThanOrEqual(3); // "geometrically": not a gentle slope
    for (let n = 1; n < prices.length; n++) expect(prices[n]).toBe(prices[n - 1] * HULL_PRICE.step);
    // the price follows the ships afloat, not the ships ever built: a ship lost is replaced at the price it cost
    const last = ownShips(w)[4];
    last.state = 'docked';
    last.portId = 'mistral';
    expect(retireOwn(w, last.id)).toBe(true);
    expect(launchCost(w).gold).toBe(prices[4]);
    // selling a ship never pays for the next one (no turning ships over for gold)
    expect(purse(w)).toBeLessThan(prices[4] / 10);
    // and when every ship is gone, Favour gives a new start
    for (const s of ownShips(w)) { s.state = 'docked'; s.portId = s.homePortId; retireOwn(w, s.id); }
    w.player.favor = 100;
    expect(canLaunch(w, 'auremar', 'favor').ok).toBe(true);
    expect(launchCost(w).gold).toBe(prices[0]);
  });

  it('a ruined ship is not sold and never turns pirate: the crew settles in the harbour where it lies', () => {
    setLang('ko');
    const { w, s } = withShip(11, 'tidewick');
    // the boldest, least dutiful captain there could be: any other crew of that mind would hoist the black flag
    setDial(w, s.id, 'bold', 1);
    setDial(w, s.id, 'honor', 0);
    const lieIn = (port: string) => { s.state = 'docked'; s.portId = port; s.destPortId = null; s.cargo = {}; s.busyUntil = w.t + 99; };
    lieIn('corran');
    // deep in the red, but the purse can cover it: the ship is saved, as before
    s.gold = -900;
    w.factions[OWN_FACTION].treasury = 5000;
    dailyCrews(w);
    expect(s.alive).toBe(true);
    expect(s.debt).toBeGreaterThan(0);
    expect(w.chronicle.some((e) => e.type === 'ev.bailout' && e.ships?.[0] === s.id)).toBe(true);
    // while it is short in earnest, the ship's panel says what may come, and its name in the fleet list turns red
    s.gold = -50;
    expect(ownOrdersHtml(w, s, newFleetUi())).toContain(ko['own.red'].slice(0, 12));
    expect(fleetDockHtml(w, null)).toContain('fd-ship hurt');
    // …but a cargo bought on credit is everyday trade, and says nothing
    s.cargo = { grain: 40 };
    expect(ownOrdersHtml(w, s, newFleetUi())).not.toContain('own-red');
    expect(fleetDockHtml(w, null)).not.toContain('hurt');
    s.cargo = {};
    s.gold = 300;
    expect(ownOrdersHtml(w, s, newFleetUi())).not.toContain('own-red');
    // the purse is the player's own money: while it can pay, it saves the ship however much the ship already owes
    s.gold = -900;
    s.debt = 5000;
    w.factions[OWN_FACTION].treasury = 500000;
    dailyCrews(w);
    expect(s.alive).toBe(true);
    expect(s.debt).toBeGreaterThan(5000);
    expect(purse(w)).toBeLessThan(500000);
    // …and now the purse cannot: the crew goes ashore where the ship lies
    s.gold = -900;
    w.factions[OWN_FACTION].treasury = -OWN_OVERDRAFT;
    const pop = w.ports.corran.pop;
    const crew = s.crew;
    const others = (x: World) => x.ships.filter((y) => y.alive && y.kind === 'pirate').length;
    const pirates = others(w);
    const twin = JSON.parse(JSON.stringify(w.ports)) as World['ports'];
    dailyCrews(w);
    expect(s.alive).toBe(false);
    expect(s.kind).toBe('merchant');
    expect(s.factionId).toBe(OWN_FACTION);
    expect(others(w)).toBeLessThanOrEqual(pirates);
    expect(ownShips(w)).toHaveLength(0);
    expect(w.graveyard[0]).toMatchObject({ id: s.id, fate: 'settled', factionId: OWN_FACTION });
    const ev = w.chronicle.find((e) => e.type === 'ev.own.settle')!;
    expect(ev).toMatchObject({ portId: 'corran', ships: [s.id], factions: [OWN_FACTION] });
    expect(ev.data).toMatchObject({ crew, captain: s.captain.name.en, captainKo: s.captain.name.ko });
    // the player is told with a banner (news of their fleet), but quietly: it is not one of their own deeds
    expect(ev.weight).toBeGreaterThanOrEqual(2);
    expect(ev.tag).not.toBe('player');
    expect(w.chronicle.some((e) => e.type === 'ev.bankrupt' && e.ships?.[0] === s.id)).toBe(false);
    // the town gained those few hands (a harbour's people are counted in hundreds), and no other town changed
    expect(w.ports.corran.pop - pop).toBeGreaterThan((crew / 100) * 0.5);
    expect(w.ports.corran.pop - pop).toBeLessThan((crew / 100) * 2 + 0.5);
    for (const id of Object.keys(w.ports)) if (id !== 'corran') expect(Math.abs(w.ports[id].pop - twin[id].pop)).toBeLessThan(0.5);
    // the sentence names the captain and the harbour, in both languages
    bindWorld(w);
    const said = eventHtml(ev);
    expect(said).toContain(s.captain.name.ko);
    expect(said).toContain('data-sel="port:corran"');
    expect(said).not.toMatch(/\{\w+\}/);
    expect(en['alm.fate.settled']).toBeTruthy();
    expect(ko['alm.fate.settled']).toBeTruthy();
    // the sea goes on, and with no ship afloat Favour launches a new first one
    advance(w, 24 * 3);
    w.player.favor = 100;
    const next = launchOwn(w, 'corran', 'favor')!;
    expect(next).toBeTruthy();
    // a ship ruined in the free anchorage does not settle among the pirates: the crew makes for the nearest town
    next.state = 'docked'; next.portId = 'hook'; next.pos = { ...PORT.hook.dock }; next.cargo = {}; next.busyUntil = w.t + 99;
    next.gold = -900;
    w.factions[OWN_FACTION].treasury = -OWN_OVERDRAFT;
    const hookPop = w.ports.hook.pop;
    dailyCrews(w);
    expect(next.alive).toBe(false);
    const ev2 = w.chronicle.filter((e) => e.type === 'ev.own.settle').pop()!;
    expect(ev2.ships).toEqual([next.id]);
    expect(ev2.portId).not.toBe('hook');
    expect(PORT[ev2.portId!].kind).not.toBe('haven');
    expect(w.ports[ev2.portId!].vacant).toBeFalsy();
    expect(Math.abs(w.ports.hook.pop - hookPop)).toBeLessThan(0.05);
  });

  it('Favour cannot be turned into gold: a ship launched and paid off at once leaves the purse no fuller', () => {
    const w = createWorld(3);
    for (let k = 0; k < 3; k++) {
      w.player.favor = 100;
      const s = launchOwn(w, 'auremar', 'favor')!;
      expect(s.gold).toBe(OWN_FLOAT);
      expect(retireOwn(w, s.id)).toBe(true);
      expect(purse(w)).toBe(0);
    }
    // what a ship has earned beyond its float does come back
    w.player.favor = 100;
    const s = launchOwn(w, 'auremar', 'favor')!;
    s.gold = OWN_FLOAT + 750;
    expect(retireOwn(w, s.id)).toBe(true);
    expect(purse(w)).toBe(750);
  });

  it('shows how far the purse has come towards the next ship, and offers Favour only for a first ship', () => {
    setLang('en');
    const w = createWorld(3);
    w.player.favor = 100;
    const yardUi = { ...newFleetUi(), yard: true };
    // (a new player chooses a flag first: tests/flag.test.ts)
    expect(portFleetHtml(w, 'auremar', yardUi)).not.toContain('data-pay="favor"');
    w.player.flag.house = 'lowwater';
    expect(portFleetHtml(w, 'auremar', yardUi)).toContain('data-pay="favor"');
    expect(keeperHtml(w)).not.toContain('next-bar');
    // the list on the left: before the first ship, the "add" button asks for Favour
    expect(fleetDockHtml(w, null)).toMatch(new RegExp(`fd-add"[^]*${FIRST_FAVOR}</small>`));
    launchOwn(w, 'auremar', 'favor');
    // …and with a ship afloat it shows the gold the cheapest hull costs, and is dim until the purse can pay it
    w.player.favor = 100;
    expect(fleetDockHtml(w, null)).toMatch(new RegExp(`fd-add dim"[^]*5,400</small>`));
    w.factions[OWN_FACTION].treasury = 5400;
    expect(fleetDockHtml(w, null)).toMatch(/fd-add"[^]*5,400<\/small>/);
    w.factions[OWN_FACTION].treasury = 0;
    expect(portFleetHtml(w, 'tidewick', yardUi)).not.toContain('data-pay="favor"');
    expect(portFleetHtml(w, 'tidewick', yardUi)).toContain(en['own.yard.dear'].split('{')[0].trim());
    w.factions[OWN_FACTION].treasury = launchCost(w, 'hauler').gold / 2;
    expect(keeperHtml(w)).toContain('width:50.0%');
    expect(keeperHtml(w)).toContain('/5');
    w.factions[OWN_FACTION].treasury = 1e7;
    expect(keeperHtml(w)).toContain('width:100.0%');
    expect(keeperHtml(w)).toContain(en['own.next.ready']);
    // five afloat: nothing more to save for
    for (const port of ['tidewick', 'corran', 'saffron', 'mistral']) grantShip(w, port);
    expect(keeperHtml(w)).not.toContain('next-bar');
    expect(portFleetHtml(w, 'pellam', yardUi)).not.toContain('data-design');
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

  it('can be renamed and paid off', () => {
    const { w, s } = withShip();
    expect(renameOwn(w, s.id, '  <b>Morning Star</b>  ')).toBe(true);
    expect(s.name.en).toBe('bMorning Star/b');
    expect(renameOwn(w, s.id, '   ')).toBe(false);
    w.factions[OWN_FACTION].treasury = 9000;
    const before = purse(w);
    s.gold += 400; // (what it has earned beyond the float it was launched with comes back; the float and the hull do not)
    expect(retireOwn(w, s.id)).toBe(true);
    expect(s.alive).toBe(false);
    expect(purse(w)).toBe(before + 400);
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
      mine.push(grantShip(w, port, strat)!);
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

describe('the player’s own ships in the interface', () => {
  afterEach(() => setLang('en'));
  const read = (html: string) => html.replace(/<[^>]*>/g, '');

  it('a ship told to wait says so in one voice: the dock, the notice, the order line and the captain agree', () => {
    setLang('ko');
    const { w, s } = withShip();
    bindWorld(w);
    const ui = newFleetUi();
    const order = () => read(/<p class="order-now[^>]*>([^]*?)<\/p>/.exec(ownOrdersHtml(w, s, ui))![1]);
    const waitLine = ko['own.line.await'].replace('{port}', PORT.auremar.name.ko);
    // trading by itself: not waiting anywhere
    expect(awaiting(s)).toBe(false);
    expect(fleetDockHtml(w, null)).not.toContain(waitLine);
    // told to wait while still unloading (the captain has not looked for word yet): it counts as waiting at once —
    // the order line must not say "no word came, the captain is choosing" beside a dock that says "awaiting orders"
    setAuto(w, s.id, false);
    expect(s.own!.waitT).toBe(0);
    expect(s.busyUntil).toBeGreaterThan(w.t);
    expect(awaiting(s)).toBe(true);
    expect(fleetDockHtml(w, null)).toContain(waitLine);
    expect(ownOrdersHtml(w, s, ui)).toContain('order-now alert');
    expect(order()).not.toContain(ko['own.now.unbidden']);
    expect(order()).toBe(ko['own.now.await'].replace('{hours}', String(awaitHours(w, s))));
    // (the wait is counted from the end of the unloading)
    expect(awaitHours(w, s)).toBe(Math.ceil(s.busyUntil - w.t + AWAIT_HOURS - 1e-6));
    // once the captain waits in earnest, the hours in the order line and in "what it is doing" are the same hours,
    // whenever the panel is drawn (the captain's own note of them is up to three hours old)
    expect(until(w, () => s.own!.waitT > 0, 24)).toBe(true);
    let stale = 0;
    for (let k = 0; k < 40 && awaiting(s); k++) {
      advance(w, 0.7);
      if (!awaiting(s)) break;
      expect(s.decision!.key).toBe('goal.awaitOrders');
      const hours = awaitHours(w, s);
      expect(order()).toBe(ko['own.now.await'].replace('{hours}', String(hours)));
      const now = /<p class="goal">([^]*?)<\/p>/.exec(inspectorHtml(w, { kind: 'ship', id: s.id }, false, ui))![1];
      expect(read(now)).toContain(`${hours}시간 뒤에는 스스로 떠납니다`);
      expect(liveDecision(w, s)!.params.hours).toBe(hours);
      if (s.decision!.params.hours !== hours) stale++;
    }
    expect(stale).toBeGreaterThan(0); // (the test saw the case it is about)
    // the captain has given up waiting and is choosing for himself: no longer "awaiting", and the order line says why
    s.own!.waitT = -1;
    expect(awaiting(s)).toBe(false);
    expect(order()).toBe(ko['own.now.unbidden']);
    expect(fleetDockHtml(w, null)).not.toContain(waitLine);
    expect(ownOrdersHtml(w, s, ui)).not.toContain('order-now alert');
    // an order given ends the waiting everywhere too
    s.own!.waitT = 0;
    orderHold(w, s.id);
    expect(awaiting(s)).toBe(false);
    expect(order()).toContain(ko['own.now.hold'].replace('{hours}', String(AWAIT_HOURS)));
  });

  it('the list of harbours keeps the order it was opened in, so that a click lands on the row that was read', () => {
    const { w, s } = withShip();
    bindWorld(w);
    s.busyUntil = w.t + 1e6; // (the ship lies in harbour for the whole test)
    const ui = { ...newFleetUi(), destOpen: true };
    const rows = () => [...ownOrdersHtml(w, s, ui).matchAll(/<tr data-own="sail" data-ship="[^"]+" data-port="(\w+)"/g)].map((m) => m[1]);
    const captain = () => tradeOutlook(w, s).map((x) => x.port);
    const first = rows();
    expect(first).toEqual(captain());
    expect(first.length).toBeGreaterThan(5);
    // the markets move, and the captain's reckoning with them…
    let moved = false;
    for (let k = 0; k < 200 && !moved; k++) { advance(w, 6); moved = captain().join() !== first.join(); }
    expect(moved).toBe(true);
    // …but the rows stay where the player saw them (the figures in them are of the hour)
    expect(rows()).toEqual(first);
    expect(destRows(w, s, ui).map((x) => x.port)).toEqual(first);
    // closed and opened again, the list is in the captain's order of the day
    ui.destOpen = false;
    ownOrdersHtml(w, s, ui);
    expect(ui.destOrder).toBeNull();
    ui.destOpen = true;
    expect(rows()).toEqual(captain());
    // and another ship's list is its own
    const other = grantShip(w, 'tidewick')!;
    other.busyUntil = w.t + 1e6;
    const theirs = [...ownOrdersHtml(w, other, ui).matchAll(/data-own="sail" data-ship="[^"]+" data-port="(\w+)"/g)].map((m) => m[1]);
    expect(theirs).toEqual(tradeOutlook(w, other).map((x) => x.port));
  });

  it('the yard says which harbour it is in and what the purse holds, and a hull the purse cannot pay for says by how much', () => {
    for (const [lang, dict] of [['en', en], ['ko', ko]] as const) {
      setLang(lang);
      const w = createWorld(3);
      bindWorld(w);
      w.player.favor = 100;
      w.player.flag.house = 'lowwater';
      const yardUi = { ...newFleetUi(), yard: true };
      const money = (n: number) => n.toLocaleString(lang === 'ko' ? 'ko-KR' : 'en-US');
      const short = (d: (typeof DESIGN_IDS)[number]) => dict['own.yard.short'].replace('{gold}', money(launchCost(w, d).gold - purse(w)));
      // before the first ship: the plain trader can be had for Favour, so only the other three are out of reach
      let html = portFleetHtml(w, 'tidewick', yardUi);
      expect(read(html)).toContain(read(dict['own.yard.where']).replace('{port}', PORT.tidewick.name[lang]));
      expect(html).toContain('yard-purse');
      expect((html.match(/class="yard-short"/g) ?? []).length).toBe(3);
      expect(read(html)).not.toContain(short('trader'));
      launchOwn(w, 'auremar', 'favor');
      // a second ship, and a purse of 1,000: every hull says how much is missing, in words on the card
      w.factions[OWN_FACTION].treasury = 1000;
      html = portFleetHtml(w, 'tidewick', yardUi);
      expect(read(html)).toContain(money(1000));
      for (const d of DESIGN_IDS) {
        expect(html).toMatch(new RegExp(`data-pay="gold" data-design="${d}" disabled`));
        expect(read(html)).toContain(short(d));
      }
      // the purse can pay for the cheapest only: that card has no such line, the others still do
      w.factions[OWN_FACTION].treasury = cheapestHull(w);
      html = portFleetHtml(w, 'tidewick', yardUi);
      expect((html.match(/class="yard-short"/g) ?? []).length).toBe(DESIGN_IDS.length - 1);
      w.factions[OWN_FACTION].treasury = 1e7;
      expect(portFleetHtml(w, 'tidewick', yardUi)).not.toContain('yard-short');
      expect(read(portFleetHtml(w, 'tidewick', yardUi))).not.toMatch(/\{\w+\}|own\.yard/);
      // a new player's yard (the flags to choose from) names its harbour as well
      const fresh = createWorld(3);
      bindWorld(fresh);
      expect(read(portFleetHtml(fresh, 'corran', yardUi))).toContain(read(dict['own.yard.where']).replace('{port}', PORT.corran.name[lang]));
    }
  });

  it('five ships afloat: the fleet page says the fleet is full where the bar towards the next ship was', () => {
    for (const [lang, dict] of [['en', en], ['ko', ko]] as const) {
      setLang(lang);
      const w = createWorld(3);
      bindWorld(w);
      for (const port of ['auremar', 'tidewick', 'corran', 'saffron']) grantShip(w, port);
      expect(keeperHtml(w)).toContain('next-bar');
      expect(keeperHtml(w)).not.toContain('fleet-full');
      grantShip(w, 'mistral');
      const html = keeperHtml(w);
      expect(html).not.toContain('next-bar');
      expect(read(html)).toContain(dict['own.full.note'].replace(/\{max\}/g, String(OWN_MAX)).replace('{n}', String(OWN_MAX)));
    }
  });

  it('paying a ship off is asked with the price in plain sight: the hull’s price does not come back, and what a new ship would cost', () => {
    for (const lang of ['ko', 'en'] as const) {
      setLang(lang);
      const money = (n: number) => n.toLocaleString(lang === 'ko' ? 'ko-KR' : 'en-US');
      const w = createWorld(3);
      bindWorld(w);
      const ships = ['auremar', 'tidewick', 'corran'].map((p) => grantShip(w, p)!);
      const s = ships[2];
      s.gold = OWN_FLOAT + 750;
      const ask = retireAsk(w, s);
      expect(ask).toContain(s.name[lang]);
      expect(ask).toContain(lang === 'ko' ? '돌아오지 않습니다' : 'does not come back');
      expect(ask).not.toMatch(/\{\w+\}|\[|own\.retire/);
      // what comes back, and what the yard would ask for a ship in its place — the very sums the game then deals in
      const now = cheapestHull(w);
      const twin = deserialize(serialize(w))!;
      const before = purse(twin);
      expect(retireOwn(twin, s.id)).toBe(true);
      expect(ask).toContain(money(purse(twin) - before));
      expect(purse(twin) - before).toBe(750);
      expect(ask).toContain(money(cheapestHull(twin)));
      expect(cheapestHull(twin)).toBeLessThan(now); // (the place it leaves is cheaper than a further ship would have been)
      expect(ask).not.toContain(String(FIRST_FAVOR));
      // the asking changes nothing
      expect(ownShips(w)).toHaveLength(3);
      // the last ship afloat: after it Favour launches a plain trader again, and the asking says so
      retireOwn(w, ships[0].id);
      retireOwn(w, ships[1].id);
      const last = retireAsk(w, s);
      expect(last).toContain(String(FIRST_FAVOR));
      expect(last).toContain(money(HULL_PRICE.first * Math.min(...DESIGN_IDS.map((d) => DESIGNS[d].price))));
      expect(last).not.toMatch(/\{\w+\}|\[|own\.retire/);
      // with five afloat a ship in its place costs what the fifth did
      const full = createWorld(3);
      bindWorld(full);
      const five = ['auremar', 'tidewick', 'corran', 'saffron', 'mistral'].map((p) => grantShip(full, p)!);
      const fifth = deserialize(serialize(full))!;
      retireOwn(fifth, five[4].id);
      expect(retireAsk(full, five[4])).toContain(money(cheapestHull(fifth)));
    }
  });
});
