// Small things mended on the polishing night of 2026-12-23: each of them was seen on the screen by a play-tester
// (a panel that slid away under the reader, a name hanging out of the window, "0 days old", three counts of one
// larder …). The pure parts of the mending are held here.
import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import { bannerPlace, holdAt, menuTabStop, scrollFor, type Block } from '../src/ui/anchor';
import { almanacHtml } from '../src/ui/almanac';
import { thinnestStaple } from '../src/sim/economy';
import { TAG_TALL, apart, keepInView } from '../src/render/pings';
import { bindWorld, clock, dayLabel, dayOf, eventHtml, setLang, tx } from '../src/ui/i18n';
import { coverNow, daysOf, feastWhen, inspectorHtml, portKind } from '../src/ui/inspector';
import { NEWS, NEWS_IN_MENU } from '../src/ui/news';
import { newsCardHtml } from '../src/ui/welcome';
import { newFleetUi } from '../src/ui/fleet';
import { createWorld } from '../src/sim/world';
import { advance } from '../src/sim/sim';
import { consRate } from '../src/sim/economy';
import { ko } from '../src/ui/lang/ko';
import { en } from '../src/ui/lang/en';

const read = (html: string) => html.replace(/<[^>]*>/g, ' ').replace(/\s+/g, ' ');

describe('a reader keeps their place in a panel that is rebuilt', () => {
  // four blocks, 100 tall each, the second of which grows and shrinks as a ship docks and leaves
  const panel = (second: number): Block[] => {
    const tall = [100, second, 100, 100];
    const keys = ['Boons', 'What she is doing', 'Strategy', 'Logbook'];
    let top = 0;
    return keys.map((key, i) => ({ key, top, bottom: (top += tall[i]) }));
  };

  it('holds the block at the top of the view, however the blocks above it change', () => {
    const before = panel(100);
    const hold = holdAt(before, 330); // 30 into the logbook
    expect(hold).toEqual({ key: 'Logbook', nth: 0, into: 30 });
    expect(scrollFor(panel(580), hold, 330)).toBe(100 + 580 + 100 + 30);
    expect(scrollFor(panel(20), hold, 330)).toBe(100 + 20 + 100 + 30);
    // …and it is where it was when nothing changed
    expect(scrollFor(before, hold, 330)).toBe(330);
  });

  it('leaves a panel that was not scrolled at its top, and falls back when the block is gone', () => {
    expect(holdAt(panel(100), 0)).toBeNull();
    expect(scrollFor(panel(300), null, 0)).toBe(0);
    const hold = holdAt(panel(100), 250);
    expect(hold?.key).toBe('Strategy');
    expect(scrollFor(panel(100).filter((b) => b.key !== 'Strategy'), hold, 250)).toBe(250);
    // scrolled past every block (a foot below them): nothing to hold
    expect(holdAt(panel(100), 999)).toBeNull();
  });

  it('tells two blocks of one name apart by their order', () => {
    const twice: Block[] = [{ key: 'A', top: 0, bottom: 50 }, { key: 'B', top: 50, bottom: 100 }, { key: 'A', top: 100, bottom: 200 }];
    const hold = holdAt(twice, 120);
    expect(hold).toEqual({ key: 'A', nth: 1, into: 20 });
    const grown: Block[] = [{ key: 'A', top: 0, bottom: 90 }, { key: 'B', top: 90, bottom: 140 }, { key: 'A', top: 140, bottom: 240 }];
    expect(scrollFor(grown, hold, 120)).toBe(160);
  });
});

