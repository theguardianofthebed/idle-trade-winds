// The card that meets a player who takes up a stored world again ("welcome back").
//
// "While you were away" (daybook.ts) is for a player who left the game running. Most days the game is simply
// closed and opened again — and the sea does not run while it is closed, so there are no days gone by to tell of.
// What such a player needs on pressing "continue" is to find their feet: where the ships are, what they did in
// the days before the world was last saved, how near the next ship is, what is worth a look now — and what is new
// in the game since they last looked (news.ts), for a new build comes out most nights.
//
// Like every telling of the daybook, this only reads the world. The card has two kinds of lines: how things
// stood when the world was taken up (the day, the days before — written once, `Stood`) and how they stand now
// (the purse, where each ship is, the next ship, what is worth a look — kept true by app.ts while the card is up).
// When a card is shown, what closing it means and what takes its place are decided here, in functions that know
// nothing of the page, so that they can be tested (app.ts only carries them out).
import { CATCHUP, daysOwed } from '../catchup';
import { lastDays, type DaybookSpan } from '../sim/daybook';
import { OWN_MAX, ownShips, purse } from '../sim/fleet';
import type { ChronicleEvent, World } from '../sim/types';
import { ICON } from './icons';
import { BOOK_WEEK, awayEvents, awayNextHtml, foldedHtml, markNow, nearRows, nearSea, nextHullHtml, tallyBody, type AwayMark } from './daybook';
import { shipLine } from './fleet';
import { dayLabel, ent, esc, eventHtml, fmt, t } from './i18n';
import type { Tie } from './ties';
import { NEWS, NEWS_IN_MENU, NEWS_LATEST, NEWS_ON_CARD, cardNewsHtml, newsJumpHtml, newsListHtml, unseenNews, type NewsItem } from './news';

/** how things stood when the world was taken up again: written on the card once, whatever the sea does afterwards */
export interface Stood {
  /** the day of the world, as it is printed (the first day is 1) */
  day: number;
  /** the daybook's last days before that */
  span: DaybookSpan | null;
  /** what was of note in those days */
  evs: ChronicleEvent[];
  /** what happened on the sea in those days that concerns the player's own ships, and how (ties.ts) */
  sea?: ChronicleEvent[];
  ties?: Record<number, Tie>;
}
export function standNow(w: World): Stood {
  const near = nearSea(w, w.t - BOOK_WEEK * 24);
  return { day: Math.floor(w.t / 24) + 1, span: lastDays(w, BOOK_WEEK), evs: awayEvents(w, w.t - BOOK_WEEK * 24), sea: near.evs, ties: near.ties };
}

export interface WelcomeOpts {
  /** real time since this world was last saved, in milliseconds (null: not known) */
  sinceMs?: number | null;
  /** what is new to this player, newest first, and how many further entries are not listed */
  news?: NewsItem[];
  moreNews?: number;
  /** how things stood when the card was put up (not given: as they stand now) */
  stood?: Stood;
  /** days of the sea the time the game was shut is worth, offered to be sailed now (0 or not given: no offer) */
  owed?: number;
}

/**
 * The card in the corner: "while you were away" (no `kind`: the two marks it tells of), the card that meets a
 * player taking up a stored world ('welcome'), or the whole list of what is new, from the menu ('news').
 */
export interface Card extends WelcomeOpts {
  from: AwayMark;
  back: AwayMark;
  kind?: 'welcome' | 'news';
}

/** how many of the latest things of note the card tells outright (the rest open at a press) */
export const EVS_OPEN = 2;

/** below this much real time nothing is said of how long ago the world was saved (the game was only started afresh) */
export const BACK_SAY_MS = 10 * 60 * 1000;

/** "3 days": how long ago in real time, in the largest unit that fits ('' if too short to be worth a word) */
export function agoText(ms: number | null | undefined): string {
  if (ms == null || !Number.isFinite(ms) || ms < BACK_SAY_MS) return '';
  const min = Math.floor(ms / 60000);
  if (min < 60) return t('back.ago.min', { n: min });
  const hours = Math.floor(min / 60);
  if (hours < 48) return hours === 1 ? t('back.ago.hour') : t('back.ago.hours', { n: hours });
  return t('back.ago.days', { n: Math.floor(hours / 24) });
}

/** is there anything to meet this player with? (ships they have had, or something new in the game) */
export const worthWelcome = (w: World, news: NewsItem[] = []) => w.player.launched > 0 || news.length > 0;

/** Somebody who starts the game for the very first time has nothing to be told is "new": what they have "seen". */
export const seenAtFirst = (s: { seenIntro: boolean; newsSeen?: number }): number | undefined => (!s.seenIntro && s.newsSeen == null ? NEWS_LATEST : s.newsSeen);

