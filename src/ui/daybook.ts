// The daybook of the player's ships, told: the lines about "your ships yesterday" in the Dawn Ledger, the last
// days in the fleet's panel, and the card that meets a player who has been away ("while you were away").
// The counting is the simulation's (sim/daybook.ts); here it is only put into words.
import { OWN_FACTION } from '../sim/data';
import { dailyTallies, lastDays, purseIn, tallyBetween, tallyEmpty } from '../sim/daybook';
import { OWN_MAX, cheapestHull, ownShips, purse } from '../sim/fleet';
import type { ChronicleEvent, FleetTally, World } from '../sim/types';
import { ICON } from './icons';
import { dayLabel, ent, esc, eventHtml, fmt, portName, t } from './i18n';
import { cardNewsHtml, newsJumpHtml, type NewsItem } from './news';
import { NEXT, nextUpHtml } from './nextup';

/** how many days the fleet's panel looks back over */
export const BOOK_WEEK = 7;

/** gold as it is printed (a purse in the red with a true minus sign) */
const gold = (x: number) => (Math.round(x) < 0 ? '−' : '') + fmt(Math.abs(Math.round(x)));
const signed = (x: number) => (Math.round(x) >= 0 ? '+' : '−') + fmt(Math.abs(Math.round(x)));
/** a ship's own log remembers a dozen voyages: over a span longer than this many days "the best voyage" cannot be told truly */
export const BEST_DAYS = 7;

/** where the count was taken: what the interface keeps of the moment the player was last seen */
export interface AwayMark {
  /** the hour of the world then */
  t: number;
  purse: number;
  ships: number;
  tally: FleetTally;
}
export const markNow = (w: World): AwayMark => ({ t: w.t, purse: purse(w), ships: ownShips(w).length, tally: { ...w.player.book.total } });

/** the best voyage any of the ships still afloat ended on these days (their own logs remember a dozen voyages each,
 *  so nothing is said of a span too long for them to cover) */
function bestVoyage(w: World, fromDay: number, toDay: number): string {
  if (toDay - fromDay + 1 > BEST_DAYS) return '';
  let best: { ship: string; from: string; to: string; profit: number } | null = null;
  for (const s of ownShips(w)) {
    for (const l of s.merchant?.ledger ?? []) {
      if (l.day < fromDay || l.day > toDay || l.profit <= 0) continue;
      if (!best || l.profit > best.profit) best = { ship: s.id, from: l.from, to: l.to, profit: l.profit };
    }
  }
  if (!best) return '';
  return t('book.best', { ship: '§', from: esc(portName(best.from)), to: esc(portName(best.to)), gold: gold(best.profit) }).replace('§', ent('ship', best.ship));
}

/** the voyages of a count, in a line */
function voyagesLine(tl: FleetTally): string {
  if (tl.voyages <= 0) return t('book.voyages.none');
  let s = t(tl.profit < 0 ? 'book.voyages.loss' : 'book.voyages', { n: tl.voyages, gold: gold(Math.abs(tl.profit)) });
  if (tl.losing > 0 && tl.profit >= 0) s += ' ' + t('book.voyages.losing', { n: tl.losing });
  return s;
}

/** what left the purse, and what a house took before it reached the purse: one line, or nothing */
function outLine(tl: FleetTally): string {
  const parts: string[] = [];
  if (tl.gifts >= 0.5) parts.push(t('book.out.gifts', { gold: gold(tl.gifts) }));
  if (tl.bail >= 0.5) parts.push(t('book.out.bail', { gold: gold(tl.bail) }));
  if (tl.hulls >= 0.5) parts.push(t('book.out.hulls', { gold: gold(tl.hulls) }));
  let s = parts.length ? `<p class="bk-sub"><span>${t('book.out')}</span> ${parts.join(' · ')}</p>` : '';
  if (tl.share >= 0.5) s += `<p class="bk-sub"><span>${t('book.share')}</span> ${t('book.share.gold', { gold: gold(tl.share) })}</p>`;
  return s;
}

/** what befell the ships: the things nobody chose, one after another (empty if nothing did) */
export function befellParts(tl: FleetTally): string[] {
  const parts: string[] = [];
  if (tl.lost > 0) parts.push(`<b class="neg">${t('book.lost', { n: tl.lost })}</b>`);
  if (tl.launched > 0) parts.push(t('book.launched', { n: tl.launched }));
  if (tl.raids > 0) {
    let s = t('book.raids', { n: tl.raids });
    const more: string[] = [];
    if (tl.robbed >= 0.5) more.push(t('book.raids.robbed', { gold: gold(tl.robbed) }));
    if (tl.beaten > 0) more.push(t('book.raids.beaten', { n: tl.beaten }));
    if (more.length) s += ` (${more.join(', ')})`;
    parts.push(s);
  }
  if (tl.storms > 0) parts.push(t('book.storms', { n: tl.storms }));
  if (tl.crew > 0) parts.push(t('book.crew', { n: tl.crew }));
  if (tl.spared > 0) parts.push(t('book.spared', { n: tl.spared }));
  if (tl.finds > 0) parts.push(t('book.finds', { n: tl.finds }));
  return parts;
}

