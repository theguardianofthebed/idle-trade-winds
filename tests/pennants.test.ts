// The pennants of the player's ships IN view (src/render/pings.ts: ranked, settle, stand): what three play-tests saw
// and left — five ships at one quay under one unreadable heap of names, a pennant lying on the harbour's name for as
// long as the ship lay at the quay, and the name across the sails of a ship seen from near. The reckoning is held
// here; what index.ts, labels.ts and the style sheet do with it is read from their text (a page is needed to run them).
import { readFileSync } from 'node:fs';
import * as THREE from 'three';
import { afterEach, describe, expect, it, vi } from 'vitest';
import {
  FRAME_LAP, HOLD_LAP, HOLD_LONG, HOLD_NEAR, HOLD_SHORT, HOLD_WORTH, MAST_AIR, Pings, RING_NEAR, SIDE_STICK, TAG_H, TAG_LIFT, TAG_TALL, UNDER_COST,
  ranked, settle, stand, type Box, type PingShip, type Standing,
} from '../src/render/pings';
import { shipGeo } from '../src/render/ships';
import { OWN_FACTION } from '../src/sim/data';
import { DESIGN_IDS } from '../src/sim/yard';
import { NEWS } from '../src/ui/news';
import { en } from '../src/ui/lang/en';
import { ko } from '../src/ui/lang/ko';

const src = (path: string) => readFileSync(new URL(path, import.meta.url), 'utf8');

const FRAME = { y0: 74, y1: 896 };
/** a pennant 100 wide over a ship at (x, y): where it would stand of itself, and where it hangs under the ship */
const NAT = -(TAG_LIFT + TAG_H / 2), FOOT = 21 + TAG_H / 2;
const tag = (x: number, y: number, more: { wide?: number; hold?: number; stale?: number } = {}) => ({ x, y: y + NAT, wide: more.wide ?? 100, foot: y + FOOT, hold: more.hold, stale: more.stale });
const boxOf = (t: { x: number; wide: number }, y: number): Box => ({ x0: t.x - t.wide / 2, x1: t.x + t.wide / 2, y0: y - TAG_H / 2, y1: y + TAG_H / 2 });
const laps = (a: Box, b: Box) => Math.min(a.x1, b.x1) - Math.max(a.x0, b.x0) > 0.01 && Math.min(a.y1, b.y1) - Math.max(a.y0, b.y0) > 0.01;
/** a little generator of its own, so that a failure can be had again */
const dice = (seed: number) => () => { seed = (seed * 1664525 + 1013904223) >>> 0; return seed / 4294967296; };

describe('the order in which the pennants in view give way', () => {
  it('takes the lowest on the screen first', () => {
    expect(ranked([100, 300, 200], [])).toEqual([1, 2, 0]);
    expect(ranked([100, 300, 200], [Infinity, Infinity, Infinity])).toEqual([1, 2, 0]);
  });

  it('keeps the order two almost level pennants had, and changes it when one is clearly the lower', () => {
    // (ships at one quay bob: a pixel or two must not change which pennant gives way)
    expect(ranked([200, 203], [0, 1])).toEqual([0, 1]);
    expect(ranked([200, 209], [0, 1])).toEqual([0, 1]);
    expect(ranked([200, 215], [0, 1])).toEqual([1, 0]);
    // and it is the same whichever of them held the first place
    expect(ranked([203, 200], [1, 0])).toEqual([1, 0]);
  });

  it('puts a pennant that has just come into view where its height puts it', () => {
    expect(ranked([200, 150, 400], [0, 1, Infinity])).toEqual([2, 0, 1]);
    expect(ranked([200, 150, 100], [0, 1, Infinity])).toEqual([0, 1, 2]);
  });
});

