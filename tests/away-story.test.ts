// "While you were away", told as the story of those days (2026-12-25): ship by ship, more of what befell the ships
// after a long absence, the best voyage of a long span, and what went on on the sea meanwhile. And, in a ship's
// book, the three lines that do not apply to the ship told in a few words until asked for.
import { describe, expect, it } from 'vitest';
import { sinkShip } from '../src/sim/combat';
import { emit } from '../src/sim/chronicle';
import { OWN_FACTION } from '../src/sim/data';
import { tallyBetween } from '../src/sim/daybook';
import { launchCost, ownShips, retireOwn, setDial } from '../src/sim/fleet';
import { LOGBOOK, logbookOf } from '../src/sim/logbook';
import { serialize } from '../src/sim/save';
import { shipTallyBetween } from '../src/sim/shipbook';
import { advance } from '../src/sim/sim';
import { createWorld } from '../src/sim/world';
import type { ChronicleEvent, Ship, World } from '../src/sim/types';
import { AWAY_LONG, SEA_TOLD, awayEventsFolded, awayHtml, awaySeaHtml, awayShipsHtml, leadsSomewhere, markNow, seaCountLine, seaEvents } from '../src/ui/daybook';
import { HOME } from '../src/sim/home';
import { REGULAR } from '../src/sim/regular';
import { ROAM } from '../src/sim/roam';
import { bindWorld, setLang } from '../src/ui/i18n';
import { en } from '../src/ui/lang/en';
import { ko } from '../src/ui/lang/ko';
import { idleEdges, ownBookHtml } from '../src/ui/shipbook';
import { grantShip } from '../scripts/grant';

const PORTS = ['auremar', 'wren', 'saffron', 'tidewick', 'corran'];
const STRATS = ['steady', 'daring', 'pathfinder', 'provider', 'daring'] as const;
function fleet(n = 3, seed = 5): { w: World; ships: Ship[] } {
  const w = createWorld(seed);
  advance(w, 24 * 2);
  const ships: Ship[] = [];
  for (let i = 0; i < n; i++) ships.push(grantShip(w, PORTS[i], STRATS[i])!);
  return { w, ships };
}
const days = (w: World, n: number) => advance(w, 24 * n);
const read = (html: string) => html.replace(/<[^>]*>/g, ' ').replace(/\s+/g, ' ');
const say = (w: World, lang: 'ko' | 'en' = 'en') => { setLang(lang); bindWorld(w); };
const raw = /\{\w+\}|(?:book|away|ev|own|sb|back)\.[a-z]+[.\w]*/i;
const rowOf = (html: string, id: string) => new RegExp(`<li[^>]*>(?:(?!</li>).)*data-sel="ship:${id}"(?:(?!</li>).)*</li>`).exec(html)?.[0] ?? '';

