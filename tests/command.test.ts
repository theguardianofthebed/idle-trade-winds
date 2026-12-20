// The one gate everything the player does goes through (src/sim/command.ts): what is not a command is refused,
// a refusal leaves the world as it was, the gate never throws, the same commands make the same world again, and
// the screen reaches the world no other way.
import { readFileSync, readdirSync, statSync } from 'node:fs';
import { join } from 'node:path';
import { describe, expect, it } from 'vitest';
import { BAD, COMMAND_KINDS, isCommand, issue, replay, type Command, type CommandKind, type Stamped } from '../src/sim/command';
import { OWN_FACTION } from '../src/sim/data';
import { flagHouse } from '../src/sim/flag';
import { DEEDS } from '../src/sim/player';
import { launchCost, ownShips, purse } from '../src/sim/fleet';
import { patronStep } from '../src/sim/patron';
import { grantShip } from '../scripts/grant';
import { serialize } from '../src/sim/save';
import { advance, TICK } from '../src/sim/sim';
import { createWorld } from '../src/sim/world';
import type { Ship, World } from '../src/sim/types';

function sea(ships: number, seed = 11): { w: World; mine: Ship[] } {
  const w = createWorld(seed);
  advance(w, 24 * 2);
  const mine: Ship[] = [];
  for (let i = 0; i < ships; i++) mine.push(grantShip(w, 'auremar')!);
  expect(mine.every(Boolean)).toBe(true);
  return { w, mine };
}

/** one well-formed command of every kind, for this world */
function samples(w: World, a: Ship, b: Ship): Record<CommandKind, Command> {
  return {
    deed: { do: 'deed', deed: 'bless', target: a.id },
    petition: { do: 'petition', id: 1, choice: 'decline' },
    launch: { do: 'launch', port: 'auremar', pay: 'gold', design: 'trader', strategy: 'steady' },
    retire: { do: 'retire', ship: b.id },
    strategy: { do: 'strategy', ship: a.id, strategy: 'daring' },
    dial: { do: 'dial', ship: a.id, dial: 'greed', value: 0.2 },
    rule: { do: 'rule', ship: a.id, rule: 'shunDanger', on: true },
    like: { do: 'like', ship: b.id, from: a.id },
    auto: { do: 'auto', ship: a.id, on: false },
    sail: { do: 'sail', ship: a.id, port: 'corran', load: true },
    hold: { do: 'hold', ship: b.id },
    cancel: { do: 'cancel', ship: b.id },
    nameShip: { do: 'nameShip', ship: a.id, name: 'Morning Star' },
    nameCaptain: { do: 'nameCaptain', ship: a.id, name: 'Ilse' },
    face: { do: 'face', ship: a.id, face: 7 },
    sponsor: { do: 'sponsor', port: 'auremar' },
    pledge: { do: 'pledge', port: 'auremar', on: true },
    join: { do: 'join', house: Object.keys(w.factions).find((f) => issue(structuredClone(w), { do: 'join', house: f }).ok) ?? '' },
    found: { do: 'found', name: 'The Lanterns' },
    nameFleet: { do: 'nameFleet', name: 'The Late Lanterns' },
  };
}

/** a small generator of its own, so that the test throws the same junk every time */
function dice(seed: number) {
  let x = seed >>> 0;
  const next = () => { x = (Math.imul(x, 1664525) + 1013904223) >>> 0; return x / 4294967296; };
  return { next, pick: <T>(list: readonly T[]): T => list[Math.floor(next() * list.length)] };
}

