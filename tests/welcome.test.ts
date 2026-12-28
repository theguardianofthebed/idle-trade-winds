// The card that meets a player who takes up a stored world again, and the list of what is new in the game.
import { readFileSync } from 'node:fs';
import { afterEach, describe, expect, it } from 'vitest';
import { SaveStore, type BlobStore, type KV } from '../src/saves';
import { lastDays } from '../src/sim/daybook';
import { OWN_MAX, cheapestHull, ownShips, purse } from '../src/sim/fleet';
import { OWN_FACTION } from '../src/sim/data';
import { serialize } from '../src/sim/save';
import { advance } from '../src/sim/sim';
import { createWorld } from '../src/sim/world';
import type { Ship, World } from '../src/sim/types';
import { BOOK_WEEK, awayHtml, markNow } from '../src/ui/daybook';
import { shipLine } from '../src/ui/fleet';
import { bindWorld, setLang, t } from '../src/ui/i18n';
import { en } from '../src/ui/lang/en';
import { ko } from '../src/ui/lang/ko';
import { NEWS, NEWS_LATEST, NEWS_ON_CARD, cardNewsHtml, newsListHtml, unseenNews } from '../src/ui/news';
import { awayEvents } from '../src/ui/daybook';
import { nextUp } from '../src/ui/nextup';
import { BACK_SAY_MS, EVS_OPEN, agoText, cardOnContinue, newsCardHtml, seenAfter, seenAtFirst, standNow, takeOver, welcomeHtml, welcomeHullHtml, welcomeNowHtml, worthWelcome, type Card } from '../src/ui/welcome';
import { grantShip } from '../scripts/grant';

const read = (html: string) => html.replace(/<[^>]*>/g, '');
/** a key left unfilled, a hole left open, a particle marker nobody resolved */
const raw = /\b(back|news|away|book|next|own)\.[a-z]|\{\w*\}|\[[^\]]*\/[^\]]*\]|undefined|NaN/;
const say = (w: World, lang: 'ko' | 'en') => { setLang(lang); bindWorld(w); };

function fleet(n = 3, seed = 5, days = 12): { w: World; ships: Ship[] } {
  const w = createWorld(seed);
  advance(w, 24 * 2);
  const ships = ['auremar', 'wren', 'saffron', 'tidewick', 'corran'].slice(0, n).map((p) => grantShip(w, p, 'steady')!);
  advance(w, 24 * days);
  return { w, ships };
}

afterEach(() => setLang('ko'));

