// The daybook of the player's ships, told: the lines about "your ships yesterday" in the Dawn Ledger, the last
// days in the fleet's panel, and the card that meets a player who has been away ("while you were away").
// The counting is the simulation's (sim/daybook.ts); here it is only put into words.
import { OWN_FACTION } from '../sim/data';
import { dailyTallies, lastDays, purseIn, tallyBetween, tallyEmpty } from '../sim/daybook';
import { OWN_MAX, cheapestHull, ownShips, purse } from '../sim/fleet';
import { LOGBOOK, logbookOf } from '../sim/logbook';
import { emptyShipTally, shipTallyBetween } from '../sim/shipbook';
import type { ChronicleEvent, FleetTally, ShipTally, World } from '../sim/types';
import { ICON } from './icons';
import { dayLabel, ent, esc, eventHtml, fmt, portName, t } from './i18n';
import { cardNewsHtml, newsJumpHtml, type NewsItem } from './news';
import { NEXT, nextUpHtml } from './nextup';
import { tieHtml, tiesOf, type Tie } from './ties';

/** how many days the fleet's panel looks back over */
export const BOOK_WEEK = 7;

/** gold as it is printed (a purse in the red with a true minus sign) */
const gold = (x: number) => (Math.round(x) < 0 ? '−' : '') + fmt(Math.abs(Math.round(x)));
const signed = (x: number) => (Math.round(x) >= 0 ? '+' : '−') + fmt(Math.abs(Math.round(x)));
/** a ship's ledger remembers a dozen voyages: over a span longer than this many days "the best voyage" is told from
 *  the ships' logbooks instead (two dozen voyages each), and only if every one of them still holds the whole span */
export const BEST_DAYS = 7;

/** what the whole sea has counted so far (stats.totals): the part of it that tells a returning player how the days went */
export interface SeaCount {
  trades: number;
  raids: number;
  sunk: number;
  captures: number;
}

/** where the count was taken: what the interface keeps of the moment the player was last seen */
export interface AwayMark {
  /** the hour of the world then */
  t: number;
  purse: number;
  ships: number;
  tally: FleetTally;
  /** each ship's own count then (the ships afloat at that moment). Not on a mark made by hand in a test. */
  byShip?: Record<string, ShipTally>;
  /** the sea's own count then */
  sea?: SeaCount;
  /** on the later of a card's two marks: the best voyage of the days between them, as found when the card was first
   *  written (null: none that can be told) — a card written again later must not look for it in logbooks that have
   *  since let those days go */
  best?: BestVoyage | null;
  /** on the later of a card's two marks: which of the sea's events of the days between them concern the player's
   *  ships, and how (ties.ts) — as it was when the card was first written, for the same reason */
  ties?: Record<number, Tie>;
  /** on the later of a card's two marks: the run each ship mostly sailed on those days (null: none to speak of) */
  routes?: Record<string, MainRoute | null>;
}
export function markNow(w: World): AwayMark {
  const byShip: Record<string, ShipTally> = {};
  for (const s of ownShips(w)) byShip[s.id] = { ...(s.own?.tally ?? emptyShipTally()) };
  const tot = w.stats.totals;
  return { t: w.t, purse: purse(w), ships: ownShips(w).length, tally: { ...w.player.book.total }, byShip, sea: { trades: tot.trades, raids: tot.raids, sunk: tot.sunk, captures: tot.captures } };
}

/** a voyage worth naming: whose, from where to where, and what it made */
export interface BestVoyage { ship: string; from: string; to: string; profit: number }

/**
 * The best voyage any of the player's ships ended on these days, or null when it cannot be told truly. Over a few
 * days the ships' ledgers hold it; over a longer span (the days sailed at once for the time the game was shut) their
 * logbooks do — unless one of them has already let go of voyages of that span. And a ship that is gone took its
 * ledger and its logbook with it: `gone` (a ship was lost or paid off in those days) leaves it unsaid, for the best
 * of those that are left may not have been the best (found in review).
 */
