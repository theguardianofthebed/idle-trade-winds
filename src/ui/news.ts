// What is new in the game, told to a player who has been here before.
//
// A new build comes out most nights, and nobody can be asked to read the night reports to learn what changed:
// the game says so itself. The card that meets a returning player (welcome.ts) lists what was added since they
// last looked, and the menu keeps the whole list.
//
// HOW TO KEEP IT (for whoever changes the game): when a night's work changes something a player can see or do,
// add ONE entry at the end of NEWS — the next number, the day (Korean time), an id — and its two sentences in
// lang/ko.ts and lang/en.ts: `news.<id>` (what it is, a few words) and `news.<id>.how` (where to find it, one or two
// sentences). Name buttons by their own keys (`say`), so that a renamed button is renamed here too. Nothing for a
// night that only measured or mended what no player would notice. Never renumber, and never take an entry out of
// the middle: a player's settings remember the highest number they have seen.
// What is said here must be true of the game as it stands — if a later night changes the thing, mend the sentence.
import { esc, t } from './i18n';

export interface NewsItem {
  /** its place in the row: every entry one higher than the last */
  n: number;
  /** the day it came into the game (Korean time) */
  day: string;
  /** `news.<id>` and `news.<id>.how` are its sentences */
  id: string;
  /** names of buttons and panels the sentences speak of: placeholder → the key of that name */
  say?: Record<string, string>;
}

/** oldest first; the first entries are what came after v0.5.1, the last numbered release */
export const NEWS: NewsItem[] = [
  { n: 1, day: '2026-12-07', id: 'yard', say: { launch: 'own.launch' } },
  { n: 2, day: '2026-12-08', id: 'patron', say: { sponsor: 'own.sponsor', pledge: 'own.pledge' } },
  { n: 3, day: '2026-12-09', id: 'boons', say: { boon: 'own.boon', whisper: 'deed.whisper', bless: 'deed.bless' } },
  { n: 4, day: '2026-12-10', id: 'flag' },
  { n: 5, day: '2026-12-12', id: 'daybook', say: { gazette: 'gazette.title', dock: 'own.dock.title', week: 'book.week.title', away: 'away.title' } },
  { n: 6, day: '2026-12-13', id: 'late', say: { growth: 'port.growth', larder: 'port.growth.larder' } },
  { n: 7, day: '2026-12-13', id: 'versions' },
  { n: 8, day: '2026-12-14', id: 'nextup', say: { next: 'next.title', dock: 'own.dock.title' } },
  { n: 9, day: '2026-12-15', id: 'shipbook', say: { book: 'sb.title', score: 'sb.score' } },
  { n: 10, day: '2026-12-16', id: 'nerve', say: { bold: 'trait.bold', lo: 'own.dial.bold.lo', hi: 'own.dial.bold.hi', steady: 'own.strat.steady', daring: 'own.strat.daring' } },
  { n: 11, day: '2026-12-17', id: 'warned', say: { next: 'next.title' } },
  { n: 12, day: '2026-12-18', id: 'regular', say: { greed: 'trait.greed', near: 'own.dial.greed.lo', book: 'sb.title' } },
  { n: 13, day: '2026-12-18', id: 'sea' },
  { n: 14, day: '2026-12-19', id: 'likewise', say: { strategy: 'own.strategy', like: 'own.like' } },
  { n: 15, day: '2026-12-20', id: 'welcome', say: { news: 'news.title' } },
  { n: 16, day: '2026-12-20', id: 'logbook', say: { log: 'lb.title' } },
  { n: 17, day: '2026-12-21', id: 'orders', say: { almanac: 'ui.almanac', trade: 'alm.trade', log: 'lb.title' } },
  { n: 18, day: '2026-12-21', id: 'wary', say: { bold: 'trait.bold', steady: 'own.strat.steady' } },
  { n: 19, day: '2026-12-22', id: 'feast', say: { almanac: 'ui.almanac', trade: 'alm.trade', orders: 'alm.orders' } },
  { n: 20, day: '2026-12-22', id: 'garland' },
  { n: 21, day: '2026-12-22', id: 'shapes', say: { hauler: 'own.design.hauler', runner: 'own.design.runner', stout: 'own.design.stout' } },
  { n: 22, day: '2026-12-23', id: 'polish', say: { log: 'lb.title', wait: 'own.mode.manual' } },
  { n: 23, day: '2026-12-23', id: 'roam', say: { wander: 'trait.wander', far: 'own.dial.wander.hi', path: 'own.strat.pathfinder', book: 'sb.title' } },
  { n: 24, day: '2026-12-23', id: 'card', say: { back: 'back.title', next: 'next.title' } },
  { n: 25, day: '2026-12-24', id: 'home', say: { honor: 'trait.honor', hi: 'own.dial.honor.hi', prov: 'own.strat.provider', book: 'sb.title', home: 'sb.home' } },
  { n: 26, day: '2026-12-24', id: 'journal', say: { dock: 'own.dock.title', done: 'jr.title' } },
  { n: 27, day: '2026-12-24', id: 'catchup', say: { back: 'back.title', sea: 'catch.title' } },
  { n: 28, day: '2026-12-25', id: 'story', say: { away: 'away.title', by: 'away.byShip', sea: 'away.sea', book: 'sb.title' } },
  { n: 29, day: '2026-12-25', id: 'thunderhead' },
  { n: 30, day: '2026-12-25', id: 'foretold' },
  { n: 31, day: '2026-12-26', id: 'fire', say: { growth: 'port.growth' } },
  { n: 32, day: '2026-12-26', id: 'timber', say: { growth: 'port.growth', order: 'port.order' } },
  { n: 33, day: '2026-12-26', id: 'heir', say: { former: 'insp.former' } },
  { n: 34, day: '2026-12-27', id: 'wanted', say: { wanted: 'insp.wanted', almanac: 'ui.almanac', crews: 'alm.crews' } },
  { n: 35, day: '2026-12-27', id: 'redsail', say: { wanted: 'insp.wanted' } },
  { n: 36, day: '2026-12-27', id: 'polish3', say: {} },
  { n: 37, day: '2026-12-28', id: 'masters', say: { master: 'fac.master' } },
  { n: 38, day: '2026-12-28', id: 'polish4', say: { almanac: 'ui.almanac', chronicle: 'alm.chronicle', grand: 'ui.grand', master: 'fac.master' } },
  { n: 39, day: '2026-12-28', id: 'ruins', say: { growth: 'port.growth' } },
  { n: 40, day: '2026-12-29', id: 'near', say: { chronicle: 'ui.chronicle', gazette: 'gazette.title', away: 'away.title', sea: 'away.sea', back: 'back.title', by: 'away.byShip' } },
  { n: 41, day: '2026-12-29', id: 'relief', say: { sponsor: 'own.sponsor', growth: 'port.growth', next: 'next.title' } },
  { n: 42, day: '2026-12-29', id: 'small', say: { locate: 'ui.locate', pets: 'pet.title', back: 'back.title' } },
  { n: 43, day: '2026-12-30', id: 'pennants', say: { mine: 'ui.mine' } },
  { n: 44, day: '2026-12-30', id: 'names', say: { wanted: 'insp.wanted', master: 'fac.master', former: 'insp.former' } },
];

