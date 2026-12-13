// The two blessings (the owner's direction, item G): Favour tells a captain the prices, or blesses a ship so
// that sudden misfortune mostly passes it by. A blessing does not mend a bad bargain, does not turn pirates
// away, and adds no speed and mends no timber.
import { readFileSync, readdirSync } from 'node:fs';
import { join } from 'node:path';
import { afterEach, describe, expect, it } from 'vitest';
import { BOON, CALMED, FAVOR_DAILY, blessed, informed, turnsAside } from '../src/sim/boon';
import { resolveRaid } from '../src/sim/combat';
import { dailyCrews } from '../src/sim/crew';
import { GOOD_IDS, OWN_FACTION, PORT, openPorts } from '../src/sim/data';
import { dailyPetitions } from '../src/sim/incidents';
import { believedPrice } from '../src/sim/merchants';
import { DEEDS, canDeed, doDeed } from '../src/sim/player';
import { rand } from '../src/sim/rng';
import { currentSpeed } from '../src/sim/sailing';
import { deserialize, serialize } from '../src/sim/save';
import { advance } from '../src/sim/sim';
import { spawnCell } from '../src/sim/weather';
import { SAVE_VERSION, createWorld } from '../src/sim/world';
import { fleetDockHtml, newFleetUi, ownBoonHtml } from '../src/ui/fleet';
import { bindWorld, eventHtml, setLang } from '../src/ui/i18n';
import { inspectorHtml } from '../src/ui/inspector';
import { en } from '../src/ui/lang/en';
import { ko } from '../src/ui/lang/ko';
import { applyStrategy } from '../src/sim/fleet';
import { grantShip } from '../scripts/grant';
import type { Ship, World } from '../src/sim/types';

/** a world with one of the player's ships afloat (at Auremar) and Favour to spend */
function afloat(seed = 3): { w: World; s: Ship } {
  const w = createWorld(seed);
  advance(w, 24 * 2);
  const s = grantShip(w, 'auremar')!;
  w.player.favor = 100;
  return { w, s };
}
const twin = (w: World) => deserialize(serialize(w))!;
/** a nameless storm's blow on a blessed ship, turned aside for certain */
function turnsAsideAlways(w: World, s: Ship): boolean {
  const spare = BOON.blessing.spare;
  BOON.blessing.spare = 1;
  try { return turnsAside(w, s, 'storm'); } finally { BOON.blessing.spare = spare; }
}
const read = (html: string) => html.replace(/<[^>]*>/g, '');
const raw = /\{\w+\}|(?:ev|own|why|deed)\.[a-z]+[.\w]*/i;

/** hold a ship in the eye of a storm for so many hours; returns the timber it lost (the hull is made whole every hour) */
function inStorm(w: World, s: Ship, hours: number): number {
  w.cells = [];
  const at = { x: PORT.auremar.dock.x + 60, y: PORT.auremar.dock.y + 60 };
  const cell = spawnCell(w, 'storm', at, 1);
  cell.vel = { x: 0, y: 0 };
  cell.dieT = w.t + hours + 10;
  let lost = 0;
  for (let h = 0; h < hours; h++) {
    s.state = 'sailing';
    s.portId = null;
    s.pos = { ...at };
    s.path = [];
    s.busyUntil = w.t + 99;
    cell.pos = { ...at }; // (the storm stays where it is, at its full strength)
    cell.intensity = 1;
    const before = (s.hull = 100);
    advance(w, 1);
    if (!s.alive) break;
    lost += before - s.hull;
  }
  return lost;
}

afterEach(() => setLang('ko'));