describe('the command gate', () => {
  it('knows a command from what is not one', () => {
    const { w, mine: [a, b] } = sea(2);
    const ok = samples(w, a, b);
    expect(Object.keys(ok).sort()).toEqual([...COMMAND_KINDS].sort());
    for (const k of COMMAND_KINDS) expect(isCommand(ok[k]), k).toBe(true);
    // (and a command is plain JSON: written down and read back, it is the same command)
    for (const k of COMMAND_KINDS) expect(JSON.parse(JSON.stringify(ok[k]))).toEqual(ok[k]);
    for (const junk of [null, undefined, 0, 'launch', [], {}, { do: 'sink' }, { do: 'constructor' }, { do: '__proto__' }, [{ do: 'hold', ship: a.id }], { do: 'hold' }, { do: 'hold', ship: 5 },
      { do: 'dial', ship: a.id, dial: 'cunning', value: 1 }, { do: 'dial', ship: a.id, dial: 'greed', value: NaN }, { do: 'dial', ship: a.id, dial: 'greed', value: '0.5' },
      { do: 'rule', ship: a.id, rule: 'toString', on: true }, { do: 'rule', ship: a.id, rule: 'refit', on: 1 }, { do: 'strategy', ship: a.id, strategy: 'constructor' },
      { do: 'launch', port: 'auremar', pay: 'credit' }, { do: 'launch', port: 'auremar', pay: 'gold', design: 'galleon' }, { do: 'launch', port: '__proto__', pay: 'gold' },
      { do: 'sponsor', port: 'constructor' }, { do: 'deed', deed: 'smite', target: a.id }, { do: 'deed', deed: 'relief', target: 'toString' }, { do: 'join', house: 'hasOwnProperty' },
      { do: 'face', ship: a.id, face: 1.5 }, { do: 'nameShip', ship: a.id, name: 'x'.repeat(500) }, { do: 'petition', id: '1', choice: 'decline' }]) {
      expect(isCommand(junk), JSON.stringify(junk)).toBe(false);
      const before = serialize(w);
      expect(issue(w, junk)).toEqual({ ok: false, why: BAD });
      expect(serialize(w)).toBe(before);
    }
  });

  it('carries out one of every kind', () => {
    const { w, mine: [a, b] } = sea(3);
    const c = samples(w, a, b);
    const did = new Set<CommandKind>();
    const go = (cmd: Command) => { const out = issue(w, cmd); expect(out.ok, `${cmd.do}: ${out.why}`).toBe(true); did.add(cmd.do); return out; };

    go(c.strategy);
    expect(a.own!.strategy).toBe('daring');
    go(c.dial);
    expect(a.captain.traits.greed).toBe(0.2);
    go(c.rule);
    expect(a.own!.rules.shunDanger).toBe(true);
    go(c.like);
    expect(b.captain.traits.greed).toBe(0.2);
    expect(b.own!.rules.shunDanger).toBe(true);
    go(c.auto);
    expect(a.own!.auto).toBe(false);
    go(c.nameShip);
    expect(a.name.ko).toBe('Morning Star');
    go(c.nameCaptain);
    expect(a.captain.name.en).toBe('Ilse');
    go(c.face);
    expect(a.captain.face).toBe(7);
    go(c.hold);
    expect(b.own!.order?.kind).toBe('hold');
    go(c.cancel);
    expect(b.own!.order).toBeNull();
    go(c.sail);
    expect(a.own!.order).toMatchObject({ kind: 'sail', port: 'corran' });

    w.player.favor = w.player.favorMax;
    go(c.deed);
    expect(a.blessedUntil).toBeGreaterThan(w.t);
    w.petitions.push({ id: 1, type: 'pet.storm', waterId: Object.keys(w.waters)[0], data: {}, choices: [{ key: 'decline', cost: 0 }], bornT: w.t, expiresT: w.t + 24 });
    // (an answer the petition does not offer is no answer: nothing is spent, the petition stays)
    const asIs = serialize(w);
    for (const choice of ['ward', 'relief', 'anything']) expect(issue(w, { do: 'petition', id: 1, choice }).ok).toBe(false);
    expect(serialize(w)).toBe(asIs);
    expect(go(c.petition).petition).toBe('declined');
    expect(w.petitions).toHaveLength(0);

    w.factions[OWN_FACTION].treasury += 500000;
    const gold = purse(w);
    go(c.sponsor);
    expect(purse(w)).toBeLessThan(gold);
    expect(patronStep(w.ports.auremar, OWN_FACTION)).toBeGreaterThanOrEqual(0);
    while (patronStep(w.ports.auremar, OWN_FACTION) < 1) go(c.sponsor);
    go(c.pledge);
    expect(w.ports.auremar.patron[OWN_FACTION].keep).toBeGreaterThanOrEqual(1);

    go(c.join);
    expect(flagHouse(w)).toBe((c.join as { house: string }).house);
    go(c.found);
    expect(w.player.flag.founded).toBe(true);
    expect(w.player.flag.name).toBe('The Lanterns');
    go(c.nameFleet);
    expect(w.player.flag.name).toBe('The Late Lanterns');

    w.factions[OWN_FACTION].treasury += launchCost(w, 'trader').gold;
    const made = go(c.launch);
    expect(ownShips(w).map((s) => s.id)).toContain(made.ship);
    go(c.retire);
    expect(b.alive).toBe(false);

    expect([...did].sort()).toEqual([...COMMAND_KINDS].sort());
  });

  it('reads what it is handed once, as plain data', () => {
    const { w } = sea(1);
    w.factions[OWN_FACTION].treasury += 50000;
    const before = serialize(w);
    let k = 0;
    const shifty = { do: 'sponsor', get port() { return k++ < 1 ? 'auremar' : '__proto__'; } };
    expect(() => issue(w, shifty)).not.toThrow();
    expect(() => issue(w, { get do(): string { throw new Error('no'); } })).not.toThrow();
    expect(issue(w, { get do(): string { throw new Error('no'); } })).toEqual({ ok: false, why: BAD });
    const loop: Record<string, unknown> = { do: 'hold' };
    loop.ship = loop;
    expect(issue(w, loop)).toEqual({ ok: false, why: BAD });
    expect(Object.keys(Object.prototype)).toEqual([]);
    expect(({} as Record<string, unknown>).treasury).toBeUndefined();
    // (the first was a sound gift to Auremar, read once; nothing else happened)
    expect(JSON.parse(serialize(w)).ports.auremar.patron[OWN_FACTION].pts).toBe(1);
    expect(serialize(w)).not.toBe(before);
    // a list with junk in it is played all the same
    expect(replay(w, [null, { t: NaN, cmd: { do: 'sponsor', port: 'auremar' } }, { t: 0 }] as never, TICK).map((o) => o.ok)).toEqual([false, true, false]);
  });

  it('reaches only what is the player\'s own', () => {
    const { w, mine: [a] } = sea(1);
    const other = w.ships.find((s) => s.alive && s.kind === 'merchant' && !s.own)!;
    const pirate = w.ships.find((s) => s.alive && s.kind === 'pirate');
    const before = serialize(w);
    for (const ship of [other.id, pirate?.id ?? 'nobody', 'nobody', '']) {
      for (const cmd of [
        { do: 'strategy', ship, strategy: 'daring' }, { do: 'dial', ship, dial: 'bold', value: 1 }, { do: 'rule', ship, rule: 'refit', on: true }, { do: 'like', ship, from: a.id },
        { do: 'like', ship: a.id, from: ship }, { do: 'auto', ship, on: false }, { do: 'sail', ship, port: 'corran' }, { do: 'hold', ship }, { do: 'cancel', ship },
        { do: 'nameShip', ship, name: 'Mine Now' }, { do: 'nameCaptain', ship, name: 'Mine Now' }, { do: 'face', ship, face: 3 }, { do: 'retire', ship },
      ]) {
        expect(isCommand(cmd) || ship === '', JSON.stringify(cmd)).toBe(true);
        expect(issue(w, cmd).ok, JSON.stringify(cmd)).toBe(false);
      }
    }
    expect(serialize(w)).toBe(before);
  });

  it('never throws, and a refusal leaves the world as it was (a few thousand commands, sound and mangled)', () => {
    const { w, mine: [a, b] } = sea(2, 7);
    w.player.favor = 40;
    w.factions[OWN_FACTION].treasury += 3000;
    const d = dice(20261220);
    const ok = Object.values(samples(w, a, b));
    const ids = () => [a.id, b.id, ...w.ships.filter((_, n) => n % 4 === 0).map((s) => s.id), ...Object.keys(w.ports).slice(0, 8), ...Object.keys(w.waters).slice(0, 3), ...Object.keys(w.factions), 'nobody'];
    const junk: unknown[] = [null, undefined, 0, -1, 1e12, 0.5, NaN, Infinity, '', 'x', '__proto__', 'constructor', 'toString', 'x'.repeat(300), true, false, {}, [], [1], { ship: a.id }];
    let refused = 0;
    let done = 0;
    for (let i = 0; i < 3000; i++) {
      const cmd: Record<string, unknown> = { ...d.pick(ok) };
      const keys = Object.keys(cmd).filter((k) => k !== 'do');
      const how = d.next();
      // a third are mangled (a field of junk, a field missing, a word from another command), the rest are
      // well-formed commands aimed at whatever there is in the world: other houses' ships, pirates, any harbour
      if (how < 0.2) cmd[d.pick(keys)] = d.pick(junk);
      else if (how < 0.27) delete cmd[d.pick(keys)];
      else if (how < 0.33) cmd.do = d.pick([...COMMAND_KINDS, 'sink', 'constructor']);
      else for (const k of keys) if (['ship', 'from', 'port', 'target', 'house'].includes(k) && d.next() < 0.6) cmd[k] = d.pick(ids());
      if (cmd.do === 'deed') { cmd.deed = d.pick(Object.keys(DEEDS)); if (d.next() < 0.8) cmd.target = d.pick([...ids(), ...w.cells.slice(0, 3).map((c) => String(c.id))]); }
      if (cmd.do === 'petition' && w.petitions.length && d.next() < 0.8) { cmd.id = d.pick(w.petitions).id; cmd.choice = d.pick(['decline', 'bless', 'ward', 'relief', 'calm', 'x']); }
      // (the retiring and the launching are kept rare, or there would soon be no fleet left to aim at)
      if ((cmd.do === 'retire' || cmd.do === 'launch') && d.next() < 0.9) continue;
      const before = serialize(w);
      let out;
      expect(() => { out = issue(w, cmd); }, JSON.stringify(cmd)).not.toThrow();
      if (out!.ok) done++;
      else {
        refused++;
        expect(typeof out!.why, JSON.stringify(cmd)).toBe('string');
        if (serialize(w) !== before) throw new Error(`a refused command changed the world: ${JSON.stringify(cmd)} → ${JSON.stringify(out)}`);
      }
      if (i % 100 === 0) advance(w, 6); // the sea goes on between them: ships dock, sail, are sent
    }
    expect(refused).toBeGreaterThan(500);
    expect(done).toBeGreaterThan(300);
    // nothing leaked into what every object shares
    expect(Object.keys(Object.prototype)).toEqual([]);
    expect(({} as Record<string, unknown>).patron).toBeUndefined();
    // and the world still runs and still saves
    advance(w, 24 * 5);
    expect(JSON.parse(serialize(w)).t).toBeCloseTo(w.t);
  }, 120000);

  it('the same commands at the same hours make the same world, to the letter', () => {
    const start = () => {
      const w = createWorld(23);
      advance(w, 24 * 3);
      w.factions[OWN_FACTION].treasury += 40000; // (both worlds are given the same purse to play with)
      w.player.favor = w.player.favorMax;
      return w;
    };
    // the first world is played by hand: at some hours a player looks in and does something, as the screen would
    const a = start();
    const log: Stamped[] = [];
    const told: boolean[] = [];
    const say = (cmd: Command) => { log.push({ t: a.t, cmd }); const out = issue(a, cmd); told.push(out.ok); return out; };
    const days = 40;
    const steps = Math.round((days * 24) / TICK);
    for (let k = 0; k < steps; k++) {
      const hour = Math.round(a.t * 10) / 10;
      const mine = ownShips(a);
      if (k === 0) say({ do: 'launch', port: 'auremar', pay: 'favor' });
      if (k === 0) say({ do: 'join', house: Object.keys(a.factions).find((f) => f !== OWN_FACTION && isCommand({ do: 'join', house: f }) && issue(structuredClone(a), { do: 'join', house: f }).ok) ?? 'nobody' });
      if (hour === 24 * 5) say({ do: 'launch', port: 'corran', pay: 'gold', design: 'trader' });
      if (hour === 24 * 6 && mine[1]) { say({ do: 'strategy', ship: mine[1].id, strategy: 'daring' }); say({ do: 'nameCaptain', ship: mine[1].id, name: 'Wren' }); }
      if (hour === 24 * 8 && mine[0]) { say({ do: 'dial', ship: mine[0].id, dial: 'greed', value: 0.1 }); say({ do: 'rule', ship: mine[0].id, rule: 'shunDanger', on: true }); }
      if (hour === 24 * 9) say({ do: 'sponsor', port: 'auremar' });
      if (hour === 24 * 12 && mine[0]) say({ do: 'sail', ship: mine[0].id, port: 'corran', load: false });
      if (hour === 24 * 15 && mine[1]) say({ do: 'deed', deed: 'bless', target: mine[1].id });
      if (hour === 24 * 20 && mine[1] && mine[0]) say({ do: 'like', ship: mine[1].id, from: mine[0].id });
      if (hour === 24 * 25 && mine[0]) say({ do: 'auto', ship: mine[0].id, on: false });
      if (hour === 24 * 31 && mine[0]) say({ do: 'auto', ship: mine[0].id, on: true });
      if (hour === 24 * 33) say({ do: 'found', name: 'Too Soon' }); // (refused: two ships are no fleet — the refusal is replayed too)
      advance(a, TICK);
    }
    expect(told.filter(Boolean).length).toBeGreaterThanOrEqual(10);
    expect(told).toContain(false);

    // the second world is only handed the list (as a server would be, or a game catching up on the hours it was shut)
    const b = start();
    const outcomes = replay(b, JSON.parse(JSON.stringify(log)), days * 24);
    expect(outcomes.map((o) => o.ok)).toEqual(told);
    expect(b.t).toBeCloseTo(a.t, 6);
    expect(serialize(b) === serialize(a)).toBe(true);

    // and the commands mattered: the same sea left alone is another sea
    const c = start();
    advance(c, days * 24);
    expect(serialize(c) === serialize(a)).toBe(false);
  }, 120000);
});

