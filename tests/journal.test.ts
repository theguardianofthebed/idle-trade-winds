// The player's journal (src/sim/command.ts): every command the world takes is written down with its hour and kept
// in the save, so that a copy of the world from an earlier hour and the lines written since make the world as it is
// now. That is what a game catching up on the hours it was shut (or a server) will stand on.
import { describe, expect, it } from 'vitest';
import { JOURNAL, issue, journalSince, replay, type Command } from '../src/sim/command';
import { OWN_FACTION } from '../src/sim/data';
import { ownShips } from '../src/sim/fleet';
import { deserialize, serialize } from '../src/sim/save';
import { advance, TICK } from '../src/sim/sim';
import { SAVE_VERSION, createWorld } from '../src/sim/world';
import type { World } from '../src/sim/types';

function sea(seed = 23): World {
  const w = createWorld(seed);
  advance(w, 24 * 3);
  w.factions[OWN_FACTION].treasury += 40000;
  w.player.favor = w.player.favorMax;
  return w;
}

/** a player who looks in now and then: what they do at step k of the sea (some of it refused) */
function play(w: World, k: number): void {
  const hour = Math.round((k * TICK) * 10) / 10;
  const mine = ownShips(w);
  const say = (cmd: Command) => issue(w, cmd);
  if (k === 0) say({ do: 'launch', port: 'auremar', pay: 'favor' });
  if (hour === 24 * 4) say({ do: 'launch', port: 'corran', pay: 'gold', design: 'trader' });
  if (hour === 24 * 6 && mine[1]) { say({ do: 'strategy', ship: mine[1].id, strategy: 'daring' }); say({ do: 'nameCaptain', ship: mine[1].id, name: 'Wren' }); }
  if (hour === 24 * 8 && mine[0]) { say({ do: 'dial', ship: mine[0].id, dial: 'honor', value: 0.9 }); say({ do: 'rule', ship: mine[0].id, rule: 'shunDanger', on: true }); }
  if (hour === 24 * 9) say({ do: 'sponsor', port: 'auremar' });
  if (hour === 24 * 12 && mine[0]) say({ do: 'sail', ship: mine[0].id, port: 'corran', load: false });
  if (hour === 24 * 15 && mine[1]) say({ do: 'deed', deed: 'bless', target: mine[1].id });
  if (hour === 24 * 18) say({ do: 'found', name: 'Too Soon' }); // (refused: two ships are no fleet)
  if (hour === 24 * 20 && mine[1] && mine[0]) say({ do: 'like', ship: mine[1].id, from: mine[0].id });
  if (hour === 24 * 25 && mine[0]) say({ do: 'auto', ship: mine[0].id, on: false });
  if (hour === 24 * 31 && mine[0]) say({ do: 'auto', ship: mine[0].id, on: true });
  if (hour === 24 * 33.5 && mine[0]) say({ do: 'dial', ship: mine[0].id, dial: 'wander', value: 1 });
}