describe('while you were away: ship by ship', () => {
  it('each ship afloat has its line — its voyages and what they made between the marks — and the lines add up to the fleet’s', () => {
    const { w, ships } = fleet(3, 11);
    days(w, 4);
    const from = markNow(w);
    days(w, 14);
    const back = markNow(w);
    const fleetTally = tallyBetween(from.tally, back.tally);
    let voyages = 0;
    let profit = 0;
    for (const lang of ['ko', 'en'] as const) {
      say(w, lang);
      const html = awayShipsHtml(w, from, back);
      expect(read(html)).toContain((lang === 'ko' ? ko : en)['away.byShip']);
      expect(read(html)).not.toMatch(raw);
      for (const s of ships) {
        const tl = shipTallyBetween(from.byShip![s.id], back.byShip![s.id]);
        const row = read(rowOf(html, s.id));
        expect(row).not.toBe('');
        if (tl.voyages > 1) expect(row).toContain(lang === 'ko' ? `항해 ${tl.voyages}번` : `${tl.voyages} voyages`);
        if (tl.voyages > 0) expect(row).toContain(Math.abs(Math.round(tl.profit)).toLocaleString(lang === 'ko' ? 'ko-KR' : 'en-US'));
        if (lang === 'en') { voyages += tl.voyages; profit += tl.profit; }
      }
    }
    // (no ship was lost: what the ships did one by one is what the fleet's line says they did together)
    expect(fleetTally.lost).toBe(0);
    expect(voyages).toBe(fleetTally.voyages);
    expect(Math.round(profit)).toBe(Math.round(fleetTally.profit));
    expect(voyages).toBeGreaterThan(6);
  }, 30000);

  it('a ship launched meanwhile, one lost and one paid off are told as such; one ship alone has no list, and neither have marks without ships’ counts', () => {
    const { w, ships } = fleet(3, 11);
    days(w, 3);
    const from = markNow(w);
    days(w, 5);
    sinkShip(w, ships[2], 'storm');
    // (a ship is paid off alongside: wait for it to come in)
    const tied = ships[1];
    for (let i = 0; i < 2400 && tied.state !== 'docked'; i++) advance(w, 0.1);
    const paid = retireOwn(w, tied.id);
    expect(paid).toBe(true);
    w.factions[OWN_FACTION].treasury += launchCost(w).gold;
    const born = grantShip(w, 'mistral', 'steady')!;
    days(w, 4);
    const back = markNow(w);
    say(w, 'en');
    const html = awayShipsHtml(w, from, back);
    expect(read(rowOf(html, ships[2].id))).toContain('Lost meanwhile');
    expect(rowOf(html, ships[2].id)).toContain('ent-gone');
    expect(read(rowOf(html, tied.id))).toContain('Paid off meanwhile');
    expect(read(rowOf(html, born.id))).toContain('launched meanwhile');
    expect(read(rowOf(html, ships[0].id))).not.toContain('meanwhile');
    say(w, 'ko');
    expect(read(awayShipsHtml(w, from, back))).toContain('그사이 잃었습니다');
    expect(read(awayShipsHtml(w, from, back))).not.toMatch(raw);
    // one ship then and now: the fleet's lines are that ship's — no list
    const one = fleet(1, 7);
    const a = markNow(one.w);
    days(one.w, 5);
    expect(awayShipsHtml(one.w, a, markNow(one.w))).toBe('');
    // marks made without the ships' counts (older code, a test): no list, and no failure
    const bare = { ...from, byShip: undefined };
    expect(awayShipsHtml(w, bare, back)).toBe('');
    expect(() => awayHtml(w, bare, { ...back, byShip: undefined, sea: undefined })).not.toThrow();
  }, 30000);

  it('is written from the two marks: it reads the same however far the sea runs on, and writing it changes nothing', () => {
    const { w } = fleet(3, 5);
    days(w, 3);
    const from = markNow(w);
    days(w, 12);
    const back = markNow(w);
    say(w, 'en');
    const before = serialize(w);
    const ships = awayShipsHtml(w, from, back);
    const sea = awaySeaHtml(w, from, back);
    const card = awayHtml(w, from, back);
    expect(serialize(w)).toBe(before);
    days(w, 4);
    expect(awayShipsHtml(w, from, back)).toBe(ships);
    expect(awaySeaHtml(w, from, back)).toBe(sea);
    // on the card: what can be done now stands first, then the ships one by one, then the sea
    const at = (s: string) => card.indexOf(s);
    expect(at('class="away-next"')).toBeGreaterThan(0);
    expect(at('aw-ships')).toBeGreaterThan(at('class="away-next"'));
    if (sea) expect(at(en['away.sea'])).toBeGreaterThan(at('aw-ships'));
  }, 30000);
});

