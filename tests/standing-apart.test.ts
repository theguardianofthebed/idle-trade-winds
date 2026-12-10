// The player's ships stand apart from two habits of the houses' captains that an owner never chose:
// quarrelling with other houses over price, and giving their surplus to the home harbour instead of the purse.
import { describe, expect, it } from 'vitest';
import { HOUSES, OWN_FACTION } from '../src/sim/data';
import { ownShips } from '../src/sim/fleet';
import { relation } from '../src/sim/relations';
import { advance } from '../src/sim/sim';
import { createWorld } from '../src/sim/world';
import { grantShip } from '../scripts/grant';
import type { World } from '../src/sim/types';

const HOMES = ['auremar', 'tidewick', 'corran', 'saffron', 'mistral'];
const MERCHANT_HOUSES = HOUSES.filter((f) => f.kind === 'merchant').map((f) => f.id);

function fleetOfFive(seed: number, days: number) {
  const w = createWorld(seed);
  advance(w, 24 * 5);
  for (const h of HOMES) grantShip(w, h);
  const seen = new Set<number>();
  const mine: World['chronicle'] = [];
  for (let d = 0; d < days; d++) {
    advance(w, 24);
    for (const e of w.chronicle.slice(-500)) {
      if (seen.has(e.id)) continue;
      seen.add(e.id);
      if (e.factions?.includes(OWN_FACTION) || e.ships?.some((id) => w.ships.find((s) => s.id === id)?.own)) mine.push(e);
    }
  }
  return { w, mine };
}

describe('the player’s ships stand apart', () => {
  it('a fleet of five does not fall out with the houses by selling beside them', () => {
    const { w, mine } = fleetOfFive(5, 250);
    expect(ownShips(w).length).toBeGreaterThanOrEqual(3);
    // (before: −23 to −53 with every house by day 400, and a feud declared — all through the undercutting rule)
    for (const h of MERCHANT_HOUSES) expect(relation(w, OWN_FACTION, h)).toBeGreaterThanOrEqual(-12);
    expect(w.factions[OWN_FACTION].relationNotes.some((n) => n.key === 'rel.undercut')).toBe(false);
    expect(mine.some((e) => e.type === 'ev.feud')).toBe(false);
    // and the houses still quarrel among themselves as before
    expect(MERCHANT_HOUSES.some((h) => w.factions[h].relationNotes.some((n) => n.key === 'rel.undercut'))).toBe(true);
  });

  it('a captain of the player’s gives the surplus to the purse, never to the harbour unasked', () => {
    const { w, mine } = fleetOfFive(7, 250);
    expect(mine.some((e) => e.type === 'ev.endow')).toBe(false);
    expect(ownShips(w).reduce((a, s) => a + s.own!.paid, 0)).toBeGreaterThan(20000);
  });
});

// --- what a full chest does on a call at home, step by step (the long runs above cannot tell a ship that pays its
//     surplus in from one that merely keeps it)
import { readFileSync } from 'node:fs';
import { awaitsWord, launchOwn, purse, setAuto } from '../src/sim/fleet';
import { merchantArrive } from '../src/sim/merchants';
import { bindWorld, eventHtml, setLang, tx } from '../src/ui/i18n';
import { en } from '../src/ui/lang/en';
import { ko } from '../src/ui/lang/ko';
import type { ChronicleEvent } from '../src/sim/types';