describe('the pennants in view are stood apart', () => {
  it('leaves a pennant alone that lies on nothing', () => {
    const out = settle([tag(400, 300), tag(700, 300)], [], FRAME);
    expect(out.map((o) => o.y)).toEqual([300 + NAT, 300 + NAT]);
    expect(out.every((o) => !o.under && o.best)).toBe(true);
  });

  it('stands the pennant of the upper of two ships one pennant higher — never to the side', () => {
    const tags = [tag(400, 300), tag(410, 292)];
    const out = settle(tags, [], FRAME, ranked(tags.map((t) => t.y), []));
    expect(out[0].y).toBe(300 + NAT); // (the lower ship's stays)
    expect(out[1].y).toBe(300 + NAT - TAG_TALL);
    expect(out[1].under).toBe(false);
  });

  it('five ships at one quay: every name can be read, each over or under its own ship', () => {
    // (as the play-test's window had them: within a dozen pixels of one another)
    const ships = [[734, 520], [733, 541], [742, 509], [730, 526], [767, 511]];
    const tags = ships.map(([x, y]) => tag(x, y));
    const out = settle(tags, [], FRAME, ranked(tags.map((t) => t.y), []));
    const boxes = out.map((o, i) => boxOf(tags[i], o.y));
    for (let i = 0; i < 5; i++) for (let j = i + 1; j < 5; j++) expect(laps(boxes[i], boxes[j]), `${i} on ${j}`).toBe(false);
    out.forEach((o, i) => {
      if (o.under) expect(o.y).toBeGreaterThanOrEqual(tags[i].foot); else expect(o.y).toBeLessThanOrEqual(tags[i].y);
    });
    // the stack over the quay is not taller than it need be: some hang under their ships
    expect(out.some((o) => o.under)).toBe(true);
    expect(out.filter((o) => !o.under).length).toBeGreaterThanOrEqual(2);
    expect(Math.min(...out.map((o) => o.y))).toBeGreaterThan(520 + NAT - 4 * TAG_TALL);
  });

  it('keeps off the harbour’s name: over it when that is near, under the ship when the name is tall', () => {
    const t = tag(500, 300);
    // the name lies where the pennant would stand
    const name: Box = { x0: 440, x1: 540, y0: t.y - 6, y1: t.y + 16 };
    const over = settle([t], [name], FRAME)[0];
    expect(over.under).toBe(false);
    expect(over.y).toBe(name.y0 - TAG_TALL / 2);
    expect(laps(boxOf(t, over.y), name)).toBe(false);
    // a great heap in the way (the capital's name with its badges, another pennant over it): under the ship instead
    const heap: Box = { x0: 440, x1: 540, y0: t.y - 70, y1: t.y + 16 };
    const hung = settle([t], [heap], FRAME)[0];
    expect(hung.under).toBe(true);
    expect(hung.y).toBe(t.foot);
    // and a name beside the pennant is nothing to it
    expect(settle([t], [{ x0: 600, x1: 700, y0: t.y - 6, y1: t.y + 16 }], FRAME)[0].y).toBe(t.y);
  });

  it('hangs the name under a ship that sails close under the bar at the top of the window', () => {
    // (it used to be behind the bar)
    const t = tag(600, 100);
    const out = settle([t], [], FRAME)[0];
    expect(t.y - TAG_TALL / 2).toBeLessThan(FRAME.y0);
    expect(out.under).toBe(true);
    expect(out.y).toBe(t.foot);
    // a little lower, and it is over the ship again
    expect(settle([tag(600, 140)], [], FRAME)[0].under).toBe(false);
  });

  it('with no room either way a pennant stays where it would stand of itself', () => {
    const t = tag(600, 300);
    const wall: Box = { x0: 0, x1: 1440, y0: 0, y1: 900 };
    expect(settle([t], [wall], FRAME)[0]).toMatchObject({ y: t.y, under: false });
  });

  it('a place set exactly beside a thing is not found to lie on it (the arithmetic of halves is not exact)', () => {
    // (found by the reviewer: with the thing's edge at 250.3 and the like, `edge + 13 - 13` is a hair under the edge,
    //  the place under the ship was refused and the pennant lay on the name)
    for (let k = 0; k < 400; k++) {
      const y = 180 + k * 0.731, t = tag(500, y);
      // a heap over the ship that reaches down past where the pennant hangs under it: the only place is below the heap
      const heap: Box = { x0: 440, x1: 560, y0: t.y - 90, y1: t.foot + 3.3 + (k % 7) * 0.117 };
      const out = settle([t], [heap], FRAME)[0];
      expect(out.under, `y ${y}`).toBe(true);
      expect(out.y - TAG_TALL / 2, `y ${y}`).toBeGreaterThanOrEqual(heap.y1 - 1e-5);
      // and upwards the same
      const low: Box = { x0: 440, x1: 560, y0: t.y - 4.3 - (k % 5) * 0.213, y1: t.foot + 200 };
      const up = settle([t], [low], FRAME)[0];
      expect(up.under, `y ${y}`).toBe(false);
      expect(up.y + TAG_TALL / 2, `y ${y}`).toBeLessThanOrEqual(low.y0 + 1e-5);
    }
  });

  it('whatever the ships, no two pennants lie on one another or on a harbour’s name while there is room', () => {
    const rnd = dice(20261230);
    for (let round = 0; round < 300; round++) {
      const n = 2 + Math.floor(rnd() * 4);
      const cx = 300 + rnd() * 800, cy = 300 + rnd() * 300, wideOf = 30 + rnd() * 200;
      const tags = Array.from({ length: n }, () => tag(cx + (rnd() - 0.5) * wideOf, cy + (rnd() - 0.5) * 120, { wide: 80 + rnd() * 60 }));
      const names: Box[] = Array.from({ length: Math.floor(rnd() * 3) }, () => {
        const x = cx + (rnd() - 0.5) * 300, y = cy + (rnd() - 0.5) * 200;
        return { x0: x - 50, x1: x + 50, y0: y - 22, y1: y };
      });
      const out = settle(tags, names, FRAME, ranked(tags.map((t) => t.y), []));
      const boxes = out.map((o, i) => boxOf(tags[i], o.y));
      for (let i = 0; i < n; i++) {
        for (let j = i + 1; j < n; j++) expect(laps(boxes[i], boxes[j]), `round ${round}: ${i} on ${j}`).toBe(false);
        for (const nm of names) expect(laps(boxes[i], nm), `round ${round}: ${i} on a name`).toBe(false);
        expect(out[i].under ? out[i].y >= tags[i].foot : out[i].y <= tags[i].y, `round ${round}: ${i} between`).toBe(true);
      }
    }
  });
});