describe('a pennant on the edge of the screen', () => {
  it('stays whole inside the window', () => {
    expect(keepInView(26, 110, 1440)).toBe(61); // (was centred on 26: half the name hung out on the left)
    expect(keepInView(1414, 110, 1440)).toBe(1440 - 61);
    expect(keepInView(700, 110, 1440)).toBe(700);
    // a window narrower than the name: the middle
    expect(keepInView(10, 300, 200)).toBe(100);
    // with the side panel open the window ends where the panel begins: the name does not run under it
    expect(keepInView(1270, 110, 1280 - 398)).toBe(1280 - 398 - 61);
  });

  it('pennants on the edge that would lie on one another are set one under the other (2026-12-27)', () => {
    const clear = (tags: { x: number; wide: number }[], ys: number[]) => {
      for (let a = 0; a < tags.length; a++) for (let b = a + 1; b < tags.length; b++) {
        if (Math.abs(tags[a].x - tags[b].x) < (tags[a].wide + tags[b].wide) / 2 + 6) expect(Math.abs(ys[a] - ys[b])).toBeGreaterThanOrEqual(TAG_TALL);
      }
    };
    // two ships out of view the same way: one stays, the other goes under it
    const two = [{ x: 1380, y: 400, wide: 120 }, { x: 1380, y: 404, wide: 110 }];
    const y2 = apart(two, 96, 870);
    expect(y2[0]).toBe(400);
    clear(two, y2);
    // those that do not touch are left where they are
    const far = [{ x: 60, y: 300, wide: 100 }, { x: 1380, y: 300, wide: 100 }, { x: 60, y: 500, wide: 100 }];
    expect(apart(far, 96, 870)).toEqual([300, 300, 500]);
    // five piled in the bottom corner stay in the window and clear of each other
    const five = [0, 1, 2, 3, 4].map((i) => ({ x: 1370, y: 866 + i, wide: 120 }));
    const y5 = apart(five, 96, 870);
    clear(five, y5);
    for (const y of y5) { expect(y).toBeLessThanOrEqual(870); expect(y).toBeGreaterThanOrEqual(96); }
  });

  it('is asked for as many times as the player may have ships (read from the source: a page is needed to build them)', () => {
    // (three were made, from the days of three ships: the fourth and fifth ship had no name over them. A page is
    //  needed to build them, so the line that makes them is read instead.)
    const src = readFileSync(new URL('../src/render/index.ts', import.meta.url), 'utf8');
    expect(src).toContain('new Pings(container, OWN_MAX)');
    expect(readFileSync(new URL('../src/render/pings.ts', import.meta.url), 'utf8')).not.toMatch(/max = \d/);
  });
});

describe('days and hours as they are written', () => {
  it('files midnight under the day its clock reads', () => {
    // the world's clock is a sum of tenths: midnight of day 106 can stand a hair before 2520
    let t = 0;
    for (let i = 0; i < 25200; i++) t += 0.1;
    const hair = 2520 - 1e-9;
    for (const at of [t, hair, 2520]) {
      expect(clock(at)).toBe('00:00');
      expect(dayOf(at)).toBe(105);
    }
    // …and in an old world, where the sum has drifted further from the hour (the review found 23:59 at day 851)
    let old = 0;
    let wrong = 0;
    for (let step = 1; step <= 240 * 1500; step++) {
      old += 0.1;
      if (step % 240 === 0 && (clock(old) !== '00:00' || dayOf(old) !== step / 240)) wrong++;
    }
    expect(wrong).toBe(0);
    expect(dayOf(2519.9)).toBe(104);
    expect(clock(2519.9)).toBe('23:54');
    setLang('ko');
    expect(dayLabel(hair)).toBe('106일째');
    expect(dayLabel(2519.9)).toBe('105일째');
  });

  it('counts the days to a festival to the nearest day', () => {
    setLang('ko');
    expect(feastWhen(120)).toBe('축제까지 5일');
    expect(feastWhen(119.9)).toBe('축제까지 5일'); // (six minutes after "in 5 days" — it used to say 4)
    expect(feastWhen(96)).toBe('축제까지 4일');
    expect(feastWhen(48)).toBe('축제까지 2일');
  });

  it('does not call word heard today "0 days old"', () => {
    const w = createWorld(5);
    bindWorld(w);
    for (const lang of ['ko', 'en'] as const) {
      setLang(lang);
      const today = read(tx('why.dearThere', { good: 'ore', port: 'greywater', price: 48, age: 0 }));
      expect(today).not.toMatch(/\b0일|0 days/);
      expect(today).toContain(lang === 'ko' ? '갓 들은 소식' : 'fresh news');
      expect(read(tx('why.dearThere', { good: 'ore', port: 'greywater', price: 48, age: 3 }))).toContain(lang === 'ko' ? '3일 전 소식' : '3 days old');
    }
    setLang('ko');
  });

  it('names the wind in the language of the page', () => {
    for (const d of ['E', 'SE', 'S', 'SW', 'W', 'NW', 'N', 'NE']) {
      expect(ko['dir.' + d]).toMatch(/^[동서남북]{1,2}쪽으로$/);
      expect(en['dir.' + d]).toBe('to the ' + d);
    }
    // …and the almanac's page of the waters says it so (it printed "NE" in either language)
    const w = createWorld(5);
    bindWorld(w);
    setLang('ko');
    w.wind.dir = -Math.PI / 4; // (−y is north on this sea: up and to the right)
    const waters = read(almanacHtml(w, 'waters', null, null as never));
    expect(waters).toContain('바람: 북동쪽으로');
    expect(waters).not.toMatch(/바람: [A-Z]/);
  });
});