/**
 * "Continue" has been pressed: the card that meets the player, or null for none — a world just begun has nothing
 * to look back on, a player who switched the summaries off is not met, and one who never had a ship is met only
 * with what is new. `savedAt` / `now`: when the world was last saved and what time it is (ms since 1970).
 */
export function cardOnContinue(w: World, o: { stored: boolean; summaries: boolean; newsSeen?: number | null; savedAt?: number | null; now: number; canCatchUp?: boolean }): Card | null {
  if (!o.stored || !o.summaries) return null;
  const fresh = unseenNews(o.newsSeen);
  const news = fresh.slice(0, NEWS_ON_CARD);
  if (!worthWelcome(w, news)) return null;
  const mark = markNow(w);
  const sinceMs = o.savedAt ? o.now - o.savedAt : null;
  return { from: mark, back: mark, kind: 'welcome', sinceMs, news, moreNews: fresh.length - news.length, stood: standNow(w), owed: o.canCatchUp ? owedDays(w, sinceMs) : 0 };
}

/**
 * The days of the sea a returning player is offered to have sailed now, for the time the game was shut
 * (src/catchup.ts). Only one who has a ship afloat is asked: a sea that merely grows older is no gift.
 */
export const owedDays = (w: World, sinceMs: number | null | undefined): number => (ownShips(w).length > 0 ? daysOwed(sinceMs) : 0);

/** the offer on the card: what it is, what it costs, the one button */
export function catchOfferHtml(days: number): string {
  if (!(days > 0)) return '';
  return `<section class="wb-catch"><h4 class="bk-h">${t('catch.title')}</h4><p>${esc(t(days > 1 ? 'catch.offer' : 'catch.offer.one', { n: days }))}</p><p class="wb-catch-note">${esc(t('catch.note', { h: CATCHUP.hoursPerDay, most: CATCHUP.most }))}</p><button class="btn wb-catch-go" data-act="catch-go">${esc(t(days > 1 ? 'catch.go' : 'catch.go.one', { n: days }))}</button></section>`;
}

/** in place of the card while those days are sailed: how far along, and a way to break off. (app.ts writes the card
 *  once and then only counts on, with `catchingParts`: the button must stay under the finger.) */
export function catchingParts(done: number, asked: number, day: number): { text: string; pct: number; day: string } {
  const pct = asked > 0 ? Math.max(0, Math.min(100, Math.round((done / asked) * 100))) : 100;
  return { text: t('catch.run', { done, n: asked }), pct, day: t('back.sub', { n: day }) };
}
export function catchingHtml(done: number, asked: number, day: number): string {
  const p = catchingParts(done, asked, day);
  return `<header><span class="gz-ico">${ICON.ship}</span><div><h3>${t('catch.run.title')}</h3><small class="wb-run-day">${esc(p.day)}</small></div></header><section class="wb-catching"><p class="wb-run-txt">${esc(p.text)}</p><div class="wb-bar"><i style="width:${p.pct}%"></i></div><div class="gz-foot"><span></span><button class="link quiet" data-act="catch-stop" title="${esc(t('catch.stop.hint'))}">${t('catch.stop')}</button></div></section>`;
}

/**
 * What the player has seen of "what is new" once this card is gone. Only a card put by on purpose (`byHand`: its
 * cross, Esc, a button at its foot) counts as read — one that a new morning took away, or that went when the
 * summaries were switched off, may never have been scrolled to its list. (The whole list, opened from the menu, is
 * seen when it is opened: app.ts.)
 */
export function seenAfter(card: Card | null, byHand: boolean, seen: number | undefined): number | undefined {
  if (!card || !byHand || !card.news?.length) return seen;
  return Math.max(seen ?? 0, NEWS_LATEST);
}

/**
 * The player, last seen at `seen`, is back at `back` after being away: "while you were away" takes the corner.
 * A card of the same kind still open was never put by — the telling goes on from where it began. A card that met
 * the player on taking the world up again gives way (they were there when it came up: the days are counted from
 * when they were last seen), but what it listed as new is still theirs to read.
 */
export function takeOver(open: Card | null, seen: AwayMark, back: AwayMark): Card {
  const keep = open && open.kind !== 'news' ? open : null;
  return { from: keep && !keep.kind ? keep.from : seen, back, news: keep?.news, moreNews: keep?.moreNews };
}

const gold = (x: number) => (Math.round(x) < 0 ? '−' : '') + fmt(Math.abs(Math.round(x)));
const closeBtn = () => `<button class="x" data-act="away-close" title="${esc(t('ui.close'))}">${ICON.close}</button>`;