/** the body every telling shares: what reached the purse, the voyages, what left the purse, what befell the ships */
export function tallyBody(w: World, tl: FleetTally, purseNow: number | null, fromDay: number, toDay: number): string {
  const came = purseIn(tl);
  const head = came >= 0.5 ? t('book.purse.in', { gold: gold(came) }) : t('book.purse.none');
  // (`purseNow` null: the purse is told elsewhere on the card)
  let out = `<p class="bk-line">${ICON.coin}<span>${head}${purseNow == null ? '' : ` <small>${t('book.purse.now', { gold: gold(purseNow) })}</small>`}</span></p>`;
  out += `<p class="bk-line">${ICON.ship}<span>${voyagesLine(tl)}</span></p>`;
  out += outLine(tl);
  const befell = befellParts(tl);
  out += `<p class="bk-sub"><span>${t('book.befell')}</span> ${befell.length ? befell.join(' · ') : t('book.quiet')}</p>`;
  const best = bestVoyage(w, fromDay, toDay);
  if (best) out += `<p class="bk-sub">${best}</p>`;
  return out;
}

/**
 * In the Dawn Ledger: what the player's ships did yesterday. Empty for a player who has never had a ship, and on
 * the morning after a day on which nothing was written and no ship is afloat (a fleet that is gone has no news).
 */
export function gazetteFleetHtml(w: World): string {
  const y = lastDays(w, 1);
  if (!y) return '';
  if (tallyEmpty(y.tally) && y.ships === 0) return '';
  const body = tallyEmpty(y.tally) ? `<p class="bk-sub">${t('book.nothing')}</p>` : tallyBody(w, y.tally, y.purse, y.from, y.to);
  return `<section class="bk bk-dawn"><h4>${t('book.yesterday')}</h4>${body}</section>`;
}

/** in the fleet's panel: the last days taken together, and day by day what reached the purse */
export function fleetWeekHtml(w: World): string {
  if (w.player.launched <= 0) return '';
  const span = lastDays(w, BOOK_WEEK);
  let out = `<h5>${t('book.week.title')}</h5>`;
  if (!span) return out + `<p class="muted">${t('book.week.none')}</p>`;
  out += `<section class="bk"><p class="bk-days">${t(span.days > 1 ? 'book.week.span' : 'book.week.one', { n: span.days, from: span.from + 1, to: span.to + 1 })}</p>`;
  out += tallyBody(w, span.tally, purse(w), span.from, span.to);
  const days = dailyTallies(w, BOOK_WEEK);
  if (days.length > 1) {
    const top = Math.max(1, ...days.map((d) => purseIn(d.tally)));
    const bars = days.map((d) => {
      const v = purseIn(d.tally);
      const tip = t('book.week.bar', { n: d.day + 1, gold: gold(v) });
      return `<i title="${esc(tip)}" style="height:${Math.max(3, Math.round((v / top) * 100))}%"${v < 0.5 ? ' class="nil"' : ''}></i>`;
    }).join('');
    out += `<div class="bk-bars" role="img" aria-label="${esc(t('book.week.bars'))}">${bars}</div><p class="hint">${t('book.week.bars')}</p>`;
  }
  return out + '</section>';
}

/** the events of the player's ships since then that are worth telling first: the heaviest; among equals what befell a ship
 *  before how a cargo sold, and luck at sea last; then the latest. Told in the order they happened. */
export function awayEvents(w: World, sinceT: number, untilT = Infinity, limit = 4): ChronicleEvent[] {
  const rank = (e: ChronicleEvent) => e.weight * 4 + (e.type.startsWith('ev.find.') ? 0 : e.tag === 'trade' ? 1 : 2);
  return w.chronicle
    .filter((e) => e.t > sinceT && e.t <= untilT && e.weight >= 2 && e.type !== 'ev.petition' && !!e.factions?.includes(OWN_FACTION))
    .sort((a, b) => rank(b) - rank(a) || b.t - a.t)
    .slice(0, limit)
    .sort((a, b) => a.t - b.t);
}

/**
 * How near the next ship is: the one figure an idle player comes back for ('' with no ship afloat, with the fleet
 * full, and once the purse can pay — then the lines of "worth a look now" say so and lead to a yard).
 */
export function nextHullHtml(w: World, purseNow: number, ships: number): string {
  if (ships <= 0 || ships >= OWN_MAX) return '';
  const next = cheapestHull(w);
  if (purseNow >= next) return '';
  const got = Math.max(0, Math.min(1, purseNow / next));
  return `<p class="bk-sub bk-next"><span>${t('away.next')}</span> ${Math.floor(got * 100)}% <small>(${gold(Math.max(0, purseNow))} / ${gold(next)})</small></p><div class="next-bar" role="img" aria-label="${esc(t('away.next'))}: ${Math.floor(got * 100)}%"><i style="width:${(got * 100).toFixed(1)}%"></i></div>`;
}

