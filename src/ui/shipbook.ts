// The book of one ship of the player's, told (the counting is the simulation's: sim/shipbook.ts): what the ship
// has done since its book was opened, what it did these last days, and — the reason the book is kept — how it
// fared under the strategy it sails by now beside how it fared under the one before. And in the fleet's panel,
// the ships side by side: which one fills the purse and which one drains it.
import { lastDays } from '../sim/daybook';
import { DIALS, RULE_IDS, ownShips } from '../sim/fleet';
import { REGULAR, regularGain, regularPorts, regularRate } from '../sim/regular';
import { ROAM, isGuest, roamCalls, roamGain, roamEdge, roamRate, welcomingPorts } from '../sim/roam';
import { HOME, daysFromHome, homeCalls, homeDue, homeGain, homeRate, isHome } from '../sim/home';
import { ownEdges } from '../sim/flag';
import { openPorts } from '../sim/data';
import { SCORE, ratesOf, scoreOf, shipLastDays, toPurse, type Rates, type StretchSpan } from '../sim/shipbook';
import type { FleetTally, Setting, Ship, ShipTally, World } from '../sim/types';
import { befellParts, BOOK_WEEK } from './daybook';
import { ICON } from './icons';
import { L, esc, fmt, portName, t } from './i18n';

/** gold as it is printed (a true minus sign for a loss) */
const gold = (x: number) => (Math.round(x) < 0 ? '−' : '') + fmt(Math.abs(Math.round(x)));
const signed = (x: number) => (Math.round(x) > 0 ? '+' : Math.round(x) < 0 ? '−' : '') + fmt(Math.abs(Math.round(x)));
/** how long a stretch that is over lasted, in whole days (at least one) */
const daysLong = (days: number) => Math.max(1, Math.round(days));
/** which day of a stretch still running this is, as a player counts them (one begun this morning is in its first day) */
const dayOf = (days: number) => Math.floor(days + 1e-6) + 1;

/** what befell the ship: the same words as the fleet's daybook uses, for one ship's count */
const befell = (tl: ShipTally) => befellParts({ ...tl, back: 0, gifts: 0, hulls: 0, launched: 0, lost: 0 } as FleetTally);

/** the voyages of a count in a line */
function voyagesLine(tl: ShipTally): string {
  if (tl.voyages <= 0) return t('book.voyages.none');
  let s = t(tl.profit < 0 ? 'book.voyages.loss' : 'book.voyages', { n: tl.voyages, gold: gold(Math.abs(tl.profit)) });
  if (tl.losing > 0 && tl.profit >= 0) s += ' ' + t('book.voyages.losing', { n: tl.losing });
  return s;
}

/** what the ship has been to the purse: what it paid in, and what the purse had to lend it */
function purseLine(tl: ShipTally): string {
  // (the same figure as the fleet's list gives under the same words: what the ship has paid in — fleet.ts, `own.paid`)
  let s = tl.earned >= 0.5 ? t('sb.purse.in', { gold: gold(tl.earned) }) : t('sb.purse.none');
  if (tl.bail >= 0.5) s += ' · ' + t('sb.purse.bail', { gold: gold(tl.bail) }) + (tl.repaid >= 0.5 ? ' ' + t('sb.purse.repaid', { gold: gold(tl.repaid) }) : '');
  return s;
}

/** what was changed between two settings, in words: "Greed 45 → 80 · Wait out storms: off" */
export function changedParts(a: Setting, b: Setting): string[] {
  const out: string[] = [];
  for (const d of DIALS) {
    const x = Math.round(a.dials[d] * 100), y = Math.round(b.dials[d] * 100);
    if (x !== y) out.push(`${t('trait.' + d)} ${x} → ${y}`);
  }
  for (const r of RULE_IDS) if (a.rules[r] !== b.rules[r]) out.push(`${t('own.rule.' + r)}: ${t(b.rules[r] ? 'ui.on' : 'ui.off')}`);
  return out;
}

/** the most one voyage of a stretch made ("—": none of the captain's choosing has ended, or the figure was not kept).
 *  Voyages the player ordered are left out of both figures — so "none" is only said where the count of all the
 *  voyages bears it out (a stretch whose one loss was on an ordered voyage shows a dash, not "none lost money"). */