describe('a pennant keeps the place it has', () => {
  it('stays one pennant up for a while after the ship it gave way to has gone, then comes down', () => {
    const y = 300, up = y + NAT - TAG_TALL;
    const kept = settle([tag(400, y, { hold: up, stale: 0 })], [], FRAME)[0];
    expect(kept).toMatchObject({ y: up, under: false, best: false });
    expect(settle([tag(400, y, { hold: up, stale: HOLD_LONG - 0.1 })], [], FRAME)[0].y).toBe(up);
    expect(settle([tag(400, y, { hold: up, stale: HOLD_LONG })], [], FRAME)[0]).toMatchObject({ y: y + NAT, best: true });
  });

  it('leaves a place that is far from the best sooner', () => {
    // hung under the ship with nothing over it any more: the way back is worth UNDER_COST, which is more than HOLD_WORTH
    expect(UNDER_COST).toBeGreaterThan(HOLD_WORTH);
    const y = 300, t = (stale: number) => tag(400, y, { hold: y + FOOT, stale });
    expect(settle([t(0)], [], FRAME)[0]).toMatchObject({ y: y + FOOT, under: true, best: false });
    expect(settle([t(HOLD_SHORT - 0.05)], [], FRAME)[0].under).toBe(true);
    expect(settle([t(HOLD_SHORT)], [], FRAME)[0]).toMatchObject({ y: y + NAT, under: false, best: true });
    expect(HOLD_SHORT).toBeLessThan(HOLD_LONG);
  });

  it('gives it up at once when something has come to lie there', () => {
    const y = 300, up = y + NAT - TAG_TALL;
    const name: Box = { x0: 350, x1: 450, y0: up - 8, y1: up + 8 };
    const out = settle([tag(400, y, { hold: up, stale: 0 })], [name], FRAME)[0];
    expect(out.y).toBe(y + NAT);
    expect(out.best).toBe(true);
  });

  it('a best place a few pixels from its own is the same place: it follows, and the clock does not run', () => {
    // (riding on the pennant under it while the two ships drift)
    const y = 300, name: Box = { x0: 350, x1: 450, y0: y + NAT - 8, y1: y + NAT + 8 };
    const best = name.y0 - TAG_TALL / 2;
    const out = settle([tag(400, y, { hold: best - (HOLD_NEAR - 1), stale: 0 })], [name], FRAME)[0];
    expect(out).toMatchObject({ y: best, best: true });
    // and a neighbour that bobs a pixel into the place it holds has not taken it
    const up = y + NAT - 2 * TAG_TALL;
    const nudge: Box = { x0: 350, x1: 450, y0: up + TAG_TALL / 2 - (HOLD_LAP - 0.5), y1: up + TAG_TALL / 2 + 20 };
    expect(settle([tag(400, y, { hold: up, stale: 0 })], [nudge], FRAME)[0].y).toBe(up);
  });

  it('a ship that creeps a few pixels towards the bar at the top keeps its name over it; a place looked for may not reach under the bar', () => {
    // where the top of a pennant standing of itself just meets the frame
    const edge = FRAME.y0 + TAG_TALL / 2 - NAT;
    const out = (y: number, hold?: number) => settle([tag(600, y, { hold, stale: 0 })], [], FRAME)[0];
    expect(out(edge).under).toBe(false);
    expect(out(edge - 1).under).toBe(true); // (no place yet: it is looked for inside the frame)
    // the place over the ship, held: kept for FRAME_LAP pixels more — and then lost
    expect(out(edge - 1, edge - 1 + NAT)).toMatchObject({ under: false, y: edge - 1 + NAT });
    expect(out(edge - FRAME_LAP + 0.5, edge - FRAME_LAP + 0.5 + NAT).under).toBe(false);
    expect(out(edge - FRAME_LAP - 0.5, edge - FRAME_LAP - 0.5 + NAT).under).toBe(true);
    // and a ship rocking a pixel across that line changes nothing (it changed sides twice with every wave)
    const p: Standing = { sx: 600, sy: edge, wide: 100, nat: NAT, foot: FOOT, rank: Infinity, under: false, slot: NaN, stale: 0 };
    stand([p], [], FRAME, 1 / 60);
    let sides = 0;
    for (let f = 0; f < 1800; f++) {
      const was = p.under;
      p.sy = edge + Math.sin(f * 0.02) * 1.5;
      stand([p], [], FRAME, 1 / 60);
      if (p.under !== was) sides++;
    }
    expect(sides).toBe(0);
  });

  it('does not keep a place that is neither over where it would stand nor under the ship', () => {
    // (the view was drawn in: the mast grew on the screen, and the old place is now across the sails)
    const y = 300;
    expect(settle([tag(400, y, { hold: y + NAT + 15, stale: 0 })], [], FRAME)[0].y).toBe(y + NAT);
    expect(settle([tag(400, y, { hold: y + 5, stale: 0 })], [], FRAME)[0].y).toBe(y + NAT);
  });

  it('one that has lost its place looks first on the side of the ship where it was', () => {
    const y = 300;
    // over the ship the way is UNDER_COST + 10 long (so under is the shorter for a pennant with no place), and the
    // pennant's old place over the ship has just been taken
    const far = UNDER_COST + 10;
    expect(far - UNDER_COST).toBeLessThan(SIDE_STICK);
    const heap: Box = { x0: 350, x1: 450, y0: y + NAT - far + TAG_TALL / 2, y1: y + NAT + 10 };
    expect(settle([tag(400, y)], [heap], FRAME)[0].under).toBe(true);
    const held = settle([tag(400, y, { hold: y + NAT - 20, stale: 0 })], [heap], FRAME)[0];
    expect(held.under).toBe(false);
    expect(held.y).toBe(y + NAT - far);
  });
});