/** whole days of the world gone by between two marks */
export const daysBetween = (from: AwayMark, to: AwayMark) => Math.floor((to.t - from.t) / 24);

/**
 * When does a player count as having been away? The game is made to be left running, and it is made to be
 * watched: somebody who has not touched it for a few minutes may simply be looking at the sea. So it takes a good
 * while without a touch — less if the window was out of sight or another window had the keyboard meanwhile — and
 * the world must have moved on by a couple of days, or there is nothing to tell.
 */
export const AWAY = {
  /** real seconds without a touch, the window in view all the while */
  watching: 300,
  /** real seconds without a touch, the window hidden or out of focus at some time meanwhile */
  unseen: 60,
  /** days of the world that must have gone by */
  days: 2,
};
/** has the player, last seen at `from` and back at `to` after `idle` real seconds, been away with something to be told? */
export function wasAway(w: World, from: AwayMark, to: AwayMark, idle: number, unseen: boolean): boolean {
  if (w.player.launched <= 0) return false;
  if (idle < (unseen ? AWAY.unseen : AWAY.watching)) return false;
  if (daysBetween(from, to) < AWAY.days) return false;
  // (no ship then and none now, and nothing written meanwhile: a player without ships is told nothing)
  return from.ships > 0 || to.ships > 0 || !tallyEmpty(tallyBetween(from.tally, to.tally));
}

/**
 * "While you were away": what the player's ships did between two marks — when the player was last seen, and when
 * they came back to a game that had been running by itself (app.ts decides when that is). `news`: what is new in
 * the game, if a card that listed it was still up when the player left — carried above the foot, with a line at the
 * top that leads to it.
 */
export function awayHtml(w: World, mark: AwayMark, back: AwayMark = markNow(w), news: { items: NewsItem[]; more: number } | null = null): string {
  const tl = tallyBetween(mark.tally, back.tally);
  const now = back.purse;
  const ships = back.ships;
  const fromDay = Math.floor(mark.t / 24);
  const toDay = Math.floor(back.t / 24);
  // (by the calendar, as the two days beside it are: "day 94 → day 110 · 15 days" read as a slip)
  const days = Math.max(1, toDay - fromDay);
  let out = `<header><span class="gz-ico">${ICON.ship}</span><div><h3>${t('away.title')}</h3><small>${t('away.sub', { from: fromDay + 1, to: toDay + 1, n: days })}</small></div><button class="x" data-act="away-close" title="${esc(t('ui.close'))}">${ICON.close}</button></header>`;
  if (news?.items.length) out += newsJumpHtml(news.items.length + news.more);
  const delta = Math.round(now) - Math.round(mark.purse);
  out += `<section class="bk bk-away"><p class="bk-purse"><span>${t('away.purse')}</span> ${gold(mark.purse)} → <b>${gold(now)}</b>${delta ? ` <small class="${delta < 0 ? 'neg' : 'pos'}">${signed(delta)}</small>` : ''}</p>`;
  if (ships !== mark.ships) out += `<p class="bk-purse"><span>${t('away.ships')}</span> ${mark.ships} → <b>${ships}</b></p>`;
  // (the day the player left is not among the days told of: a voyage that ended that morning was seen)
  out += tallyBody(w, tl, null, fromDay + 1, toDay);
  out += nextHullHtml(w, now, ships);
  out += '</section>';
  // what might be done about it now: before the list of events, so that it is in view on the smallest window too.
  // (The rest of the card tells of the days between the two marks and stays as it was written; this part is of the
  // present, and app.ts keeps it so while the card is up.)
  out += `<div class="away-next">${awayNextHtml(w)}</div>${foldedHtml()}`;
  const evs = awayEvents(w, mark.t, back.t);
  if (evs.length) {
    out += `<h4 class="bk-h">${t('away.events')}</h4><ul class="log">${evs.map((e) => `<li class="log-row w${e.weight}" data-ev="${e.id}"><span class="log-day">${dayLabel(e.t)}</span><span class="log-txt">${eventHtml(e)}</span></li>`).join('')}</ul>`;
  }
  if (news) out += cardNewsHtml(news.items, news.more);
  out += `<div class="gz-foot"><button class="link" data-act="away-fleet">${t('away.open')} →</button><button class="link quiet" data-act="away-off">${t('away.off')}</button></div>`;
  return out;
}

/**
 * One line that is seen only while the card is folded: in a narrow window a side panel beside the whole card left
 * nothing of the sea, the player's ships or the chronicle in view, so the card then keeps only its head and what is
 * worth a look (styles.css: `.wb-folded`).
 */
export const foldedHtml = () => `<p class="wb-folded">${esc(t('back.folded'))}</p>`;

/** on the card that meets a returning player: what is worth a look now (the most pressing few) */
export const awayNextHtml = (w: World) => nextUpHtml(w, NEXT.onCard);