const bestOf = (sp: StretchSpan, none = 'sb.none.gain') =>
  sp.best == null ? '—' : sp.best > 0.5 ? t('sb.gold', { gold: '+' + gold(sp.best) }) : sp.tally.losing >= sp.tally.voyages && !sp.partial ? t(none) : '—';
/** …and the least: its worst loss, or word that no voyage lost money */
const worstOf = (sp: StretchSpan, none = 'sb.none.loss') =>
  sp.worst == null ? '—' : sp.worst < -0.5 ? `<span class="neg">${t('sb.gold', { gold: gold(sp.worst) })}</span>` : sp.tally.losing <= 0 && !sp.partial ? t(none) : '—';

/** the two stretches side by side: one row for each figure that can be laid beside its like */
function scoreTable(before: StretchSpan, now: StretchSpan): string {
  const a = ratesOf(before), b = ratesOf(now);
  const head = (sp: StretchSpan, key: string, n: number) => `<th><b>${esc(t('own.strat.' + sp.strategy))}</b><small>${t(key, { n })}</small></th>`;
  const row = (label: string, f: (r: Rates) => string, tip = '') => `<tr${tip ? ` title="${esc(tip)}"` : ''}><td>${label}</td><td>${f(a)}</td><td>${f(b)}</td></tr>`;
  let out = `<table class="sb-score"><thead><tr><th></th>${head(before, 'sb.col.before', daysLong(before.days))}${head(now, 'sb.col.now', dayOf(now.days))}</tr></thead><tbody>`;
  out += row(t('sb.row.voyages'), (r) => t('sb.times', { n: r.voyages }));
  out += row(t('sb.row.day'), (r) => `<b>${t('sb.gold', { gold: gold(r.profitADay) })}</b>`, t('sb.row.day.tip'));
  out += row(t('sb.row.voyage'), (r) => (r.perVoyage == null ? '—' : t('sb.gold', { gold: gold(r.perVoyage) })));
  out += row(t('sb.row.losing'), (r) => t('sb.times', { n: r === a ? before.tally.losing : now.tally.losing }));
  // (what kind of trade the setting makes: the most and the least one voyage came to — nerve.ts)
  const span = (r: Rates) => (r === a ? before : now);
  out += row(t('sb.row.best'), (r) => bestOf(span(r)), t('sb.row.best.tip'));
  out += row(t('sb.row.worst'), (r) => worstOf(span(r)), t('sb.row.worst.tip'));
  out += row(t('sb.row.purse'), (r) => t('sb.gold', { gold: signed(r.purseADay) }), t('sb.row.purse.tip'));
  out += row(t('sb.row.raids'), (r) => t('sb.times', { n: span(r).tally.raids }));
  if (before.tally.robbed + now.tally.robbed >= 0.5) out += row(t('sb.row.robbed'), (r) => (span(r).tally.robbed >= 0.5 ? t('sb.gold', { gold: gold(span(r).tally.robbed) }) : '—'), t('sb.row.robbed.tip'));
  if (before.tally.bidden + now.tally.bidden > 0) out += row(t('sb.row.bidden'), (r) => t('sb.times', { n: r.voyages - r.chosen }), t('sb.row.bidden.tip'));
  out += '</tbody></table>';
  // (a world older than these two figures: say what they do and do not cover)
  if (before.partial || now.partial) out += `<p class="hint">${t('sb.partial')}</p>`;
  return out;
}