describe('the two blessings', () => {
  it('each costs what it says, lasts as long as it says, and cannot be given twice over', () => {
    const { w, s } = afloat();
    expect(DEEDS.bless.cost).toBe(BOON.blessing.cost);
    expect(DEEDS.whisper.cost).toBe(BOON.tidings.cost);
    expect(blessed(w, s)).toBe(false);
    expect(informed(w, s)).toBe(false);

    expect(doDeed(w, 'bless', s.id)).toBe(true);
    expect(w.player.favor).toBe(100 - BOON.blessing.cost);
    expect(s.blessedUntil).toBeCloseTo(w.t + 24 * BOON.blessing.days, 6);
    expect(canDeed(w, 'bless', s.id)).toEqual({ ok: false, why: 'deed.already' });

    expect(doDeed(w, 'whisper', s.id)).toBe(true);
    expect(w.player.favor).toBe(100 - BOON.blessing.cost - BOON.tidings.cost);
    expect(s.insightUntil).toBeCloseTo(w.t + 24 * BOON.tidings.days, 6);
    expect(canDeed(w, 'whisper', s.id)).toEqual({ ok: false, why: 'deed.already' });

    // both run out, and can then be given again
    advance(w, 24 * BOON.tidings.days + 1);
    expect(informed(w, s)).toBe(false);
    expect(blessed(w, s)).toBe(BOON.blessing.days > BOON.tidings.days);
    advance(w, 24 * Math.max(0, BOON.blessing.days - BOON.tidings.days));
    expect(blessed(w, s)).toBe(false);
    w.player.favor = 100;
    expect(canDeed(w, 'bless', s.id).ok).toBe(true);
    expect(canDeed(w, 'whisper', s.id).ok).toBe(true);

    // without the Favour, neither
    w.player.favor = Math.min(BOON.blessing.cost, BOON.tidings.cost) - 1;
    expect(canDeed(w, 'bless', s.id)).toEqual({ ok: false, why: 'deed.noFavor' });
    expect(canDeed(w, 'whisper', s.id)).toEqual({ ok: false, why: 'deed.noFavor' });
    // (and a blessing can be afforded out of what gathers by itself)
    expect(FAVOR_DAILY * BOON.blessing.days).toBeGreaterThan(BOON.blessing.cost);
  });

  it('a blessing mends nothing, lifts no spirits and adds no speed', () => {
    const { w, s } = afloat();
    s.hull = 40;
    s.morale = 0.3;
    s.state = 'sailing';
    s.portId = null;
    s.pos = { x: PORT.auremar.dock.x + 80, y: PORT.auremar.dock.y + 80 };
    w.cells = [];
    const before = currentSpeed(w, s);
    expect(doDeed(w, 'bless', s.id)).toBe(true);
    expect(s.hull).toBe(40);
    expect(s.morale).toBe(0.3);
    expect(currentSpeed(w, s)).toBe(before);
  });

  it('a storm’s blows mostly pass a blessed ship by — and the ship keeps count', () => {
    const hurt = (bless: boolean) => {
      const { w, s } = afloat(7);
      s.captain.traits.cunning = 0.5;
      if (bless) s.blessedUntil = w.t + 9999;
      const lost = inStorm(w, s, 120);
      return { w, s, lost };
    };
    const plain = hurt(false);
    const blest = hurt(true);
    expect(plain.lost).toBeGreaterThan(80);
    expect(plain.s.spared).toBe(0);
    // seven blows in ten are turned aside (with room for the luck of five days)
    expect(blest.lost).toBeLessThan(plain.lost * 0.55);
    expect(blest.lost).toBeGreaterThan(0); // (a blessing is not a charm against every blow)
    expect(blest.s.spared).toBeGreaterThan(6);
    // told in the chronicle at most once a day, however many blows were turned aside
    const tales = blest.w.chronicle.filter((e) => e.type === 'ev.luck.storm' && e.ships?.[0] === blest.s.id);
    expect(tales.length).toBeGreaterThan(0);
    expect(tales.length).toBeLessThanOrEqual(5);
    for (let i = 1; i < tales.length; i++) expect(tales[i].t - tales[i - 1].t).toBeGreaterThanOrEqual(24);
    expect(plain.w.chronicle.some((e) => e.type === 'ev.luck.storm')).toBe(false);
  });

  it('a blessed crew mostly stays aboard when spirits are at their lowest', () => {
    const run = (bless: boolean) => {
      const { w, s } = afloat(5);
      if (bless) s.blessedUntil = w.t + 99999;
      let left = 0;
      for (let d = 0; d < 400; d++) {
        s.morale = 0.05;
        s.gold = 5000;
        s.crew = s.maxCrew;
        const before = s.crew;
        dailyCrews(w);
        if (!s.alive) break;
        if (s.crew < before) left++;
      }
      return { left, s };
    };
    const plain = run(false);
    const blest = run(true);
    expect(plain.left).toBeGreaterThan(50); // (about one day in five)
    expect(blest.left).toBeLessThan(plain.left * 0.55);
    expect(blest.left).toBeGreaterThan(0);
    expect(blest.s.spared).toBeGreaterThan(blest.left);
    expect(plain.s.spared).toBe(0);
    // a crew of four or fewer has nobody to lose: nothing is counted as turned aside
    const { w, s } = afloat(5);
    s.blessedUntil = w.t + 99999;
    s.captain.traits.honor = 0.9;
    for (let d = 0; d < 200; d++) { s.morale = 0.05; s.gold = 5000; s.crew = 4; dailyCrews(w); }
    expect(s.spared).toBe(0);
  });

  it('a blessing does not weigh in a fight: pirates deal with a blessed ship as with any other', () => {
    const { w, s } = afloat(9);
    const pirate = w.ships.find((x) => x.alive && x.kind === 'pirate')!;
    // an even match far from anyone's help, with a captain who stands and fights
    const at = { x: PORT.auremar.dock.x + 300, y: PORT.auremar.dock.y + 300 };
    for (const o of w.ships) if (o !== s && o !== pirate) o.state = 'docked';
    s.captain.traits.bold = 1;
    s.crew = pirate.crew;
    s.arms = pirate.arms;
    s.morale = pirate.morale;
    s.hull = pirate.hull = 100;
    s.state = 'sailing';
    s.portId = null;
    s.pos = { ...at };
    s.cargo = { grain: 40 };
    s.gold = 800;
    pirate.state = 'hunting';
    pirate.portId = null;
    pirate.pos = { x: at.x + 5, y: at.y };
    let fights = 0;
    for (let k = 0; k < 40; k++) {
      rand(w); // another throw of the dice each time
      const a = twin(w);
      const b = twin(w);
      const [sa, pa] = [a.ships.find((x) => x.id === s.id)!, a.ships.find((x) => x.id === pirate.id)!];
      const [sb, pb] = [b.ships.find((x) => x.id === s.id)!, b.ships.find((x) => x.id === pirate.id)!];
      sb.blessedUntil = b.t + 999;
      resolveRaid(a, pa, sa);
      resolveRaid(b, pb, sb);
      const told = (x: World) => x.chronicle[x.chronicle.length - 1].type;
      expect(told(b)).toBe(told(a));
      expect(sb.gold).toBe(sa.gold);
      expect(sb.hull).toBe(sa.hull);
      expect(sb.crew).toBe(sa.crew);
      expect(pb.gold).toBe(pa.gold);
      expect(sb.spared).toBe(0);
      if (['ev.raidWon', 'ev.raidRepelled', 'ev.sunk.raid', 'ev.sunk.fight'].includes(told(a))) fights++;
    }
    expect(fights).toBeGreaterThan(20); // (the test is of fights, not of ships that strike their colours)
  });

  it('tidings: for those days the captain knows every market as it stands, then goes by harbour talk again', () => {
    const { w, s } = afloat();
    advance(w, 24 * 6);
    const ports = openPorts(w).filter((p) => p.id !== s.portId);
    // the harbour talk the captain has is days old; the markets have moved since
    for (const p of ports) for (const g of GOOD_IDS) w.ports[p.id].price[g] *= 1.37;
    const off = (x: Ship) => ports.reduce((a, p) => a + GOOD_IDS.reduce((b, g) => b + Math.abs(believedPrice(w, x, p.id, g).p - w.ports[p.id].price[g]), 0), 0);
    expect(off(s)).toBeGreaterThan(100);
    expect(doDeed(w, 'whisper', s.id)).toBe(true);
    expect(off(s)).toBe(0);
    for (const p of ports) expect(believedPrice(w, s, p.id, 'grain').age).toBe(0);
    // it is knowledge of the moment: when it has run out the captain is back to what the harbours say
    s.insightUntil = w.t - 1;
    expect(off(s)).toBeGreaterThan(100);
  });

  it('a blow that is turned aside leaves no mark at all: no timber lost, no trip spoiled', () => {
    const spare = BOON.blessing.spare;
    try {
      BOON.blessing.spare = 1; // (every blow turned aside, to see that nothing of a blow is left)
      const { w, s } = afloat(7);
      s.blessedUntil = w.t + 9999;
      s.merchant!.trip = { from: 'auremar', to: 'tidewick', startT: w.t, expected: 0, spent: 0, goods: {}, incident: false };
      expect(inStorm(w, s, 20)).toBe(0);
      expect(s.spared).toBeGreaterThan(0);
      expect(s.stormHurt).toBe(0);
      expect(s.merchant!.trip?.incident ?? false).toBe(false);
    } finally {
      BOON.blessing.spare = spare;
    }
  });

  it('a mutiny, too, mostly passes a blessed ship by — and the trouble turned aside is over, not put off', () => {
    const run = (bless: boolean) => {
      const { w, s } = afloat(5);
      applyStrategy(s, 'daring'); // (a captain of little honour: the only kind a crew turns out)
      if (bless) s.blessedUntil = w.t + 99999;
      let mutinies = 0;
      for (let d = 0; d < 600; d++) {
        s.morale = 0.05;
        s.gold = 5000;
        s.crew = 4; // (nobody to desert: what happens now is a mutiny or nothing)
        const captain = s.captain.name.en;
        dailyCrews(w);
        if (!s.alive) break;
        if (s.captain.name.en !== captain) mutinies++;
      }
      return { mutinies, s };
    };
    const plain = run(false);
    const blest = run(true);
    expect(plain.mutinies).toBeGreaterThan(25); // (about one day in eleven)
    expect(blest.mutinies).toBeLessThan(plain.mutinies * 0.6);
    expect(blest.s.spared).toBeGreaterThan(blest.mutinies);
    // once turned aside the muttering is over: spirits are back above the mark, and the next morning counts nothing
    const { w, s } = afloat(5);
    s.blessedUntil = w.t + 99999;
    for (let d = 0; d < 400 && !s.spared; d++) { s.morale = 0.05; s.gold = 5000; s.crew = s.maxCrew; dailyCrews(w); }
    expect(s.spared).toBe(1);
    expect(s.morale).toBeGreaterThanOrEqual(CALMED);
    const crew = s.crew;
    for (let d = 0; d < 30; d++) { s.gold = 5000; s.morale = Math.max(s.morale, CALMED); dailyCrews(w); }
    expect(s.spared).toBe(1);
    expect(s.crew).toBe(crew);
  });

  it('nothing else in the simulation looks at a blessing: not the pirates, not the market, not the sails', () => {
    // (what a blessing does is decided in boon.ts alone; the deed sets it, the petition skips ships that have one)
    const allowed = new Set(['boon.ts', 'player.ts', 'incidents.ts', 'types.ts', 'world.ts']);
    const dir = join(__dirname, '..', 'src', 'sim');
    const readers = readdirSync(dir).filter((f) => f.endsWith('.ts') && readFileSync(join(dir, f), 'utf8').includes('blessedUntil'));
    expect(readers.filter((f) => !allowed.has(f))).toEqual([]);
    expect(readers).toContain('boon.ts');
    // and a blessed captain reckons prices exactly as before
    const { w, s } = afloat();
    advance(w, 24 * 4);
    const ports = openPorts(w).filter((p) => p.id !== s.portId);
    const before = ports.map((p) => GOOD_IDS.map((g) => believedPrice(w, s, p.id, g).p));
    s.blessedUntil = w.t + 999;
    expect(ports.map((p) => GOOD_IDS.map((g) => believedPrice(w, s, p.id, g).p))).toEqual(before);
  });

  it('turns nothing aside from a ship that is not blessed, and throws no dice for it', () => {
    const { w, s } = afloat();
    const dice = w.rng;
    expect(turnsAside(w, s, 'storm')).toBe(false);
    expect(turnsAside(w, s, 'crew')).toBe(false);
    expect(w.rng).toBe(dice);
    expect(s.spared).toBe(0);
  });

  it('the petition of a captain in trouble asks the price of a blessing', () => {
    const w = createWorld(4);
    for (const s of w.ships) if (s.kind === 'merchant') { s.gold = 10; s.captain.traits.honor = 0.9; }
    for (let k = 0; k < 400 && !w.petitions.some((p) => p.type === 'pet.captain'); k++) { w.petitions = []; dailyPetitions(w); }
    const pet = w.petitions.find((p) => p.type === 'pet.captain')!;
    expect(pet).toBeTruthy();
    expect(pet.choices.find((c) => c.key === 'bless')!.cost).toBe(BOON.blessing.cost);
    // a ship already under a blessing does not ask for one
    for (const s of w.ships) s.blessedUntil = w.t + 999;
    for (let k = 0; k < 300; k++) { w.petitions = []; dailyPetitions(w); expect(w.petitions.some((p) => p.type === 'pet.captain')).toBe(false); }
  });

  it('reads a save from before the count of misfortunes turned aside (version 9); a blessing still running goes on', () => {
    const { w, s } = afloat(9);
    advance(w, 24 * 3);
    const old = JSON.parse(serialize(w));
    old.version = 9;
    for (const x of old.ships) { delete x.spared; delete x.sparedT; }
    old.ships.find((x: Ship) => x.id === s.id).blessedUntil = old.t + 48;
    // (a petition still waiting, at the old price of a blessing)
    old.petitions = [{ id: 1, type: 'pet.captain', shipId: s.id, data: {}, bornT: old.t, expiresT: old.t + 48, choices: [{ key: 'bless', cost: 10 }, { key: 'decline', cost: 0 }] }];
    const up = deserialize(JSON.stringify(old))!;
    expect(up.petitions[0].choices.map((c) => c.cost)).toEqual([BOON.blessing.cost, 0]);
    expect(up.version).toBe(SAVE_VERSION);
    for (const x of up.ships) { expect(x.spared).toBe(0); expect(Number.isFinite(x.sparedT)).toBe(true); }
    const mine = up.ships.find((x) => x.id === s.id)!;
    expect(blessed(up, mine)).toBe(true);
    expect(inStorm(up, mine, 20)).toBeGreaterThanOrEqual(0);
    expect(mine.spared).toBeGreaterThan(0);
    // and what is counted survives a save
    expect(twin(up).ships.find((x) => x.id === s.id)!.spared).toBe(mine.spared);
  });
});