describe('a rich captain of the player’s, home again', () => {
  const call = () => {
    const w = createWorld(11);
    advance(w, 24 * 2);
    w.player.favor = 100;
    const s = launchOwn(w, 'auremar', 'favor')!;
    const port = w.ports.auremar;
    port.works = 2;
    s.hull = 100;
    s.crew = s.maxCrew;
    s.gold = 5000;
    s.cargo = {};
    s.own!.rules.refit = false;
    s.merchant!.trip = null as never;
    const before = { purse: purse(w), paid: s.own!.paid, works: port.works, standing: port.standing[OWN_FACTION] ?? 0, events: w.chronicle.length };
    merchantArrive(w, s, 'auremar');
    return { w, s, port, before };
  };

  it('half of what is over the captain’s keep goes to the purse; the harbour’s works are not touched', () => {
    const { w, s, port, before } = call();
    const paid = s.own!.paid - before.paid;
    expect(paid).toBeGreaterThan(1000);
    expect(purse(w) - before.purse).toBeCloseTo(paid, 6);
    // (the rule: of the gold above 2,400, half — so what is left above 2,400 equals what was paid in)
    expect(paid).toBeCloseTo(s.gold - 2400, 6);
    expect(port.works).toBe(before.works);
    expect((port.standing[OWN_FACTION] ?? 0) - before.standing).toBeLessThan(2); // (a gift to the works earned 8)
    expect(w.chronicle.slice(before.events).some((e) => e.type === 'ev.endow')).toBe(false);
  });
});

describe('one rule for a ship that waits for word', () => {
  it('waits while docked with no order and the captain has not given up; the chart asks the same rule', () => {
    const w = createWorld(11);
    advance(w, 24 * 2);
    w.player.favor = 100;
    const s = launchOwn(w, 'auremar', 'favor')!;
    expect(awaitsWord(s)).toBe(false); // (left to its captain)
    setAuto(w, s.id, false);
    s.state = 'docked';
    s.own!.order = null;
    s.own!.waitT = 0;
    expect(awaitsWord(s)).toBe(true); // (also while still unloading)
    s.own!.waitT = -1;
    expect(awaitsWord(s)).toBe(false); // (the captain has given up waiting and chooses for himself)
    const chart = readFileSync('src/render/index.ts', 'utf8');
    expect(chart).toContain('awaitsWord(s)');
    expect(chart).not.toMatch(/!s\.own\.auto\s*&&/);
  });
});

describe('the narrator’s voice', () => {
  const ev = (w: World, e: Partial<ChronicleEvent>): ChronicleEvent => ({ id: 1, t: w.t, type: 'ev.trade', tag: 'trade', weight: 1, ...e } as ChronicleEvent);

  it('before a fleet is founded the player’s ships are “your ships” inside a sentence, and a title elsewhere', () => {
    const w = createWorld(3);
    w.player.favor = 100;
    launchOwn(w, 'auremar', 'favor');
    bindWorld(w);
    try {
      setLang('en');
      const said = eventHtml(ev(w, { type: 'ev.understanding', tag: 'faction', factions: ['gulls', OWN_FACTION] }));
      expect(said).toContain(en['own.group.in']);
      expect(said).not.toContain(en['own.group']);
      setLang('ko');
      expect(eventHtml(ev(w, { type: 'ev.understanding', tag: 'faction', factions: ['gulls', OWN_FACTION] }))).toContain(ko['own.group.in']);
    } finally { setLang('en'); }
  });

  it('the purse, not a house, is said to cover a ship of the player’s; a small loss is its own sentence', () => {
    const w = createWorld(3);
    w.player.favor = 100;
    const s = launchOwn(w, 'auremar', 'favor')!;
    bindWorld(w);
    setLang('en');
    const own = eventHtml(ev(w, { type: 'ev.bailout', tag: 'crew', ships: [s.id], factions: [OWN_FACTION], data: { gold: 300 } }));
    expect(own).toContain('purse');
    const other = w.ships.find((x) => x.kind === 'merchant' && !x.own)!;
    const theirs = eventHtml(ev(w, { type: 'ev.bailout', tag: 'crew', ships: [other.id], factions: [other.factionId], data: { gold: 300 } }));
    expect(theirs).not.toContain('purse');
    const loss = eventHtml(ev(w, { type: 'ev.trade', ships: [other.id], portId: 'auremar', factions: [other.factionId], data: { from: 'corran', good: 'grain', qty: 10, profit: -25 } }));
    expect(loss).toContain('short of breaking even');
    expect(loss).not.toContain('-25');
    expect(tx('why.cheapHere', { port: 'auremar', good: 'fish', pct: -1 }).replace(/<[^>]+>/g, '')).not.toMatch(/-\s?1\s?%/);
  });
});
