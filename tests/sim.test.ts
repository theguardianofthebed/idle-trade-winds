// Headless checks on the simulation: it must be repeatable, stay sane over a
// long run, survive a save/load, and keep every harbour reachable.
import { describe, expect, it } from 'vitest';
import { GOOD_IDS, MARKET_PORTS, PORTS, WORLD_BOUNDS } from '../src/sim/data';
import { isLand, portPath } from '../src/sim/nav';
import { answerPetition } from '../src/sim/player';
import { deserialize, serialize } from '../src/sim/save';
import { TICK, advance } from '../src/sim/sim';
import { createWorld } from '../src/sim/world';
import type { World } from '../src/sim/types';

const fingerprint = (w: World) =>
  JSON.stringify({
    t: Math.round(w.t * 10),
    rng: w.rng,
    ships: w.ships.map((s) => [s.id, Math.round(s.pos.x), Math.round(s.pos.y), Math.round(s.gold)]),
    events: w.chronicle.length,
    trades: w.stats.totals.trades,
  });

describe('simulation', () => {
  it('is deterministic for a given seed', () => {
    const a = createWorld(7);
    const b = createWorld(7);
    advance(a, 24 * 12);
    advance(b, 24 * 12);
    expect(fingerprint(a)).toBe(fingerprint(b));
    const c = createWorld(8);
    advance(c, 24 * 12);
    expect(fingerprint(c)).not.toBe(fingerprint(a));
  });

  it('stays sane over forty days', () => {
    const w = createWorld(20261203);
    advance(w, 24 * 40);
    // numbers stay finite and inside their ranges
    for (const p of MARKET_PORTS) {
      const st = w.ports[p.id];
      for (const g of GOOD_IDS) {
        expect(Number.isFinite(st.stock[g])).toBe(true);
        expect(st.stock[g]).toBeGreaterThanOrEqual(0);
        expect(st.price[g]).toBeGreaterThan(0);
      }
      expect(st.prosperity).toBeGreaterThanOrEqual(0);
      expect(st.prosperity).toBeLessThanOrEqual(1);
    }
    for (const s of w.ships) {
      expect(Number.isFinite(s.pos.x) && Number.isFinite(s.pos.y)).toBe(true);
      expect(Number.isFinite(s.gold)).toBe(true);
      if (!s.alive) continue;
      expect(s.pos.x).toBeGreaterThan(WORLD_BOUNDS.minX - 60);
      expect(s.pos.x).toBeLessThan(WORLD_BOUNDS.maxX + 60);
      expect(s.pos.y).toBeGreaterThan(WORLD_BOUNDS.minY - 60);
      expect(s.pos.y).toBeLessThan(WORLD_BOUNDS.maxY + 60);
      if (s.state !== 'docked') expect(isLand(s.pos, -12)).toBe(false);
      expect(s.decision).toBeTruthy();
    }
    // the world is alive: trade flows, pirates hunt, the chronicle fills
    expect(w.stats.totals.trades).toBeGreaterThan(80);
    expect(w.stats.totals.raids).toBeGreaterThan(2);
    expect(w.chronicle.length).toBeGreaterThan(150);
    expect(w.ships.filter((s) => s.alive && s.kind === 'merchant').length).toBeGreaterThanOrEqual(12);
    expect(w.ships.filter((s) => s.alive && s.kind === 'pirate').length).toBeGreaterThanOrEqual(3);
    expect(w.stats.days.length).toBe(40);
  });

  it('explains every decision with reasons and alternatives', () => {
    const w = createWorld(3);
    advance(w, 24 * 10);
    let withOptions = 0;
    for (const s of w.ships) {
      if (!s.alive) continue;
      expect(s.decision!.key).toMatch(/^goal\./);
      if (s.decision!.options.length > 1) {
        withOptions++;
        expect(s.decision!.options.filter((o) => o.chosen).length).toBe(1);
      }
    }
    expect(withOptions).toBeGreaterThan(6);
  });

  it('continues identically after a save and load', () => {
    const a = createWorld(11);
    advance(a, 24 * 6);
    const b = deserialize(serialize(a))!;
    expect(b).toBeTruthy();
    advance(a, 24 * 6);
    advance(b, 24 * 6);
    expect(fingerprint(b)).toBe(fingerprint(a));
    expect(deserialize('{"version":0}')).toBeNull();
    expect(deserialize('not json')).toBeNull();
  });

  it('uses a fixed tick that divides the day', () => {
    expect(Math.round(24 / TICK)).toBe(240);
  });
});

describe('navigation', () => {
  it('connects every pair of harbours by sea', () => {
    for (const a of PORTS)
      for (const b of PORTS) {
        if (a.id === b.id) continue;
        const path = portPath(a.id, b.id);
        expect(path.pts.length).toBeGreaterThanOrEqual(2);
        expect(path.len).toBeGreaterThan(0);
        // no leg of the route cuts through an island
        for (let i = 1; i < path.pts.length; i++) {
          const p = path.pts[i - 1], q = path.pts[i];
          for (let k = 1; k < 8; k++) {
            const m = { x: p.x + ((q.x - p.x) * k) / 8, y: p.y + ((q.y - p.y) * k) / 8 };
            expect(isLand(m, -6)).toBe(false);
          }
        }
      }
  });

  it('keeps ids unique across a save and a fresh start, and never stacks feuds', () => {
    const w = createWorld(5);
    advance(w, 24 * 30);
    // a reload is a new process as far as module state goes: ids must come from the world itself
    const again = deserialize(serialize(w))!;
    advance(again, 24 * 60);
    const cells = again.cells.map((c) => c.id);
    expect(new Set(cells).size).toBe(cells.length);
    const ships = again.ships.map((x) => x.id);
    expect(new Set(ships).size).toBe(ships.length);
    const feuds = again.incidents.filter((i) => i.kind === 'feud').map((i) => [i.factionA, i.factionB].sort().join('|'));
    expect(new Set(feuds).size).toBe(feuds.length);
    // nobody is left running from a hunter that has given up or gone
    for (const x of again.ships) {
      if (!x.alive || !x.pursuerId) continue;
      const hunter = again.ships.find((h) => h.id === x.pursuerId);
      expect(hunter?.alive).toBe(true);
    }
  });

  it('tells the player when a petition can no longer be answered', () => {
    const w = createWorld(3);
    advance(w, 24);
    w.player.favor = 100;
    w.petitions.push({ id: w.nextId++, type: 'pet.storm', portId: 'auremar', data: { cell: -1 }, choices: [{ key: 'calm', cost: 20 }, { key: 'decline', cost: 0 }], bornT: w.t, expiresT: w.t + 48 });
    const id = w.petitions[w.petitions.length - 1].id;
    expect(answerPetition(w, id, 'calm')).toBe('gone');
    expect(w.player.favor).toBe(100);
    expect(w.petitions.some((p) => p.id === id)).toBe(false);
  });
});