export function bestVoyage(w: World, fromDay: number, toDay: number, gone = false): BestVoyage | null {
  if (gone) return null;
  let best: BestVoyage | null = null;
  const take = (ship: string, from: string, to: string, profit: number) => {
    if (profit > 0 && (!best || profit > best.profit)) best = { ship, from, to, profit };
  };
  if (toDay - fromDay + 1 <= BEST_DAYS) {
    for (const s of ownShips(w)) {
      for (const l of s.merchant?.ledger ?? []) if (l.day >= fromDay && l.day <= toDay) take(s.id, l.from, l.to, l.profit);
    }
  } else {
    for (const s of ownShips(w)) {
      const log = logbookOf(s);
      // (newest first. A full logbook whose oldest line is no older than the span has dropped voyages of it)
      if (log.length >= LOGBOOK.kept && Math.floor(log[log.length - 1].t / 24) >= fromDay) return null;
      for (const v of log) {
        const day = Math.floor(v.t / 24);
        if (day >= fromDay && day <= toDay) take(s.id, v.from, v.to, v.profit);
      }
    }
  }
  return best;
}
/** the two harbours a ship mostly sailed between, and how many of its voyages that was */
export interface MainRoute { a: string; b: string; n: number; of: number }
/** when a run counts as the one a ship "mostly" sailed: at least this many voyages in all, and MORE than this share of
 *  them on it (exactly half is not "mostly": two of four against two of four was told of whichever came first by name —
 *  found in review) */
export const ROUTE = { voyages: 3, share: 0.5 };
/**
 * The run a ship mostly sailed between two hours — the same two harbours, either way — or null when there is none to
 * speak of, or when it cannot be told truly (a logbook that has already let go of voyages of those days). From the
 * ship's logbook, which only the telling reads.
 */
export function mainRoute(w: World, shipId: string, sinceT: number, untilT: number): MainRoute | null {
  const s = ownShips(w).find((x) => x.id === shipId);
  if (!s) return null;
  const log = logbookOf(s);
  if (log.length >= LOGBOOK.kept && log[log.length - 1].t > sinceT) return null;
  const runs = new Map<string, number>();
  let of = 0;
  // (by the hour, as the ship's count of voyages on the same line is: the two must speak of the same voyages)
  for (const v of log) {
    if (v.t <= sinceT || v.t > untilT) continue;
    of++;
    const key = v.from < v.to ? `${v.from}|${v.to}` : `${v.to}|${v.from}`;
    runs.set(key, (runs.get(key) ?? 0) + 1);
  }
  if (of < ROUTE.voyages) return null;
  let top = '';
  let n = 0;
  for (const [key, k] of runs) if (k > n) { top = key; n = k; }
  if (n <= of * ROUTE.share) return null;
  const [a, b] = top.split('|');
  return { a, b, n, of };
}