describe('what is new', () => {
  it('is a row that only grows: numbered one after another, by day, each with its sentences in both languages', () => {
    expect(NEWS.length).toBeGreaterThan(0);
    NEWS.forEach((x, i) => {
      expect(x.n, x.id).toBe(i + 1);
      expect(x.day, x.id).toMatch(/^\d{4}-\d{2}-\d{2}$/);
      expect(Number.isNaN(Date.parse(x.day)), x.id).toBe(false);
      if (i > 0) expect(x.day >= NEWS[i - 1].day, x.id).toBe(true);
      for (const dict of [ko, en] as Record<string, string>[]) {
        expect(dict['news.' + x.id], x.id).toBeTruthy();
        expect(dict['news.' + x.id + '.how'], x.id).toBeTruthy();
        // every name a sentence leaves a hole for is given, and every name given is a sentence of the game
        const holes = new Set([...(dict['news.' + x.id] + dict['news.' + x.id + '.how']).matchAll(/\{(\w+)\}/g)].map((m) => m[1]));
        for (const h of holes) expect(x.say?.[h], `${x.id}: {${h}}`).toBeTruthy();
        for (const [h, key] of Object.entries(x.say ?? {})) {
          expect(dict[key], `${x.id}: ${key}`).toBeTruthy();
          expect(holes.has(h), `${x.id}: {${h}} is given and never used`).toBe(true);
        }
      }
    });
    expect(new Set(NEWS.map((x) => x.id)).size).toBe(NEWS.length);
    expect(NEWS_LATEST).toBe(NEWS.length);
  });

  it('names buttons as the game names them, in whole sentences', () => {
    const w = createWorld(3);
    for (const lang of ['ko', 'en'] as const) {
      say(w, lang);
      const dict = lang === 'ko' ? ko : en;
      const text = read(newsCardHtml());
      expect(text).not.toMatch(raw);
      expect(text).toContain(dict['news.title']);
      // (a button's own name, wherever a sentence speaks of it)
      for (const x of NEWS) for (const key of Object.values(x.say ?? {})) expect(text, `${x.id}: ${key}`).toContain(dict[key]);
      // the whole list, newest first
      const at = NEWS.map((x) => text.indexOf(read(t('news.' + x.id, Object.fromEntries(Object.entries(x.say ?? {}).map(([h, k]) => [h, t(k)]))))));
      for (const i of at) expect(i).toBeGreaterThanOrEqual(0);
      for (let i = 1; i < at.length; i++) expect(at[i]).toBeLessThan(at[i - 1]);
    }
    // (in Korean the particle after a button's name follows the name)
    say(w, 'ko');
    expect(read(newsCardHtml())).toContain(`‘${ko['own.launch']}’를 누르면`);
    expect(read(newsCardHtml())).toContain(`‘${ko['own.sponsor']}’로 `);
  });

  it('tells a player only what they have not seen, newest first', () => {
    expect(unseenNews(NEWS_LATEST)).toEqual([]);
    expect(unseenNews(NEWS_LATEST + 5)).toEqual([]);
    expect(unseenNews(NEWS_LATEST - 2).map((x) => x.n)).toEqual([NEWS_LATEST, NEWS_LATEST - 1]);
    // (never told of any: all of it is new — also to settings that hold something that is no number)
    for (const none of [undefined, null, NaN, 'x' as unknown as number]) expect(unseenNews(none).map((x) => x.n)).toEqual(NEWS.map((x) => x.n).reverse());
    expect(NEWS_ON_CARD).toBeGreaterThan(0);
  });

  it('says where the rest is when not all of it is listed', () => {
    const w = createWorld(3);
    say(w, 'ko');
    expect(newsListHtml([])).toBe('');
    const few = unseenNews(0).slice(0, 2);
    expect(read(newsListHtml(few))).not.toContain('가지가 더');
    const text = read(newsListHtml(few, 7));
    expect(text).toContain('그 밖에 7가지가 더 있습니다');
    expect(text).toContain(`메뉴(☰)의 ‘${ko['news.title']}’`);
    expect(text).not.toMatch(raw);
  });
});

