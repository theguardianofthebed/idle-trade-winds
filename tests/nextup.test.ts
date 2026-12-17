// "Worth a look now": the few lines that tell a returning player what might be done about their ships this hour.
// Each line is held against the rule of the world it speaks of — a line that says something can be done must lead
// to where it really can — and the telling must decide nothing in the world.
import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import { BOON, FAVOR_DAILY, blessed } from '../src/sim/boon';
import { emit } from '../src/sim/chronicle';
import { resolveRaid } from '../src/sim/combat';
import { settleDebts } from '../src/sim/crew';
import { OWN_FACTION, PORT } from '../src/sim/data';
import { OWN_MAX, OWN_OVERDRAFT, canLaunch, canSponsor, cheapestHull, inTheRed, launchCost, orderHold, ownShips, purse, retireOwn, setAuto, setPledge, setRule, setStrategy, sponsor } from '../src/sim/fleet';
import { FLAG, canFound, foundFleet, houseHomes, joinHouse } from '../src/sim/flag';
import { daysToFade, fadePatronage, patronStep } from '../src/sim/patron';
import { canDeed, doDeed } from '../src/sim/player';
import { STORM_HARM, weatherAt } from '../src/sim/sailing';
import { serialize } from '../src/sim/save';
import { advance } from '../src/sim/sim';
import { DESIGN_IDS } from '../src/sim/yard';
import { createWorld } from '../src/sim/world';
import type { Ship, WeatherCell, World } from '../src/sim/types';
import { awayHtml, markNow } from '../src/ui/daybook';
import { fleetDockHtml, keeperHtml, newFleetUi, ownOrdersHtml } from '../src/ui/fleet';
import { bindWorld, setLang } from '../src/ui/i18n';
import { en } from '../src/ui/lang/en';
import { ko } from '../src/ui/lang/ko';
import { HOUND, NEXT, nextBadgeHtml, nextUp, nextUpHtml, batteredNow, hounded, purseCovers, robbedLately, stormAhead, yardPort, type Nudge, type NudgeKind } from '../src/ui/nextup';
import { grantShip } from '../scripts/grant';

const PORTS = ['auremar', 'wren', 'saffron', 'tidewick', 'corran'];
/**
 * A world with `n` of the player's ships lying in harbour and nothing to see to: no Favour to give, an empty
 * purse, a clear sky. Each test then makes the one thing true that its line speaks of.
 */
function quiet(n = 2, seed = 5): { w: World; ships: Ship[] } {
  const w = createWorld(seed);
  advance(w, 24 * 2);
  const ships: Ship[] = [];
  for (let i = 0; i < n; i++) ships.push(grantShip(w, PORTS[i])!);
  w.player.favor = 0;
  w.cells = [];
  setLang('en');
  bindWorld(w);
  return { w, ships };
}
const setPurse = (w: World, gold: number) => { w.factions[OWN_FACTION].treasury = gold; };
const kinds = (w: World) => nextUp(w).map((n) => n.kind);
const one = (w: World, kind: NudgeKind): Nudge | undefined => nextUp(w).find((n) => n.kind === kind);
const read = (html: string) => html.replace(/<[^>]*>/g, ' ').replace(/\s+/g, ' ');
const say = (n: Nudge, lang: 'ko' | 'en' = 'en') => (lang === 'ko' ? ko : en)[n.key];
/** let the sea run until this ship is under way with a good stretch of its course before it */
function toSea(w: World, s: Ship, stretch = 260) {
  for (let i = 0; i < 24 * 60 && !(s.state === 'sailing' && courseLeft(s) > stretch); i++) advance(w, 1);
  expect(s.state).toBe('sailing');
  w.cells = [];
}
function courseLeft(s: Ship): number {
  let d = 0;
  let p = s.pos;
  for (let i = s.pathIdx; i < s.path.length; i++) { d += Math.hypot(s.path[i].x - p.x, s.path[i].y - p.y); p = s.path[i]; }
  return d;
}
/** the point `d` further along a ship's course */
function along(s: Ship, d: number) {
  let p = s.pos;
  for (let i = s.pathIdx; i < s.path.length; i++) {
    const q = s.path[i];
    const leg = Math.hypot(q.x - p.x, q.y - p.y);
    if (d <= leg) return { x: p.x + ((q.x - p.x) * d) / leg, y: p.y + ((q.y - p.y) * d) / leg };
    d -= leg;
    p = q;
  }
  return p;
}
const storm = (w: World, pos: { x: number; y: number }, over: Partial<WeatherCell> = {}): WeatherCell =>
  ({ id: w.nextId++, kind: 'storm', pos: { ...pos }, vel: { x: 0, y: 0 }, radius: 110, intensity: 1, bornT: w.t, dieT: w.t + 200, ...over });

describe('worth a look now: who is told, and that telling changes nothing', () => {
  it('says nothing to a player who has never had a ship, and tells a player with nothing to see to that the ships are getting on by themselves', () => {
    const fresh = createWorld(5);
    advance(fresh, 24);
    setLang('en');
    bindWorld(fresh);
    fresh.player.favor = 100;
    expect(nextUp(fresh)).toEqual([]);
    expect(nextUpHtml(fresh)).toBe('');
    expect(keeperHtml(fresh)).not.toContain(en['next.title']);

    const { w } = quiet(2);
    expect(nextUp(w)).toEqual([]);
    const html = nextUpHtml(w);
    expect(read(html)).toContain(en['next.title']);
    expect(read(html)).toContain(en['next.none']);
    expect(html).not.toContain('data-nudge');
    // the page of the player's ships carries it, above the days gone by
    const page = keeperHtml(w);
    expect(page).toContain(en['next.none']);
    expect(page.indexOf(en['next.title'])).toBeLessThan(page.indexOf(en['book.week.title']));
  });

  it('only reads the world: no dice thrown, nothing written, however much there is to tell', () => {
    const { w, ships } = quiet(3);
    w.player.favor = 100;
    setPurse(w, 9e6);
    setAuto(w, ships[0].id, false);
    toSea(w, ships[1]);
    w.cells = [storm(w, ships[1].pos)];
    const before = serialize(w);
    expect(nextUp(w).length).toBeGreaterThanOrEqual(3);
    nextUpHtml(w);
    awayHtml(w, markNow(w));
    keeperHtml(w);
    expect(serialize(w)).toBe(before);
  });

  it('the figures of the player’s hulls are in none of it', () => {
    // (the owner's rule: a hull is shown as bars and a line of words, never as figures. A ship's speed is read here
    //  to reckon whether it will meet a storm — and must not be printed.)
    const src = readFileSync(new URL('../src/ui/nextup.ts', import.meta.url), 'utf8');
    expect(src).not.toMatch(/capacity|sturdy|maxCrew/);
    const { w, ships } = quiet(3);
    w.player.favor = 100;
    setPurse(w, 9e6);
    toSea(w, ships[0]);
    w.cells = [storm(w, ships[0].pos)];
    const all = nextUp(w);
    expect(all.length).toBeGreaterThanOrEqual(3);
    for (const n of all) for (const v of Object.values(n.params)) for (const s of ships) expect(String(v)).not.toBe(String(s.baseSpeed));
    const text = read(nextUpHtml(w));
    for (const s of ships) expect(text).not.toContain(String(s.baseSpeed));
  });
});

