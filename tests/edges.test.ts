// The small window (1280×720): what two play-testers saw there — the pennants of the player's ships out of view sliding
// under the list of ships and the chronicle, "show at sea" setting a ship down under a card, and two petitions squeezing
// the card that meets a returning player until its own button was below the scroll. The reckoning is held here; what
// app.ts and the style sheet do with it is read from their text (a page is needed to run them).
import { readFileSync } from 'node:fs';
import * as THREE from 'three';
import { describe, expect, it } from 'vitest';
import { EDGE_PAD, SEA_LEAST, TAG_TALL, apart, clearOf, clearSea, edgePads, footOf, keepInView, seaAim, spread, type Box, type EdgeRoom } from '../src/render/pings';
import { LEAD_FALL, LEAD_MOST, pitchAt, seaShift } from '../src/render/camera';
import { PETS_FOLD_UNDER, PETS_SETTLE_MS, foldPetitions, petsSettling } from '../src/ui/anchor';
import { ko } from '../src/ui/lang/ko';
import { en } from '../src/ui/lang/en';

const src = (path: string) => readFileSync(new URL(path, import.meta.url), 'utf8');

// the window of the play-tests, with what stood in it (measured in the browser): the buttons and the list of ships on
// the left, the chronicle under them, the side panel on the right, a card and the folded petitions beside it
const W = 1280, H = 720;
const toggles: Box = { x0: 14, y0: 84, x1: 46, y1: 267 };
const dock: Box = { x0: 56, y0: 84, x1: 213, y1: 235 };
const feed: Box = { x0: 14, y0: 447, x1: 386, y1: 706 };
const card: Box = { x0: 488, y0: 84, x1: 868, y1: 603 };
const pets: Box = { x0: 538, y0: 671, x1: 868, y1: 706 };
const under = (x: number, y: number, wide: number, b: Box) => x + wide / 2 > b.x0 && x - wide / 2 < b.x1 && y + TAG_TALL / 2 > b.y0 && y - TAG_TALL / 2 < b.y1;