/** the highest number there is: what a player who has seen everything has seen */
export const NEWS_LATEST = NEWS.length ? NEWS[NEWS.length - 1].n : 0;

/** how many of the newest entries the card that meets a returning player lists (the rest is in the menu) */
export const NEWS_ON_CARD = 4;

/** how many of the newest entries the menu's list shows in full (the older ones are folded under one line) */
export const NEWS_IN_MENU = 6;

/** the entries a player who has seen up to number `seen` has not seen yet, newest first */
export function unseenNews(seen: number | null | undefined): NewsItem[] {
  const upTo = typeof seen === 'number' && Number.isFinite(seen) ? seen : 0;
  return NEWS.filter((x) => x.n > upTo).reverse();
}

/** "12-19": the day as it is printed beside an entry (the year is the same for all of them for a long while yet) */
const shortDay = (day: string) => day.slice(5);

/** `fold`: only what it is, in one line — where to see it opens at a press (on a card that has much else to say) */
function itemHtml(x: NewsItem, fold = false): string {
  const names: Record<string, string> = {};
  for (const [hole, key] of Object.entries(x.say ?? {})) names[hole] = t(key);
  const what = `<b>${esc(t('news.' + x.id, names))}</b><small>${esc(shortDay(x.day))}</small>`;
  const how = `<p class="nw-how">${esc(t('news.' + x.id + '.how', names))}</p>`;
  if (fold) return `<li class="nw-item"><details class="nw-fold"><summary class="nw-what">${what}</summary>${how}</details></li>`;
  return `<li class="nw-item"><p class="nw-what">${what}</p>${how}</li>`;
}

/** above a long card: one line that says how many things are new, and leads down to them (app.ts: 'news-jump') */
export const newsJumpHtml = (n: number) => (n > 0 ? `<p class="wb-jump"><button class="link" data-act="news-jump">${esc(t('news.jump', { n }))} ↓</button></p>` : '');

/**
 * A list of entries under a small heading ('' for none). `more`: how many further entries there are that are not
 * listed — said in one line that names the place in the menu where all of them are. `fold`: each entry is one line
 * that opens at a press (cardNewsHtml).
 */
export function newsListHtml(items: NewsItem[], more = 0, heading = true, fold = false): string {
  if (!items.length) return '';
  let out = heading ? `<h4 class="bk-h nw-h">${t('news.title')}</h4>` : '';
  out += `<ul class="nw">${items.map((x) => itemHtml(x, fold)).join('')}</ul>`;
  if (more > 0) out += `<p class="nw-more">${esc(t('news.more', { n: more, menu: t('ui.menu'), news: t('news.title') }))}</p>`;
  return out;
}

/**
 * What is new, at the foot of a card that meets a returning player. One entry is told in full; several are one line
 * each and open at a press — four of them in full were a screen of text by themselves, on a card whose first
 * business is where the ships are and what is worth a look.
 */
export const cardNewsHtml = (items: NewsItem[], more = 0) => newsListHtml(items, more, true, items.length > 1);