describe('a harbour’s larder is counted one way on its panel', () => {
  it('says the same days of a staple in the larder line, the market table and the reasons', () => {
    setLang('ko');
    const w = createWorld(7);
    advance(w, 24 * 30 + 7.3); // (some hours past dawn: the count kept at dawn has gone stale)
    bindWorld(w);
    let seen = 0, larders = 0, reasons = 0;
    for (const port of Object.values(w.ports)) {
      if (port.vacant) continue;
      for (const g of ['grain', 'fish'] as const) {
        const cons = consRate(w, port, g);
        if (cons <= 0.01) continue;
        const now = coverNow(w, port, g);
        expect(now).toBeCloseTo(port.stock[g] / cons, 9);
        if (now >= 29) continue;
        const html = inspectorHtml(w, { kind: 'port', id: port.id }, false, newFleetUi());
        // the market table's cell for this good ends "<stock><small>N일</small>"
        expect(html).toContain(`<small>${daysOf(now)}일</small>`);
        // the larder line speaks of the thinner staple, in the same figure
        if (thinnestStaple(w, port).good === g) { expect(read(html)).toMatch(new RegExp(`${daysOf(now).replace('.', '\\.')}일 치\\)`)); larders++; }
        seen++;
      }
    }
    // …and the reasons under the market ("what is left lasts N days") give a figure the market table gives too
    for (const port of Object.values(w.ports)) {
      if (port.vacant) continue;
      const html = inspectorHtml(w, { kind: 'port', id: port.id }, false, newFleetUi());
      const cells = new Set([...html.matchAll(/<small>([\d.]+)일<\/small>/g)].map((m) => m[1]));
      for (const m of read(html).matchAll(/남은 양은 ([\d.]+)일치뿐/g)) { expect(cells.has(m[1])).toBe(true); reasons++; }
    }
    expect(seen).toBeGreaterThan(5);
    expect(larders).toBeGreaterThan(2);
    expect(reasons).toBeGreaterThan(0);
    expect(daysOf(1.64)).toBe('1.6');
    expect(daysOf(9.96)).toBe('10.0');
    expect(daysOf(12.4)).toBe('12');
  });
});