describe('the pennants on the edge of the window keep clear of the interface on every side', () => {
  it('keeps the old pads as the least, and adds what is covered', () => {
    expect(edgePads({})).toEqual(EDGE_PAD);
    expect(edgePads({ right: 398 })).toEqual({ ...EDGE_PAD, r: EDGE_PAD.r + 398 }); // (as setEdgeRoom(398) always did)
    expect(edgePads({ left: 200, top: 72, bottom: 10 })).toEqual({ l: EDGE_PAD.l + 200, r: EDGE_PAD.r, t: EDGE_PAD.t, b: EDGE_PAD.b });
    expect(edgePads({ top: 140, bottom: 60 })).toMatchObject({ t: 152, b: 72 });
    expect(edgePads({ left: -5, right: NaN })).toEqual(EDGE_PAD);
  });

  it('holds the whole name clear of what covers the left, as of the right', () => {
    // as it was: only the window's own edges
    expect(keepInView(26, 120, 1280)).toBe(66);
    expect(keepInView(1270, 120, 1280)).toBe(1214);
    // with 200 covered on the left the name begins after it
    expect(keepInView(26, 120, 1280, 6, 200)).toBe(266);
    expect(keepInView(700, 120, 1280, 6, 200)).toBe(700);
    // (no room at all: the middle of what there is)
    expect(keepInView(26, 300, 400, 6, 200)).toBe(300);
  });

  it('moves a pennant out from under the chronicle, the list of ships and a card — by the shortest way', () => {
    const blocks = [toggles, dock, feed, card, pets];
    const lim = (wide: number): Box => ({ x0: wide / 2 + 6, x1: W - 398 - wide / 2 - 6, y0: EDGE_PAD.t, y1: H - EDGE_PAD.b });
    // on the left edge beside the chronicle, a little below its top: lifted over it
    let at = clearOf(66, 470, 120, blocks, lim(120));
    expect(at.x).toBe(66);
    expect(at.y).toBeLessThan(feed.y0 - TAG_TALL / 2);
    // deep in it, nearer its right side: out to its right, at the same height
    at = clearOf(300, 640, 120, blocks, lim(120));
    expect(at).toEqual({ x: feed.x1 + 66, y: 640 });
    // (and from its far corner, up is the shorter way)
    expect(clearOf(66, 600, 120, blocks, lim(120))).toEqual({ x: 66, y: feed.y0 - TAG_TALL / 2 - 3 });
    // under the list of ships at the top: below it or beside it, and under nothing
    at = clearOf(66, 110, 120, blocks, lim(120));
    for (const b of blocks) expect(under(at.x, at.y, 120, b)).toBe(false);
    // at the panel's edge, where the card stands beside the panel: under the card (nearer than its far side) …
    at = clearOf(W - 398 - 66, 300, 120, blocks, lim(120));
    expect(at).toEqual({ x: W - 398 - 66, y: card.y1 + TAG_TALL / 2 + 3 });
    // … and from the card's left half, out to its left
    expect(clearOf(540, 300, 120, blocks, lim(120))).toEqual({ x: card.x0 - 66, y: 300 });
    // every place along the left and the bottom edge ends under nothing
    for (let y = EDGE_PAD.t; y <= H - EDGE_PAD.b; y += 7) {
      const p = clearOf(66, y, 120, blocks, lim(120));
      for (const b of blocks) expect(under(p.x, p.y, 120, b)).toBe(false);
    }
    for (let x = 66; x <= W - 398 - 66; x += 11) {
      const p = clearOf(x, H - EDGE_PAD.b, 120, blocks, lim(120));
      for (const b of blocks) expect(under(p.x, p.y, 120, b)).toBe(false);
    }
    // a pennant under nothing is left alone, and one with nowhere to go stays where it was
    expect(clearOf(300, 300, 120, blocks, lim(120))).toEqual({ x: 300, y: 300 });
    expect(clearOf(100, 100, 120, [{ x0: 0, y0: 0, x1: 2000, y1: 2000 }], lim(120))).toEqual({ x: 100, y: 100 });
  });

  it('does not push a second pennant down onto the chronicle when two point the same way', () => {
    const blocks = [toggles, dock, feed];
    // two ships out of view to the south-west: both lifted to just over the chronicle, on one another
    const a = clearOf(54, 470, 95, blocks, { x0: 54, x1: 1200, y0: 96, y1: 690 });
    const b = clearOf(65, 480, 118, blocks, { x0: 65, x1: 1200, y0: 96, y1: 690 });
    const tags = [{ ...a, wide: 95 }, { ...b, wide: 118 }].map((t) => ({ ...t, foot: footOf(t.x, t.y, t.wide, blocks, 690) }));
    expect(tags[0].foot).toBe(tags[0].y);
    const ys = apart(tags, 96, 690);
    expect(Math.abs(ys[0] - ys[1])).toBeGreaterThanOrEqual(TAG_TALL);
    ys.forEach((y, i) => expect(under(tags[i].x, y, tags[i].wide, feed)).toBe(false));
    // (without a foot the old reckoning stands: the pile goes down to the window's own foot)
    expect(apart([{ x: 60, y: 300, wide: 100 }, { x: 60, y: 300, wide: 100 }], 96, 870)).toEqual([300, 300 + TAG_TALL]);
    // a block that is not under the pennant, or is above it, sets no foot
    expect(footOf(600, 300, 100, blocks, 690)).toBe(690);
    expect(footOf(100, 300, 100, [dock], 690)).toBe(690);
  });
});