describe('while you were away: the sea’s own story', () => {
  const setup = () => {
    const { w, ships } = fleet(1);
    const other = w.ships.find((x) => x.kind === 'merchant' && !x.own)!;
    const t0 = w.t;
    const ev = (type: string, weight: 1 | 2 | 3 = 2, mine = false): number => {
      w.t += 1;
      return emit(w, { type, tag: 'world' as ChronicleEvent['tag'], weight, ships: [mine ? ships[0].id : other.id], factions: [mine ? OWN_FACTION : other.factionId], data: {} }).id;
    };
    return { w, t0, ev };
  };
  const ids = (l: ChronicleEvent[]) => l.map((e) => e.id);

  it('tells what leaves the sea a different place, not the trade and the skirmishes of every day, and nothing of the player’s own ships', () => {
    const { w, t0, ev } = setup();
    const routine = ['ev.tradeBig', 'ev.tradeLoss', 'ev.plunder', 'ev.rumor', 'ev.tribute', 'ev.raidRepelled', 'ev.stormBorn', 'ev.shortage', 'ev.order', 'ev.petition'].map((k) => ev(k));
    const mine = ev('ev.sunk.storm', 3, true);
    const festival = ev('ev.festival');
    const rank = ev('ev.rankUp', 3);
    const taken = ev('ev.captured', 3);
    const until = w.t;
    const late = ev('ev.settled', 3);
    const got = seaEvents(w, t0, until);
    expect(ids(got.open)).toEqual([festival, rank, taken]);
    expect(got.rest).toEqual([]);
    for (const id of [...routine, mine, late]) expect(ids([...got.open, ...got.rest])).not.toContain(id);
    expect(ids(seaEvents(w, t0).open)).toContain(late);
    expect(seaEvents(w, until + 5).open).toEqual([]);
  });

  it('the weightiest are told outright, no two of a kind among them; the rest opens at a press, two of a kind at most; each in the order things happened', () => {
    const { w, t0, ev } = setup();
    const m = [ev('ev.mutiny', 3), ev('ev.mutiny', 3), ev('ev.mutiny', 3)];
    const sunkA = ev('ev.sunk.raid', 3);
    const works = ev('ev.portWorks');
    const feud = ev('ev.feud', 3);
    const sunkB = ev('ev.sunk.storm', 3);
    const settled = ev('ev.settled', 3);
    const fest = ev('ev.festival');
    const got = seaEvents(w, t0);
    // (a new harbour and a quarrel between houses before a ship gone down; one sinking among them, the later)
    expect(ids(got.open)).toEqual([feud, sunkB, settled]);
    expect(got.open.length).toBe(SEA_TOLD.open);
    // (the other sinking, the festival, two of the three mutinies — the later two — and the works; in the order they happened)
    expect(ids(got.rest)).toEqual([m[1], m[2], sunkA, works, fest]);
    expect(got.rest.length).toBeLessThanOrEqual(SEA_TOLD.more);
    expect(ids(got.rest)).not.toContain(m[0]);
  });

  it('the sea’s count between the marks is told in a line, and the section is left out when there is nothing of either', () => {
    const { w } = fleet(2, 7);
    days(w, 2);
    const from = markNow(w);
    days(w, 10);
    const back = markNow(w);
    const d = w.stats.totals.trades - from.sea!.trades;
    expect(d).toBeGreaterThan(50);
    for (const lang of ['ko', 'en'] as const) {
      say(w, lang);
      const line = read(seaCountLine(from, back));
      expect(line).toContain(lang === 'ko' ? `항해 ${d.toLocaleString('ko-KR')}회` : `voyages: ${d.toLocaleString('en-US')}`);
      expect(line).not.toMatch(raw);
      const html = awaySeaHtml(w, from, back);
      expect(read(html)).toContain((lang === 'ko' ? ko : en)['away.sea']);
      expect(read(html)).not.toMatch(raw);
      // every event it tells that has a place can be pressed to go there; one of the whole sea (a lean year) is no button
      for (const e of [...seaEvents(w, from.t, back.t).open, ...seaEvents(w, from.t, back.t).rest]) {
        if (leadsSomewhere(e)) expect(html).toContain(`data-ev="${e.id}"`);
        else expect(html).not.toContain(`data-ev="${e.id}"`);
      }
      expect(read(awayHtml(w, from, back))).toContain((lang === 'ko' ? ko : en)['away.sea']);
    }
    // each of the four figures is its own, and one of a thing reads as one
    const by = (trades: number, raids: number, sunk: number, captures: number) => ({ ...back, sea: { trades: from.sea!.trades + trades, raids: from.sea!.raids + raids, sunk: from.sea!.sunk + sunk, captures: from.sea!.captures + captures } });
    say(w, 'en');
    expect(read(seaCountLine(from, by(1234, 2, 3, 4))).trim()).toBe('On the whole sea voyages: 1,234 · raids: 2 · ships lost: 3 · pirates taken: 4');
    expect(read(seaCountLine(from, by(0, 1, 0, 1))).trim()).toBe('On the whole sea raids: 1 · pirates taken: 1');
    say(w, 'ko');
    expect(read(seaCountLine(from, by(1234, 2, 3, 4))).trim()).toBe('온 바다에서 항해 1,234회 · 습격 2건 · 잃은 배 3척 · 붙잡힌 해적단 4');
    // the same moment twice: nothing counted, nothing happened — no section
    expect(awaySeaHtml(w, back, back)).toBe('');
    expect(seaCountLine({ ...from, sea: undefined }, back)).toBe('');
  }, 30000);
});