describe('what the chronicle says of a voyage’s end', () => {
  const w = createWorld(5);
  const ship = w.ships.find((s) => s.kind === 'merchant')!;
  const told = (type: string, data: Record<string, string | number>) =>
    read(eventHtml({ id: 1, t: 30, type, tag: 'trade', weight: 1, ships: [ship.id], portId: 'brinemoor', factions: [ship.factionId], data } as never));

  it('does not blame a fallen price when the cargo did not all come in', () => {
    bindWorld(w);
    setLang('ko');
    // all of it sold, and at a loss: the price had fallen
    expect(told('ev.tradeLoss', { from: 'tidewick', good: 'cloth', qty: 40, kinds: 1, load: 40, profit: -297 })).toContain('도착하기 전에 값이 떨어졌습니다');
    // pirates had part of it, or all: not the price
    for (const qty of [12, 0]) {
      const say = told('ev.tradeLoss', { from: 'tidewick', good: qty ? 'cloth' : '', qty, kinds: 1, load: 40, profit: -297 });
      expect(say).not.toContain('값이 떨어졌습니다');
      expect(say).toContain('실은 짐을 다 지키지 못한 채');
      expect(say).toContain('297금 손해');
    }
    setLang('en');
    expect(told('ev.tradeLoss', { from: 'tidewick', good: 'cloth', qty: 12, kinds: 1, load: 40, profit: -297 })).toContain('with less than the cargo she set out with');
    setLang('ko');
  });

  it('does not give a mixed hold to its chief good', () => {
    bindWorld(w);
    setLang('en');
    expect(told('ev.trade', { from: 'tidewick', good: 'cloth', qty: 24, kinds: 1, load: 24, profit: 366 })).toContain('sold 24 Sailcloth from');
    const mixed = told('ev.trade', { from: 'tidewick', good: 'cloth', qty: 24, kinds: 2, load: 24, profit: 366 });
    expect(mixed).not.toContain('24 Sailcloth');
    expect(mixed).toContain('sold 24 crates from');
    expect(mixed).toContain('Sailcloth chief among them');
    expect(told('ev.trade', { from: 'tidewick', good: 'cloth', qty: 24, kinds: 2, load: 24, profit: -30 })).toContain('short of breaking even');
    setLang('ko');
    expect(told('ev.trade', { from: 'tidewick', good: 'cloth', qty: 24, kinds: 2, load: 24, profit: 366 })).toMatch(/등 짐 24단위를/);
    // …and the world's own voyages carry the count the sentence turns on
    const sea = createWorld(11);
    advance(sea, 24 * 12);
    const trades = sea.chronicle.filter((e) => e.type === 'ev.trade' || e.type === 'ev.tradeBig' || e.type === 'ev.tradeLoss');
    expect(trades.length).toBeGreaterThan(10);
    for (const e of trades) expect(typeof e.data!.kinds).toBe('number');
    expect(trades.some((e) => (e.data!.kinds as number) > 1)).toBe(true);
  });

  it('speaks of one hand and of yesterday’s news in the singular', () => {
    bindWorld(w);
    setLang('en');
    expect(read(tx('why.dearThere', { good: 'ore', port: 'greywater', price: 48, age: 1 }))).toContain('news a day old');
    expect(read(tx('why.shunned', { n: 1 }))).toBe('Left aside 1 dangerous road.');
    expect(read(tx('why.shunned', { n: 3 }))).toBe('Left aside 3 dangerous roads.');
    setLang('ko');
    expect(read(tx('why.dearThere', { good: 'ore', port: 'greywater', price: 48, age: 1 }))).toContain('하루 전 소식');
  });
});

describe('a harbour is called what it is today', () => {
  it('names a town by its rank on the map’s tip as on its panel', () => {
    setLang('ko');
    const w = createWorld(5);
    bindWorld(w);
    const port = w.ports.tidewick;
    port.rank = 3;
    expect(portKind(w, 'tidewick')).toBe('도시');
    port.rank = 4;
    expect(portKind(w, 'tidewick')).toBe('대도시');
    const panel = inspectorHtml(w, { kind: 'port', id: 'tidewick' }, false, newFleetUi());
    expect(read(/<div class="kicker">([^]*?)<\/div>/.exec(panel)![1])).toContain('대도시');
    const empty = Object.values(w.ports).find((p) => p.vacant)!;
    expect(portKind(w, empty.id)).toBe(ko['port.vacant.kicker']);
  });
});

describe('the menu’s list of what is new', () => {
  it('shows the newest in full and folds the rest away', () => {
    setLang('ko');
    const html = newsCardHtml();
    const [shown, folded] = html.split('<details');
    expect((shown.match(/class="nw-item"/g) ?? []).length).toBe(Math.min(NEWS.length, NEWS_IN_MENU));
    expect((folded?.match(/class="nw-item"/g) ?? []).length).toBe(Math.max(0, NEWS.length - NEWS_IN_MENU));
    // the newest entry is the first one shown, and nothing is left out
    expect(shown).toContain(ko['news.' + NEWS[NEWS.length - 1].id]);
    for (const x of NEWS) expect(read(html)).toContain(read(ko['news.' + x.id]));
  });
});