/** the strategy's report: the stretch under the setting as it now stands beside the one before, and what may be said of the two */
export function scoreHtml(w: World, s: Ship): string {
  const { now, before, verdict, need } = scoreOf(w, s);
  let out = `<h5>${t('sb.score')}</h5>`;
  if (!now) return out + `<p class="muted">${t('sb.score.alone')}</p>`;
  if (verdict === 'waiting') {
    // (the change is not counted yet: the ship is still on a voyage chosen by the old setting)
    return out + `<p class="note sb-say">${t('sb.score.waiting')}</p>`;
  }
  if (!before) {
    const r = ratesOf(now);
    out += `<p class="bk-sub">${t('sb.score.one', { strategy: `<b>${esc(t('own.strat.' + now.strategy))}</b>`, n: dayOf(now.days), voyages: r.voyages, gold: gold(r.profitADay) })}</p>`;
    if (now.best != null && now.worst != null) out += `<p class="bk-sub sb-ends"><span>${t('sb.row.best')}</span> ${bestOf(now, 'sb.none')} · <span>${t('sb.row.worst')}</span> ${worstOf(now, 'sb.none')}${now.partial ? ` <small>${t('sb.partial.short')}</small>` : ''}</p>`;
    return out + `<p class="hint">${t('sb.score.alone')}</p>`;
  }
  const changed = changedParts(before, now);
  if (changed.length) out += `<p class="bk-sub sb-changed"><span>${t('sb.changed')}</span> ${changed.map(esc).join(' · ')}</p>`;
  out += scoreTable(before, now);
  const say =
    verdict === 'early'
      ? need > 0 ? t('sb.say.early', { n: now.tally.voyages, need }) : t('sb.say.early.before', { n: before.tally.voyages, enough: SCORE.enough })
      : t('sb.say.' + verdict, { days: SCORE.young });
  out += `<p class="note sb-say sb-${verdict}">${say}</p>`;
  return out + `<p class="hint">${t('sb.score.hint')}</p>`;
}

/** the share as it is printed: 0.03 → "3", 0.025 → "2.5" */
const pctOf = (x: number) => String(+(x * 100).toFixed(2));

/**
 * In the ship's book: the harbours where the ship is a regular now (sim/regular.ts) and what that has come to — or,
 * while it is one nowhere, how a ship comes to be one: by its captain being set to 'near and often' (the 'greed'
 * dial), and by coming back. The figures are the rule's own (REGULAR, regularRate): nothing is copied.
 * ('' when the rule is switched off.)
 */
export function regularsHtml(w: World, s: Ship, full = true): string {
  if (!s.own || REGULAR.edge <= 0) return '';
  const rate = regularRate(s);
  const rule = { days: REGULAR.days, calls: REGULAR.calls, pct: pctOf(rate), most: pctOf(REGULAR.edge), from: Math.round(REGULAR.from * 100), full: Math.round(REGULAR.full * 100) };
  const gain = Math.round(regularGain(s));
  const came = gain > 0 ? ' ' + t('sb.reg.gain', { gold: fmt(gain) }) : '';
  const line = (say: string, tip = '') => `<p class="bk-sub sb-reg"${tip ? ` title="${esc(tip)}"` : ''}><span>${t('sb.reg')}</span> ${say}${came}</p>`;
  // (a captain set to far roads is no harbour's regular, wherever he calls: said, with the dial that would change it)
  if (rate <= 0) return line(t(full ? 'sb.reg.far' : 'sb.reg.far.short', rule));
  const at = regularPorts(w, s);
  // (a ship that has been a regular and is one nowhere today is told so, with what it came to — not "not yet")
  if (!at.length) return line(t(gain > 0 ? 'sb.reg.lapsed' : 'sb.reg.none', rule));
  return line(t('sb.reg.at', { ...rule, ports: at.map((p) => `<b>${esc(portName(p))}</b>`).join(' · ') }), t('sb.reg.how', rule));
}

/** how many harbours the line names before it says "and n more" */
const ROAM_NAMED = 4;

/**
 * In the ship's book: the welcome of harbours the ship has long been away from (sim/roam.ts) — where it is being
 * made much of now, or which harbours would turn out for it were it to come in today, and what the welcomes have
 * come to; or, for a captain who keeps to the roads he knows, which dial would change it. The figures are the
 * rule's own (ROAM, roamRate): nothing is copied. ('' when the rule is switched off.)
 */