const bestLine = (b: BestVoyage | null) => (b ? t('book.best', { ship: '§', from: esc(portName(b.from)), to: esc(portName(b.to)), gold: gold(b.profit) }).replace('§', ent('ship', b.ship)) : '');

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
export function tallyBody(w: World, tl: FleetTally, purseNow: number | null, fromDay: number, toDay: number, best?: BestVoyage | null): string {
  const came = purseIn(tl);
  const head = came >= 0.5 ? t('book.purse.in', { gold: gold(came) }) : t('book.purse.none');
  // (`purseNow` null: the purse is told elsewhere on the card)
  let out = `<p class="bk-line">${ICON.coin}<span>${head}${purseNow == null ? '' : ` <small>${t('book.purse.now', { gold: gold(purseNow) })}</small>`}</span></p>`;
  out += `<p class="bk-line">${ICON.ship}<span>${voyagesLine(tl)}</span></p>`;
  out += outLine(tl);
  const befell = befellParts(tl);
  out += `<p class="bk-sub"><span>${t('book.befell')}</span> ${befell.length ? befell.join(' · ') : t('book.quiet')}</p>`;
  // (`best` given: what a card found when it was first written — it is not looked for again in logbooks that have moved on.
  //  A ship lost or paid off on those days — what it brought back is in `back` — leaves it unsaid.)
  const told = bestLine(best !== undefined ? best : bestVoyage(w, fromDay, toDay, tl.lost > 0 || tl.back >= 0.5));
  if (told) out += `<p class="bk-sub">${told}</p>`;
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
 *  before how a cargo sold (the greater sale first), and luck at sea last; then the latest. Told in the order they happened. */
export function awayEvents(w: World, sinceT: number, untilT = Infinity, limit = 4): ChronicleEvent[] {
  return rankedOwn(w, sinceT, untilT).slice(0, limit).sort((a, b) => a.t - b.t);
}
function rankedOwn(w: World, sinceT: number, untilT: number): ChronicleEvent[] {
  const rank = (e: ChronicleEvent) => e.weight * 4 + (e.type.startsWith('ev.find.') ? 0 : e.tag === 'trade' ? 1 : 2);
  return w.chronicle
    .filter((e) => e.t > sinceT && e.t <= untilT && e.weight >= 2 && e.type !== 'ev.petition' && !!e.factions?.includes(OWN_FACTION))
    .sort((a, b) => rank(b) - rank(a) || sold(b) - sold(a) || b.t - a.t);
}
/** how much a sale made or lost, as a size: of two sales of the same weight the greater is told first — a card of
 *  twenty days used to open on two losses of a hundred-odd gold, with a voyage that made 1,218 folded away below
 *  only because it was earlier (found in play, 2026-12-27). 0 for what is not a sale: those keep their order. */
const sold = (e: ChronicleEvent): number => (e.tag === 'trade' && typeof e.data?.profit === 'number' ? Math.abs(e.data.profit) : 0);

/** how the card tells of what befell the ships: after a few days, four things outright; after `days` or more — when the
 *  card also tells the sea's story outright — two outright and up to `more` further ones that open at a press */
export const AWAY_LONG = { days: 8, open: 4, openLong: 2, more: 8 };
/** the same events for the card: those told outright, and (after a long absence) further ones that open at a press */
export function awayEventsFolded(w: World, sinceT: number, untilT: number): { open: ChronicleEvent[]; rest: ChronicleEvent[] } {
  const long = Math.floor(untilT / 24) - Math.floor(sinceT / 24) >= AWAY_LONG.days;
  const open = long ? AWAY_LONG.openLong : AWAY_LONG.open;
  const all = rankedOwn(w, sinceT, untilT).slice(0, open + (long ? AWAY_LONG.more : 0));
  const byTime = (a: ChronicleEvent, b: ChronicleEvent) => a.t - b.t;
  return { open: all.slice(0, open).sort(byTime), rest: all.slice(open).sort(byTime) };
}

/** does a press on this event lead anywhere? (a lean year is of the whole sea: there is no place to show — app.ts, focusEvent) */
export const leadsSomewhere = (e: ChronicleEvent) => !!(e.pos || e.portId || e.waterId || e.ships?.length || e.factions?.length);
const evRow = (e: ChronicleEvent, tie?: Tie | null) => `<li class="log-row w${e.weight}${tie ? ' near' : ''}${leadsSomewhere(e) ? `" data-ev="${e.id}` : ' still'}"><span class="log-day">${dayLabel(e.t)}</span><span class="log-txt">${eventHtml(e)}${tieHtml(tie)}</span></li>`;
const moreRows = (rest: ChronicleEvent[]) => (rest.length ? `<details class="wb-more"><summary>${esc(t('back.events.more', { n: rest.length }))}</summary><ul class="log">${rest.map((e) => evRow(e)).join('')}</ul></details>` : '');

/**
 * Ship by ship: what each of the player's ships did between two marks — its voyages and what they made, and what
 * befell it. The fleet's lines above say what all of them did together; a player with several ships comes back
 * wanting to know which of them it was. ('' with fewer than two ships to tell of, and for marks that hold no ships'
 * counts.) Written from the two marks alone: it stays as it was however the sea moves on while the card is up.
 */
export function awayShipsHtml(w: World, mark: AwayMark, back: AwayMark): string {
  if (!mark.byShip || !back.byShip) return '';
  const now = Object.keys(back.byShip);
  const gone = Object.keys(mark.byShip).filter((id) => !back.byShip![id]);
  if (now.length + gone.length < 2) return '';
  const rows: string[] = [];
  const all = tallyBetween(mark.tally, back.tally);
  let voyagesLeft = all.voyages;
  let profitLeft = all.profit;
  // (where each ship mostly sailed: found once, when the card is first written — the logbooks move on)
  const routes = (back.routes ??= Object.fromEntries(now.map((id) => [id, mainRoute(w, id, mark.t, back.t)])));
  const week = (n: number, profit: number) => t((profit < 0 ? 'sb.row.week.loss' : 'sb.row.week') + (n === 1 ? '.one' : ''), { n, gold: gold(Math.abs(profit)) });
  for (const id of now) {
    const before = mark.byShip[id];
    const tl = before ? shipTallyBetween(before, back.byShip[id]) : back.byShip[id];
    voyagesLeft -= tl.voyages;
    profitLeft -= tl.profit;
    const voyages = tl.voyages > 0 ? week(tl.voyages, tl.profit) : t('book.voyages.none');
    const befell: string[] = [];
    if (!before) befell.push(t('away.ship.new'));
    if (tl.raids > 0) befell.push(t('book.raids', { n: tl.raids }) + (tl.robbed >= 0.5 ? ` (${t('book.raids.robbed', { gold: gold(tl.robbed) })})` : ''));
    if (tl.storms > 0) befell.push(t('book.storms', { n: tl.storms }));
    if (tl.crew > 0) befell.push(t('book.crew', { n: tl.crew }));
    if (tl.spared > 0) befell.push(t('book.spared', { n: tl.spared }));
    const run = routes[id];
    const route = run ? `<small class="aw-route">${esc(t('away.ship.route', { a: portName(run.a), b: portName(run.b) }))}</small>` : '';
    rows.push(`<li class="k-merchant${tl.profit < -0.5 ? ' drain' : ''}">${ent('ship', id)}<small>${voyages}</small>${route}${befell.length ? `<small class="aw-befell">${befell.join(' · ')}</small>` : ''}</li>`);
  }
  for (const id of gone) {
    // (paid off by the player's own hand, or lost: the graveyard knows which)
    const fate = w.graveyard.find((g) => g.id === id)?.fate;
    rows.push(`<li class="k-merchant aw-gone">${ent('ship', id)}<small>${t(fate === 'retired' ? 'away.ship.retired' : 'away.ship.lost')}</small></li>`);
  }
  // What the ships that are gone did before they went (theirs, and those of a ship launched and lost between the
  // marks, which has no row): the rest of the fleet's count — so that the rows still add up to the line above them.
  if (voyagesLeft > 0) rows.push(`<li class="k-merchant aw-gone aw-rest"><span>${t('away.ship.rest')}</span><small>${week(voyagesLeft, profitLeft)}</small></li>`);
  return `<h4 class="bk-h">${t('away.byShip')}</h4><ul class="here wb-ships aw-ships">${rows.join('')}</ul>`;
}

/**
 * What of the sea's own story is worth telling one who was away: not the trades and the skirmishes of every day,
 * but the things that leave the sea a different place — a new harbour, a town grown or fallen, houses falling out or
 * making up, a lean year, pirates taken, a ship gone down. The higher the figure, the sooner it is told.
 */
const SEA_STORY: Record<string, number> = {
  'ev.settled': 9, 'ev.fire': 9, 'ev.wanted': 8, 'ev.wantedEnd': 8, 'ev.rankUp': 9, 'ev.eclipsed': 9, 'ev.rankDown': 8, 'ev.feud': 8, 'ev.alliance': 8, 'ev.unrest': 8,
  'ev.houseFirst': 8, 'ev.master': 7, 'ev.charterSold': 7, 'ev.understanding': 7, 'ev.lean': 7, 'ev.craft': 6, 'ev.reconcile': 6, 'ev.allianceEnd': 6,
  'ev.festival': 5, 'ev.captured': 5, 'ev.sunk': 5, 'ev.bane': 5, 'ev.understandingEnd': 5,
  'ev.mutiny': 4, 'ev.rebuilt': 4, 'ev.bankrupt': 4, 'ev.charter': 4, 'ev.crownGrant': 4, 'ev.leanEnd': 4, 'ev.unrestEnd': 4,
  'ev.newPirates': 3, 'ev.newCutter': 3, 'ev.settleTalk': 3, 'ev.portWorks': 3, 'ev.blight': 3, 'ev.bounty': 3, 'ev.disband': 3,
};
/** the kind an event counts as here ('ev.sunk.raid' and 'ev.sunk.storm' are one kind) */
const storyKind = (type: string) => (type.startsWith('ev.sunk.') ? 'ev.sunk' : type);
/** how many the card tells outright, how many more it keeps folded, and how many of one kind among each */
export const SEA_TOLD = { open: 3, more: 5 };

/** what of the chronicle between two hours belongs to the sea's story at all: nothing of the player's own ships
 *  (those are told above), no petitions, and the end of a hunt only once (the capture, sinking, mutiny or breaking-up
 *  it ended in is the same news) */
export function seaStory(w: World, sinceT: number, untilT = Infinity): ChronicleEvent[] {
  const ended = new Set(w.chronicle.filter((e) => e.type === 'ev.wantedEnd' && e.ships?.length).map((e) => `${e.t}|${e.ships![0]}`));
  const again = (e: ChronicleEvent) => /^ev\.(captured|sunk\.|mutiny|disband)/.test(e.type) && !!e.ships?.some((id) => ended.has(`${e.t}|${id}`));
  return w.chronicle.filter((e) => e.t > sinceT && e.t <= untilT && SEA_STORY[storyKind(e.type)] != null && !e.factions?.includes(OWN_FACTION) && !again(e));
}
/**
 * How much nearer the top a thing stands for being close to the player's ships (`lift`, on the scale of SEA_STORY),
 * and how much of a story it must be to count as theirs to know at all (`floor` — the fate of a pirate that set upon
 * them always does). A lift and not the first place: a festival in a ship's home port is told before a house's new
 * master somewhere else, but not before a great fire — and new works on a quay stay small news wherever they are
 * built (with five home ports, some sponsored harbours and a flag, half the harbours of the sea are "near").
 */
export const NEAR = { lift: 3, floor: 4 };
const isNear = (e: ChronicleEvent, ties: Record<number, Tie>) => !!ties[e.id] && (ties[e.id].kind === 'raider' || SEA_STORY[storyKind(e.type)] >= NEAR.floor);
const storyRank = (e: ChronicleEvent, ties: Record<number, Tie>) => SEA_STORY[storyKind(e.type)] + (isNear(e, ties) ? NEAR.lift : 0);
const storyOrder = (ties: Record<number, Tie>) => (a: ChronicleEvent, b: ChronicleEvent) => storyRank(b, ties) - storyRank(a, ties) || b.weight - a.weight || b.t - a.t;

/**
 * The sea's story between two hours, for one who was away: `open` to be told outright, `rest` to open at a press.
 * What concerns the player's own ships (`ties` — ties.ts) stands nearer the top (NEAR). No two of the same kind are
 * told outright (five mutinies are not the story of a fortnight), and at most two of a kind in all.
 * Each list in the order things happened. Reads the chronicle and nothing else.
 */
export function seaEvents(w: World, sinceT: number, untilT = Infinity, ties: Record<number, Tie> = {}): { open: ChronicleEvent[]; rest: ChronicleEvent[] } {
  const ranked = seaStory(w, sinceT, untilT).sort(storyOrder(ties));
  const open: ChronicleEvent[] = [];
  const rest: ChronicleEvent[] = [];
  const had: Record<string, number> = {};
  // One place among those told outright is kept for the sea's own greatest story, if there is one: with five home
  // ports and a flag, twenty days always hold three things that are "near" — and a lean year fell off the card
  // altogether (found in review). What is near obeys the limit of a kind like everything else.
  const far = ranked.some((e) => !isNear(e, ties));
  let nearOpen = 0;
  for (const e of ranked) {
    const k = storyKind(e.type);
    const n = had[k] ?? 0;
    const near = isNear(e, ties);
    if (n === 0 && open.length < SEA_TOLD.open && !(near && far && nearOpen >= SEA_TOLD.open - 1)) { open.push(e); if (near) nearOpen++; }
    else if (n < 2 && rest.length < SEA_TOLD.more) rest.push(e);
    else continue;
    had[k] = n + 1;
  }
  const byTime = (a: ChronicleEvent, b: ChronicleEvent) => a.t - b.t;
  return { open: open.sort(byTime), rest: rest.sort(byTime) };
}

/** how many of the sea's events that concern the player's ships the card of a stored world tells of */
export const NEAR_TOLD = 3;
/**
 * Of the sea's story between two hours only what concerns the player's own ships, with the reason for each: the
 * weightiest few, in the order they happened. (For the card that meets a player taking up a stored world: it tells
 * nothing else of the sea, but a fire in a ship's home port four days ago is theirs to know.)
 */
export function nearSea(w: World, sinceT: number, untilT = Infinity, limit = NEAR_TOLD): { evs: ChronicleEvent[]; ties: Record<number, Tie> } {
  const all = seaStory(w, sinceT, untilT);
  const found = tiesOf(w, all);
  const evs = all.filter((e) => isNear(e, found)).sort(storyOrder(found)).slice(0, limit).sort((a, b) => a.t - b.t);
  const ties: Record<number, Tie> = {};
  for (const e of evs) ties[e.id] = found[e.id];
  return { evs, ties };
}
/** those events as rows, each with its reason */
export const nearRows = (evs: ChronicleEvent[], ties: Record<number, Tie>) => evs.map((e) => evRow(e, ties[e.id])).join('');

/** the sea's count between two marks, in a line ('' if the marks hold none, or nothing was counted) */
export function seaCountLine(mark: AwayMark, back: AwayMark): string {
  if (!mark.sea || !back.sea) return '';
  const d = (k: keyof SeaCount) => Math.max(0, Math.round(back.sea![k] - mark.sea![k]));
  const parts: string[] = [];
  if (d('trades') > 0) parts.push(t('away.sea.trades', { n: fmt(d('trades')) }));
  if (d('raids') > 0) parts.push(t('away.sea.raids', { n: fmt(d('raids')) }));
  if (d('sunk') > 0) parts.push(t('away.sea.sunk', { n: fmt(d('sunk')) }));
  if (d('captures') > 0) parts.push(t('away.sea.captures', { n: fmt(d('captures')) }));
  return parts.length ? `<p class="bk-sub aw-sea"><span>${t('away.sea.all')}</span> ${parts.join(' · ')}</p>` : '';
}

/**
 * "Meanwhile on the sea": the sea's count and its story between two marks ('' if there is nothing of either). After a
 * long absence (AWAY_LONG.days) the weightiest are told outright; after a short one the card keeps to the count and
 * folds them away — a card for two days must not be as long as one for twenty — but for what concerns the player's
 * own ships, which is told outright after any absence. What is close to them is found once, when the card is first
 * written, and kept on the later mark (`back.ties`): the ships and their harbours move on.
 */
export function awaySeaHtml(w: World, mark: AwayMark, back: AwayMark): string {
  const ties = (back.ties ??= tiesOf(w, seaStory(w, mark.t, back.t)));
  const count = seaCountLine(mark, back);
  const { open, rest } = seaEvents(w, mark.t, back.t, ties);
  if (!count && !open.length) return '';
  let out = `<h4 class="bk-h">${t('away.sea')}</h4>${count}`;
  if (!open.length) return out;
  const row = (e: ChronicleEvent) => evRow(e, ties[e.id]);
  const fold = (evs: ChronicleEvent[], key: string) => (evs.length ? `<details class="wb-more"><summary>${esc(t(key, { n: evs.length }))}</summary><ul class="log">${evs.map(row).join('')}</ul></details>` : '');
  if (Math.floor(back.t / 24) - Math.floor(mark.t / 24) >= AWAY_LONG.days) return out + `<ul class="log">${open.map(row).join('')}</ul>${fold(rest, 'back.events.more')}`;
  // (of those `open` holds — no more than a few — what is near the ships; everything else, nearer or not, at a press)
  const near = open.filter((e) => isNear(e, ties));
  if (near.length) out += `<ul class="log">${near.map(row).join('')}</ul>`;
  return out + fold([...open.filter((e) => !isNear(e, ties)), ...rest].sort((a, b) => a.t - b.t), near.length ? 'away.sea.fold.more' : 'away.sea.fold');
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
  if (back.best === undefined) back.best = bestVoyage(w, fromDay + 1, toDay, tl.lost > 0 || tl.back >= 0.5 || !!(mark.byShip && back.byShip && Object.keys(mark.byShip).some((id) => !back.byShip![id])));
  out += tallyBody(w, tl, null, fromDay + 1, toDay, back.best);
  out += nextHullHtml(w, now, ships);
  out += '</section>';
  // what might be done about it now: before the list of events, so that it is in view on the smallest window too.
  // (The rest of the card tells of the days between the two marks and stays as it was written; this part is of the
  // present, and app.ts keeps it so while the card is up.)
  out += `<div class="away-next">${awayNextHtml(w)}</div>${foldedHtml()}`;
  // (new sections stand below "worth a look now", and what is long is folded: the card must not grow past the window)
  out += awayShipsHtml(w, mark, back);
  const evs = awayEventsFolded(w, mark.t, back.t);
  if (evs.open.length) out += `<h4 class="bk-h">${t('away.events')}</h4><ul class="log">${evs.open.map((e) => evRow(e)).join('')}</ul>${moreRows(evs.rest)}`;
  out += awaySeaHtml(w, mark, back);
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