describe('four ships out of view the same way, in a window 1024×640 (found in review)', () => {
  // the list of ships with four ships in it, the chronicle under it: room for two pennants between them on the left edge
  const list: Box = { x0: 56, y0: 84, x1: 219, y1: 317 };
  const chron: Box = { x0: 14, y0: 396, x1: 386, y1: 626 };
  const blocks = [{ x0: 14, y0: 84, x1: 46, y1: 267 }, list, chron];
  const frame: Box = { x0: 0, x1: 1024, y0: EDGE_PAD.t, y1: 640 - EDGE_PAD.b };
  const hits = (a: { x: number; y: number; wide: number }, b: Box) => a.x + a.wide / 2 > b.x0 && a.x - a.wide / 2 < b.x1 && a.y + TAG_TALL / 2 > b.y0 && a.y - TAG_TALL / 2 < b.y1;

  it('draws none of them under the list of ships or the chronicle, and none on another', () => {
    for (const y0 of [340, 356, 372, 380]) for (const n of [2, 3, 4, 5]) {
      const wides = [95, 118, 104, 126, 110].slice(0, n);
      // (as Pings.update has them: each already moved clear by itself, all to the same strip of sea)
      const tags = wides.map((wide, i) => ({ ...clearOf(wide / 2 + 6, y0 + i * 3, wide, blocks, { x0: wide / 2 + 6, x1: 1024 - wide / 2 - 6, y0: frame.y0, y1: frame.y1 }), wide }));
      const at = spread(tags, blocks, frame).map((p, i) => ({ ...p, wide: wides[i] }));
      for (const a of at) {
        for (const b of blocks) expect(hits(a, b)).toBe(false);
        expect(a.x - a.wide / 2).toBeGreaterThanOrEqual(0);
        expect(a.x + a.wide / 2).toBeLessThanOrEqual(1024);
        expect(a.y).toBeGreaterThanOrEqual(frame.y0);
        expect(a.y).toBeLessThanOrEqual(frame.y1);
      }
      for (let i = 0; i < at.length; i++) for (let j = i + 1; j < at.length; j++) {
        expect(hits(at[i], { x0: at[j].x - at[j].wide / 2, x1: at[j].x + at[j].wide / 2, y0: at[j].y - TAG_TALL / 2, y1: at[j].y + TAG_TALL / 2 })).toBe(false);
      }
      // two stay on the edge, between the list and the chronicle; the rest stand out beside a block
      expect(at.filter((a) => a.x < 80 && a.y > list.y1 && a.y < chron.y0).length).toBe(Math.min(n, 2));
    }
  });

  it('is apart and nothing more when no block is in the way', () => {
    const tags = [{ x: 60, y: 300, wide: 100 }, { x: 60, y: 300, wide: 100 }, { x: 900, y: 300, wide: 100 }];
    expect(spread(tags, [], frame)).toEqual([{ x: 60, y: 300 }, { x: 60, y: 300 + TAG_TALL }, { x: 900, y: 300 }]);
    expect(spread(tags, [chron], frame).map((p) => p.y)).toEqual(apart(tags, frame.y0, frame.y1));
  });
});

describe('the sea that can be seen, and the middle of it', () => {
  it('is the whole window when nothing is told of — and a thing flown to stands in the middle, as it always did', () => {
    expect(clearSea(W, H, {})).toEqual({ x0: 0, y0: 0, x1: W, y1: H });
    expect(seaAim(W, H, {})).toEqual({ x: 0, y: 0 });
  });

  it('is the largest piece nothing lies over', () => {
    // the side panel alone: all that is left of it
    expect(clearSea(W, H, { right: 398 })).toEqual({ x0: 0, y0: 0, x1: 882, y1: H });
    expect(seaAim(W, H, { right: 398 })).toEqual({ x: -199, y: 0 });
    // the play-test: panel, card beside it, chronicle, list of ships — the sea is the piece between list and card, over the chronicle
    const room: EdgeRoom = { right: 398, top: 72, blocks: [toggles, dock, feed, card, pets] };
    const sea = clearSea(W, H, room)!;
    expect(sea).toEqual({ x0: dock.x1, y0: 72, x1: card.x0, y1: feed.y0 });
    for (const b of room.blocks!) expect(b.x1 <= sea.x0 || b.x0 >= sea.x1 || b.y1 <= sea.y0 || b.y0 >= sea.y1).toBe(true);
    const aim = seaAim(W, H, room);
    expect(aim.x).toBe((dock.x1 + card.x0) / 2 - W / 2);
    expect(aim.y).toBe((72 + feed.y0) / 2 - H / 2);
    // blocks outside the window, or under the panel, change nothing
    expect(clearSea(W, H, { right: 398, blocks: [{ x0: 900, y0: 0, x1: 1280, y1: 720 }, { x0: -50, y0: -50, x1: 0, y1: 900 }] })).toEqual({ x0: 0, y0: 0, x1: 882, y1: H });
  });

  it('is nothing when what is left is too small to steer a ship into: the view is then as it always was', () => {
    // a window with everything open and one strip of sea 150 wide
    const room: EdgeRoom = { right: 398, blocks: [{ x0: 0, y0: 0, x1: 250, y1: 720 }, { x0: 400, y0: 0, x1: 882, y1: 720 }] };
    expect(SEA_LEAST.wide).toBeGreaterThan(150);
    expect(clearSea(W, H, room)).toBeNull();
    expect(seaAim(W, H, room)).toEqual({ x: 0, y: 0 });
    expect(seaAim(W, H, { blocks: [{ x0: 0, y0: 0, x1: W, y1: H }] })).toEqual({ x: 0, y: 0 });
    // more covered than there is window (a panel wider than a tiny window): no sea, and never one at a place outside it
    expect(clearSea(300, 400, { right: 398 })).toBeNull();
    expect(clearSea(300, 400, { left: 500, blocks: [{ x0: 0, y0: 0, x1: 100, y1: 100 }] })).toBeNull();
    expect(seaAim(300, 400, { right: 398 })).toEqual({ x: 0, y: 0 });
  });
});