export function roamHtml(w: World, s: Ship, full = true): string {
  if (!s.own || ROAM.edge <= 0) return '';
  const rate = roamRate(s);
  const rule = { days: ROAM.days, pct: pctOf(rate), most: pctOf(ROAM.edge), from: Math.round(ROAM.from * 100), full: Math.round(ROAM.full * 100) };
  const n = roamCalls(s);
  const came = n > 0 ? ' ' + t(n > 1 ? 'sb.roam.gain' : 'sb.roam.gain.one', { n, gold: fmt(Math.round(roamGain(s))) }) : '';
  const line = (say: string, tip = '') => `<p class="bk-sub sb-reg sb-roam"${tip ? ` title="${esc(tip)}"` : ''}><span>${t('sb.roam')}</span> ${say}${came}</p>`;
  if (rate <= 0) return line(t(full ? 'sb.roam.low' : 'sb.roam.low.short', rule));
  // (…unless this is its home harbour and the home harbour's price is the one it is paid: only one of the two is — sim/flag.ts)
  const here = s.state === 'docked' && s.portId && isGuest(s, s.portId) && ownEdges(w, w.ports[s.portId], s).roam > 0 ? s.portId : null;
  if (here) return line(t('sb.roam.now', { ...rule, pct: pctOf(roamEdge(w, s, here)), port: `<b>${esc(portName(here))}</b>` }), t('sb.roam.how', rule));
  // (the harbours that would turn out for it today: those never called at first, then the longest away)
  const at = welcomingPorts(w, s, openPorts(w).map((p) => p.id).filter((p) => p !== s.portId));
  const names = at.slice(0, ROAM_NAMED).map((p) => `<b>${esc(portName(p))}</b>`).join(' · ');
  const ports = !at.length ? t('sb.roam.nowhere') : at.length > ROAM_NAMED ? t('sb.roam.more', { ports: names, n: at.length - ROAM_NAMED }) : names;
  return line(t('sb.roam.next', { ...rule, ports }), t('sb.roam.how', rule));
}

/**
 * In the ship's book: the ship's home harbour and what it does for its own ship (sim/home.ts) — whether the ship
 * lies there now as the harbour's own, what it will be given when it comes home and how long it has been away, and
 * what the homecomings have come to; or, for a captain who goes his own way, which dial would change it. The
 * figures are the rule's own (HOME, homeRate): nothing is copied. ('' when the rule is switched off.)
 */
export function homeHtml(w: World, s: Ship, full = true): string {
  if (!s.own || HOME.edge <= 0) return '';
  const rate = homeRate(s);
  const port = `<b>${esc(portName(s.homePortId))}</b>`;
  const rule = { port, pct: pctOf(rate), most: pctOf(HOME.edge), from: Math.round(HOME.from * 100), full: Math.round(HOME.full * 100) };
  const n = homeCalls(s);
  const came = n > 0 ? ' ' + t(n > 1 ? 'sb.home.gain' : 'sb.home.gain.one', { n, gold: fmt(Math.round(homeGain(s))) }) : '';
  const line = (say: string, tip = '') => `<p class="bk-sub sb-reg sb-home"${tip ? ` title="${esc(tip)}"` : ''}><span>${t('sb.home')}</span> ${say}${came}</p>`;
  if (rate <= 0) return line(t(full ? 'sb.home.low' : 'sb.home.low.short', rule));
  const lying = s.state === 'docked' && s.portId === s.homePortId;
  if (lying && isHome(s, s.homePortId)) {
    // (of a regular's price, a long-absent sail's and the home harbour's only one is paid on a quay — sim/flag.ts:
    //  where another of them is the better, the line says so instead of promising this one on top)
    const paid = ownEdges(w, w.ports[s.homePortId], s);
    if (paid.home > 0) return line(t('sb.home.now', { ...rule, pct: pctOf(paid.home) }), t('sb.home.how', rule));
    return line(t('sb.home.other', { ...rule, pct: pctOf(paid.regular + paid.roam), what: t(paid.regular > 0 ? 'sb.reg' : 'sb.roam') }), t('sb.home.how', rule));
  }
  // (lying at home without having come home to trade under this dial — just launched, or the dial turned up at the quay)
  if (lying) return line(t('sb.home.fresh', rule), t('sb.home.how', rule));
  // (on the way home now: what it was promised when it put to sea — less than the dial says if that was turned up
  //  since, nothing if it put to sea for another harbour and was turned for home)
  const due = homeDue(s);
  if (due < rate) return line(t(due > 0 ? 'sb.home.capped' : 'sb.home.turned', { ...rule, due: pctOf(due) }), t('sb.home.how', rule));
  const days = Math.round(daysFromHome(w, s));
  return line(t(days >= 2 ? 'sb.home.next' : 'sb.home.next.near', { ...rule, days }), t('sb.home.how', rule));
}