/** of the present: the purse, the ships afloat and where each of them is ('' for a player who has never had a ship) */
export function welcomeNowHtml(w: World): string {
  if (w.player.launched <= 0) return '';
  const mine = ownShips(w);
  let out = `<p class="bk-purse"><span>${t('away.purse')}</span> <b>${gold(purse(w))}</b></p>`;
  out += `<p class="bk-purse"><span>${t('away.ships')}</span> <b>${mine.length}</b> / ${OWN_MAX}</p>`;
  if (mine.length) out += `<ul class="here wb-ships">${mine.map((s) => `<li class="k-merchant">${ent('ship', s.id)}<small>${esc(shipLine(s))}</small></li>`).join('')}</ul>`;
  return out;
}
/** of the present: how near the next ship is */
export const welcomeHullHtml = (w: World) => (w.player.launched > 0 ? nextHullHtml(w, purse(w), ownShips(w).length) : '');

/**
 * "Welcome back": the day the world stood at, how long ago it was saved, the purse and the ships and where each of
 * them is, the last days before, how near the next ship is, what is worth a look now, the latest things of note,
 * and what is new in the game. A player who has never had a ship is told only what is new.
 */
export function welcomeHtml(w: World, o: WelcomeOpts = {}): string {
  const stood = o.stood ?? standNow(w);
  const ago = agoText(o.sinceMs);
  let out = `<header><span class="gz-ico">${ICON.ship}</span><div><h3>${t('back.title')}</h3><small>${esc(t('back.sub', { n: stood.day }))}</small></div>${closeBtn()}</header>`;
  // (said only when the world lay long enough for somebody to wonder what the ships did meanwhile)
  if (ago) out += `<p class="wb-still">${esc(t('back.still', { ago }))}</p>`;
  out += catchOfferHtml(o.owed ?? 0);
  const fleet = w.player.launched > 0;
  // (what is new stands at the foot of the card: one line at the top says that it is there, and leads to it)
  if (fleet && o.news?.length) out += newsJumpHtml(o.news.length + (o.moreNews ?? 0));
  if (fleet) {
    // What is worth a look comes first: it is what the player can act on, and it used to lie a screen and a half
    // down, below the ships and the week. (Of the present, and kept so by app.ts while the card is up.)
    out += `<div class="away-next">${awayNextHtml(w)}</div>${foldedHtml()}`;
    out += `<section class="bk bk-away"><div class="wb-now">${welcomeNowHtml(w)}</div>`;
    // the last days before the world was saved, as the page of the player's ships told them then
    const span = stood.span;
    if (span) {
      out += `<p class="bk-days wb-days">${esc(t(span.days > 1 ? 'back.week' : 'back.week.one', { n: span.days, from: span.from + 1, to: span.to + 1 }))}</p>`;
      out += tallyBody(w, span.tally, null, span.from, span.to);
    }
    out += `<div class="wb-hull">${welcomeHullHtml(w)}</div>`;
    out += '</section>';
    if (stood.evs.length) {
      const row = (e: ChronicleEvent) => `<li class="log-row w${e.weight}" data-ev="${e.id}"><span class="log-day">${dayLabel(e.t)}</span><span class="log-txt">${eventHtml(e)}</span></li>`;
      const open = stood.evs.slice(0, EVS_OPEN);
      const rest = stood.evs.slice(EVS_OPEN);
      out += `<h4 class="bk-h">${t('back.events')}</h4><ul class="log">${open.map(row).join('')}</ul>`;
      if (rest.length) out += `<details class="wb-more"><summary>${esc(t('back.events.more', { n: rest.length }))}</summary><ul class="log">${rest.map(row).join('')}</ul></details>`;
    }
    // (the card tells nothing else of the sea: only what of those days is near the player's own ships, with the reason)
    if (stood.sea?.length) out += `<h4 class="bk-h">${t('back.sea')}</h4><ul class="log">${nearRows(stood.sea, stood.ties ?? {})}</ul>`;
  }
  out += cardNewsHtml(o.news ?? [], o.moreNews ?? 0);
  out += `<div class="gz-foot">${fleet ? `<button class="link" data-act="away-fleet">${t('away.open')} →</button>` : '<span></span>'}<button class="link quiet" data-act="away-off">${t('away.off')}</button></div>`;
  return out;
}

/** from the menu: everything that is new since the last numbered release, newest first */
export function newsCardHtml(): string {
  let out = `<header><span class="gz-ico">${ICON.book}</span><div><h3>${t('news.title')}</h3><small>${esc(t('news.sub'))}</small></div>${closeBtn()}</header>`;
  // (the newest in full; the rest folded away — the whole list had grown into four screens of text)
  const all = [...NEWS].reverse();
  out += newsListHtml(all.slice(0, NEWS_IN_MENU), 0, false);
  if (all.length > NEWS_IN_MENU) out += `<details class="nw-older"><summary>${esc(t('news.older', { n: all.length - NEWS_IN_MENU }))}</summary>${newsListHtml(all.slice(NEWS_IN_MENU), 0, false)}</details>`;
  return out;
}