describe('a thing flown to stands where the view is aimed', () => {
  // the camera as CameraRig.apply sets it, looking at (tx, tz)
  const camera = (tx: number, tz: number, dist: number, pitch: number, yaw: number, aspect: number) => {
    const cam = new THREE.PerspectiveCamera(36, aspect, 2, 20000);
    const cp = Math.cos(pitch), sp = Math.sin(pitch);
    cam.position.set(tx + Math.sin(yaw) * cp * dist, sp * dist + 3, tz + Math.cos(yaw) * cp * dist);
    cam.lookAt(tx, 3 + dist * 0.01, tz);
    cam.updateProjectionMatrix();
    cam.updateMatrixWorld(true);
    return cam;
  };
  const screen = (cam: THREE.Camera, x: number, z: number) => {
    const v = new THREE.Vector3(x, 0, z).project(cam);
    return { x: (v.x * 0.5 + 0.5) * W, y: (-v.y * 0.5 + 0.5) * H };
  };

  it('looking at the thing less the shift sets it down at the aim — near and far, turned and tilted', () => {
    const ship = { x: 240, z: 120 };
    let exact = 0, all = 0;
    for (const dist of [120, 320, 700, 1980]) for (const yaw of [0, 0.9, -2.4]) for (const tilt of [0, 0.3, -0.2]) for (const aim of [{ x: -290, y: -95 }, { x: 180, y: 40 }, { x: 0, y: 150 }]) {
      const pitch = pitchAt(dist, tilt);
      const o = seaShift(aim.x, aim.y, H, 36, dist, pitch, yaw);
      all++;
      expect(Math.hypot(o.x, o.z)).toBeLessThanOrEqual(LEAD_MOST * dist);
      // (a lead longer than half the most is bent short of the aim: seen from low and near, tilted flat)
      if (Math.hypot(o.x, o.z) > (LEAD_MOST * dist) / 2 - 1e-6) continue;
      exact++;
      const cam = camera(ship.x - o.x, ship.z - o.z, dist, pitch, yaw, W / H);
      // where the middle of the window looks, the ship stood before: now it stands `aim` from there
      const mid = screen(camera(ship.x, ship.z, dist, pitch, yaw, W / H), ship.x, ship.z);
      const at = screen(cam, ship.x, ship.z);
      expect(at.x - mid.x).toBeCloseTo(aim.x, 3);
      expect(at.y - mid.y).toBeCloseTo(aim.y, 3);
    }
    // (as the camera stands by itself — not tilted by hand — every one of them is exact)
    expect(exact).toBeGreaterThanOrEqual((all * 2) / 3);
    for (const dist of [120, 320, 700, 1980]) for (const aim of [{ x: -290, y: -95 }, { x: 180, y: 40 }, { x: 0, y: 150 }]) {
      const o = seaShift(aim.x, aim.y, H, 36, dist, pitchAt(dist), 0);
      expect(Math.hypot(o.x, o.z)).toBeLessThan((LEAD_MOST * dist) / 2);
    }
  });

  it('never jolts as the view is tilted flat: the lead changes by small steps and stays under its most (found in review)', () => {
    // (it grew to four times the distance and was then cut to nothing in one step: a followed ship leapt across the window)
    for (const dist of [120, 320, 700, 1980]) for (const yaw of [0, 1.1]) for (const aim of [{ x: -290, y: -95 }, { x: -199, y: 0 }, { x: 60, y: -180 }, { x: 180, y: 120 }]) {
      let last = seaShift(aim.x, aim.y, H, 36, dist, 1.5, yaw);
      for (let pitch = 1.5; pitch >= 0.13 - 1e-9; pitch -= 0.002) {
        const o = seaShift(aim.x, aim.y, H, 36, dist, pitch, yaw);
        expect(Math.hypot(o.x, o.z)).toBeLessThanOrEqual(LEAD_MOST * dist + 1e-9);
        expect(Math.hypot(o.x - last.x, o.z - last.z)).toBeLessThan(0.05 * dist);
        last = o;
      }
    }
    // and across the window at a flat tilt, likewise (the aim itself moving towards the sky)
    let last = seaShift(-200, 300, H, 36, 320, 0.2, 0);
    for (let py = 300; py >= -360; py -= 2) {
      const o = seaShift(-200, py, H, 36, 320, 0.2, 0);
      expect(Math.hypot(o.x - last.x, o.z - last.z)).toBeLessThan(0.05 * 320);
      last = o;
    }
    expect(LEAD_FALL.all).toBeGreaterThan(LEAD_FALL.none);
  });

  it('is nothing for no aim, and for an aim at the sky', () => {
    expect(seaShift(0, 0, H, 36, 320, pitchAt(320), 0.4)).toEqual({ x: 0, z: 0 });
    // tilted flat, the top of the window looks over the horizon
    expect(seaShift(0, -350, H, 36, 320, 0.13, 0)).toEqual({ x: 0, z: 0 });
    expect(seaShift(50, 50, 0, 36, 320, pitchAt(320), 0)).toEqual({ x: 0, z: 0 });
    // to the right on the screen is +x on the sea for a camera that has not been turned
    const o = seaShift(100, 0, H, 36, 320, pitchAt(320), 0);
    expect(o.x).toBeGreaterThan(0);
    expect(Math.abs(o.z)).toBeLessThan(1e-9);
  });

  it('is wired: the aim is taken when a flight or a follow begins — telling of the room, and a new size, move nothing', () => {
    const cam = src('../src/render/camera.ts');
    expect(cam).toContain('({ x, z } = this.lead(x, z, td));');
    expect(cam).toContain('({ x, z } = this.lead(x, z, this.fly ? this.fly.td : this.gdist));');
    const idx = src('../src/render/index.ts');
    // (setEdgeRoom tells the pennants; it neither flies nor sets the aim — a card opening under a followed ship slid the view)
    const told = idx.slice(idx.indexOf('setEdgeRoom(room) {'), idx.indexOf('setLang(l)'));
    expect(told).toContain('pings.setRoom(edgeRoom)');
    expect(told).not.toMatch(/flyTo|track\(|aim\(\);/);
    const sized = idx.slice(idx.indexOf('function resize() {'), idx.indexOf('const ro ='));
    expect(sized).not.toMatch(/aim\(\);/);
    // the aim is taken just before the flight, in focusOn and in follow
    expect(idx.match(/aim\(\);\s*(if \(pose\) )?rig\.flyTo\(/g)?.length).toBe(2);
    // and the room is known before the flight: the choice (which opens the panel) comes before focusOn
    expect(idx).toMatch(/if \(opts\.onPick\) opts\.onPick\(sel\);\s*if \(offscreen\) focusOn\(sel\);/);
    const app = src('../src/ui/app.ts');
    const ev = app.slice(app.indexOf('private focusEvent(id: number) {'), app.indexOf('private focusEvent(id: number) {') + 1200);
    expect(ev.indexOf('focusOn(e.pos)')).toBeGreaterThan(ev.lastIndexOf('this.select('));
    const sel = app.slice(app.indexOf('  select(sel: Selection, focus = false) {'), app.indexOf('  pick(sel: Selection) {'));
    expect(sel.indexOf('this.sendEdges()')).toBeGreaterThan(0);
    expect(sel.indexOf('if (focus) this.focus(sel)')).toBeGreaterThan(sel.indexOf('this.sendEdges()'));
  });
});

describe('a short window gives the card room: the petitions fold into one bar', () => {
  const base = { winH: 720, card: true, cards: 2, cramped: true, unfolded: false, folded: false };

  it('folds only under a card that does not fit, in a short window', () => {
    expect(foldPetitions(base)).toBe(true);
    expect(foldPetitions({ ...base, card: false })).toBe(false);
    expect(foldPetitions({ ...base, cramped: false })).toBe(false);
    expect(foldPetitions({ ...base, cards: 0 })).toBe(false);
    expect(foldPetitions({ ...base, winH: PETS_FOLD_UNDER + 1 })).toBe(false);
    expect(foldPetitions({ ...base, winH: 900 })).toBe(false);
  });

  it('stays folded while the card is up (the card, given room, is no longer cramped), and unfolded once the player has said so', () => {
    expect(foldPetitions({ ...base, folded: true, cramped: false })).toBe(true);
    expect(foldPetitions({ ...base, folded: true, unfolded: true })).toBe(false);
    expect(foldPetitions({ ...base, unfolded: true })).toBe(false);
    // the card is closed, or the last petition has gone: the stack is as it was
    expect(foldPetitions({ ...base, folded: true, card: false })).toBe(false);
    expect(foldPetitions({ ...base, folded: true, cards: 0 })).toBe(false);
  });

  it('is folded with a class on the stack itself (so --pet-h follows), behind the days sailed at once, with a real button', () => {
    const css = src('../src/ui/styles.css');
    expect(css).toContain('.petitions.folded > :not(.pet-fold) { display: none; }');
    expect(css).toContain('.petitions.folded > .pet-fold { display: flex; }');
    expect(css).toContain('.petitions.hushed { display: none; }');
    const app = src('../src/ui/app.ts');
    expect(app).toContain("document.createElement('button')");
    expect(app).toContain("bar.dataset.act = 'pets-unfold'");
    // (the days sailed at once, and a finger already pressing, come first)
    expect(app.slice(app.indexOf('private foldPets() {'), app.indexOf('private cardUp()'))).toContain('if (this.catching || this.pointerDown) return;');
    // the cards and the petitions stand beside the open panel where app.ts reckons them
    expect(app).toContain('const INSP_WIDE = 398;');
    expect(css).toContain('.has-insp .petitions, .has-insp .gazette { right: 412px; }');
  });

  it('holds the buttons back for a moment when the stack comes back by itself (a press meant for the bar answered a petition: found in review)', () => {
    expect(PETS_SETTLE_MS).toBeGreaterThanOrEqual(500);
    expect(petsSettling(1000, null)).toBe(false);
    expect(petsSettling(1000, 1000)).toBe(true);
    expect(petsSettling(1000 + PETS_SETTLE_MS - 1, 1000)).toBe(true);
    expect(petsSettling(1000 + PETS_SETTLE_MS, 1000)).toBe(false);
    // only the pointer is held back (the keyboard still answers), and not after the player's own press on the bar
    expect(src('../src/ui/styles.css')).toContain('.petitions.settling button { pointer-events: none; }');
    const app = src('../src/ui/app.ts');
    expect(app).toMatch(/if \(!fold\) \{ this\.petsSettleAt = performance\.now\(\); pets\.classList\.add\('settling'\); \}/);
    const byHand = app.slice(app.indexOf('private unfoldPets() {'), app.indexOf('private settlePets() {'));
    // (by hand too: the second press of a double click on the bar must not answer a petition)
    expect(byHand).toContain("pets.classList.remove('folded')");
    expect(byHand).toContain("classList.add('settling')");
  });

  it('unfolded under one card is not unfolded under the next, and the lantern is never folded (found in review)', () => {
    const app = src('../src/ui/app.ts');
    const fold = app.slice(app.indexOf('private foldPets() {'), app.indexOf('private cardUp()'));
    // the card is told from the next one before anything returns early (the days sailed at once)
    expect(fold.indexOf('this.petsUnfoldedUnder !== up?.id')).toBeGreaterThan(0);
    expect(fold.indexOf('this.petsUnfoldedUnder !== up?.id')).toBeLessThan(fold.indexOf('if (this.catching || this.pointerDown) return;'));
    // a new ledger each morning, and the card of the moment
    expect(app).toMatch(/this\.el\.gazette\.classList\.add\('open'\);\s*this\.ledgerUp = \{\};/);
    expect(app).toContain('id: this.awayCard ?? this.el.away');
    // with the cards switched off there is nothing to fold
    expect(fold).toContain("this.host.settings.petCards ? pets.querySelectorAll('.petition').length : 0");
  });

  it('says so in both languages, with the same slots', () => {
    for (const key of ['pet.fold', 'pet.fold.tip']) {
      const slots = (s: string) => (s.match(/\{\w+\}/g) ?? []).sort().join();
      expect(ko[key]).toBeTruthy();
      expect(en[key]).toBeTruthy();
      expect(slots(ko[key])).toBe(slots(en[key]));
    }
    expect(ko['pet.fold']).toContain('{n}');
  });
});