describe('worth a look now: each line is true of the world', () => {
  it('a ship waiting for the player’s word is named with its harbour; several are counted; a ship given its word is no longer told of', () => {
    const { w, ships } = quiet(3);
    setAuto(w, ships[0].id, false);
    let n = one(w, 'await')!;
    expect(n).toMatchObject({ key: 'next.await', tone: 'warn', ship: ships[0].id });
    expect(n.params).toMatchObject({ ship: ships[0].name.en, port: 'Auremar' });
    expect(read(nextUpHtml(w))).toContain(`${ships[0].name.en} is waiting for your word at Auremar.`);
    setAuto(w, ships[1].id, false);
    n = one(w, 'await')!;
    expect(n.key).toBe('next.await.more');
    expect(n.params.n).toBe(1);
    expect(n.ship).toBe(ships[0].id);
    expect(read(nextUpHtml(w))).toContain(`${ships[0].name.en} and 1 more are waiting in harbour for your word.`);
    // the harbour named is the one the ship lies in, not her home
    setAuto(w, ships[1].id, true);
    ships[0].portId = 'saffron';
    expect(ships[0].homePortId).toBe('auremar');
    expect(one(w, 'await')!.params.port).toBe(PORT.saffron.name.en);
    ships[0].portId = 'auremar';
    setAuto(w, ships[1].id, false);
    // told to stay, or handed back to her captain: nobody is waiting
    expect(orderHold(w, ships[0].id)).toBe(true);
    setAuto(w, ships[1].id, true);
    expect(kinds(w)).not.toContain('await');
  });

  it('a ship being beaten down by a storm is said before anything else — only while she is in it, badly hurt, unblessed, and Favour can pay', { timeout: 30000 }, () => {
    const { w, ships } = quiet(2);
    const [s, other] = ships;
    for (let i = 0; i < 24 * 120 && ![s, other].every((x) => x.state === 'sailing' && courseLeft(x) > 120); i++) advance(w, 1);
    expect([s.state, other.state]).toEqual(['sailing', 'sailing']);
    w.player.favor = BOON.blessing.cost;
    s.hull = other.hull = 100;
    // in a storm with a sound hull: the line there always was, and no more
    w.cells = [storm(w, s.pos)];
    expect(weatherAt(w, other.pos).storm).toBe(0);
    expect(batteredNow(w, s)).toBe(false);
    expect(kinds(w)).toEqual(['storm']);
    // …with her hull at the mark: not yet; below it: this line, and she is not named a second time by the other
    s.hull = NEXT.hurtHull;
    expect(kinds(w)).toEqual(['storm']);
    s.hull = NEXT.hurtHull - 0.5;
    expect(batteredNow(w, s)).toBe(true);
    expect(kinds(w)).toEqual(['hurt']);
    const n = one(w, 'hurt')!;
    expect(n).toMatchObject({ key: 'next.hurt', tone: 'warn', ship: s.id });
    expect(read(nextUpHtml(w))).toContain(`${s.name.en} is in a storm with her hull badly hurt, and may not last it out. “Bless this ship” (${BOON.blessing.cost} Favour), given now, turns most of the blows still to come aside.`);
    setLang('ko');
    expect(read(nextUpHtml(w))).toContain('폭풍 속에서 선체가 크게 상했습니다. 이대로면 가라앉을 수 있습니다.');
    setLang('en');
    // it is where the simulation's storms strike that she is "in it" (sim.ts: above STORM_HARM), and the dock marks the same ship as hurt
    expect(weatherAt(w, s.pos).storm).toBeGreaterThan(STORM_HARM);
    expect(fleetDockHtml(w, null)).toMatch(new RegExp(`class="fd-ship[^"]* hurt[^"]*" data-sel="ship:${s.id}"`));
    // what the line offers can be done where it leads, and once done the line is gone
    expect(canDeed(w, 'bless', n.ship!).ok).toBe(true);
    const done = JSON.parse(JSON.stringify(w)) as World;
    expect(doDeed(done, 'bless', s.id)).toBe(true);
    expect(nextUp(done).map((x) => x.kind)).toEqual([]);
    // no Favour for a blessing: nothing can be done, so nothing is said
    w.player.favor = BOON.blessing.cost - 1;
    expect(kinds(w)).toEqual([]);
    w.player.favor = BOON.blessing.cost;
    // badly hurt with the storm still ahead of her, or under a clear sky: not this line (the first is the storm line's to say)
    w.cells = [storm(w, along(s, s.baseSpeed * 12))];
    expect(weatherAt(w, s.pos).storm).toBe(0);
    expect(kinds(w)).toEqual(['storm']);
    w.cells = [];
    expect(kinds(w)).toEqual([]);
    // rain and fog are no storm
    w.cells = [storm(w, s.pos, { kind: 'rain' }), storm(w, s.pos, { kind: 'fog' })];
    expect(kinds(w)).toEqual([]);

    // two ships in two storms, one of them badly hurt: a line for each, the hurt one first; the figure in the dock counts both
    w.player.favor = 100;
    w.cells = [storm(w, s.pos), storm(w, other.pos)];
    expect(kinds(w).slice(0, 2)).toEqual(['hurt', 'storm']);
    expect(one(w, 'hurt')).toMatchObject({ key: 'next.hurt', ship: s.id });
    expect(one(w, 'storm')).toMatchObject({ key: 'next.storm', ship: other.id });
    expect(nextBadgeHtml(w)).toContain('>2<');
    // both badly hurt: one line, the first named and the other counted
    other.hull = 10;
    const both = one(w, 'hurt')!;
    expect(both).toMatchObject({ key: 'next.hurt.more', ship: s.id });
    expect(both.params).toMatchObject({ ship: s.name.en, n: 1 });
    expect(kinds(w)).not.toContain('storm');
    // …and with that line up, brimming Favour does not also press a blessing on the player
    const told = JSON.parse(JSON.stringify(w)) as World;
    for (const x of ownShips(told)) { told.player.favor = 100; expect(doDeed(told, 'whisper', x.id)).toBe(true); }
    told.player.favor = 100;
    expect(nextUp(told).map((x) => x.kind)).toEqual(['hurt']);
    // it comes before a ship waiting for word
    other.hull = 100;
    w.cells = [storm(w, s.pos)];
    setAuto(w, other.id, false);
    for (let i = 0; i < 24 * 30 && other.state !== 'docked'; i++) { advance(w, 1); w.cells = []; }
    for (let i = 0; i < 24 * 5 && !kinds(w).includes('await'); i++) { advance(w, 1); w.cells = []; }
    if (s.state === 'docked') toSea(w, s, 60);
    s.hull = 20;
    w.cells = [storm(w, s.pos)];
    w.player.favor = 100;
    expect(kinds(w).slice(0, 2)).toEqual(['hurt', 'await']);
    // a ship lying in harbour takes no harm of the storm over it, however hurt she is
    other.hull = 10;
    w.cells = [storm(w, other.pos)];
    expect(other.state).toBe('docked');
    expect(batteredNow(w, other)).toBe(false);
    expect(kinds(w)).not.toContain('hurt');
  });

  it('a storm the ship will meet is worth a blessing — where the simulation’s storms do harm, while Favour can pay, and not once the ship is blessed', { timeout: 30000 }, () => {
    const { w, ships } = quiet(2);
    const s = ships[0];
    toSea(w, s);
    w.player.favor = BOON.blessing.cost;
    // the ship is in it now: exactly where the simulation lets a storm strike (sim.ts: above 0.3)
    w.cells = [storm(w, s.pos)];
    expect(weatherAt(w, s.pos).storm).toBeGreaterThan(STORM_HARM);
    expect(stormAhead(w, s)).toBe(true);
    const n = one(w, 'storm')!;
    expect(n).toMatchObject({ key: 'next.storm', tone: 'warn', ship: s.id });
    expect(read(nextUpHtml(w))).toContain(`${s.name.en} looks set to meet a storm. “Bless this ship” (${BOON.blessing.cost} Favour) turns most of its blows aside.`);
    // (in it now, and blown out within the hour: still "now")
    w.cells = [storm(w, s.pos, { dieT: w.t + 0.5 })];
    expect(stormAhead(w, s)).toBe(true);
    expect(canDeed(w, 'bless', n.ship!).ok).toBe(true);
    // a storm standing ahead on the course, half a day off
    w.cells = [storm(w, along(s, s.baseSpeed * 12))];
    expect(weatherAt(w, s.pos).storm).toBe(0);
    expect(stormAhead(w, s)).toBe(true);
    // …one that will have blown itself out before the ship is there, and one further off than a day's sailing: not told
    w.cells = [storm(w, along(s, s.baseSpeed * 12), { dieT: w.t + 3 })];
    expect(stormAhead(w, s)).toBe(false);
    w.cells = [storm(w, { x: s.pos.x + 5000, y: s.pos.y })];
    expect(stormAhead(w, s)).toBe(false);
    // a storm that is elsewhere now and drifts on to the course while the ship sails there is seen coming…
    const meet = along(s, s.baseSpeed * 10);
    w.cells = [storm(w, { x: meet.x + 200, y: meet.y }, { vel: { x: -20, y: 0 } })];
    expect(weatherAt(w, meet).storm).toBe(0);
    expect(stormAhead(w, s)).toBe(true);
    // …and one that lies on the course now but will have drifted off before the ship is there is not
    w.cells = [storm(w, meet, { vel: { x: 0, y: 60 } })];
    expect(weatherAt(w, meet).storm).toBeGreaterThan(STORM_HARM);
    expect(stormAhead(w, s)).toBe(false);
    // the ship is reckoned at her own speed: a small storm standing twenty hours ahead is met, one she would only reach at half speed's twenty hours is not passed over
    toSea(w, s, s.baseSpeed * 21);
    w.cells = [storm(w, along(s, s.baseSpeed * 20), { radius: 60 })];
    expect(stormAhead(w, s)).toBe(true);
    // a storm that comes over the harbour she is bound for after she has made it is no harm to her
    for (let i = 0; i < 24 * 20 && s.state === 'sailing' && courseLeft(s) > s.baseSpeed * 8; i++) advance(w, 1);
    expect(s.state).toBe('sailing');
    w.cells = [];
    const end = s.path[s.path.length - 1];
    const hoursIn = courseLeft(s) / s.baseSpeed;
    expect(hoursIn).toBeLessThan(NEXT.stormHours - 2);
    expect(hoursIn).toBeGreaterThan(2);
    w.cells = [storm(w, { x: end.x + 400, y: end.y }, { radius: 60, vel: { x: -400 / (hoursIn + 1.5), y: 0 } })];
    expect(stormAhead(w, s)).toBe(false);
    // rain and fog are no storm
    w.cells = [storm(w, s.pos, { kind: 'rain' }), storm(w, s.pos, { kind: 'fog' })];
    expect(stormAhead(w, s)).toBe(false);

    // two ships in it: the first is named and led to, the other counted
    const other = ships[1];
    // (both under way at once, each with a stretch of sea still before her: which of them is in harbour on a given
    //  day is the sea's doing, and no test should lean on it)
    for (let i = 0; i < 24 * 120 && ![s, other].every((x) => x.state === 'sailing' && courseLeft(x) > 120); i++) advance(w, 1);
    expect([s.state, other.state]).toEqual(['sailing', 'sailing']);
    w.cells = [storm(w, s.pos), storm(w, other.pos)];
    w.player.favor = 100;
    const both = one(w, 'storm')!;
    expect(both).toMatchObject({ key: 'next.storm.more', ship: s.id });
    expect(both.params).toMatchObject({ ship: s.name.en, n: 1 });
    // …and with a storm line up, brimming Favour does not also press a blessing on the player (every captain told already)
    const told = JSON.parse(JSON.stringify(w)) as World;
    for (const x of ownShips(told)) { told.player.favor = 100; expect(doDeed(told, 'whisper', x.id)).toBe(true); }
    told.player.favor = 100;
    expect(kinds(told)).toContain('storm');
    expect(kinds(told)).not.toContain('favor');
    // no Favour for a blessing: nothing can be done, so nothing is said
    w.cells = [storm(w, s.pos)];
    w.player.favor = BOON.blessing.cost - 1;
    expect(kinds(w)).not.toContain('storm');
    // blessed: seen to
    w.player.favor = BOON.blessing.cost;
    expect(doDeed(w, 'bless', s.id)).toBe(true);
    expect(blessed(w, s)).toBe(true);
    expect(kinds(w)).not.toContain('storm');
    // a ship in harbour takes no harm of the storm over it
    w.player.favor = 100;
    const lying = grantShip(w, 'saffron')!;
    w.cells = [storm(w, lying.pos)];
    expect(lying.state).toBe('docked');
    expect(weatherAt(w, lying.pos).storm).toBeGreaterThan(STORM_HARM);
    expect(stormAhead(w, lying)).toBe(false);
  });

  it('the next hull: told on the day the purse can pay for the cheapest, and the line leads to a yard that will build it', () => {
    const { w, ships } = quiet(2);
    const price = cheapestHull(w);
    setPurse(w, price - 1);
    expect(kinds(w)).not.toContain('hull');
    setPurse(w, price);
    const n = one(w, 'hull')!;
    expect(n).toMatchObject({ key: 'next.hull', tone: 'good', yard: true });
    expect(n.params).toMatchObject({ n: 3, gold: price.toLocaleString('en-US') });
    // the harbour it leads to is one where a ship of the player's lies, and its yard takes the purse's gold for a hull
    expect(ships.map((s) => s.portId)).toContain(n.port);
    expect(DESIGN_IDS.some((d) => canLaunch(w, n.port!, 'gold', d).ok)).toBe(true);
    const html = nextUpHtml(w);
    expect(html).toContain(`data-nudge="hull" data-port="${n.port}" data-yard="1"`);
    expect(read(html)).toContain(`The purse can pay for ship number 3 (the cheapest hull is ${price.toLocaleString('en-US')} gold).`);
    // a full fleet has no next hull
    const full = quiet(OWN_MAX);
    setPurse(full.w, 9e9);
    expect(kinds(full.w)).not.toContain('hull');
  });

  it('no ship afloat: Favour launches one again, or the purse builds one, or the wait is told in days that are the days it takes', () => {
    const { w, ships } = quiet(2);
    for (const s of ships) expect(retireOwn(w, s.id)).toBe(true);
    expect(ownShips(w).length).toBe(0);
    const cost = launchCost(w);
    setPurse(w, 0);
    w.player.favor = cost.favor;
    let n = one(w, 'afloat')!;
    expect(n).toMatchObject({ key: 'next.afloat', tone: 'good', yard: true });
    expect(canLaunch(w, n.port!, 'favor').ok).toBe(true);
    expect(kinds(w)).not.toContain('hull');
    // Favour short, the purse can pay
    w.player.favor = cost.favor - 1;
    setPurse(w, cheapestHull(w));
    n = one(w, 'afloat')!;
    expect(n).toMatchObject({ key: 'next.afloat.gold', yard: true });
    expect(DESIGN_IDS.some((d) => canLaunch(w, n.port!, 'gold', d).ok)).toBe(true);
    // neither: a wait of one dawn, said as tomorrow…
    setPurse(w, 0);
    n = one(w, 'afloat')!;
    expect(n).toMatchObject({ key: 'next.afloat.wait.one', tone: '' });
    // …or of several, and after that many dawns Favour does launch a ship
    w.player.favor = cost.favor - FAVOR_DAILY * 2 - 1;
    n = one(w, 'afloat')!;
    expect(n.key).toBe('next.afloat.wait');
    expect(n.params.days).toBe(3);
    expect(read(nextUpHtml(w))).toContain('(in about 3 days)');
    for (let d = 0; d < 2; d++) advance(w, 24);
    expect(one(w, 'afloat')!.key).not.toBe('next.afloat');
    advance(w, 24);
    expect(one(w, 'afloat')!.key).toBe('next.afloat');
  }, 30000);

  it('a fleet of one’s own: told exactly when one may first be founded', () => {
    const w = createWorld(5);
    advance(w, 24 * 2);
    setLang('en');
    bindWorld(w);
    expect(joinHouse(w, 'lowwater')).toBe(true);
    for (let i = 0; i < 2; i++) grantShip(w, PORTS[i]);
    w.player.favor = 0;
    w.cells = [];
    expect(canFound(w).ok).toBe(false);
    expect(kinds(w)).not.toContain('found');
    grantShip(w, PORTS[2]);
    expect(canFound(w).ok).toBe(true);
    const n = one(w, 'found')!;
    expect(n).toMatchObject({ key: 'flag.next.found', tone: 'good' });
    // (it leads to the page of the player's ships, where the fleet is founded: no ship, no harbour)
    expect(n.ship ?? n.port).toBeUndefined();
    expect(read(nextUpHtml(w))).toContain('You have 3 ships afloat. You may now leave the house and found a fleet of your own.');
    // said for some days from when it first could be done — then the player has heard it, and staying under the house is their choice
    const later = JSON.parse(JSON.stringify(w)) as World;
    const opened = Math.max(...ownShips(later).map((s) => s.bornT));
    later.t = opened + NEXT.foundDays * 24 - 1;
    expect(kinds(later)).toContain('found');
    later.t = opened + NEXT.foundDays * 24;
    expect(canFound(later).ok).toBe(true);
    expect(kinds(later)).not.toContain('found');
    // (a change of flag makes the player wait: the days are counted from the end of that wait)
    later.player.flag.since = later.t - FLAG.changeDays * 24 - 24;
    expect(canFound(later).ok).toBe(true);
    expect(kinds(later)).toContain('found');
    expect(foundFleet(w, 'Mine')).toBe(true);
    expect(kinds(w)).not.toContain('found');
  });

  it('Favour that can be given: tidings for a captain who has not been told, pressed harder when Favour is about to brim over; a blessing only then', { timeout: 30000 }, () => {
    const { w, ships } = quiet(2);
    let [a, b] = ships;
    const tidings = BOON.tidings.cost;
    w.player.favor = tidings - 1;
    expect(kinds(w)).not.toContain('favor');
    w.player.favor = tidings;
    let n = one(w, 'favor')!;
    expect(n).toMatchObject({ key: 'next.favor', tone: 'good' });
    expect(n.params).toMatchObject({ favor: tidings, cost: tidings, days: BOON.tidings.days });
    expect(canDeed(w, 'whisper', n.ship!).ok).toBe(true);
    // a captain who chooses his own course before one the player steers
    setAuto(w, a.id, false);
    orderHold(w, a.id);
    expect(one(w, 'favor')!.ship).toBe(b.id);
    setAuto(w, b.id, false);
    orderHold(w, b.id);
    setAuto(w, a.id, true);
    expect(one(w, 'favor')!.ship).toBe(a.id);
    // of two captains who choose for themselves, the one who will next choose soonest: in harbour before at sea, the nearer to harbour before the farther
    setAuto(w, b.id, true);
    toSea(w, a);
    w.player.favor = tidings;
    if (b.state === 'docked') expect(one(w, 'favor')!.ship).toBe(b.id);
    toSea(w, b);
    const [near, far] = courseLeft(a) < courseLeft(b) ? [a, b] : [b, a];
    expect(courseLeft(near)).toBeLessThan(courseLeft(far));
    expect(one(w, 'favor')!.ship).toBe(near.id);
    // given: that captain is not offered it again, the other is while Favour lasts
    [a, b] = [near, far];
    w.player.favor = tidings * 2;
    expect(doDeed(w, 'whisper', a.id)).toBe(true);
    expect(one(w, 'favor')!.ship).toBe(b.id);
    expect(doDeed(w, 'whisper', b.id)).toBe(true);
    expect(kinds(w)).not.toContain('favor');

    // about to brim over: said as such — from the first dawn at which some of the day's share would be lost
    const { w: w2, ships: s2 } = quiet(2);
    w2.player.favor = w2.player.favorMax - FAVOR_DAILY;
    expect(one(w2, 'favor')!.key).toBe('next.favor');
    w2.player.favor = w2.player.favorMax - FAVOR_DAILY + 1;
    n = one(w2, 'favor')!;
    expect(n.key).toBe('next.favor.full');
    expect(n.params).toMatchObject({ favor: w2.player.favorMax - FAVOR_DAILY + 1, max: w2.player.favorMax, deed: en['deed.whisper'] });
    // every captain told already: with Favour brimming a blessing is offered, and not before
    for (const s of s2) { w2.player.favor = 100; expect(doDeed(w2, 'whisper', s.id)).toBe(true); }
    w2.player.favor = w2.player.favorMax - FAVOR_DAILY;
    expect(kinds(w2)).not.toContain('favor');
    w2.player.favor = w2.player.favorMax;
    n = one(w2, 'favor')!;
    expect(n.key).toBe('next.favor.full');
    expect(n.params.deed).toBe(en['deed.bless']);
    expect(canDeed(w2, 'bless', n.ship!).ok).toBe(true);
    expect(read(nextUpHtml(w2))).toContain(`Favour stands at 100 of 100: what overflows at the next dawn is lost. You could use “Bless this ship” on ${s2.find((s) => s.id === n.ship)!.name.en}.`);
    for (const s of s2) { w2.player.favor = 100; expect(doDeed(w2, 'bless', s.id)).toBe(true); }
    w2.player.favor = w2.player.favorMax;
    expect(kinds(w2)).not.toContain('favor');
  });

  it('a patron’s step about to slip is told while one more gift would hold it — with the days the harbour itself counts — and a pledge the purse cannot keep is told as that', () => {
    const { w } = quiet(2);
    const port = w.ports.auremar;
    setPurse(w, 1e6);
    expect(sponsor(w, 'auremar')).toBe(true);
    expect(patronStep(port, OWN_FACTION)).toBeGreaterThan(0);
    // fresh from the gift: far from slipping
    expect(daysToFade(port, OWN_FACTION)).toBeGreaterThan(NEXT.fadeDays);
    expect(kinds(w)).not.toContain('patron');
    while (daysToFade(port, OWN_FACTION) > NEXT.fadeDays) fadePatronage(port);
    const step = patronStep(port, OWN_FACTION);
    expect(step).toBeGreaterThan(0);
    let n = one(w, 'patron')!;
    expect(n).toMatchObject({ key: 'next.patron', port: 'auremar', tone: '' });
    expect(n.params).toMatchObject({ port: 'Auremar', days: daysToFade(port, OWN_FACTION), step: en['patron.step.' + step] });
    expect(canSponsor(w, n.port!).ok).toBe(true);
    // "one more gift would keep it": it does
    const twin = JSON.parse(JSON.stringify(w)) as World;
    expect(sponsor(twin, 'auremar')).toBe(true);
    expect(daysToFade(twin.ports.auremar, OWN_FACTION)).toBeGreaterThan(NEXT.fadeDays);
    expect(patronStep(twin.ports.auremar, OWN_FACTION)).toBeGreaterThanOrEqual(step);
    // the last day is said as tomorrow
    while (daysToFade(port, OWN_FACTION) > 1) fadePatronage(port);
    expect(patronStep(port, OWN_FACTION)).toBe(step);
    expect(one(w, 'patron')!.key).toBe('next.patron.one');
    // a purse that cannot pay for the gift: nothing to be done, nothing said
    setPurse(w, 0);
    expect(kinds(w)).not.toContain('patron');
    // pledged, and the purse cannot keep it: told as a pledge not kept (and not as a step that a gift would hold)
    expect(setPledge(w, 'auremar', true)).toBe(true);
    n = one(w, 'pledge')!;
    expect(n).toMatchObject({ key: 'next.pledge', port: 'auremar', tone: 'warn' });
    expect(kinds(w)).not.toContain('patron');
    expect(read(nextUpHtml(w))).toContain('The purse cannot keep its promise at Auremar (“Keep this step”) just now.');
    // pledged with a purse that can pay: the purse sees to it by itself, and the player is not asked to
    setPurse(w, 1e6);
    expect(kinds(w)).not.toContain('pledge');
    expect(kinds(w)).not.toContain('patron');
  });

  it('several harbours: the one that slips soonest is named and the rest counted; the step named is the step held; a pledge far from slipping is no news', () => {
    const { w } = quiet(2);
    setPurse(w, 1e6);
    // a great patron at Auremar, a patron at Saffron
    while (patronStep(w.ports.auremar, OWN_FACTION) < 2) expect(sponsor(w, 'auremar')).toBe(true);
    expect(sponsor(w, 'saffron')).toBe(true);
    const fade = (id: string, days: number) => { while (daysToFade(w.ports[id], OWN_FACTION) > days) fadePatronage(w.ports[id]); };
    fade('auremar', 3);
    expect(patronStep(w.ports.auremar, OWN_FACTION)).toBe(2);
    let n = one(w, 'patron')!;
    expect(n.params.step).toBe(en['patron.step.2']);
    fade('saffron', 7);
    n = one(w, 'patron')!;
    expect(n).toMatchObject({ key: 'next.patron.more', port: 'auremar' });
    expect(n.params).toMatchObject({ port: 'Auremar', n: 1 });
    // (soonest first, whatever the order of the harbours)
    fade('saffron', 1);
    expect(daysToFade(w.ports.saffron, OWN_FACTION)).toBeLessThan(daysToFade(w.ports.auremar, OWN_FACTION));
    expect(one(w, 'patron')).toMatchObject({ port: 'saffron' });
    // pledges the purse cannot keep, at both: one line, the rest counted
    expect(setPledge(w, 'auremar', true)).toBe(true);
    expect(setPledge(w, 'saffron', true)).toBe(true);
    setPurse(w, 0);
    n = one(w, 'pledge')!;
    expect(n.key).toBe('next.pledge.more');
    expect(n.params.n).toBe(1);
    // a pledge with an empty purse but the step still safe for weeks: nothing is amiss yet
    const calm = quiet(2).w;
    setPurse(calm, 1e6);
    expect(sponsor(calm, 'auremar')).toBe(true);
    expect(setPledge(calm, 'auremar', true)).toBe(true);
    setPurse(calm, 0);
    expect(daysToFade(calm.ports.auremar, OWN_FACTION)).toBeGreaterThan(NEXT.fadeDays);
    expect(kinds(calm)).not.toContain('pledge');
  });

  it('a ship that cannot clear its debts: said first, as a loss coming, exactly when the purse will not cover it — as the rule that settles debts decides', () => {
    /** what really becomes of the ships in the red, by the simulation's own rule: are they all still afloat once their debts are settled? */
    const allSaved = (w: World) => {
      const twin = JSON.parse(JSON.stringify(w)) as World;
      for (const s of ownShips(twin).filter((x) => inTheRed(twin, x))) settleDebts(twin, s);
      return ownShips(twin).length === ownShips(w).length;
    };
    const cases: { gold: number[]; purse: number }[] = [
      { gold: [-600], purse: 449 }, // a thin purse that still covers one small debt (it may run into the red)
      { gold: [-4000], purse: 450 }, // a debt far beyond the purse and its credit
      { gold: [-650, -650, -650], purse: 450 }, // each could be covered alone, not all three
      { gold: [-650, -650], purse: 450 },
      { gold: [-4000], purse: 5000 },
      { gold: [-1000], purse: -OWN_OVERDRAFT + 1150 }, // to the coin
      { gold: [-1000], purse: -OWN_OVERDRAFT + 1149 },
    ];
    const seen = new Set<boolean>();
    for (const c of cases) {
      const { w, ships } = quiet(3);
      setAuto(w, ships[2].id, false);
      c.gold.forEach((g, i) => { ships[i].gold = g; ships[i].cargo = {}; ships[i].debt = 0; });
      setPurse(w, c.purse);
      const red = ownShips(w).filter((s) => inTheRed(w, s));
      expect(red.length).toBe(c.gold.length);
      const saved = allSaved(w);
      seen.add(saved);
      expect(purseCovers(w, red), JSON.stringify(c)).toBe(saved);
      const all = nextUp(w);
      expect(all.filter((n) => n.kind === 'debt').length).toBe(1);
      const more = c.gold.length > 1 ? '.more' : '';
      if (saved) {
        // the purse will cover them: plain news, the last thing said
        expect(all[all.length - 1], JSON.stringify(c)).toMatchObject({ kind: 'debt', key: 'next.debt' + more, tone: '', ship: ships[0].id });
        expect(all[0].kind).toBe('await');
      } else {
        expect(all[0], JSON.stringify(c)).toMatchObject({ kind: 'debt', key: 'next.debt.thin' + more, tone: 'warn', ship: ships[0].id });
      }
      if (more) expect(one(w, 'debt')!.params).toMatchObject({ ship: ships[0].name.en, n: c.gold.length - 1 });
    }
    expect(seen.size).toBe(2);
    // a ship with coin in hand is in nobody's debt
    const { w, ships } = quiet(2);
    ships[0].gold = -4000;
    ships[0].cargo = {};
    expect(kinds(w)).toContain('debt');
    ships[0].gold = 500;
    expect(kinds(w)).not.toContain('debt');
  });

  it('a ship robbed into debt by pirates: the line says how often she was robbed these last days, as the sea counted it, and names the switch that keeps her out of their way — until it is on', () => {
    const { w, ships } = quiet(2);
    const [a, b] = ships;
    setStrategy(w, a.id, 'daring');
    expect(a.own!.rules.shunDanger).toBe(false);
    const pirate = w.ships.find((x) => x.kind === 'pirate' && x.alive)!;
    /** pirates run her down where she lies, by the simulation's own reckoning of a raid; how many times she was robbed (and not sunk) */
    const raid = (times: number) => {
      let robbed = 0;
      for (let i = 0; i < 40 && robbed < times; i++) {
        a.cargo = { wine: 20 };
        a.hull = 100;
        a.crew = a.maxCrew;
        const before = a.own!.tally.robbed;
        resolveRaid(w, pirate, a);
        expect(a.alive).toBe(true);
        if (a.own!.tally.robbed > before) robbed++;
      }
      a.cargo = {};
      return robbed;
    };
    const inDebt = () => { a.gold = -900; a.cargo = {}; a.debt = 0; };
    setPurse(w, 5000);

    // in debt, and never robbed: the plain line
    inDebt();
    expect(hounded(w, a)).toBe(false);
    expect(one(w, 'debt')).toMatchObject({ key: 'next.debt', ship: a.id });
    // robbed once: not yet
    expect(raid(1)).toBe(1);
    inDebt();
    expect(robbedLately(w, a)).toBe(1);
    expect(one(w, 'debt')!.key).toBe('next.debt');
    // robbed again: said, with the count and the switch by the name the ship's panel gives it
    expect(raid(HOUND.raids - 1)).toBe(HOUND.raids - 1);
    inDebt();
    const tl = a.own!.tally;
    expect(robbedLately(w, a)).toBe(tl.raids - tl.beaten);
    expect(robbedLately(w, a)).toBe(HOUND.raids);
    expect(hounded(w, a)).toBe(true);
    const line = one(w, 'debt')!;
    expect(line).toMatchObject({ key: 'next.debt.hound', tone: '', ship: a.id, params: { n: HOUND.raids, days: HOUND.days, rule: en['own.rule.shunDanger'] } });
    expect(read(nextUpHtml(w))).toContain(`has been robbed by pirates ${HOUND.raids} times in the last ${HOUND.days} days`);
    expect(read(nextUpHtml(w))).toContain(`with ‘${en['own.rule.shunDanger']}’ switched on`);
    // (the switch it names is one the ship's own panel shows, and it is off there)
    expect(ownOrdersHtml(w, a, newFleetUi())).toMatch(/aria-checked="false" data-own="rule" data-rule="shunDanger"/);
    setLang('ko');
    expect(read(nextUpHtml(w))).toContain(`지난 ${HOUND.days}일 동안 해적에게 ${HOUND.raids}번 털려 빚을 갚지 못하고 있습니다. 지갑이 메워 주겠지만, 이 배의 ‘위험한 바다는 돌아가기’를 켜면 해적을 덜 만납니다.`);
    setLang('en');
    // it is plain news while the purse covers her, and a warning said first when it cannot
    expect(nextUp(w)[nextUp(w).length - 1].kind).toBe('debt');
    setPurse(w, -OWN_OVERDRAFT);
    expect(nextUp(w)[0]).toMatchObject({ kind: 'debt', key: 'next.debt.thin.hound', tone: 'warn', ship: a.id });
    setPurse(w, 5000);
    // another ship in debt that pirates have left alone is not the one named
    b.gold = -900; b.cargo = {}; b.debt = 0;
    expect(one(w, 'debt')).toMatchObject({ key: 'next.debt.hound', ship: a.id });
    b.gold = 600;
    // a fight she won is no robbery
    a.own!.tally.beaten += 1;
    expect(robbedLately(w, a)).toBe(HOUND.raids - 1);
    expect(one(w, 'debt')!.key).toBe('next.debt');
    a.own!.tally.beaten -= 1;
    // the player does what the line says: it has no more to say than of any ship in debt
    const told = serialize(w);
    nextUp(w);
    expect(serialize(w)).toBe(told);
    expect(setRule(w, a.id, 'shunDanger', true)).toBe(true);
    expect(hounded(w, a)).toBe(false);
    expect(one(w, 'debt')).toMatchObject({ key: 'next.debt', ship: a.id });
    setRule(w, a.id, 'shunDanger', false);
    expect(one(w, 'debt')!.key).toBe('next.debt.hound');
    // out of debt: nothing is said, however often she was robbed
    a.gold = 900;
    expect(kinds(w)).not.toContain('debt');
    // and robberies of more than HOUND.days days ago are forgotten
    const then = tl.raids - tl.beaten;
    setAuto(w, a.id, false);
    advance(w, 24 * (HOUND.days + 1));
    expect(a.alive).toBe(true);
    inDebt();
    expect(robbedLately(w, a)).toBe(a.own!.tally.raids - a.own!.tally.beaten - then);
    if (robbedLately(w, a) < HOUND.raids) expect(one(w, 'debt')!.key).not.toContain('hound');
  }, 30000);
});