describe('frame after frame', () => {
  const pen = (sx: number, sy: number): Standing => ({ sx, sy, wide: 100, nat: NAT, foot: FOOT, rank: Infinity, under: false, slot: NaN, stale: 0 });

  it('ships lying still: the pennants are where they were, every frame', () => {
    const pens = [pen(734, 520), pen(733, 541), pen(742, 509), pen(730, 526), pen(767, 511)];
    const lie = pens.map((p) => p.sy);
    // (with the harbour's name just clear of the lowest pennant's top: a pixel of rocking must not send it over the name)
    const names: Box[] = [{ x0: 640, x1: 740, y0: 541 + NAT - TAG_TALL / 2 - 23, y1: 541 + NAT - TAG_TALL / 2 - 0.5 }];
    const first = stand(pens, names, FRAME, 1 / 60);
    const side = pens.map((p) => p.under);
    for (let f = 0; f < 600; f++) {
      // (they bob a pixel or so, each to its own beat)
      pens.forEach((p, i) => { p.sy = lie[i] + Math.sin(f * 0.11 * (1 + i * 0.3) + i) * 0.9; });
      const now = stand(pens, names, FRAME, 1 / 60);
      // no pennant leaves its place: it moves with the bobbing at most
      now.forEach((to, i) => expect(Math.abs(to - first[i]), `frame ${f}, pennant ${i}`).toBeLessThan(HOLD_NEAR));
      expect(pens.map((p) => p.under)).toEqual(side);
    }
  });

  it('five ships leaving one quay: no pennant changes its place more than a few times, and all end where they would stand of themselves', () => {
    const rnd = dice(7);
    let allMoves = 0, allSides = 0;
    const ROUNDS = 40;
    for (let round = 0; round < ROUNDS; round++) {
      const pens = Array.from({ length: 5 }, () => pen(700 + rnd() * 30, 500 + rnd() * 30));
      // each sails its own way, a different one for every ship, at twenty to sixty pixels a second
      const ways = pens.map((_, i) => { const a = (i / 5) * Math.PI * 2 + rnd() * 0.9, v = 20 + rnd() * 40; return [Math.cos(a) * v, Math.sin(a) * v * 0.6]; });
      const moves = pens.map(() => 0), sides = pens.map(() => 0);
      // (a sea with no edges: a ship that came close under the bar at the top would rightly have its name hung under it)
      const OPEN = { y0: -5000, y1: 5000 };
      let last = stand(pens, [], OPEN, 1 / 60), lastUnder = pens.map((p) => p.under);
      for (let f = 0; f < 60 * 12; f++) {
        pens.forEach((p, i) => { p.sx += ways[i][0] / 60; p.sy += ways[i][1] / 60; });
        const now = stand(pens, [], OPEN, 1 / 60);
        now.forEach((to, i) => {
          // (a change of place — not a pennant riding along on the one under it, a pixel a frame)
          if (Math.abs(to - last[i]) > HOLD_NEAR) moves[i]++;
          if (pens[i].under !== lastUnder[i]) sides[i]++;
        });
        last = now; lastUnder = pens.map((p) => p.under);
      }
      // (before 2026-12-30's second thoughts a pennant here changed sides several times a second)
      // (measured over 200 such departures: a pennant changes its place 1.9 times on the average, 8 times at the most,
      //  and its side 0.5 times, 4 at the most — in twelve seconds; the first way of it did so several times a SECOND)
      expect(Math.max(...moves), `round ${round}: moves ${moves}`).toBeLessThanOrEqual(8);
      expect(Math.max(...sides), `round ${round}: sides ${sides}`).toBeLessThanOrEqual(4);
      allMoves += moves.reduce((a, b) => a + b, 0); allSides += sides.reduce((a, b) => a + b, 0);
      // twelve seconds on they are hundreds of pixels apart: each name over its own ship, as if alone
      last.forEach((to, i) => expect(to, `round ${round}: pennant ${i}`).toBeCloseTo(NAT, 5));
    }
    expect(allMoves / (ROUNDS * 5)).toBeLessThan(3);
    expect(allSides / (ROUNDS * 5)).toBeLessThan(1);
  });

  it('a pennant never lies on another for longer than it takes to find a new place', () => {
    const rnd = dice(11);
    const pens = Array.from({ length: 5 }, () => pen(600 + rnd() * 200, 400 + rnd() * 100));
    const ways = pens.map(() => [(rnd() - 0.5) * 80, (rnd() - 0.5) * 50]);
    for (let f = 0; f < 60 * 20; f++) {
      pens.forEach((p, i) => {
        p.sx += ways[i][0] / 60; p.sy += ways[i][1] / 60;
        if (p.sx < 500 || p.sx > 900) ways[i][0] *= -1;
        if (p.sy < 350 || p.sy > 550) ways[i][1] *= -1;
      });
      const to = stand(pens, [], FRAME, 1 / 60);
      const boxes = pens.map((p, i) => boxOf({ x: p.sx, wide: p.wide }, p.sy + to[i]));
      for (let i = 0; i < 5; i++) for (let j = i + 1; j < 5; j++) expect(laps(boxes[i], boxes[j]), `frame ${f}: ${i} on ${j}`).toBe(false);
    }
  });
});