describe('welcome back', () => {
  it('tells where things stand: the day, the purse, every ship and where it is, the last days, the next ship', () => {
    const { w, ships } = fleet(3);
    for (const lang of ['ko', 'en'] as const) {
      say(w, lang);
      const dict = lang === 'ko' ? ko : en;
      const html = welcomeHtml(w, { sinceMs: 3 * 24 * 3600 * 1000 });
      const text = read(html);
      expect(text).not.toMatch(raw);
      expect(text).toContain(dict['back.title']);
      expect(text).toContain(lang === 'ko' ? `${Math.floor(w.t / 24) + 1}일째` : `Day ${Math.floor(w.t / 24) + 1}`);
      // the purse as it stands, and the ships afloat of those there may be
      expect(text).toContain(Math.round(purse(w)).toLocaleString(lang === 'ko' ? 'ko-KR' : 'en-US'));
      expect(text).toContain(`${ships.length} / ${OWN_MAX}`);
      // every ship by name — a link to its panel — and what it is about, as the dock says it
      for (const s of ships) {
        expect(html).toContain(`data-sel="ship:${s.id}"`);
        expect(text).toContain(shipLine(s));
      }
      // the days before the game was closed are the daybook's last days
      const span = lastDays(w, BOOK_WEEK)!;
      expect(span.days).toBe(BOOK_WEEK);
      expect(text).toContain(lang === 'ko' ? `그 전 ${span.days}일 동안 (${span.from + 1}일째 ~ ${span.to + 1}일째)` : `The ${span.days} days before that (day ${span.from + 1} to day ${span.to + 1})`);
      expect(text).toContain(lang === 'ko' ? `항해 ${span.tally.voyages}번` : `Voyages ended: ${span.tally.voyages} ·`);
      // how near the next ship is (the purse cannot pay for it yet)
      expect(purse(w)).toBeLessThan(cheapestHull(w));
      expect(text).toContain(dict['away.next']);
      // what is worth a look now, in the part app.ts keeps true while the card is up
      expect(html).toContain('<div class="away-next">');
      expect(text).toContain(dict['next.title']);
      // how long ago the world was saved, in real time, and that its sea stood still meanwhile — said of the world,
      // not of the player (a world loaded from another slot was not "last played" then, nor was the game closed)
      expect(text).toContain(lang === 'ko' ? '이 세계는 3일 전에 마지막으로 저장되었습니다' : 'This world was last saved 3 days ago');
      expect(text).toContain(lang === 'ko' ? '이 바다는 흐르지 않아' : 'Its sea has not run since');
      expect(text).not.toMatch(/하신 지|꺼 둔|you last played|game is closed/i);
      // what was of note in those days: the last week's and no older, each a line that leads to where it happened
      const evs = awayEvents(w, w.t - BOOK_WEEK * 24);
      expect(evs.length).toBeGreaterThan(0);
      for (const e of evs) { expect(e.t).toBeGreaterThan(w.t - BOOK_WEEK * 24); expect(html).toContain(`data-ev="${e.id}"`); }
      // (and below them, what happened on the sea in those days that is close to the ships: tests/ties.test.ts)
      expect(html.split('data-ev="').length - 1).toBe(evs.length + (standNow(w).sea?.length ?? 0));
      expect(text).toContain(dict['back.events']);
    }
  }, 30000);

  it('keeps what stood when the world was taken up, and tells the present as it is now', () => {
    const { w, ships } = fleet(3);
    say(w, 'ko');
    const stood = standNow(w);
    const then = welcomeHtml(w, { stood, sinceMs: 5e8 });
    const day0 = Math.floor(w.t / 24) + 1;
    advance(w, 24 * 4);
    // written again four days on (the language was changed, say): the day, the days before and their events are as they were
    const later = welcomeHtml(w, { stood, sinceMs: 5e8 });
    expect(read(later)).toContain(`${day0}일째`);
    expect(read(later)).toContain(`그 전 ${stood.span!.days}일 동안 (${stood.span!.from + 1}일째 ~ ${stood.span!.to + 1}일째)`);
    expect(read(later)).toContain(`항해 ${stood.span!.tally.voyages}번`);
    for (const e of stood.evs) expect(later).toContain(`data-ev="${e.id}"`);
    expect(read(then)).toContain(`${day0}일째`);
    // without a snapshot the card is of this moment
    expect(read(welcomeHtml(w))).toContain(`${day0 + 4}일째`);
    // the parts of the present say what is true now: the purse, each ship and where it is, the next ship
    const now = read(welcomeNowHtml(w));
    expect(later).toContain(`<div class="wb-now">${welcomeNowHtml(w)}</div>`);
    expect(later).toContain(`<div class="wb-hull">${welcomeHullHtml(w)}</div>`);
    expect(now).toContain(Math.round(purse(w)).toLocaleString('ko-KR'));
    for (const s of ships) expect(now).toContain(shipLine(s));
    ships[0].alive = false;
    expect(read(welcomeNowHtml(w))).toContain(`${ships.length - 1} / ${OWN_MAX}`);
    // (a ship's line is its name and where it is: words, and never a figure)
    expect(read(welcomeNowHtml(w).replace(/^.*?<ul/s, '<ul'))).not.toMatch(/\d/);
    // nothing of the present for a player without ships
    const bare = createWorld(7);
    bindWorld(bare);
    expect(welcomeNowHtml(bare)).toBe('');
    expect(welcomeHullHtml(bare)).toBe('');
  }, 30000);

  it('only reads the world', () => {
    const { w } = fleet(2);
    say(w, 'ko');
    const before = serialize(w);
    welcomeHtml(w, { sinceMs: 5e8, news: unseenNews(0).slice(0, NEWS_ON_CARD), moreNews: 3 });
    newsCardHtml();
    expect(serialize(w)).toBe(before);
  });

  it('says nothing of time gone by when the game was only started afresh, or when it is not known', () => {
    const { w } = fleet(1);
    for (const lang of ['ko', 'en'] as const) {
      say(w, lang);
      const still = lang === 'ko' ? '바다는 흐르지 않아' : 'has not run since';
      for (const since of [undefined, null, 0, -5000, BACK_SAY_MS - 1, NaN]) expect(read(welcomeHtml(w, { sinceMs: since })), String(since)).not.toContain(still);
      expect(read(welcomeHtml(w, { sinceMs: BACK_SAY_MS }))).toContain(still);
      // minutes, an hour, hours, days — each in whole units, the largest that fits
      const min = 60000;
      expect(agoText(BACK_SAY_MS - 1)).toBe('');
      expect(agoText(25 * min)).toBe(lang === 'ko' ? '25분' : '25 minutes');
      expect(agoText(60 * min)).toBe(lang === 'ko' ? '1시간' : 'an hour');
      expect(agoText(119 * min)).toBe(lang === 'ko' ? '1시간' : 'an hour');
      expect(agoText(47 * 60 * min + 59 * min)).toBe(lang === 'ko' ? '47시간' : '47 hours');
      expect(agoText(48 * 60 * min)).toBe(lang === 'ko' ? '2일' : '2 days');
      expect(agoText(30 * 24 * 60 * min)).toBe(lang === 'ko' ? '30일' : '30 days');
    }
  });

  it('shows no figure of a ship’s build', () => {
    const { w, ships } = fleet(2);
    say(w, 'en');
    ships[0].capacity = 7777;
    ships[0].baseSpeed = 3.33;
    ships[0].sturdy = 1.91;
    const text = read(welcomeHtml(w, { sinceMs: 1e9, news: unseenNews(0) }));
    for (const fig of ['7777', '7,777', '3.33', '1.91']) expect(text).not.toContain(fig);
  });

  it('lists what is new below, and says how much more there is', () => {
    const { w } = fleet(1);
    say(w, 'ko');
    const fresh = unseenNews(0);
    const news = fresh.slice(0, NEWS_ON_CARD);
    const html = welcomeHtml(w, { news, moreNews: fresh.length - news.length });
    const text = read(html);
    expect(text).toContain(ko['news.title']);
    for (const x of news) expect(text).toContain(ko['news.' + x.id].replace(/\{.*$/, ''));
    expect(text).toContain(`그 밖에 ${fresh.length - news.length}가지가 더 있습니다`);
    // (a long card: one line at the top says how many things are new, and leads down to them)
    expect(text).toContain(`새로 생긴 것 ${fresh.length}가지`);
    expect(html.indexOf('data-act="news-jump"')).toBeLessThan(html.indexOf('bk-away'));
    expect(welcomeHtml(w)).not.toContain('news-jump');
    // (the list comes after the ships' own matters, and before the foot of the card)
    expect(html.indexOf('class="nw"')).toBeGreaterThan(html.indexOf('away-next'));
    expect(html.indexOf('class="nw"')).toBeGreaterThan(html.indexOf('bk-away'));
    expect(html.indexOf('class="nw"')).toBeLessThan(html.indexOf('gz-foot'));
    // nothing new: no heading for it either
    expect(read(welcomeHtml(w))).not.toContain(ko['news.title']);
  });

  it('a fleet with no ship afloat is told so by the lines of what to do, not by an empty list', () => {
    const { w, ships } = fleet(1);
    say(w, 'ko');
    ships[0].alive = false;
    expect(ownShips(w)).toHaveLength(0);
    const html = welcomeHtml(w);
    expect(html).not.toContain('wb-ships');
    expect(read(html)).toContain(`0 / ${OWN_MAX}`);
    expect(nextUp(w).some((n) => n.kind === 'afloat')).toBe(true);
    expect(html).toContain('data-nudge="afloat"');
    expect(read(html)).not.toMatch(raw);
  });

  it('meets a player who has never had a ship only with what is new — and with nothing at all if nothing is', () => {
    const w = createWorld(7);
    advance(w, 24 * 3);
    say(w, 'ko');
    expect(w.player.launched).toBe(0);
    expect(worthWelcome(w, [])).toBe(false);
    const news = unseenNews(NEWS_LATEST - 1);
    expect(worthWelcome(w, news)).toBe(true);
    const html = welcomeHtml(w, { news, sinceMs: 1e9 });
    const text = read(html);
    expect(text).toContain(ko['news.' + news[0].id].replace(/\{.*$/, ''));
    expect(html).not.toContain('bk-away');
    expect(html).not.toContain('away-next');
    expect(html).not.toContain('data-act="away-fleet"');
    expect(text).not.toContain(ko['away.purse']);
    // one who has ships is met even when nothing is new
    expect(worthWelcome(fleet(1, 5, 1).w, [])).toBe(true);
  });

  it('“while you were away” can carry the same list above its foot', () => {
    const { w } = fleet(1);
    say(w, 'ko');
    const from = markNow(w);
    advance(w, 24 * 3);
    const items = unseenNews(NEWS_LATEST - 2);
    const list = cardNewsHtml(items, 5);
    const html = awayHtml(w, from, markNow(w), { items, more: 5 });
    expect(html).toContain(list);
    expect(html.indexOf(list)).toBeLessThan(html.indexOf('gz-foot'));
    // (and, the list being at the foot, a line at the top that says how many and leads there)
    expect(read(html)).toContain(`새로 생긴 것 ${items.length + 5}가지`);
    expect(html.indexOf('data-act="news-jump"')).toBeLessThan(html.indexOf('bk-away'));
    for (const none of [undefined, null, { items: [], more: 0 }]) {
      expect(awayHtml(w, from, markNow(w), none)).not.toContain('class="nw"');
      expect(awayHtml(w, from, markNow(w), none)).not.toContain('news-jump');
    }
  });
});

describe('a shorter card (2026-12-23, third turn)', () => {
  // The card had grown to a screen and three quarters at 1440×900, with what the player can act on a screen and a
  // half down. What these keep: the order of its parts, and that the long parts are folded, not dropped.
  it('says what is worth a look before the ships, the week and the news', () => {
    const { w } = fleet(3);
    say(w, 'ko');
    const html = welcomeHtml(w, { sinceMs: 1e9, news: unseenNews(0).slice(0, NEWS_ON_CARD), moreNews: 3 });
    const at = (mark: string) => { const i = html.indexOf(mark); expect(i, mark).toBeGreaterThan(-1); return i; };
    expect(at('class="away-next"')).toBeLessThan(at('bk-away'));
    expect(at('bk-away')).toBeLessThan(at('nw-h'));
    expect(at('nw-h')).toBeLessThan(at('gz-foot'));
    // (the line about the world having stood still stays first: it says what kind of card this is)
    expect(at('wb-still')).toBeLessThan(at('class="away-next"'));
  });

  it('several new things are one line each and open at a press; a single one is told outright', () => {
    say(createWorld(7), 'ko');
    const many = unseenNews(0).slice(0, NEWS_ON_CARD);
    expect(many.length).toBeGreaterThan(1);
    const folded = cardNewsHtml(many, 0);
    expect((folded.match(/<details class="nw-fold">/g) ?? []).length).toBe(many.length);
    expect(folded).not.toContain('<details class="nw-fold" open');
    // (nothing is left out: every line of where to see it is still there, inside its fold)
    for (const x of many) expect(read(folded)).toContain(read(newsListHtml([x], 0, false)).trim());
    const one = cardNewsHtml(many.slice(0, 1), 0);
    expect(one).not.toContain('<details');
    expect(one).toBe(newsListHtml(many.slice(0, 1), 0));
    // the menu's list is not folded line by line
    expect(newsListHtml(many, 0, false)).not.toContain('nw-fold');
  });

  it('tells the first things of note outright and keeps the rest one press away', () => {
    const { w } = fleet(1);
    say(w, 'ko');
    const evs = w.chronicle.slice(-4);
    expect(evs.length).toBe(4);
    const stood = { ...standNow(w), evs };
    const html = welcomeHtml(w, { stood });
    const from = html.indexOf('<details class="wb-more">');
    const more = html.slice(from, html.indexOf('</details>', from));
    const after = html.slice(html.indexOf('</details>', from));
    for (const e of evs) expect(after).not.toContain(`data-ev="${e.id}"`);
    expect(html).toContain('<details class="wb-more">');
    const before = html.slice(0, html.indexOf('<details class="wb-more">'));
    for (const e of evs.slice(0, EVS_OPEN)) expect(before).toContain(`data-ev="${e.id}"`);
    for (const e of evs.slice(EVS_OPEN)) { expect(before).not.toContain(`data-ev="${e.id}"`); expect(more).toContain(`data-ev="${e.id}"`); }
    expect(read(more)).toContain(`그 밖에 ${evs.length - EVS_OPEN}가지 더 보기`);
    // no more than are told outright: no fold
    expect(welcomeHtml(w, { stood: { ...stood, evs: evs.slice(0, EVS_OPEN) } })).not.toContain('wb-more');
  });

  it('both cards carry the line that is shown while a side panel folds them', () => {
    const { w } = fleet(1);
    say(w, 'ko');
    const from = markNow(w);
    advance(w, 24 * 3);
    for (const html of [welcomeHtml(w), awayHtml(w, from, markNow(w))]) {
      // (styles.css hides everything but the head, `.away-next` and this line: they must be children side by side)
      expect(html).toMatch(/<div class="away-next">.*?<\/div><p class="wb-folded">/s);
      expect(read(html)).toContain(ko['back.folded']);
    }
    // a card with nothing to act on (a player who never had a ship) is not folded, and says nothing of it
    const bare = createWorld(7);
    expect(welcomeHtml(bare, { news: unseenNews(NEWS_LATEST - 1) })).not.toContain('wb-folded');
  });

  it('the stylesheet folds only a card that has something to act on, and only beside a side panel in a narrow window', () => {
    const css = readFileSync(new URL('../src/ui/styles.css', import.meta.url), 'utf8');
    const rule = css.match(/@media \(max-width: (\d+)px\) \{\s*\.has-insp \.awaycard:has\(\.away-next\) > :not\(header\):not\(\.away-next\):not\(\.wb-folded\) \{ display: none; \}/);
    expect(rule).not.toBeNull();
    // (the card is 380 wide and stands 412 from the right beside a panel; the chronicle ends 385 from the left)
    expect(Number(rule![1])).toBeGreaterThanOrEqual(385 + 380 + 412);
    expect(css).toMatch(/\.wb-folded \{ display: none;/);
    // (and in that same state the line that says how to have the rest back is shown)
    expect(css).toMatch(/@media \(max-width: \d+px\) \{[^@]*\.has-insp \.awaycard:has\(\.away-next\) > \.wb-folded \{ display: block; \}/);
    // Esc then shuts the side panel, not the card (app.ts: the card's news was not in view)
    const app = readFileSync(new URL('../src/ui/app.ts', import.meta.url), 'utf8');
    // (2026-12-27: beside an unfolded card too — a panel opened from the card shuts first, and the story stays)
    expect(app.indexOf('else if (this.awayCard && this.sel) this.select(null)')).toBeGreaterThan(-1);
    expect(app.indexOf('else if (this.awayCard && this.sel) this.select(null)')).toBeLessThan(app.indexOf('else if (this.awayCard) this.closeAway(true)'));
  });
});

describe('which card, and what putting it by means', () => {
  const NOW = 1_800_000_000_000;

  it('“continue” on a stored world is met with the card; a world just begun, or summaries switched off, with none', () => {
    const { w } = fleet(2);
    const on = { stored: true, summaries: true, newsSeen: NEWS_LATEST - 1, savedAt: NOW - 5 * 3600e3, now: NOW };
    const card = cardOnContinue(w, on)!;
    expect(card.kind).toBe('welcome');
    // how long the world lay is the time since it was saved
    expect(card.sinceMs).toBe(5 * 3600e3);
    expect(card.news!.map((x) => x.n)).toEqual([NEWS_LATEST]);
    expect(card.moreNews).toBe(0);
    expect(card.stood).toEqual(standNow(w));
    expect(card.from).toEqual(markNow(w));
    expect(cardOnContinue(w, { ...on, stored: false })).toBeNull();
    expect(cardOnContinue(w, { ...on, summaries: false })).toBeNull();
    // when it was saved is not known: nothing is said of it
    expect(cardOnContinue(w, { ...on, savedAt: undefined })!.sinceMs).toBeNull();
    expect(cardOnContinue(w, { ...on, savedAt: null })!.sinceMs).toBeNull();
    // never told of any news: the newest few are listed and the rest counted
    const all = cardOnContinue(w, { ...on, newsSeen: undefined })!;
    expect(all.news!.map((x) => x.n)).toEqual(NEWS.map((x) => x.n).reverse().slice(0, NEWS_ON_CARD));
    expect(all.news!.length + all.moreNews!).toBe(NEWS.length);
    // nothing new: the card comes all the same, for the ships
    expect(cardOnContinue(w, { ...on, newsSeen: NEWS_LATEST })!.news).toEqual([]);
    // a player who never had a ship: only if something is new
    const bare = createWorld(7);
    advance(bare, 24 * 2);
    expect(cardOnContinue(bare, { ...on, newsSeen: NEWS_LATEST })).toBeNull();
    expect(cardOnContinue(bare, { ...on, newsSeen: NEWS_LATEST - 1 })!.news).toHaveLength(1);
  });

  it('nothing is “new” to somebody starting the game for the very first time — and all of it to one who has played before', () => {
    expect(seenAtFirst({ seenIntro: false })).toBe(NEWS_LATEST);
    expect(seenAtFirst({ seenIntro: true })).toBeUndefined();
    expect(seenAtFirst({ seenIntro: true, newsSeen: 3 })).toBe(3);
    expect(seenAtFirst({ seenIntro: false, newsSeen: 3 })).toBe(3);
    expect(unseenNews(seenAtFirst({ seenIntro: false }))).toEqual([]);
    expect(unseenNews(seenAtFirst({ seenIntro: true }))).toHaveLength(NEWS.length);
  });

  it('news counts as seen only when the card that listed it is put by on purpose', () => {
    const { w } = fleet(1);
    const mark = markNow(w);
    const withNews: Card = { from: mark, back: mark, kind: 'welcome', news: unseenNews(0).slice(0, NEWS_ON_CARD), moreNews: 3 };
    const without: Card = { from: mark, back: mark, kind: 'welcome', news: [] };
    const away: Card = { from: mark, back: mark };
    // put by with its cross, Esc or a button at its foot
    expect(seenAfter(withNews, true, undefined)).toBe(NEWS_LATEST);
    expect(seenAfter(withNews, true, 4)).toBe(NEWS_LATEST);
    // taken away by a new morning, or by switching the summaries off: perhaps never read
    expect(seenAfter(withNews, false, undefined)).toBeUndefined();
    expect(seenAfter(withNews, false, 4)).toBe(4);
    // a card that listed nothing teaches nothing; nor does there being no card
    for (const c of [without, away, null]) for (const by of [true, false]) expect(seenAfter(c, by, 4)).toBe(4);
    // "while you were away" that took the news over counts like the card it took it from
    expect(seenAfter({ ...away, news: withNews.news, moreNews: 3 }, true, 4)).toBe(NEWS_LATEST);
    // (what has been seen never goes back)
    expect(seenAfter(withNews, true, NEWS_LATEST + 2)).toBe(NEWS_LATEST + 2);
  });

  it('“while you were away” takes over: from when the player was last seen, carrying what was listed as new', () => {
    const { w } = fleet(1);
    const began = markNow(w);
    advance(w, 24 * 2);
    const seen = markNow(w);
    advance(w, 24 * 3);
    const back = markNow(w);
    const news = unseenNews(NEWS_LATEST - 2);
    // no card open: from when they were last seen
    expect(takeOver(null, seen, back)).toEqual({ from: seen, back, news: undefined, moreNews: undefined });
    // the card that met them on continuing was up while they were still there: the days are not counted from it,
    // but its news is kept
    const met: Card = { from: began, back: began, kind: 'welcome', news, moreNews: 2, sinceMs: 5, stood: standNow(w) };
    const over = takeOver(met, seen, back);
    expect(over.kind).toBeUndefined();
    expect(over.from).toBe(seen);
    expect(over.back).toBe(back);
    expect(over.news).toBe(news);
    expect(over.moreNews).toBe(2);
    // "while you were away" still open from an earlier absence: the telling goes on from where it began, news and all
    const again = takeOver(over, back, markNow(w));
    expect(again.from).toBe(seen);
    expect(again.news).toBe(news);
    // the whole list from the menu was asked for and seen: nothing of it is carried
    const list = takeOver({ from: began, back: began, kind: 'news' }, seen, back);
    expect(list.from).toBe(seen);
    expect(list.news).toBeUndefined();
  });
});

describe('when a stored world was last saved', () => {
  function memory() {
    const kvData = new Map<string, string>();
    const blobData = new Map<string, string>();
    const kv: KV = { get: (k) => kvData.get(k) ?? null, set: (k, v) => void kvData.set(k, v), remove: (k) => void kvData.delete(k) };
    const blobs: BlobStore = { get: async (k) => blobData.get(k) ?? null, set: async (k, v) => void blobData.set(k, v), remove: async (k) => void blobData.delete(k) };
    const clock = { now: 1000 };
    return { kvData, clock, open: () => new SaveStore(kv, blobs, () => clock.now) };
  }

  it('is told with the world: the time of whichever copy is continued, and nothing for a new world', async () => {
    const m = memory();
    expect((await m.open().boot()).savedAt).toBeUndefined();
    const w = createWorld(5);
    advance(w, 30);
    m.clock.now = 5000;
    expect(await m.open().saveFull(w)).toBe(true);
    m.clock.now = 9000;
    let b = await m.open().boot();
    expect(b.world?.t).toBe(w.t);
    expect(b.savedAt).toBe(5000);
    // the quick save written as the window closed is the newer copy: its time is the one told
    advance(w, 24);
    m.clock.now = 7000;
    m.open().saveLive(w);
    m.clock.now = 20000;
    b = await m.open().boot();
    expect(b.world?.t).toBe(w.t);
    expect(b.savedAt).toBe(7000);
    expect(w.factions[OWN_FACTION]).toBeTruthy();
  });

  it('a world taken up from another slot is told with that slot’s time, not with the time of the world just left', async () => {
    const m = memory();
    const a = createWorld(5);
    advance(a, 30);
    const s = m.open();
    await s.boot();
    m.clock.now = 5000;
    expect(await s.saveFull(a)).toBe(true);
    // days later another world is begun in the second slot and played
    const b = createWorld(9);
    advance(b, 30);
    const s2 = m.open();
    await s2.boot();
    await s2.startFresh(1, 9);
    const s3 = m.open();
    await s3.boot();
    m.clock.now = 900000;
    expect(await s3.saveFull(b)).toBe(true);
    s3.saveLive(b);
    // …and the first is taken up again a moment later
    m.clock.now = 901000;
    s3.switchTo(0);
    const back = await m.open().boot();
    expect(back.world?.seed).toBe(5);
    expect(back.savedAt).toBe(5000);
  });
});