describe('while you were away: a long absence', () => {
  it('after a few days the card tells four things that befell the ships; after many, two outright and more of them folded away', () => {
    const { w, ships } = fleet(1);
    const t0 = w.t;
    const mk = (i: number) => { w.t += 6; return emit(w, { type: 'ev.plunder', tag: 'piracy', weight: 2, ships: [ships[0].id], factions: [OWN_FACTION], data: { i } }).id; };
    const all = Array.from({ length: 14 }, (_, i) => mk(i));
    const short = awayEventsFolded(w, t0, t0 + 24 * 3);
    expect(short.open.length).toBe(AWAY_LONG.open);
    expect(short.rest).toEqual([]);
    const long = awayEventsFolded(w, t0, w.t + 24 * AWAY_LONG.days);
    expect(long.open.length).toBe(AWAY_LONG.openLong);
    expect(long.rest.length).toBe(AWAY_LONG.more);
    // (equals in weight: the latest are kept, the very latest told outright, and each list is in the order things happened)
    const told = [...long.rest, ...long.open].map((e) => e.id);
    expect(told).toEqual(all.slice(-(AWAY_LONG.openLong + AWAY_LONG.more)));
    for (const l of [long.open, long.rest]) for (let i = 1; i < l.length; i++) expect(l[i].t).toBeGreaterThan(l[i - 1].t);
    // on the card the further ones are there, inside the fold
    say(w, 'en');
    const from = { ...markNow(w), t: t0 };
    w.t += 24 * AWAY_LONG.days;
    const html = awayHtml(w, from, markNow(w));
    for (const e of [...long.open, ...long.rest]) expect(html).toContain(`data-ev="${e.id}"`);
    expect(html).toContain('<details class="wb-more">');
  });

  it('the best voyage of a long span is told from the ships’ logbooks — and left unsaid once a logbook has let go of voyages of that span', () => {
    // (sea 11: none of the three is lost of itself in these days — a ship gone leaves the best voyage unsaid)
    const { w } = fleet(3, 11);
    say(w, 'en');
    days(w, 2);
    const from = markNow(w);
    days(w, 20);
    const fromDay = Math.floor(from.t / 24) + 1;
    const toDay = Math.floor(w.t / 24);
    const profits = ownShips(w).flatMap((s) => logbookOf(s).filter((v) => Math.floor(v.t / 24) >= fromDay && Math.floor(v.t / 24) <= toDay && v.profit > 0).map((v) => v.profit));
    // (twenty days are within what two dozen lines hold)
    for (const s of ownShips(w)) expect(logbookOf(s).length).toBeLessThan(LOGBOOK.kept);
    expect(profits.length).toBeGreaterThan(3);
    expect(/Best voyage:.*?\+([\d,]+)/.exec(read(awayHtml(w, from)))?.[1]).toBe(Math.max(...profits).toLocaleString('en-US'));
    // until some ship's logbook is full of voyages younger than the span's first day
    let rolled = false;
    for (let i = 0; i < 12 && !rolled; i++) {
      days(w, 10);
      rolled = ownShips(w).some((s) => logbookOf(s).length >= LOGBOOK.kept && Math.floor(logbookOf(s)[logbookOf(s).length - 1].t / 24) >= fromDay);
    }
    expect(rolled).toBe(true);
    expect(read(awayHtml(w, from))).not.toContain('Best voyage');
  }, 60000);
});