describe('the banner of a great event', () => {
  const LEFT = 323, PANEL = 398;
  it('stands in the middle while the middle is free', () => {
    expect(bannerPlace(1440, LEFT, false, 0, PANEL)).toEqual({ centre: 720, max: 620 });
    // a card alone, at the right of a wide window, leaves it be
    expect(bannerPlace(1440, LEFT, false, 380, PANEL)).toEqual({ centre: 720, max: 620 });
    expect(bannerPlace(1920, LEFT, true, 0, PANEL)?.centre).toBe(960);
  });

  it('steps aside for the side panel and the cards, and never reaches under them', () => {
    for (const win of [1280, 1366, 1440, 1600]) {
      for (const card of [0, 350, 380]) {
        const at = bannerPlace(win, LEFT, true, card, PANEL);
        if (!at) continue;
        const rightOfBanner = at.centre + at.max / 2;
        const leftOfThings = win - 14 - PANEL - (card ? card + 14 : 0);
        expect(rightOfBanner).toBeLessThanOrEqual(leftOfThings - 12 + 1e-9);
        expect(at.centre - at.max / 2).toBeGreaterThanOrEqual(LEFT + 12 - 1e-9);
        expect(at.max).toBeGreaterThanOrEqual(220);
      }
    }
    expect(bannerPlace(1440, LEFT, true, 350, PANEL)).toEqual({ centre: 652 - 317 / 2, max: 317 });
  });

  it('keeps its old place where there is no room at all', () => {
    expect(bannerPlace(1000, LEFT, true, 350, PANEL)).toBeNull();
    expect(bannerPlace(960, LEFT, true, 0, PANEL)).toBeNull();
  });

  it('at 1280 wide it still finds its place beside the side panel and the dawn ledger (the news of a house comes at the minute the ledger opens)', () => {
    // (as measured in the window: the ledger from 518 to 868, the panel beside it)
    const at = bannerPlace(1280, 254, true, 350, PANEL);
    expect(at).not.toBeNull();
    expect(at!.centre + at!.max / 2).toBeLessThanOrEqual(518 - 12 + 14);
  });
});

describe('Tab in the open menu', () => {
  it('goes round the menu’s own controls and never out of it', () => {
    expect(menuTabStop(9, -1, false)).toBe(0); // from the game beneath: in
    expect(menuTabStop(9, -1, true)).toBe(8);
    expect(menuTabStop(9, 8, false)).toBe(0); // past the last: round to the first
    expect(menuTabStop(9, 0, true)).toBe(8); // back from the first: round to the last
    expect(menuTabStop(9, 3, false)).toBeNull(); // in the middle the browser moves it, and it stays inside
    expect(menuTabStop(9, 3, true)).toBeNull();
    expect(menuTabStop(0, -1, false)).toBeNull();
  });
});

describe('the almanac says whose prizes a pirate ship\'s count is (polishing night, 2026-12-28)', () => {
  it('a ship whose crew has changed captains shows the prizes of the captain she has now beside her own; another shows one number', () => {
    for (const [lang, dict] of [['ko', ko], ['en', en]] as const) {
      setLang(lang);
      const w = createWorld(7);
      bindWorld(w);
      const pirates = Object.values(w.ships).filter((s) => s.alive && s.kind === 'pirate');
      expect(pirates.length).toBeGreaterThan(1);
      const [a, b] = pirates;
      a.stats.raidsWon = 22;
      a.pirate!.helmRaids = 15;
      b.stats.raidsWon = 21;
      const html = almanacHtml(w, 'crews', null, null as never);
      const helm = dict['alm.raids.helm'].replace('{n}', '7');
      expect(read(html), lang).toContain(helm);
      expect(html.split('class="helm"').length - 1, lang).toBe(1);
      expect(html, lang).toContain(dict['alm.raids.helm.tip'].slice(0, 12));
    }
    setLang('ko');
  });
});