describe('the screen', () => {
  // the functions that change the world on the player's word. The screen (and the window around it) must not call
  // them: it issues commands. A new one belongs in this list and behind a command in src/sim/command.ts.
  const DOERS = [
    'doDeed', 'answerPetition', 'launchOwn', 'retireOwn', 'setStrategy', 'applyStrategy', 'setDial', 'setRule', 'copyStrategy', 'setAuto', 'orderSail', 'orderHold', 'cancelOrder',
    'renameOwn', 'renameCaptain', 'setCaptainFace', 'sponsor', 'setPledge', 'joinHouse', 'foundFleet', 'nameFleet',
  ];
  const files = (dir: string): string[] => readdirSync(dir).flatMap((f) => {
    const p = join(dir, f);
    return statSync(p).isDirectory() ? files(p) : p.endsWith('.ts') ? [p] : [];
  });

  it('changes the world only by issuing commands', () => {
    const found: string[] = [];
    for (const file of [...files('src/ui'), ...files('src/render'), 'src/main.ts', 'src/saves.ts']) {
      const src = readFileSync(file, 'utf8');
      for (const m of src.matchAll(/import\s+(?:type\s+)?\{([^}]*)\}\s+from\s+['"][^'"]*['"]/g)) {
        for (const name of m[1].split(',').map((x) => x.trim().replace(/^type\s+/, '').split(/\s+as\s+/)[0])) if (DOERS.includes(name)) found.push(`${file}: ${name}`);
      }
      // (nor by the back door of the whole simulation under one name)
      if (/import\s+\*\s+as\s+\w+\s+from\s+['"][^'"]*sim\/?[\w]*['"]/.test(src) || /import\(/.test(src.replace(/\/\/.*$/gm, '')) && file.startsWith('src/ui')) found.push(`${file}: import * from sim`);
    }
    expect(found).toEqual([]);
  });

  it('every doer the gate uses is on that list', () => {
    const gate = readFileSync('src/sim/command.ts', 'utf8');
    const called = new Set([...gate.matchAll(/\b([a-z]\w+)\(w, c\.[\w.,\s?'")(]*\)/g)].map((m) => m[1]).filter((n) => !n.startsWith('can')));
    expect(called.size).toBeGreaterThanOrEqual(18);
    expect([...called].filter((n) => !DOERS.includes(n))).toEqual([]);
  });
});