describe('the ship’s book: the lines that do not apply are told in a few words', () => {
  it('a ship none of the three applies to is told so in three short lines, with the whole a press away; a ship they apply to is told as before', () => {
    const { w, ships } = fleet(4, 5);
    days(w, 3);
    const daring = ships[1];
    const provider = ships[3];
    // (bold play: greed 88, wander 40, honour 30 — no regular, no long-absent sail, no home harbour's ship)
    expect(idleEdges(daring)).toBe(3);
    // (the provider's honour stands high: the home harbour's line is its own)
    expect(idleEdges(provider)).toBeLessThan(3);
    for (const lang of ['ko', 'en'] as const) {
      say(w, lang);
      const dict = lang === 'ko' ? ko : en;
      const folded = ownBookHtml(w, daring);
      const open = ownBookHtml(w, daring, true);
      expect(read(folded)).not.toMatch(raw);
      expect(read(open)).not.toMatch(raw);
      expect(folded).toContain('data-own="edges"');
      expect(read(folded)).toContain(dict['sb.edges.more']);
      expect(read(open)).toContain(dict['sb.edges.less']);
      // the three names are still there, each with the dial that would change it — in far fewer words
      for (const k of ['sb.reg', 'sb.roam', 'sb.home'] as const) expect(read(folded)).toContain(dict[k]);
      expect(read(folded).length).toBeLessThan(read(open).length * 0.6);
      // each names its dial, the figure the rule turns on, and the side of it this ship stands on
      const [g, r, h] = [REGULAR.from, ROAM.from, HOME.from].map((x) => Math.round(x * 100));
      expect(read(folded)).toContain(lang === 'ko' ? `탐욕 다이얼이 ${g} 이상` : `‘greed’ dial stands at ${g} or above`);
      expect(read(folded)).toContain(lang === 'ko' ? `방랑벽 다이얼이 ${r} 이하` : `‘wander’ dial stands at ${r} or below`);
      expect(read(folded)).toContain(lang === 'ko' ? `‘신의’ 다이얼이 ${h} 이하` : `‘honour’ dial stands at ${h} or below`);
      // (folded is the default: the panel has grown no longer for a ship the rules do not touch)
      expect(ownBookHtml(w, daring, false)).toBe(folded);
    }
    // a ship all three apply to has nothing to unfold
    say(w, 'en');
    const all = ships[0];
    setDial(w, all.id, 'greed', 0.1); setDial(w, all.id, 'wander', 0.9); setDial(w, all.id, 'honor', 0.9);
    expect(idleEdges(all)).toBe(0);
    expect(ownBookHtml(w, all)).not.toContain('data-own="edges"');
    expect(ownBookHtml(w, all)).toBe(ownBookHtml(w, all, true));
  }, 30000);
});