describe('what the renderer does with it', () => {
  it('knows how tall each of the player’s ships stands, so that the name floats over the masthead', () => {
    const top = (shape: string) => shipGeo('merchant', OWN_FACTION, shape).top;
    for (const d of DESIGN_IDS) {
      const g = shipGeo('merchant', OWN_FACTION, d === 'trader' ? '' : d);
      g.geo.computeBoundingBox();
      expect(g.top, d).toBeCloseTo(g.geo.boundingBox!.max.y, 5);
      expect(g.top, d).toBeGreaterThan(8);
    }
    // the fast ship carries the tallest masts of the four
    expect(top('runner')).toBeGreaterThan(top('hauler'));
    expect(src('../src/render/ships.ts')).toContain('top: v.info.top * v.scale');
    // and the pennant is pinned at a height of its own: it does not ride the swell with its ship (a pennant that rose
    // and fell beside a harbour's name stepped over the name and back with every wave)
    const index = src('../src/render/index.ts');
    expect(index).toContain('y: PING_DECK, z: pose.z, alert, selected: chosen, top: pose.top + PING_SWELL');
    expect(index).toContain('y: pose.r * 2.1, z: pose.z');
    expect(index).not.toMatch(/(pingShips|wantedShips)\.push\([^\n]*pose\.y/);
  });

  it('gives the pennants the harbours’ names and the red pennants to keep clear of', () => {
    const index = src('../src/render/index.ts');
    expect(index).toContain('labels.portBoxes(keepClear)');
    expect(index).toMatch(/wantedPings\.update\(cam, cssW, cssH, wantedShips, keepClear\);\s*wantedPings\.boxes\(keepClear\);/);
    expect(index).toContain('pings.update(cam, cssW, cssH, pingShips, keepClear)');
    // a name that is switched off, hidden behind a mountain or faded out with distance is not kept clear of
    expect(index).toContain('if (overlays.labels) labels.portBoxes(keepClear)');
    const labels = src('../src/render/labels.ts');
    expect(labels).toContain('if (!it.shown || it.lastO < BOX_FAINT) continue;');
    // and a name is measured again when its words change
    expect(labels.match(/it\.wide = 0/g)!.length).toBeGreaterThanOrEqual(3);
  });

  it('writes where each pennant stands on the pennant itself, and the style sheet no longer says', () => {
    const pings = src('../src/render/pings.ts'), css = src('../src/render/labels.css');
    expect(pings).toContain('p.tag.style.transform = `translate(-50%, -50%) translateY(${p.rel.toFixed(1)}px)`');
    expect(css).not.toMatch(/\.ltw-ping-tag \{[^}]*top: -24px/);
    expect(css).not.toMatch(/\.ltw-wanted \.ltw-ping-tag \{[^}]*top: -8px/);
    expect(src('../src/render/index.ts')).toContain("{ cls: 'ltw-wanted', edge: false, lift: 8, hang: false }");
    // before the first frame it stands where it always did
    expect(css).toContain(`translateY(${-(TAG_LIFT + TAG_H / 2)}px)`);
    // hung under its ship, the stem points up; seen from near, the ring round the ship's point is put out
    expect(css).toContain('.ltw-ping.ltw-under .ltw-ping-tag::after { bottom: auto; top: -6px; }');
    expect(css).toContain('.ltw-ping.ltw-near .ltw-ping-ring { opacity: 0; }');
    expect(RING_NEAR.back).toBeLessThan(RING_NEAR.out);
    expect(MAST_AIR).toBeGreaterThan(0);
  });

  it('tells the player of it', () => {
    const item = NEWS.find((x) => x.id === 'pennants')!;
    expect(item).toBeTruthy();
    expect(NEWS[NEWS.length - 1].n).toBe(NEWS.length);
    for (const dict of [ko, en]) {
      expect(dict['news.pennants']).toBeTruthy();
      expect(dict['news.pennants.how']).toContain('{mine}');
    }
    // (the sentences speak of "very near": the ring is not put out at every distance — RING_NEAR)
    expect(RING_NEAR.out).toBeGreaterThan(20);
  });
});

// --- the pennants themselves, on a page that is not there: just enough of one for Pings to write on ---------------
interface Fake { style: Record<string, string>; className: string; children: Fake[]; textContent: string; cls: Set<string>; on: Record<string, (e: unknown) => void>; classList: { toggle(c: string, on?: boolean): boolean; add(c: string): void; remove(c: string): void; contains(c: string): boolean }; append(...k: Fake[]): void; appendChild(k: Fake): Fake; addEventListener(ev: string, fn: (e: unknown) => void): void; remove(): void; offsetWidth: number }
function fake(): Fake {
  const cls = new Set<string>();
  const el: Fake = {
    style: {}, className: '', children: [], textContent: '', cls, on: {}, offsetWidth: 0,
    classList: {
      toggle: (c, on) => { const want = on === undefined ? !cls.has(c) : on; if (want) cls.add(c); else cls.delete(c); return want; },
      add: (c) => { cls.add(c); }, remove: (c) => { cls.delete(c); }, contains: (c) => cls.has(c),
    },
    append: (...k) => { el.children.push(...k); }, appendChild: (k) => { el.children.push(k); return k; },
    addEventListener: (ev, fn) => { el.on[ev] = fn; }, remove: () => {},
  };
  return el;
}
/** a window W×H looked at straight on: a ship at (x, y) of the world is at (W/2 + x, H/2 − y) of the window */
const W = 1440, H = 900;
function page(max: number, look?: ConstructorParameters<typeof Pings>[2]) {
  (globalThis as unknown as { document: unknown }).document = { createElement: () => fake() };
  const host = fake();
  const pings = new Pings(host as unknown as HTMLElement, max, look);
  const els = (pings.layer as unknown as Fake).children;
  // the name is 94 wide; on the edge it carries an arrow, and is 107
  for (const el of els) Object.defineProperty(el.children[1], 'offsetWidth', { get: () => (el.cls.has('ltw-off') ? 107 : 94) });
  const cam = new THREE.OrthographicCamera(-W / 2, W / 2, H / 2, -H / 2, 0.1, 1000);
  cam.position.set(0, 0, 100);
  cam.updateMatrixWorld(true);
  cam.updateProjectionMatrix();
  const at = (i: number) => {
    const m = /translate3d\(([-\d.]+)px, ([-\d.]+)px/.exec(els[i].style.transform ?? ''), r = /translateY\(([-\d.]+)px\)/.exec(els[i].children[1].style.transform ?? '');
    return { x: m ? +m[1] : NaN, y: m ? +m[2] : NaN, rel: r ? +r[1] : NaN, shown: els[i].style.display !== 'none', off: els[i].cls.has('ltw-off'), under: els[i].cls.has('ltw-under'), near: els[i].cls.has('ltw-near') };
  };
  const ship = (id: string, sx: number, sy: number, mast?: number): PingShip => ({ id, name: id, x: sx - W / 2, y: H / 2 - sy, z: 0, alert: false, selected: false, top: mast === undefined ? undefined : H / 2 - sy + mast });
  return { pings, els, cam, at, ship };
}

describe('the pennants as they are written on the page', () => {
  afterEach(() => { vi.restoreAllMocks(); delete (globalThis as unknown as { document?: unknown }).document; });
  /** the clock in the test's hand: a sixtieth of a second for every frame */
  const clock = () => { let now = 1000; vi.spyOn(performance, 'now').mockImplementation(() => now); return (frames = 1) => { now += frames * 1000 / 60; }; };

  it('one ship alone: its name stands its own height over it, as it always did', () => {
    const tick = clock(), { pings, cam, at, ship } = page(5);
    pings.update(cam, W, H, [ship('a', 700, 500, 6)]);
    tick();
    expect(at(0)).toMatchObject({ x: 700, y: 500, rel: NAT, shown: true, off: false, under: false, near: false });
    expect(at(1).shown).toBe(false);
  });

  it('two ships at one quay: one name over the other at once — and when the first sails off, the second comes down in a while, sliding', () => {
    const tick = clock(), { pings, cam, at, ship } = page(5);
    const two = () => [ship('a', 700, 500, 6), ship('b', 704, 495, 6)];
    pings.update(cam, W, H, two());
    expect(at(0).rel).toBe(NAT);
    expect(at(1).rel).toBeCloseTo(NAT - TAG_TALL + 5, 1); // (5 higher on the screen already: one pennant's height over the other's)
    // the first sails off to the east; the second keeps its place for HOLD_LONG
    const gone = () => [ship('a', 1000, 500, 6), ship('b', 704, 495, 6)];
    for (let f = 0; f < 60 * (HOLD_LONG - 0.2); f++) { tick(); pings.update(cam, W, H, gone()); }
    expect(at(1).rel).toBeCloseTo(NAT - TAG_TALL + 5, 1);
    for (let f = 0; f < 20; f++) { tick(); pings.update(cam, W, H, gone()); }
    // on its way down: neither where it was nor yet where it will be
    expect(at(1).rel).toBeGreaterThan(NAT - TAG_TALL + 5 + 1);
    expect(at(1).rel).toBeLessThan(NAT - 0.5);
    for (let f = 0; f < 90; f++) { tick(); pings.update(cam, W, H, gone()); }
    expect(at(1).rel).toBe(NAT);
  });

  it('keeps off a harbour’s name it is given, and off a pennant on the edge of the window', () => {
    const tick = clock(), { pings, cam, at, ship } = page(5);
    const name: Box = { x0: 660, x1: 760, y0: 500 + NAT - 8, y1: 500 + NAT + 8 };
    pings.update(cam, W, H, [ship('a', 700, 500, 6)], [name]);
    expect(at(0).rel + 500 + TAG_TALL / 2).toBeLessThanOrEqual(name.y0 + 0.11);
    tick();
    // a ship out of view to the east, level with one in view close to the edge: the edge pennant is where it is, the other gives way
    const p2 = page(5);
    p2.pings.update(p2.cam, W, H, [ship('far', 2000, 400, 6), ship('near', 1380, 400 - NAT, 6)]);
    const e = p2.at(0), n = p2.at(1);
    expect(e.off).toBe(true);
    expect(n.off).toBe(false);
    expect(Math.abs(n.y + n.rel - e.y)).toBeGreaterThanOrEqual(TAG_H - 0.2);
  });

  it('a pennant gone to the edge is measured with its arrow, and stays 6 pixels inside the window; back in view it is measured again', () => {
    // (found by the reviewer: the width measured in view was kept on the edge, and the name reached out of the window)
    const tick = clock(), { pings, cam, at, ship } = page(5);
    pings.update(cam, W, H, [ship('a', 700, 500, 6)]);
    tick();
    pings.update(cam, W, H, [ship('a', 2600, 500, 6)]);
    expect(at(0)).toMatchObject({ off: true, rel: 0 });
    expect(at(0).x + 107 / 2).toBeLessThanOrEqual(W - 6 + 0.11);
    tick();
    pings.update(cam, W, H, [ship('a', 700, 500, 6)]);
    expect(at(0)).toMatchObject({ off: false, rel: NAT, x: 700 }); // (simply there: not slid in from the edge)
    expect(pings.boxes()[0]).toMatchObject({ x0: 700 - 47, x1: 700 + 47 });
  });

  it('seen from near the name floats over the masthead and the ring is put out; from far both are as they were', () => {
    const tick = clock(), { pings, cam, at, ship } = page(5);
    pings.update(cam, W, H, [ship('a', 700, 500, 90)]);
    expect(at(0).rel).toBeCloseTo(-(90 + MAST_AIR + TAG_H / 2), 1);
    expect(at(0).near).toBe(true);
    tick();
    // the mast between the two marks: the ring stays out (it does not flicker at the mark)
    pings.update(cam, W, H, [ship('a', 700, 500, (RING_NEAR.out + RING_NEAR.back) / 2)]);
    expect(at(0).near).toBe(true);
    tick();
    pings.update(cam, W, H, [ship('a', 700, 500, 10)]);
    expect(at(0)).toMatchObject({ near: false });
    for (let f = 0; f < 120; f++) { tick(); pings.update(cam, W, H, [ship('a', 700, 500, 10)]); }
    expect(at(0).rel).toBe(NAT);
  });

  it('close under the bar at the top a ship of the player’s has its name under it — a pirate with a price never: under that point are the sails', () => {
    const tick = clock(), mine = page(5), red = page(4, { cls: 'ltw-wanted', edge: false, lift: 8, hang: false });
    mine.pings.update(mine.cam, W, H, [mine.ship('a', 700, 90, 6)]);
    expect(mine.at(0)).toMatchObject({ under: true, off: false });
    expect(mine.at(0).rel).toBe(FOOT);
    tick();
    const name: Box = { x0: 600, x1: 800, y0: 0, y1: 120 };
    for (const y of [70, 90, 110, 300]) {
      red.pings.update(red.cam, W, H, [red.ship('p', 700, y)], y === 300 ? [{ ...name, y0: 250, y1: 300 }] : [name]);
      expect(red.at(0).under, `y ${y}`).toBe(false);
      expect(Number.isFinite(red.at(0).rel), `y ${y}`).toBe(true);
    }
    // alone, it stands 8 over its point, as the style sheet used to put it
    red.pings.update(red.cam, W, H, [red.ship('q', 700, 500)]);
    expect(red.at(0).rel).toBe(-(8 + TAG_H / 2));
  });

  it('through ships lost, hidden and handed on, nothing but a number is ever written', () => {
    const tick = clock(), { pings, els, cam, ship } = page(5);
    const fleets: PingShip[][] = [
      [ship('a', 700, 500, 6), ship('b', 702, 498, 6), ship('c', 698, 503, 6)],
      [ship('a', 700, 500, 6), ship('c', 698, 503, 6)], // (b is lost: c moves up into its pennant)
      [],
      [ship('c', -300, 503, 6), ship('d', 700, 80, 6), ship('e', 700, 2000, 6)],
      [ship('c', 698, 503, 200), ship('d', 700, 500, 6)],
    ];
    for (let f = 0; f < 300; f++) {
      tick();
      pings.visible = f % 97 !== 50;
      pings.update(cam, W, H, fleets[Math.floor(f / 60)]);
      for (const el of els) {
        if (el.style.display === 'none') continue;
        expect(el.style.transform, `frame ${f}`).toMatch(/^translate3d\(-?\d+\.\dpx, -?\d+\.\dpx, 0\)$/);
        expect(el.children[1].style.transform, `frame ${f}`).toMatch(/^translate\(-50%, -50%\) translateY\(-?\d+\.\dpx\)$/);
      }
    }
    // a pennant handed to another ship stands where that ship's would, not where the last one's stood
    const two = page(5);
    two.pings.update(two.cam, W, H, [ship('a', 700, 500, 6), ship('b', 702, 498, 6)]);
    tick();
    two.pings.update(two.cam, W, H, [ship('b', 702, 498, 6)]);
    expect(two.at(0)).toMatchObject({ x: 702, y: 498, rel: NAT });
  });

  it('a press on a pennant chooses its ship, wherever the pennant stands', () => {
    clock();
    const { pings, els, cam, ship } = page(5);
    const chosen: [string, boolean][] = [];
    pings.onClick = (id, off) => chosen.push([id, off]);
    pings.update(cam, W, H, [ship('a', 700, 500, 6), ship('b', 701, 499, 6), ship('c', 699, 501, 6), ship('d', 700, 502, 6), ship('e', 2600, 500, 6)]);
    expect(els.filter((el) => el.cls.has('ltw-under')).length).toBeGreaterThan(0);
    els.forEach((el) => el.children[1].on.click({ stopPropagation() {} }));
    expect(chosen).toEqual([['a', false], ['b', false], ['c', false], ['d', false], ['e', true]]);
  });
});