describe('worth a look now: how it is shown', () => {
  /** a world with much to see to: a ship waiting, a storm on another's course, the next hull paid for, Favour brimming, a step slipping */
  function busy(): { w: World; ships: Ship[] } {
    const { w, ships } = quiet(3);
    setPurse(w, 1e6);
    expect(sponsor(w, 'auremar')).toBe(true);
    while (daysToFade(w.ports.auremar, OWN_FACTION) > NEXT.fadeDays) fadePatronage(w.ports.auremar);
    toSea(w, ships[1]);
    w.cells = [storm(w, ships[1].pos)];
    setAuto(w, ships[0].id, false);
    for (let i = 0; i < 24 * 30 && ships[0].state !== 'docked'; i++) advance(w, 1);
    w.cells = [];
    for (let i = 0; i < 24 * 30 && ships[1].state !== 'sailing'; i++) advance(w, 1);
    w.cells = [storm(w, ships[1].pos)];
    w.player.favor = 100;
    setPurse(w, 1e6);
    return { w, ships };
  }

  it('the most pressing first, one line for each kind of thing', () => {
    const { w } = busy();
    const got = kinds(w);
    expect(got).toEqual(['await', 'storm', 'hull', 'patron', 'favor']);
    expect(new Set(got).size).toBe(got.length);
    // what will cost the player if left comes before what is merely on offer, whatever else there is
    const all = nextUp(w);
    const lastWarn = Math.max(...all.map((n, i) => (n.tone === 'warn' ? i : -1)));
    const firstOffer = all.findIndex((n) => n.tone !== 'warn');
    expect(lastWarn).toBeLessThan(firstOffer);
    // a pledge the purse cannot keep is among them, above the hull and the Favour
    expect(setPledge(w, 'auremar', true)).toBe(true);
    setPurse(w, 0);
    expect(kinds(w)).toEqual(['await', 'storm', 'pledge', 'favor']);
  }, 30000);

  it('each line is a button that says where it leads; the card shows the first few and says how many more there are', () => {
    const { w, ships } = busy();
    const all = nextUp(w);
    const html = nextUpHtml(w);
    const buttons = html.match(/<button class="nudge[^>]*>/g)!;
    expect(buttons.length).toBe(all.length);
    all.forEach((n, i) => {
      expect(buttons[i]).toContain(`data-nudge="${n.kind}"`);
      if (n.ship) expect(buttons[i]).toContain(`data-ship="${n.ship}"`);
      if (n.port) expect(buttons[i]).toContain(`data-port="${n.port}"`);
      expect(buttons[i].includes('data-yard')).toBe(!!n.yard);
      if (n.tone) expect(buttons[i]).toContain(`class="nudge ${n.tone}"`);
    });
    expect(html).not.toContain(en['next.none']);
    // cut short: the first two, and a line for the rest
    const short = nextUpHtml(w, 2);
    expect(short.match(/<button class="nudge/g)!.length).toBe(2);
    expect(read(short)).toContain(`${all.length - 2} more — all of them are under “${en['away.open']}” below.`);
    expect(html).not.toContain('more — all of them');
    // the card that meets a returning player carries the first few, and the money for the next hull is always among them
    const from = markNow(w);
    w.t += 1;
    emit(w, { type: 'ev.stormDamage', tag: 'weather', weight: 2, ships: [ships[1].id], factions: [OWN_FACTION], pos: { ...ships[1].pos }, data: {} });
    const card = awayHtml(w, from);
    // (after the count of the days, before the list of events: in view on the smallest window too)
    const at = card.indexOf('<div class="away-next">');
    expect(at).toBeGreaterThan(card.indexOf('bk-away'));
    expect(card.indexOf(en['away.events'])).toBeGreaterThan(at);
    const onCard = card.slice(at, card.indexOf(en['away.events']));
    expect(onCard.match(/<button class="nudge/g)!.length).toBe(Math.min(NEXT.onCard, all.length));
    expect(onCard).toContain('data-nudge="hull"');
    expect(all.length).toBeGreaterThan(NEXT.onCard);
    expect(read(onCard)).toContain(`${all.length - NEXT.onCard} more — all of them`);
    // (the bar "towards the next ship" has given way: the purse can pay, and the line says so — from the very coin)
    expect(card).not.toContain(en['away.next']);
    setPurse(w, cheapestHull(w));
    expect(awayHtml(w, from)).not.toContain(en['away.next']);
    expect(kinds(w)).toContain('hull');
    setPurse(w, cheapestHull(w) - 1);
    expect(awayHtml(w, from)).toContain(en['away.next']);
    expect(kinds(w)).not.toContain('hull');
  }, 30000);

  it('the dock shows a small figure by the heading for what will cost the player if left — not for what is merely on offer', () => {
    const { w, ships } = busy();
    const warn = nextUp(w).filter((n) => n.tone === 'warn').length;
    expect(warn).toBe(2);
    expect(nextUp(w).length).toBeGreaterThan(warn);
    expect(nextBadgeHtml(w)).toBe('<i class="fd-todo" title="Needing a look: 2 (press for the list)" aria-label="Needing a look: 2 (press for the list)">2</i>');
    const dock = fleetDockHtml(w, null);
    expect(dock).toContain(`${en['own.dock.title']}${nextBadgeHtml(w)}</b>`);
    // (the figure sits in the heading that opens the page of the player's ships)
    expect(dock.slice(0, dock.indexOf('fd-todo'))).toContain(`data-sel="faction:${OWN_FACTION}"`);
    expect(dock.slice(0, dock.indexOf('fd-todo'))).not.toContain('fd-ship');
    // seen to: the figure goes, though Favour and the hull are still on offer
    setAuto(w, ships[0].id, true);
    w.cells = [];
    expect(kinds(w)).toContain('favor');
    expect(kinds(w)).toContain('hull');
    expect(nextBadgeHtml(w)).toBe('');
    expect(fleetDockHtml(w, null)).not.toContain('fd-todo');
    const fresh = createWorld(5);
    fresh.player.favor = 100;
    expect(fleetDockHtml(fresh, null)).not.toContain('fd-todo');
  }, 30000);

  it('a name the player typed is written as text, not as markup', () => {
    const { w, ships } = quiet(2);
    ships[0].name = { en: 'Salt & "Vinegar"', ko: '소금 & "식초"' };
    setAuto(w, ships[0].id, false);
    const html = nextUpHtml(w);
    expect(html).toContain('Salt &amp; &quot;Vinegar&quot; is waiting');
    expect(html).not.toContain('Salt & "Vinegar"');
  });

  it('every line reads as a sentence in both languages: no key, no empty place left', () => {
    const { w } = busy();
    const raw = /\{\w+\}|\[[^\]]*\/[^\]]*\]|(?:next|flag|own|deed|patron)\.[a-z]+[.\w]*/i;
    for (const lang of ['en', 'ko'] as const) {
      setLang(lang);
      bindWorld(w);
      const all = nextUp(w);
      expect(all.length).toBeGreaterThanOrEqual(5);
      for (const n of all) expect(say(n, lang), n.key).toBeTruthy();
      const text = read(nextUpHtml(w));
      expect(text).not.toMatch(raw);
      expect(text).toContain((lang === 'ko' ? ko : en)['next.title']);
    }
    setLang('ko');
    const text = read(nextUpHtml(w));
    // (particles are chosen by the word before them)
    expect(text).toMatch(/에서 지시를 기다립니다\./);
    expect(text).toContain('곧 폭풍을 만날 듯합니다. 은총 15의 ‘축복 내리기’를 쓰면 폭풍의 타격이 대부분 비껴갑니다.');
    expect(text).toContain('‘시세 알려 주기’를 쓸 수 있습니다.');
    setLang('en');
  }, 30000);

  it('every sentence it can say is in both dictionaries (the ones a busy world happens not to say, too)', () => {
    const src = readFileSync(new URL('../src/ui/nextup.ts', import.meta.url), 'utf8');
    const keys = new Set<string>();
    for (const m of src.matchAll(/'((?:next|flag\.next)\.[a-z.]+)'/g)) keys.add(m[1]);
    // (keys put together from parts)
    for (const k of ['next.debt', 'next.debt.more', 'next.debt.thin', 'next.debt.thin.more', 'next.debt.hound', 'next.debt.thin.hound']) keys.add(k);
    expect(keys.size).toBeGreaterThanOrEqual(20);
    for (const k of keys) {
      expect(en[k], k).toBeTruthy();
      expect(ko[k], k).toBeTruthy();
    }
    // …and nothing in the dictionaries is left over from a line that is no longer said
    for (const k of Object.keys(en)) if (/^(next\.|flag\.next\.)/.test(k)) expect(keys.has(k), k).toBe(true);
  });

  it('the harbour a line about a hull leads to has a yard: where a ship lies, else a ship’s home, else a home of the flag’s house — never the pirates’ anchorage', () => {
    const haven = Object.values(PORT).find((p) => p.kind === 'haven')!.id;
    const { w, ships } = quiet(2);
    // where a ship lies — also when that is not her home
    ships[0].portId = 'saffron';
    expect(yardPort(w)).toBe('saffron');
    // …but not the pirates' anchorage: the other ship's harbour then
    ships[0].portId = haven;
    expect(yardPort(w)).toBe(ships[1].portId);
    // every ship at sea: the home of the first
    for (const s of ships) { s.state = 'sailing'; s.portId = null; }
    expect(yardPort(w)).toBe(ships[0].homePortId);
    // (…whichever harbour that is: not the great harbour by default)
    ships[0].homePortId = 'wren';
    expect(yardPort(w)).toBe('wren');
    // no ship at all: a home of the house whose flag the player flies (each house's own), else the great harbour
    const lone = createWorld(7);
    advance(lone, 24);
    expect(yardPort(lone)).toBe('auremar');
    const seen = new Set<string>();
    for (const house of ['saffron', 'lowwater', 'freesails']) {
      const x = createWorld(7);
      expect(joinHouse(x, house)).toBe(true);
      const home = yardPort(x);
      expect(houseHomes(house)).toContain(home);
      expect(canLaunch(x, home, 'gold').why).not.toBe('own.badPort');
      seen.add(home);
    }
    expect(seen.size).toBeGreaterThan(1);
  });
});