describe('while you were away: found in review', () => {
  /** the voyages and the profit the rows of the list say, added up (English) */
  const rowsSum = (html: string) => {
    let voyages = 0;
    let profit = 0;
    for (const m of read(html).matchAll(/(\d+) voyages? · (a loss of )?([\d,]+)( profit)?/g)) {
      voyages += Number(m[1]);
      profit += (m[2] ? -1 : 1) * Number(m[3].replace(/,/g, ''));
    }
    return { voyages, profit };
  };

  it('the rows as they are printed add up to the fleet’s line — also when a ship was lost meanwhile, whose voyages are told as the rest', () => {
    const { w, ships } = fleet(3, 7);
    days(w, 3);
    const from = markNow(w);
    days(w, 9);
    sinkShip(w, ships[1], 'storm');
    days(w, 3);
    const back = markNow(w);
    say(w, 'en');
    const tl = tallyBetween(from.tally, back.tally);
    const before = shipTallyBetween(from.byShip![ships[1].id], { ...ships[1].own!.tally });
    expect(before.voyages).toBeGreaterThan(0);
    const html = awayShipsHtml(w, from, back);
    expect(read(html)).toContain(en['away.ship.rest']);
    const sum = rowsSum(html);
    expect(sum.voyages).toBe(tl.voyages);
    expect(Math.abs(sum.profit - Math.round(tl.profit))).toBeLessThanOrEqual(3);
    // (and with no ship gone there is no such line)
    const calm = fleet(3, 11);
    days(calm.w, 3);
    const a = markNow(calm.w);
    days(calm.w, 8);
    const b = markNow(calm.w);
    say(calm.w, 'en');
    expect(tallyBetween(a.tally, b.tally).lost).toBe(0);
    expect(read(awayShipsHtml(calm.w, a, b))).not.toContain(en['away.ship.rest']);
    expect(rowsSum(awayShipsHtml(calm.w, a, b)).voyages).toBe(tallyBetween(a.tally, b.tally).voyages);
  }, 30000);

  it('what befell a ship stands on its row: raids and what they took, storms, trouble with the crew, luck turned aside', () => {
    const { w, ships } = fleet(2, 7);
    days(w, 2);
    const from = markNow(w);
    const back = markNow(w);
    back.t += 24 * 5;
    const id = ships[0].id;
    back.byShip![id] = { ...back.byShip![id], raids: back.byShip![id].raids + 2, robbed: back.byShip![id].robbed + 345, storms: back.byShip![id].storms + 1, crew: back.byShip![id].crew + 3, spared: back.byShip![id].spared + 4 };
    say(w, 'en');
    const html = awayShipsHtml(w, from, back);
    const row = read(rowOf(html, id));
    for (const part of ['set upon by pirates 2×', 'robbed of 345 gold’s worth', 'badly knocked about by storms 1×', 'desertions or mutinies 3×', 'ill luck turned aside by a blessing 4×']) expect(row).toContain(part);
    // (and nothing of it on the row of the ship it did not befall)
    const other = read(rowOf(html, ships[1].id));
    for (const part of ['pirates', 'storms', 'mutinies', 'blessing']) expect(other).not.toContain(part);
  });

  it('the best voyage is left unsaid when a ship went meanwhile, and a card written again later says what it said at first', () => {
    const { w, ships } = fleet(3, 11);
    say(w, 'en');
    days(w, 2);
    const from = markNow(w);
    days(w, 14);
    const back = markNow(w);
    expect(tallyBetween(from.tally, back.tally).lost).toBe(0);
    const first = awayHtml(w, from, back);
    const best = /Best voyage:.*?\+[\d,]+/.exec(read(first))?.[0];
    expect(best).toBeTruthy();
    // (far on, when every logbook has let those days go: the card written again from the same marks still names it)
    days(w, 90);
    expect(/Best voyage:.*?\+[\d,]+/.exec(read(awayHtml(w, from, back)))?.[0]).toBe(best);
    // (a mark that never told it finds none by then, and says nothing rather than the best of what is left)
    expect(read(awayHtml(w, from, { ...back, best: undefined }))).not.toContain('Best voyage');
    // a ship lost between the marks took its logbook with it: nothing is said
    const lost = fleet(3, 11);
    say(lost.w, 'en');
    days(lost.w, 2);
    const a = markNow(lost.w);
    days(lost.w, 10);
    sinkShip(lost.w, lost.ships[0], 'storm');
    days(lost.w, 2);
    expect(read(awayHtml(lost.w, a))).not.toContain('Best voyage');
    expect(ships.length).toBe(3);
  }, 60000);

  it('after a short absence the sea’s events are all folded away; after a long one the weightiest are told outright', () => {
    const { w } = fleet(2, 7);
    const other = w.ships.find((x) => x.kind === 'merchant' && !x.own)!;
    const from = markNow(w);
    w.t += 2;
    // (in a harbour that is no ship's home: what is close to the ships is told outright after any absence — tests/ties.test.ts)
    const fest = emit(w, { type: 'ev.festival', tag: 'port' as ChronicleEvent['tag'], weight: 2, portId: 'saffron', factions: [other.factionId], data: {} });
    const lean = emit(w, { type: 'ev.leanEnd', tag: 'weather', weight: 2, data: { good: 'grain' } });
    say(w, 'en');
    const short = markNow(w);
    short.t = from.t + 24 * 3;
    const s3 = awaySeaHtml(w, from, short);
    expect(s3.indexOf('<details')).toBeGreaterThan(0);
    expect(s3.indexOf('<details')).toBeLessThan(s3.indexOf('log-row'));
    expect(read(s3)).toContain('What changed the sea meanwhile (2)');
    const long = { ...short, t: from.t + 24 * AWAY_LONG.days };
    const s8 = awaySeaHtml(w, from, long);
    expect(s8.indexOf('log-row')).toBeGreaterThan(0);
    expect(s8).not.toContain('<details');
    // a press on the festival leads to its harbour; the end of a lean year is of the whole sea and is no button
    expect(leadsSomewhere(fest)).toBe(true);
    expect(leadsSomewhere(lean)).toBe(false);
    expect(s8).toContain(`data-ev="${fest.id}"`);
    expect(s8).not.toContain(`data-ev="${lean.id}"`);
    expect(s8).toContain('log-row w2 still');
  });
});