describe('the journal', () => {
  it('a new world has an empty one', () => {
    expect(createWorld(5).player.journal).toEqual({ n: 0, lost: 0, lines: [] });
  });

  it('writes down each command the world took, with its hour — and none it refused', () => {
    const w = sea();
    const made = issue(w, { do: 'launch', port: 'auremar', pay: 'favor' });
    expect(made.ok).toBe(true);
    expect(w.player.journal.n).toBe(1);
    expect(w.player.journal.lines[0]).toEqual({ t: w.t, cmd: { do: 'launch', port: 'auremar', pay: 'favor' }, ship: made.ship, i: 0 });

    const before = serialize(w);
    expect(issue(w, { do: 'found', name: 'Too Soon' }).ok).toBe(false); // (refused by the rules)
    expect(issue(w, { do: 'dial', ship: made.ship, dial: 'greed' }).ok).toBe(false); // (not a command)
    expect(issue(w, null).ok).toBe(false);
    expect(serialize(w) === before).toBe(true);

    advance(w, 5);
    expect(issue(w, { do: 'dial', ship: made.ship!, dial: 'greed', value: 0.3, junk: 1 } as never).ok).toBe(true);
    expect(w.player.journal.n).toBe(2);
    expect(w.player.journal.lines[1].t).toBe(w.t);
    expect(w.player.journal.lines[1].ship).toBeUndefined();
    // what came along with the command is neither carried out nor kept
    expect(w.player.journal.lines[1].cmd).toEqual({ do: 'dial', ship: made.ship, dial: 'greed', value: 0.3 });
    const size = serialize(w).length;
    expect(issue(w, { do: 'rule', ship: made.ship!, rule: 'shunDanger', on: true, junk: 'x'.repeat(100000), deep: { a: [1, 2] } } as never).ok).toBe(true);
    expect(serialize(w).length - size).toBeLessThan(400);
  });

  it('what is written is the journal\'s own: changing the command handed in afterwards changes nothing', () => {
    const w = sea();
    const cmd = { do: 'launch', port: 'auremar', pay: 'favor' } as { do: 'launch'; port: string; pay: 'favor' };
    issue(w, cmd);
    cmd.port = 'corran';
    expect((w.player.journal.lines[0].cmd as typeof cmd).port).toBe('auremar');
  });

  it('keeps only the last so many lines, and still counts them all', () => {
    const w = sea();
    const ship = issue(w, { do: 'launch', port: 'auremar', pay: 'favor' }).ship!;
    const extra = 25;
    // (two dials by turns: neither takes the other's place)
    for (let i = 0; i < JOURNAL.keep + extra; i++) expect(issue(w, { do: 'dial', ship, dial: i % 2 ? 'greed' : 'honor', value: (i % 101) / 100 }).ok).toBe(true);
    const j = w.player.journal;
    expect(j.lines.length).toBe(JOURNAL.keep);
    expect(j.n).toBe(JOURNAL.keep + extra + 1);
    expect(j.lost).toBe(extra + 1);
    // what came before the oldest line kept cannot be told in full any more
    expect(journalSince(w, j.lost)!.length).toBe(JOURNAL.keep);
    expect(journalSince(w, j.lost - 1)).toBeNull();
    expect(journalSince(w, j.n)).toEqual([]);
    expect(journalSince(w, j.n + 1)).toBeNull();
    expect(journalSince(w, 2.5)).toBeNull();
    expect((journalSince(w, j.n - 1)![0].cmd as { value: number }).value).toBeCloseTo(((JOURNAL.keep + extra - 1) % 101) / 100);
  });

  it('a dial dragged across its track is one line, and does not push the rest out', () => {
    const w = sea();
    const ship = issue(w, { do: 'launch', port: 'auremar', pay: 'favor' }).ship!;
    issue(w, { do: 'rule', ship, rule: 'shunDanger', on: true });
    for (const dial of ['greed', 'bold', 'honor', 'wander'] as const) for (let v = 0; v <= 100; v++) expect(issue(w, { do: 'dial', ship, dial, value: v / 100 }).ok).toBe(true);
    const j = w.player.journal;
    expect(j.lines.map((l) => l.cmd.do)).toEqual(['launch', 'rule', 'dial', 'dial', 'dial', 'dial']);
    expect(j.n).toBe(2 + 404);
    expect(j.lost).toBe(0);
    expect(j.lines.map((l) => l.i)).toEqual([0, 1, 102, 203, 304, 405]);
    expect((j.lines[5].cmd as { value: number }).value).toBe(1);
    // an hour later the same dial is a new line; and another ship's, or another dial's, never takes a line's place
    advance(w, 1);
    issue(w, { do: 'dial', ship, dial: 'wander', value: 0.5 });
    expect(j.lines.length).toBe(7);

    // a save taken in the middle of a drag still makes the same world with the lines since
    const b = sea();
    const s2 = issue(b, { do: 'launch', port: 'auremar', pay: 'favor' }).ship!;
    issue(b, { do: 'dial', ship: s2, dial: 'bold', value: 0.2 });
    const mid = { n: b.player.journal.n, json: serialize(b) };
    issue(b, { do: 'dial', ship: s2, dial: 'bold', value: 0.9 });
    advance(b, 24 * 3);
    const c = deserialize(mid.json)!;
    const since = journalSince(b, mid.n)!;
    expect(since.length).toBe(1);
    replay(c, JSON.parse(JSON.stringify(since)), 24 * 3);
    expect(serialize(c) === serialize(b)).toBe(true);
  });

  it('a journal that is no journal, in a save anybody may have written, is put right when the save is read', () => {
    const w = sea();
    const ship = issue(w, { do: 'launch', port: 'auremar', pay: 'favor' }).ship!;
    issue(w, { do: 'hold', ship });
    const bad: unknown[] = [undefined, null, 5, 'abc', {}, { n: 2, lost: 0, lines: 'abc' }, { n: 2, lost: 0, lines: {} },
      { n: 'x', lost: -1, lines: [null, 7, { t: 1 }, { t: null, i: 0, cmd: { do: 'hold', ship } }, { t: 3, i: 1, cmd: { do: 'zzz' } }, { t: 3, i: 2, cmd: { do: 'nameShip', ship, name: 5 } },
        { t: 4, i: 3, cmd: { do: 'launch', port: 'auremar', pay: '<img>' } }, { t: 5, i: 4, cmd: { do: 'hold', ship, junk: 'x' } }, { t: 6, i: 4, cmd: { do: 'hold', ship } }] },
      { n: 1e9, lost: 0, lines: Array.from({ length: 5000 }, (_, i) => ({ t: 1, i, cmd: { do: 'hold', ship } })) }];
    for (const j of bad) {
      const raw = JSON.parse(serialize(w));
      if (j === undefined) delete raw.player.journal; else raw.player.journal = j;
      const back = deserialize(JSON.stringify(raw))!;
      expect(back).not.toBeNull();
      const got = back.player.journal;
      expect(Array.isArray(got.lines)).toBe(true);
      expect(got.lines.length).toBeLessThanOrEqual(JOURNAL.keep);
      expect(got.lines.every((l) => Number.isFinite(l.t) && Number.isInteger(l.i) && l.i < got.n && typeof l.cmd.do === 'string')).toBe(true);
      // nothing is replayed from a journal that had to be mended
      expect(got.lost).toBe(got.n);
      expect(JSON.stringify(got)).not.toContain('junk');
      // and the gate goes on writing in it
      expect(issue(back, { do: 'cancel', ship }).ok || true).toBe(true);
      expect(issue(back, { do: 'dial', ship, dial: 'greed', value: 0.4 }).ok).toBe(true);
      expect(got.lines[got.lines.length - 1].i).toBe(got.n - 1);
    }
    // a sound journal comes back as it was written
    expect(deserialize(serialize(w))!.player.journal).toEqual(w.player.journal);
  });

  it('is kept in the save, and a world from before it opens with an empty one', () => {
    const w = sea();
    for (let k = 0; k < 24 * 10 / TICK; k++) { play(w, k); advance(w, TICK); }
    expect(w.player.journal.n).toBeGreaterThanOrEqual(5);
    const back = deserialize(serialize(w))!;
    expect(back.player.journal).toEqual(w.player.journal);

    const old = JSON.parse(serialize(w));
    delete old.player.journal;
    old.version = 20;
    const up = deserialize(JSON.stringify(old))!;
    expect(up.version).toBe(SAVE_VERSION);
    expect(SAVE_VERSION).toBeGreaterThanOrEqual(21);
    expect(up.player.journal).toEqual({ n: 0, lost: 0, lines: [] });
    expect(ownShips(up).length).toBe(ownShips(w).length);
    // and such a world goes on, and takes commands
    advance(up, 24);
    expect(issue(up, { do: 'sponsor', port: 'auremar' }).ok).toBe(true);
    expect(up.player.journal.n).toBe(1);
  });

  it('a save from an earlier hour and the lines since make the world as it is now, journal and all', () => {
    const a = sea();
    const days = 40;
    const steps = Math.round((days * 24) / TICK);
    const saves: { at: number; n: number; json: string }[] = [];
    for (let k = 0; k < steps; k++) {
      // (the game is saved now and then, as it is in the window: before anything is done at that hour)
      if (k === 0 || k === Math.round(24 * 7.3 / TICK) || k === Math.round(24 * 19 / TICK) || k === Math.round(24 * 33.5 / TICK)) saves.push({ at: k, n: a.player.journal.n, json: serialize(a) });
      play(a, k);
      advance(a, TICK);
    }
    expect(a.player.journal.n).toBeGreaterThanOrEqual(12);
    const now = serialize(a);
    expect(saves.length).toBe(4);
    for (const s of saves) {
      const b = deserialize(s.json)!;
      const since = journalSince(a, s.n)!;
      expect(since).not.toBeNull();
      // (the list goes through a save too, as it would through a wire)
      const out = replay(b, JSON.parse(JSON.stringify(since)), (steps - s.at) * TICK);
      expect(out.every((o) => o.ok)).toBe(true);
      expect(out.length).toBe(since.length);
      expect(serialize(b) === now).toBe(true);
    }
    // and the commands mattered: the first save left alone becomes another sea
    const c = deserialize(saves[0].json)!;
    advance(c, days * 24);
    expect(serialize(c) === now).toBe(false);
  }, 120000);
});
