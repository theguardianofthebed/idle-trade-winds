// The logbook of one ship of the player's, told (the writing is the simulation's: sim/logbook.ts): its last voyages
// one by one — from where to where, what was in the hold, what it was bought and sold for, what the captain had
// reckoned on, what befell on the way and why he chose that road. The newest few are shown; the rest unfold.
import { GOOD_IDS } from '../sim/data';
import { LOGBOOK, loadOf, logbookOf } from '../sim/logbook';
import type { Ship, Voyage } from '../sim/types';
import { ICON, goodIcon } from './icons';
import { ent, esc, fmt, goodName, t, tx, dayOf } from './i18n';

/** voyages shown while the logbook is folded */
export const LOG_SHOWN = 3;

const gold = (x: number) => (Math.round(x) < 0 ? '−' : '') + fmt(Math.abs(Math.round(x)));
const signed = (x: number) => (Math.round(x) > 0 ? '+' : Math.round(x) < 0 ? '−' : '') + fmt(Math.abs(Math.round(x)));

/** what was bought and what it fetched, in a sentence */
function dealOf(v: Voyage): string {
  const p = { spent: gold(v.spent), got: gold(v.got) };
  if (v.spent > 0 && v.got > 0) return t('lb.deal', p);
  if (v.spent > 0) return t('lb.deal.lost', p);
  return t('lb.deal.free', p);
}

/** what befell on the way, and whose choice the road was */
function marksOf(v: Voyage): string[] {
  const out: string[] = [];
  if (v.bidden) out.push(`<span class="lb-mark bid">${t('lb.mark.bidden')}</span>`);
  if (v.raid) out.push(`<span class="lb-mark bad">${t('lb.mark.raid')}</span>`);
  if (v.storm) out.push(`<span class="lb-mark bad">${t('lb.mark.storm')}</span>`);
  // (a harbour's order: what it paid on top of the price — or that the ship sailed for it and came too late)
  if (v.bounty) out.push(`<span class="lb-mark bid">${t('lb.mark.bounty', { gold: fmt(v.bounty) })}</span>`);
  if (v.late) out.push(`<span class="lb-mark bad">${t('lb.mark.late')}</span>`);
  // (it came in as a sail long unseen, and what that welcome added to the sale)
  if (v.welcome) out.push(`<span class="lb-mark bid">${t('lb.mark.guest', { gold: fmt(v.welcome) })}</span>`);
  // (it came home as its harbour's own ship, and what the home harbour's price added to the sale)
  if (v.home) out.push(`<span class="lb-mark bid">${t('lb.mark.home', { gold: fmt(v.home) })}</span>`);
  if (v.meant && v.meant !== v.to) out.push(`<span class="lb-mark">${tx('lb.mark.meant', { port: v.meant })}</span>`);
  return out;
}

function voyageHtml(v: Voyage): string {
  const load = loadOf(v);
  const cargo = GOOD_IDS.filter((g) => (v.goods[g] ?? 0) >= 0.5).sort((a, b) => v.goods[b]! - v.goods[a]!);
  const hold = cargo.length
    ? cargo.map((g) => `<span class="lb-good" title="${esc(goodName(g))}">${goodIcon(g)}${esc(goodName(g))} ${fmt(Math.round(v.goods[g]!))}</span>`).join('')
    : `<span class="lb-good none">${t('lb.cargo.none')}</span>`;
  let out = `<li class="${v.profit < 0 ? 'loss' : ''}">`;
  out += `<div class="lb-top"><span class="lg-route">${ent('port', v.from)} → ${ent('port', v.to)}</span><b class="${v.profit >= 0 ? 'pos' : 'neg'}">${signed(v.profit)}</b></div>`;
  out += `<div class="lb-sub">${t('lb.when', { n: dayOf(v.t) + 1, days: fmt(Math.max(0.1, v.days)) })}</div>`;
  out += `<div class="lb-hold">${hold}</div>`;
  let deal = dealOf(v);
  // (what was lost on the way — to pirates, mostly — shows as a hold that did not all reach the market. No totals:
  //  the player is not told how much their own hulls hold)
  if (load >= 1 && v.sold >= 0.5 && v.sold < load - 0.5) deal += ' ' + t('lb.short');
  // (not for a harbour the player named: what the captain reckoned on may have been for the harbour he had chosen)
  if (v.expected && !v.bidden) deal += ` <small>${t('lb.expected', { gold: signed(v.expected) })}</small>`;
  out += `<div class="lb-sub">${deal}</div>`;
  const marks = marksOf(v);
  if (marks.length) out += `<div class="lb-marks">${marks.join('')}</div>`;
  if (v.why?.length) out += `<div class="lb-why"><span>${t('lb.why')}</span> ${v.why.map((r) => tx(r.key, r.params ?? {})).join(' ')}</div>`;
  return out + '</li>';
}

/** in the panel of one of the player's ships: its logbook ('' for any other ship) */
export function logbookHtml(s: Ship, open: boolean): string {
  if (!s.own) return '';
  const log = logbookOf(s);
  if (!log.length) return `<p class="muted">${t('lb.none')}</p>`;
  const shown = open ? log : log.slice(0, LOG_SHOWN);
  let out = `<ol class="lb">${shown.map(voyageHtml).join('')}</ol>`;
  if (log.length > LOG_SHOWN) {
    out += `<button class="link tune-toggle" data-own="logbook" data-ship="${esc(s.id)}" aria-expanded="${open}">${open ? t('lb.less') : t('lb.more', { n: log.length })}<span class="caret">${open ? ICON.up : ICON.down}</span></button>`;
  }
  if (open && log.length >= LOGBOOK.kept) out += `<p class="hint">${t('lb.hint', { n: LOGBOOK.kept })}</p>`;
  return out;
}