/**
 * How many of the three lines of "what this ship earns by its own ways" (a regular's price, a long-absent sail's
 * welcome, the home harbour's) do not apply to this ship as its dials stand: each of those says at length which dial
 * would change it, and three such sermons were half the book of a ship they had nothing to do with. They are told in
 * a few words until the player asks for the whole (`ownBookHtml`'s `open`).
 */
export function idleEdges(s: Ship): number {
  if (!s.own) return 0;
  return (REGULAR.edge > 0 && regularRate(s) <= 0 ? 1 : 0) + (ROAM.edge > 0 && roamRate(s) <= 0 ? 1 : 0) + (HOME.edge > 0 && homeRate(s) <= 0 ? 1 : 0);
}

/** in the panel of one of the player's ships: the ship's own book (`open`: the lines that do not apply are told in full) */
export function ownBookHtml(w: World, s: Ship, open = false): string {
  const o = s.own;
  if (!o?.tally) return '';
  const tl = o.tally;
  const day = Math.floor(o.bookT / 24);
  // (a ship older than its book — one of a world begun before ships kept books — says since when it has been written)
  const since = o.bookT > s.bornT + 1 ? t('sb.since.late', { n: day + 1 }) : t('sb.since', { n: Math.max(1, Math.floor((w.t - s.bornT) / 24) + 1) });
  let out = `<section class="bk sb"><p class="bk-days">${since}</p>`;
  out += `<p class="bk-line">${ICON.coin}<span>${purseLine(tl)}</span></p>`;
  out += `<p class="bk-line">${ICON.ship}<span>${voyagesLine(tl)}</span></p>`;
  const parts = befell(tl);
  out += `<p class="bk-sub"><span>${t('sb.befell')}</span> ${parts.length ? parts.join(' · ') : t('book.quiet')}</p>`;
  const week = shipLastDays(w, s, BOOK_WEEK);
  if (week && week.days > 0) {
    out += `<p class="bk-sub sb-week"><span>${t(week.days > 1 ? 'sb.week' : 'sb.week.one', { n: week.days })}</span> ${voyagesLine(week.tally)} · ${t('sb.week.purse', { gold: signed(toPurse(week.tally)) })}</p>`;
  }
  out += regularsHtml(w, s, open);
  out += roamHtml(w, s, open);
  out += homeHtml(w, s, open);
  if (idleEdges(s) > 0) out += `<button class="link tune-toggle sb-edges" data-own="edges" aria-expanded="${open}">${t(open ? 'sb.edges.less' : 'sb.edges.more')}<span class="caret">${open ? ICON.up : ICON.down}</span></button>`;
  out += scoreHtml(w, s);
  return out + '</section>';
}

/** what a ship did over the last days, for its row in the fleet's list ('' while the book has no closed day with it) */
export function shipWeekLine(w: World, s: Ship): string {
  const week = shipLastDays(w, s, BOOK_WEEK);
  if (!week || week.days <= 0) return '';
  const tl = week.tally;
  const net = toPurse(tl);
  const voyages = tl.voyages > 0 ? t((tl.profit < 0 ? 'sb.row.week.loss' : 'sb.row.week') + (tl.voyages === 1 ? '.one' : ''), { n: tl.voyages, gold: gold(Math.abs(tl.profit)) }) : t('book.voyages.none');
  return `<small class="sb-row${net < -0.5 ? ' drain' : ''}"><span>${t(week.days > 1 ? 'sb.week' : 'sb.week.one', { n: week.days })}</span> ${voyages} · ${t('sb.week.purse', { gold: `<b class="${net < -0.5 ? 'neg' : net > 0.5 ? 'pos' : ''}">${signed(net)}</b>` })}</small>`;
}

/** does this ship take more out of the purse these days than it pays in? */
export function drains(w: World, s: Ship): boolean {
  const week = shipLastDays(w, s, BOOK_WEEK);
  return !!week && toPurse(week.tally) < -0.5;
}

/** under the fleet's list: how to read the figures on the rows ('' while there are none) */
export function fleetShipsHint(w: World): string {
  const mine = ownShips(w);
  if (!lastDays(w, BOOK_WEEK) || !mine.some((s) => shipLastDays(w, s, BOOK_WEEK))) return '';
  return `<p class="hint">${t(mine.some((s) => drains(w, s)) ? 'sb.ships.hint.drain' : 'sb.ships.hint')}</p>`;
}