describe('the two blessings in the interface', () => {
  const btn = (html: string, deed: string) => new RegExp(`<button class="deed(?: boon(?: on)?)?" data-deed="${deed}" data-target="([^"]+)"( disabled)?[^>]*>[^]*?</button>`).exec(html);

  it('the panel of one of the player’s ships opens with them: what each costs, what it does, how long it has left', () => {
    for (const [lang, dict] of [['ko', ko], ['en', en]] as const) {
      setLang(lang);
      const { w, s } = afloat();
      const panel = inspectorHtml(w, { kind: 'ship', id: s.id }, false, newFleetUi());
      // the block comes before the orders, and the old row of deeds is not shown beside it
      expect(panel.indexOf('blk-boon')).toBeGreaterThan(0);
      expect(panel.indexOf('blk-boon')).toBeLessThan(panel.indexOf('blk-orders'));
      expect(panel).not.toContain('blk-deeds');
      expect(panel).toContain(dict['own.boon']);
      for (const [deed, cost] of [['whisper', BOON.tidings.cost], ['bless', BOON.blessing.cost]] as const) {
        const b = btn(panel, deed)!;
        expect(b[1]).toBe(s.id);
        expect(b[2]).toBeUndefined();
        expect(read(b[0])).toContain(dict['deed.' + deed]);
        expect(read(b[0])).toContain(String(cost));
      }
      const block = ownBoonHtml(w, s);
      expect(read(block)).not.toMatch(raw);
      // each gift is one box, and the box is the button: its name, its price and what it does (in words, with its
      // days) are all inside the one thing that is pressed — nothing about a gift is written outside its own box
      const says = {
        whisper: dict['deed.whisper.tip'].replace('{days}', String(BOON.tidings.days)),
        bless: dict['deed.bless.tip'].replace('{days}', String(BOON.blessing.days)).replace('{tenths}', String(Math.round(BOON.blessing.spare * 10))),
      };
      for (const deed of ['whisper', 'bless'] as const) {
        const inside = read(btn(block, deed)![0]);
        expect(inside).toContain(dict['deed.' + deed]);
        expect(inside).toContain(says[deed]);
        expect(inside).not.toContain(says[deed === 'bless' ? 'whisper' : 'bless']);
        // (no tooltip stands in for the words: a box says everything on its face)
        expect(btn(block, deed)![0]).not.toContain('title=');
      }
      const outside = read(block.replace(/<button[^]*?<\/button>/g, ''));
      expect(outside).not.toContain(says.whisper);
      expect(outside).not.toContain(says.bless);
      expect((block.match(/<button /g) ?? []).length).toBe(2);
      expect(read(block)).toContain(String(FAVOR_DAILY));
      expect(block).not.toContain('boon on');
      expect(block).not.toContain('boon-state');
      expect(block).not.toContain('boon-why');

      // once given: the button rests, and the line says how much longer
      doDeed(w, 'bless', s.id);
      doDeed(w, 'whisper', s.id);
      const on = ownBoonHtml(w, s);
      expect(btn(on, 'bless')![2]).toBe(' disabled');
      expect(btn(on, 'whisper')![2]).toBe(' disabled');
      expect((on.match(/class="deed boon on"/g) ?? []).length).toBe(2);
      const days = (n: number) => dict['own.boon.days'].replace('{n}', String(n));
      // (how much longer it runs is said inside the box it belongs to, beside what the gift does)
      expect(read(btn(on, 'bless')![0])).toContain(dict['own.boon.blessed'].replace('{left}', days(BOON.blessing.days)));
      expect(read(btn(on, 'whisper')![0])).toContain(dict['own.boon.told'].replace('{left}', days(BOON.tidings.days)));
      expect(read(btn(on, 'bless')![0])).toContain(says.bless);
      expect(on).not.toContain('boon-why');
      // the last day is counted in hours
      advance(w, 24 * BOON.tidings.days - 5);
      expect(read(ownBoonHtml(w, s))).toContain(dict['own.boon.told'].replace('{left}', dict['own.boon.hours'].replace('{n}', '5')));
      expect(read(ownBoonHtml(w, s))).not.toMatch(raw);
    }
  });

  it('says what the blessings have turned aside, once they have', () => {
    setLang('en');
    const { w, s } = afloat();
    expect(read(ownBoonHtml(w, s))).not.toContain('turned aside');
    s.spared = 4;
    expect(read(ownBoonHtml(w, s))).toContain(en['own.boon.spared'].replace('{n}', '4'));
  });

  it('with too little Favour the buttons rest and say why', () => {
    setLang('en');
    const { w, s } = afloat();
    w.player.favor = 0;
    const block = ownBoonHtml(w, s);
    for (const [deed, cost] of [['whisper', BOON.tidings.cost], ['bless', BOON.blessing.cost]] as const) {
      expect(btn(block, deed)![2]).toBe(' disabled');
      // the box itself says how much is wanting and when more comes
      expect(read(btn(block, deed)![0])).toContain(en['own.boon.short'].replace('{n}', String(cost)).replace('{daily}', String(FAVOR_DAILY)));
    }
    // enough for the cheaper gift only: that box wakes, the other says what is still wanting
    w.player.favor = BOON.blessing.cost + 0.4;
    const some = ownBoonHtml(w, s);
    expect(btn(some, 'bless')![2]).toBeUndefined();
    expect(btn(some, 'bless')![0]).not.toContain('boon-why');
    expect(read(btn(some, 'whisper')![0])).toContain(en['own.boon.short'].replace('{n}', String(Math.ceil(BOON.tidings.cost - BOON.blessing.cost - 0.4))).replace('{daily}', String(FAVOR_DAILY)));
    // a gift that is already running says how long it has left, not that Favour is short
    w.player.favor = BOON.tidings.cost;
    doDeed(w, 'whisper', s.id);
    expect(w.player.favor).toBe(0);
    const told = btn(ownBoonHtml(w, s), 'whisper')![0];
    expect(told).toContain('boon-state');
    expect(told).not.toContain('boon-why');
  });

  it('the fleet list marks a ship that is under a blessing or has been told the prices', () => {
    const { w, s } = afloat();
    expect(fleetDockHtml(w, null)).not.toContain('fd-boon');
    doDeed(w, 'whisper', s.id);
    expect(fleetDockHtml(w, null)).toContain('fd-boon');
    s.insightUntil = 0;
    expect(fleetDockHtml(w, null)).not.toContain('fd-boon');
    doDeed(w, 'bless', s.id);
    expect(fleetDockHtml(w, null)).toContain('fd-boon');
  });

  it('other merchants still show the row of deeds, with the two blessings at their new price', () => {
    setLang('en');
    const { w } = afloat();
    const other = w.ships.find((x) => x.alive && x.kind === 'merchant' && !x.own)!;
    const panel = inspectorHtml(w, { kind: 'ship', id: other.id }, false, newFleetUi());
    expect(panel).toContain('blk-deeds');
    expect(panel).not.toContain('blk-boon');
    expect(read(btn(panel, 'bless')![0])).toContain(String(BOON.blessing.cost));
    expect(read(btn(panel, 'whisper')![0])).toContain(String(BOON.tidings.cost));
    expect(btn(panel, 'bless')![0]).not.toMatch(/\{\w+\}/);
  });

  it('tells of a misfortune turned aside in whole sentences, in both languages', () => {
    const { w, s } = afloat(7);
    s.blessedUntil = w.t + 9999;
    inStorm(w, s, 30);
    s.morale = 0.05;
    s.sparedT = -999;
    for (let d = 0; d < 60 && !w.chronicle.some((e) => e.type === 'ev.luck.crew'); d++) { s.morale = 0.05; s.gold = 5000; s.crew = s.maxCrew; s.sparedT = -999; dailyCrews(w); }
    // a storm without a name is told as a squall, with no empty quotation marks
    s.sparedT = -999;
    expect(turnsAsideAlways(w, s)).toBe(true);
    for (const type of ['ev.luck.storm', 'ev.luck.crew', 'ev.luck.squall']) {
      const e = w.chronicle.find((x) => x.type === type)!;
      expect(e).toBeTruthy();
      expect(e.weight).toBe(1); // (a line in the chronicle, never a banner)
      expect(e.factions).toContain(OWN_FACTION);
      bindWorld(w);
      for (const lang of ['ko', 'en'] as const) {
        setLang(lang);
        const line = read(eventHtml(e));
        expect(line).not.toMatch(raw);
        expect(line).toContain(s.name[lang]);
        expect(line).not.toMatch(/‘’|''|undefined/);
      }
    }
  });
});
