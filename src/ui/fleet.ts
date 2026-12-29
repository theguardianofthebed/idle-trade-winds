// The player's own ships in the interface: the little dock on the left, the
// orders block in a ship's panel, and the fleet lines in harbour and house panels.
import { CALAMITY, mending, peopleBack, relief, reliefGifts, reliefOpen } from '../sim/calamity';
import { BOON, FAVOR_DAILY, blessed, informed } from '../sim/boon';
import { FACTIONS, OWN_FACTION, PORT } from '../sim/data';
import { AWAIT_HOURS, awaitsWord, DIALS, HULL_PRICE, FIRST_FAVOR, IDLE_HOURS, OWN_FLOAT, OWN_MAX, RULE_IDS, STRATEGY_IDS, canLaunch, strategyOdd, canOrderSail, canSponsor, cheapestHull, hullAfterLoss, inTheRed, launchCost, ownShips, purse, sponsorCost, type Pay } from '../sim/fleet';
import { lastDays } from '../sim/daybook';
import { tradeOutlook, type Outlook } from '../sim/merchants';
import { FLAG, flagHouse, fleetDues, hasFlag } from '../sim/flag';
import { netWorth } from '../sim/world';
import { DEEDS, canDeed, type DeedId } from '../sim/player';
import { PATRON, PATRON_STEPS, daysToFade, patronGain, patronGifts, patronGiven, patronPledge, patronPoints, patronStep } from '../sim/patron';
import { BUILD_STATS, DESIGN_IDS, buildBars, buildVerdict, yardHull } from '../sim/yard';
import type { Decision, DesignId, FactionDef, PortState, Ship, World } from '../sim/types';
import { ICON, goodIcon } from './icons';
import { L, ent, esc, fmt, goodName, portName, t } from './i18n';
import { orderAt } from '../sim/orders';
import { firstFlagHtml, flagHtml, type FlagUi } from './flag';
import { fleetWeekHtml } from './daybook';
import { journalHtml } from './journal';
import { NEXT, nextBadgeHtml, nextUpHtml } from './nextup';
import { fleetShipsHint, shipWeekLine } from './shipbook';
import { portraitSvg } from './portrait';

/** the lines of the menu's help, in the order they are shown: what one does in this game first, the keys last */
export const HELP_KEYS = ['game', 'fleet', 'flag', 'purse', 'deeds', 'select', 'camera', 'time', 'overlays', 'almanac', 'keys'];
/**
 * The menu's help. It speaks of the game's buttons by the very names the buttons wear: the names are filled in from
 * the keys the buttons themselves use, so the help cannot fall behind when a button is renamed.
 */
export function helpLines(): string[] {
  const names: Record<string, string | number> = {
    n: FLAG.foundShips, max: OWN_MAX,
    launch: t('own.launch'), strategy: t('own.strategy'), pick: t('own.pick'), dest: t('own.dest'), dock: t('own.dock.title'), mine: t('ui.mine'),
    flag: t('flag.title'), change: t('flag.choose.change'), found: t('flag.found'), sponsor: t('own.sponsor'), pledge: t('own.pledge'),
    boon: t('own.boon'), whisper: t('deed.whisper'), bless: t('deed.bless'), deeds: t('insp.deeds'), relief: t('deed.relief'), fairwind: t('deed.fairwind'), ward: t('deed.ward'),
  };
  return HELP_KEYS.map((k) => t('help.' + k, names));
}

/** what the panel needs to know about the interface's own state */
export interface FleetUi extends FlagUi {
  /** the list of harbours to send a ship to is open */
  destOpen: boolean;
  /** load a cargo for the harbour named (false: sail as it is) */
  load: boolean;
  /** the ship whose next harbour is being picked on the map */
  picking: string | null;
  /** the ship whose name is being typed */
  renaming: string | null;
  /** the ship whose captain is being named (asked at launch) */
  naming: string | null;
  /** the dials and switches under the temperaments are unfolded */
  tune: boolean;
  /** the ship's logbook is unfolded: all the voyages it remembers, not only the newest few */
  log: boolean;
  /** "what I have done" on the fleet page is unfolded: the newest dozen lines, not only the last */
  journal: boolean;
  /** in a ship's book the lines that do not apply to it (regular · long-absent sail · home harbour) are told in full */
  edges?: boolean;
  /** the ship whose captain's portrait is being chosen, and which page of faces is shown */
  faces: string | null;
  facePage: number;
  /** the shipyard in a harbour's panel is unfolded */
  yard: boolean;
  /**
   * The list of harbours as it was first shown: whose list it is, and the harbours in the order they stood in.
   * The list is kept in that order for as long as it stays open on that ship, so that a click lands on the row the
   * player was looking at (the captain's reckoning shifts with every hour, and at speed the rows would trade places
   * under the pointer). Forgotten when the list is closed or another panel is opened.
   */
  destOrder?: { ship: string; ports: string[] } | null;
}

/** a fresh state for the fleet's part of the interface */
export const newFleetUi = (): FleetUi => ({ destOpen: false, load: true, picking: null, renaming: null, naming: null, tune: true, log: false, journal: false, faces: null, facePage: 0, yard: false, flags: false, founding: false, destOrder: null });

/**
 * A hull as the player is allowed to see it: three bars and a line of words, never the figures.
 * (The bars compare it with the plain trader, which sits in the middle of each.)
 */
export function buildHtml(h: { capacity: number; baseSpeed: number; sturdy?: number }): string {
  const bars = buildBars(h);
  const rows = BUILD_STATS.map((k) => {
    const word = t('own.build.lv.' + Math.min(4, Math.floor(bars[k] * 5)));
    return `<div class="build-row" title="${esc(t('own.build.' + k + '.tip'))}"><span>${t('own.build.' + k)}</span><div class="build-bar" role="img" aria-label="${esc(t('own.build.' + k))}: ${esc(word)}"><i style="width:${Math.round(bars[k] * 100)}%"></i></div></div>`;
  }).join('');
  return `<p class="build-sum">${t(buildVerdict(bars))}</p><div class="build">${rows}</div>`;
}

/** in the panel of one of the player's ships: what kind of ship it is */
export function ownBuildHtml(s: Ship): string {
  return `<h5>${t('own.build')} <span class="strat-own">${t('own.design.' + s.own!.design)}</span></h5>${buildHtml(s)}<p class="hint">${t('own.build.hint')}</p>`;
}

/** how many faces one page of the portrait chooser offers */
export const FACES_PER_PAGE = 8;
/** how many pages of faces there are ("show other faces" goes round) */
export const FACE_PAGES = 12;
/** the faces offered for a captain: always the same for the same ship and page; page 0 begins with the face they came with */
export function faceChoices(s: Ship, page: number): number[] {
  const base = s.captain.portraitSeed;
  return Array.from({ length: FACES_PER_PAGE }, (_, i) =>
    page === 0 && i === 0 ? base : ((base ^ Math.imul(page * FACES_PER_PAGE + i + 1, 0x9e3779b1)) >>> 0) % 1_000_000_000);
}

/** under the header of one of the player's ships: name the captain, change the portrait */
export function ownCaptainHtml(s: Ship, ui: FleetUi, look: string = s.factionId): string {
  if (ui.naming === s.id) {
    return `<div class="own-captain"><p class="note">${t('own.captain.ask')}</p><div class="own-rename"><input type="text" maxlength="24" value="${esc(L(s.captain.name))}" data-own-captain aria-label="${esc(t('own.captain.rename'))}"><button class="btn" data-own="captain-ok" data-ship="${s.id}">${t('own.rename.ok')}</button><button class="btn ghost" data-own="captain-no">${t('own.captain.keep')}</button></div></div>`;
  }
  if (ui.faces === s.id) {
    const now = s.captain.face ?? s.captain.portraitSeed;
    const faces = faceChoices(s, ui.facePage).map((seed) =>
      `<button class="face${seed === now ? ' on' : ''}" data-own="face" data-face="${seed}" data-ship="${s.id}">${portraitSvg({ ...s.captain, face: seed }, look, s.kind, 56)}</button>`).join('');
    return `<div class="own-captain"><p class="note">${t('own.face.hint')}</p><div class="faces">${faces}</div><div class="own-foot"><button class="link" data-own="faces-more">${t('own.face.more')}</button><span class="muted"></span><button class="link" data-own="faces-close">${t('ui.close')}</button></div></div>`;
  }
  return `<div class="own-captain links"><button class="link" data-own="captain" data-ship="${s.id}">${t('own.captain.rename')}</button><button class="link" data-own="faces" data-ship="${s.id}">${t('own.face')}</button></div>`;
}

/** the player's house is not listed among the others until it has put a ship to sea */
export function shownFactions(w: World): FactionDef[] {
  return FACTIONS.filter((f) => !f.player || w.player.launched > 0);
}

const isMine = (s: Ship) => !!s.own && s.alive;
/** waiting in harbour for the player's word (the rule is the simulation's, so that the chart's ring asks there too: sim/fleet.ts) */
export const awaiting = awaitsWord;

/** hours until a waiting ship's captain chooses for himself (as fleet.ts reckons it; the wait begins when the unloading is done) */
export function awaitHours(w: World, s: Ship): number {
  const o = s.own!;
  const patience = Math.max(8, AWAIT_HOURS / (1 + 2 * o.unbidden));
  const since = o.waitT > 0 ? o.waitT : Math.max(w.t, s.busyUntil);
  return Math.max(1, Math.ceil(since + patience - w.t - 1e-6));
}
/** hours a ship told to stay still has to stay */
const holdHours = (w: World, s: Ship) => Math.max(1, Math.ceil((s.own!.order?.until ?? 0) - w.t - 1e-6));

/**
 * What a ship is doing, with the hours counted as of now. The captain writes down "sails in 69 h" when he last
 * thought about it, up to three hours ago; the order line above counts from the clock. Both must name the same
 * moment, so the figure in the captain's line is brought up to date here.
 */
export function liveDecision(w: World, s: Ship): Decision | null {
  const d = s.decision;
  if (!d || !isMine(s) || s.state !== 'docked') return d;
  if (d.key === 'goal.awaitOrders' && awaiting(s)) return { ...d, params: { ...d.params, hours: awaitHours(w, s) } };
  if (d.key === 'goal.holdOrder' && s.own!.order?.kind === 'hold') return { ...d, params: { ...d.params, hours: holdHours(w, s) } };
  return d;
}

/** where a ship of the player's is and what it is about, in a few words (the dock's rows, and the card that meets a returning player) */
export function shipLine(s: Ship): string {
  const o = s.own!;
  if (o.order?.kind === 'sail' && s.state === 'docked') return t('own.line.casting', { port: portName(o.order.port ?? '') });
  if (o.order?.kind === 'hold') return t('own.line.hold', { port: portName(s.portId ?? '') });
  if (awaiting(s)) return t('own.line.await', { port: portName(s.portId ?? '') });
  if (s.state === 'docked') return t('own.line.docked', { port: portName(s.portId ?? '') });
  if (s.state === 'fleeing') return t('own.line.fleeing', { port: portName(s.destPortId ?? '') });
  return t('own.line.sailing', { port: portName(s.destPortId ?? '') });
}

/** the little fleet list under the map toggles */
export function fleetDockHtml(w: World, selId: string | null): string {
  const mine = ownShips(w);
  const cost = launchCost(w);
  let out = '';
  if (mine.length || w.player.launched > 0) {
    out += `<button class="fd-head" data-sel="faction:${OWN_FACTION}" title="${esc(t('own.dock.tip'))}">${ICON.ship}<b>${t('own.dock.title')}${nextBadgeHtml(w)}</b><span>${mine.length}/${OWN_MAX}</span><small>${ICON.coin}${fmt(Math.round(purse(w)))}</small></button>`;
  }
  for (const s of mine) {
    const alert = awaiting(s);
    const hurt = s.hull < NEXT.hurtHull || !!s.pursuerId || inTheRed(w, s);
    out += `<button class="fd-ship${alert ? ' alert' : ''}${hurt ? ' hurt' : ''}${selId === s.id ? ' sel' : ''}" data-sel="ship:${s.id}" title="${esc(t('own.strat.' + s.own!.strategy))} · ${esc(t(s.own!.auto ? 'own.mode.auto' : 'own.mode.manual'))}"><i class="fd-dot st-${s.state === 'docked' ? 'docked' : s.state === 'fleeing' ? 'fleeing' : 'sailing'}"></i><span class="fd-name">${esc(L(s.name))}${blessed(w, s) || informed(w, s) ? `<i class="fd-boon" title="${esc(t('own.boon.mark'))}">${ICON.spark}</i>` : ''}</span><small>${esc(shipLine(s))}</small></button>`;
  }
  if (mine.length < OWN_MAX) {
    // (Favour launches a ship only when none is afloat; after that the purse pays, and each hull is far dearer than the last)
    const can = mine.length ? purse(w) >= cheapestHull(w) : w.player.favor >= cost.favor || purse(w) >= cheapestHull(w);
    out += `<button class="fd-add${can ? '' : ' dim'}" data-own="guide" title="${esc(t('own.launch.tip', { max: OWN_MAX }))}"><b>+</b><span>${t(mine.length ? 'own.dock.more' : 'own.dock.first')}</span><small>${mine.length ? ICON.coin + fmt(cheapestHull(w)) : ICON.spark + cost.favor}</small></button>`;
  }
  return out;
}

/** what the tip of a deed needs filled in (the two blessings say how long they last and how much they turn aside) */
export const deedTipParams = (deed: DeedId): Record<string, number> | undefined =>
  deed === 'bless' ? { days: BOON.blessing.days, tenths: Math.round(BOON.blessing.spare * 10) } : deed === 'whisper' ? { days: BOON.tidings.days } : undefined;

/** "3 d" / "5 h": how much longer something lasts */
function leftWords(hours: number): string {
  // (the clock runs in tenths of an hour that do not add up exactly: 5.0000001 hours is five)
  return hours >= 24 ? t('own.boon.days', { n: Math.ceil(hours / 24 - 1e-6) }) : t('own.boon.hours', { n: Math.max(1, Math.ceil(hours - 1e-6)) });
}

/**
 * At the top of one of the player's ships: the two things Favour is for (boon.ts) — tell the captain the prices,
 * or bless the ship. Each is one large box that is the button: its name, what it costs and what it does are read
 * and pressed as one thing (the owner's wish, 2026-12-13). A box that rests says why inside itself: how much longer
 * the gift runs, or how much Favour is still wanting. Below them, what the blessings have turned aside so far.
 */
export function ownBoonHtml(w: World, s: Ship): string {
  const box = (deed: DeedId, on: boolean, until: number, onKey: string) => {
    const can = canDeed(w, deed, s.id);
    const cost = DEEDS[deed].cost;
    const say = t(`deed.${deed}.tip`, deedTipParams(deed));
    const why = on
      ? `<span class="boon-state">${ICON.spark}${esc(t(onKey, { left: leftWords(until - w.t) }))}</span>`
      : can.ok
        ? ''
        : `<span class="boon-why">${esc(can.why === 'deed.noFavor' ? t('own.boon.short', { n: Math.max(1, Math.ceil(cost - w.player.favor)) }) : t(can.why!))}</span>`;
    return `<button class="deed boon${on ? ' on' : ''}" data-deed="${deed}" data-target="${s.id}"${can.ok ? '' : ' disabled'}><span class="boon-head"><span class="deed-name">${t('deed.' + deed)}</span><span class="deed-cost">${ICON.spark}${cost}</span></span><span class="boon-say">${esc(say)}</span>${why}</button>`;
  };
  let out = `<div class="boons">${box('whisper', informed(w, s), s.insightUntil, 'own.boon.told')}${box('bless', blessed(w, s), s.blessedUntil, 'own.boon.blessed')}</div>`;
  if (s.spared > 0) out += `<p class="boon-books">${t('own.boon.spared', { n: `<b>${s.spared}</b>` })}</p>`;
  out += ownStakeHtml(w, s);
  return out + `<p class="hint">${t('own.boon.hint', { daily: FAVOR_DAILY, max: w.player.favorMax })}</p>`;
}

export const STAKE = {
  /** what the ships bring the purse in a day is taken from this many of the daybook's last days … */
  days: 30,
  /** … and is not spoken of before the book has this many (a few days say nothing of a ship's earnings) */
  least: 7,
  /** days of saving beyond this are told as "more than" so many (ships that bring next to nothing would make it a
   *  figure of hundreds of years, true and of no use) */
  most: 5000,
};

/** what the player's ships brought the purse in a day, over the daybook's last days (their earnings and the loans
 *  they paid back, less what the purse lent them); null while the book is too young to say, or they brought nothing */
export function purseADay(w: World): { days: number; gold: number } | null {
  const span = lastDays(w, STAKE.days);
  if (!span || span.days < STAKE.least) return null;
  const gold = (span.tally.earned + span.tally.repaid - span.tally.bail) / span.days;
  return gold > 0.5 ? { days: span.days, gold } : null;
}

/**
 * Under a ship's blessings: what the loss of her would cost. The yard prices a hull by how many ships are afloat,
 * so the place of any ship lost costs what the newest hull did — with four ships afloat, 150,000 gold whichever of
 * them goes down. A player who has just paid that for the fourth knows the price; that the first ship, bought for
 * 1,200, now stakes as much is what this line is for. It stands by the blessing because a blessing is the one thing
 * the player can do about it: ships are lost to storms above all — the careful and the bold alike, as far as was
 * measured (scripts/charcheck.ts: 'steady' and 'daring', unblessed, three ships a sea, 310 days) — and a
 * blessing turns most of a storm's blows aside. The figures are the yard's and the daybook's; nothing is decided here.
 */
export function ownStakeHtml(w: World, s: Ship): string {
  const gold = hullAfterLoss(w, s.id);
  const others = ownShips(w).filter((x) => x.id !== s.id).length;
  // (the only ship afloat: Favour launches a plain trader again — launchCost, as the yard reckons with no ship afloat)
  if (!others) return `<p class="boon-books stake">${t('own.stake.last', { favor: FIRST_FAVOR, gold: fmt(gold) })}</p>`;
  let say = t('own.stake', { gold: `<b>${fmt(gold)}</b>` });
  const pays = purseADay(w);
  if (pays) {
    const days = Math.ceil(gold / pays.gold);
    say += ' ' + (days > STAKE.most ? t('own.stake.days.long', { n: pays.days, days: fmt(STAKE.most) }) : t('own.stake.days', { n: pays.days, days: fmt(days) }));
  }
  return `<p class="boon-books stake">${say}</p>`;
}

function orderNow(w: World, s: Ship): string {
  const o = s.own!;
  const ord = o.order;
  if (ord?.kind === 'sail') return t(s.state === 'docked' ? 'own.now.sailSoon' : 'own.now.sail', { port: portName(ord.port ?? '') });
  if (ord?.kind === 'hold') return t('own.now.hold', { hours: holdHours(w, s) });
  if (awaiting(s)) return t('own.now.await', { hours: awaitHours(w, s) });
  // (told to wait, in harbour, and not waiting: the captain has given up on word and is choosing this voyage himself)
  if (!o.auto && s.state === 'docked') return t('own.now.unbidden');
  return t(o.auto ? 'own.now.auto' : 'own.now.manualSea');
}

/**
 * The ship's strategy: four ready-made temperaments, and under them the dials and switches they set.
 * Turning a dial or flipping a switch makes the strategy the player's own ("custom").
 */
export function strategyHtml(w: World, s: Ship, ui: FleetUi): string {
  const o = s.own!;
  const tr = s.captain.traits;
  let out = `<h5>${t('own.strategy')}${o.strategy === 'custom' ? ` <span class="strat-own">${t('own.strat.custom')}</span>` : ''}</h5>`;
  out += `<div class="strats">${STRATEGY_IDS.map((k) => `<button class="strat ${o.strategy === k ? 'on' : ''}" data-own="strategy" data-strat="${k}" data-ship="${s.id}" title="${esc(t('own.strat.' + k + '.tip'))}">${t('own.strat.' + k)}</button>`).join('')}</div>`;
  out += `<p class="note">${t('own.strat.' + o.strategy + '.tip')}</p>`;
  // with more than one ship: take another ship's way, or give this one's to the rest (only where they differ)
  const odd = strategyOdd(w, s.id);
  if (odd.length) {
    out += `<div class="likes"><small>${t('own.like')}</small>${odd.map((o) => `<button class="like" data-own="like" data-from="${o.id}" data-ship="${s.id}" title="${esc(t('own.like.tip', { ship: L(o.name) }))}">${esc(L(o.name))}<i>${t('own.strat.' + o.own!.strategy)}</i></button>`).join('')}`;
    out += `<button class="link like-all" data-own="like-all" data-ship="${s.id}" title="${esc(t('own.like.all.tip'))}">${t('own.like.all', { n: odd.length })}</button></div>`;
  }
  out += `<button class="link tune-toggle" data-own="tune" aria-expanded="${ui.tune}">${t('own.tune')}<span class="caret">${ui.tune ? ICON.up : ICON.down}</span></button>`;
  if (!ui.tune) return out;
  out += `<div class="tunes">`;
  for (const d of DIALS) {
    const v = Math.round(tr[d] * 100);
    out += `<div class="tune" title="${esc(t('own.dial.' + d + '.tip'))}"><span class="tune-name">${t('trait.' + d)}</span><output>${v}</output><small>${t('own.dial.' + d + '.lo')}</small><input type="range" min="0" max="100" step="1" value="${v}" data-own-dial="${d}" data-ship="${s.id}" aria-label="${esc(t('trait.' + d))}"><small>${t('own.dial.' + d + '.hi')}</small></div>`;
  }
  out += `</div><p class="hint">${t('own.dial.cunning', { n: Math.round(tr.cunning * 100) })}</p>`;
  out += `<div class="rules">${RULE_IDS.map((r) => `<button class="rule ${o.rules[r] ? 'on' : ''}" role="switch" aria-checked="${o.rules[r]}" data-own="rule" data-rule="${r}" data-v="${o.rules[r] ? 0 : 1}" data-ship="${s.id}" title="${esc(t('own.rule.' + r + '.tip'))}"><i></i><span>${t('own.rule.' + r)}</span></button>`).join('')}</div>`;
  out += `<p class="hint">${t('own.tune.never', { days: Math.round(IDLE_HOURS / 24) })}</p>`;
  return out;
}

/**
 * The harbours a ship may be sent to, for the list in its panel: the captain's best first when the list is opened,
 * and in that same order for as long as it stays open (see FleetUi.destOrder). A harbour that opens meanwhile is
 * added at the end.
 */
export function destRows(w: World, s: Ship, ui: FleetUi): Outlook[] {
  const look = tradeOutlook(w, s).filter((x) => canOrderSail(w, s.id, x.port).ok);
  const kept = ui.destOrder?.ship === s.id ? ui.destOrder.ports : null;
  if (kept) {
    const at = (id: string) => { const i = kept.indexOf(id); return i < 0 ? kept.length : i; };
    // (Array.sort is stable: harbours not in the kept order stay in the captain's order, after the others)
    look.sort((a, b) => at(a.port) - at(b.port));
  }
  // (a harbour that could not be sailed to when the list was opened — the one the ship lay in — keeps its place if it comes back)
  ui.destOrder = { ship: s.id, ports: kept ? [...kept, ...look.map((x) => x.port).filter((id) => !kept.includes(id))] : look.map((x) => x.port) };
  return look;
}

/** beside a harbour's name in the list of destinations: a small mark where an order stands (what the captain could
 *  win of it with a cargo from here is in the profit shown beside it, when one is shown) */
function orderMark(w: World, portId: string): string {
  const o = orderAt(w, portId);
  return o ? ` <span class="order-mark" title="${esc(t('own.dest.order', { good: goodName(o.good) }))}">${goodIcon(o.good)}✦</span>` : '';
}

/** the orders block at the top of one of the player's ships */
export function ownOrdersHtml(w: World, s: Ship, ui: FleetUi): string {
  const o = s.own!;
  const docked = s.state === 'docked';
  let out = `<div class="seg own-mode"><button data-own="auto" data-v="1" data-ship="${s.id}" class="${o.auto ? 'on' : ''}" title="${esc(t('own.mode.auto.tip'))}">${t('own.mode.auto')}</button><button data-own="auto" data-v="0" data-ship="${s.id}" class="${o.auto ? '' : 'on'}" title="${esc(t('own.mode.manual.tip'))}">${t('own.mode.manual')}</button></div>`;
  out += `<p class="note">${t(o.auto ? 'own.mode.auto.tip' : 'own.mode.manual.tip')}</p>`;
  // (only when the ship is short in earnest: a cargo bought on credit is everyday trade)
  if (inTheRed(w, s)) out += `<p class="note own-red">${t('own.red')}</p>`;
  out += `<h5>${t('own.order')}</h5><p class="order-now${awaiting(s) ? ' alert' : ''}">${esc(orderNow(w, s))}${o.order ? ` <button class="link" data-own="cancel" data-ship="${s.id}">${t('own.cancel')}</button>` : ''}</p>`;
  const picking = ui.picking === s.id;
  if (!ui.destOpen) ui.destOrder = null;
  out += `<div class="deeds"><button class="deed ${picking ? 'on' : ''}" data-own="pick" data-ship="${s.id}" title="${esc(t('own.pick.tip'))}">${ICON.target}<span class="deed-name">${t(picking ? 'own.pick.on' : 'own.pick')}</span></button><button class="deed ${ui.destOpen ? 'on' : ''}" data-own="dest" title="${esc(t('own.dest.tip'))}"><span class="deed-name">${t('own.dest')}</span><span class="caret">${ui.destOpen ? ICON.up : ICON.down}</span></button>${docked ? `<button class="deed" data-own="hold" data-ship="${s.id}" title="${esc(t('own.hold.tip'))}"><span class="deed-name">${t('own.hold')}</span></button>` : ''}</div>`;
  if (ui.destOpen) {
    const look = destRows(w, s, ui);
    out += `<div class="seg own-load"><button data-own="load" data-v="1" class="${ui.load ? 'on' : ''}" title="${esc(t('own.load.tip'))}">${t('own.load')}</button><button data-own="load" data-v="0" class="${ui.load ? '' : 'on'}" title="${esc(t('own.noload.tip'))}">${t('own.noload')}</button></div>`;
    out += `<table class="outlook"><thead><tr><th>${t('own.col.port')}</th><th>${t('own.col.days')}</th><th>${t('own.col.profit')}</th><th>${t('own.col.risk')}</th></tr></thead><tbody>`;
    for (const x of look) {
      const risk = Math.round(x.risk * 100);
      const profit = x.profit == null ? `<span class="muted">${t('own.atSea')}</span>` : x.qty > 0 && ui.load ? `${x.top ? goodIcon(x.top) : ''}<b class="${x.profit >= 0 ? 'pos' : 'neg'}">${x.profit >= 0 ? '+' : ''}${fmt(Math.round(x.profit))}</b>` : `<span class="muted">—</span>`;
      out += `<tr data-own="sail" data-ship="${s.id}" data-port="${x.port}" class="${o.order?.kind === 'sail' && o.order.port === x.port ? 'on' : ''}"><td>${esc(portName(x.port))}${orderMark(w, x.port)}</td><td>${x.days.toFixed(1)}${t('ui.daysShort')}</td><td>${profit}</td><td class="${risk >= 35 ? 'neg' : risk >= 15 ? 'warn' : ''}">${x.profit == null ? '' : risk + '%'}</td></tr>`;
    }
    out += `</tbody></table><p class="hint">${t(docked ? 'own.dest.hint' : 'own.dest.hintSea')}</p>`;
  }
  // the standing strategy comes after the word of the moment: it is set once and left alone
  out += strategyHtml(w, s, ui);
  if (ui.renaming === s.id) {
    out += `<div class="own-rename"><input type="text" maxlength="24" value="${esc(L(s.name))}" data-own-name aria-label="${esc(t('own.rename'))}"><button class="btn" data-own="rename-ok" data-ship="${s.id}">${t('own.rename.ok')}</button><button class="btn ghost" data-own="rename-no">${t('ui.cancel')}</button></div>`;
  } else {
    out += `<div class="own-foot"><span class="muted">${t('own.paid', { gold: fmt(Math.round(o.paid)) })}</span><button class="link" data-own="rename" data-ship="${s.id}">${t('own.rename')}</button><button class="link danger" data-own="retire" data-ship="${s.id}" ${docked ? '' : 'disabled'} title="${esc(t('own.retire.tip'))}">${t('own.retire')}</button></div>`;
  }
  return out;
}

/** the gold the purse lacks for this design (0 when it can pay) */
const shortOf = (w: World, design: DesignId) => Math.max(0, Math.ceil(launchCost(w, design).gold - purse(w)));

/**
 * What the player is asked before a ship is paid off: the price paid for the hull does not come back (only what the
 * ship holds beyond its float: fleet.ts, retireOwn), and what a new ship in its place would cost as prices stand.
 */
export function retireAsk(w: World, s: Ship): string {
  const back = Math.max(0, Math.round(netWorth(w, s)) - OWN_FLOAT);
  // (the yard's price with this ship gone: the same reckoning as the yard's, on the fleet as it would be)
  const last = !ownShips(w).some((x) => x.id !== s.id);
  return t(last ? 'own.retire.confirm.last' : 'own.retire.confirm', { ship: L(s.name), back: fmt(back), gold: fmt(hullAfterLoss(w, s.id)), favor: FIRST_FAVOR });
}

function launchBtn(w: World, portId: string, pay: Pay, design: DesignId): string {
  const can = canLaunch(w, portId, pay, design);
  const cost = launchCost(w, design);
  const tip = t('own.launch.tip', { max: OWN_MAX }) + (can.ok ? '' : ' — ' + t(can.why!));
  return `<button class="deed" data-own="launch" data-port="${portId}" data-pay="${pay}" data-design="${design}" ${can.ok ? '' : 'disabled'} title="${esc(tip)}"><span class="deed-name">${t(pay === 'favor' ? 'own.launch.favor' : 'own.launch.gold')}</span><span class="deed-cost">${pay === 'favor' ? ICON.spark + cost.favor : ICON.coin + fmt(cost.gold)}</span></button>`;
}

/** the shipyard of a harbour: the four hulls it would build now, each as bars and a line of words */
function yardHtml(w: World, portId: string): string {
  // which harbour this yard is in, and that a ship built here is at home here: said in words at the top (the panel
  // is scrolled to the yard, and the harbour's name is then out of view)
  const where = `<p class="yard-where">${ICON.ship}<span>${t('own.yard.where', { port: `<b>${esc(portName(portId))}</b>` })}</span></p>`;
  // (a new player chooses a flag before the first hull: sim/flag.ts)
  if (!hasFlag(w)) return where + firstFlagHtml(w);
  const afloat = ownShips(w).length;
  // the purse the hulls are paid from, so that a greyed button explains itself
  let out = `${where}<p class="yard-purse"><span>${t('own.purse')}</span><b class="${purse(w) < 0 ? 'neg' : ''}">${ICON.coin}${fmt(Math.round(purse(w)))}</b></p><div class="yard">`;
  for (const d of DESIGN_IDS) {
    const hull = yardHull(w, portId, d);
    // the first ship comes of Favour (the purse is still empty), and Favour launches the plain trader only
    const byFavor = d === 'trader' && !afloat;
    const pays = `${launchBtn(w, portId, 'gold', d)}${byFavor ? launchBtn(w, portId, 'favor', d) : ''}`;
    // a hull the purse cannot pay for says so in words, and by how much (money, not a figure of the ship)
    const lacks = canLaunch(w, portId, 'gold', d).why === 'own.noGold' && !(byFavor && canLaunch(w, portId, 'favor', d).ok) ? shortOf(w, d) : 0;
    const short = lacks > 0 ? `<p class="yard-short">${ICON.coin}${t('own.yard.short', { gold: fmt(lacks) })}</p>` : '';
    out += `<div class="hull-card"><div class="hull-head"><b>${t('own.design.' + d)}</b><small>${t('own.design.' + d + '.tip')}</small></div>${buildHtml(hull)}<div class="deeds">${pays}</div>${short}</div>`;
  }
  out += `</div>`;
  if (afloat) out += `<p class="hint">${t('own.yard.dear', { n: afloat + 1, times: HULL_PRICE.step })}</p>`;
  return out + `<p class="hint">${t(w.player.launched > 0 ? 'own.yard.hint' : 'own.yard.first')}</p>`;
}

/** a share as a percent without trailing zeros (0.015 → "1.5"); the figures come from PATRON, which is tuned */
const pct = (x: number) => String(+(x * 100).toFixed(2));
/** a sum of gold in the books of a patronage, set off from the words around it */
const gold = (x: number) => `<b>${fmt(Math.round(x))}</b>`;
/** the name of a step of patronage (0 = not a patron) */
const stepName = (step: number) => t('patron.step.' + step);
/** days until the standing slips a step, as a line of words ('' for a stranger) */
function fadeLine(port: PortState, key: string): string {
  const days = daysToFade(port, OWN_FACTION);
  return isFinite(days) ? t(key, { days: Math.max(1, days) }) : '';
}

/** the fleet's standing with a harbour as a bar: nothing … the most the harbour remembers, with a tick at each step */
function patronBar(port: PortState): string {
  const step = patronStep(port, OWN_FACTION);
  const got = Math.max(0, Math.min(1, patronGifts(port, OWN_FACTION) / PATRON.cap));
  const ticks = PATRON.steps.map((at, i) => `<u class="${step > i ? 'on' : ''}" style="left:${((at / PATRON.cap) * 100).toFixed(1)}%"></u>`).join('');
  return `<div class="patron-bar" role="img" aria-label="${esc(t('own.patron.bar', { step: stepName(step), n: step, max: PATRON_STEPS }))}"><i style="width:${(got * 100).toFixed(1)}%"></i>${ticks}</div>`;
}

/** is this harbour a home of the house whose flag the player's ships fly? (There the flag already gives much of what a patron is given.) */
const kinPort = (w: World, portId: string) => !!flagHouse(w) && PORT[portId]?.homeFaction === flagHouse(w);

/**
 * What each step of patronage grants the fleet's ships in the harbour (step 1 … PATRON_STEPS).
 * `kin`: the harbour is a home of the flag's house and this step is not reached yet. The flag gives the cheap repair
 * and the crew's rest there already, and kin's price; a patron's price takes the place of kin's (the better of the
 * two counts: sim/flag.ts, edgeOf), so the line says what the gift would really add. `dues`: what the ships pay there now.
 */
function perkLine(step: number, kin = false, dues = 0): string {
  if (step === 1) {
    // (only while the flag's repair is as good as a patron's: the figures are tuned)
    if (kin && FLAG.repair <= PATRON.repair) return dues > 0 ? t('own.patron.perk.1.kin', { dues: pct(dues) }) : t('own.patron.perk.1.kin.free');
    return t('own.patron.perk.1', { pct: pct(1 - PATRON.repair) });
  }
  const key = step === 2 ? 'own.patron.perk.2' : 'own.patron.perk.more';
  if (kin && PATRON.edge[step] > FLAG.edge) return t(key + '.kin', { pct: pct(PATRON.edge[step]), kin: pct(FLAG.edge) });
  return t(key, { pct: pct(PATRON.edge[step]) });
}

/** in a harbour's panel: what the fleet is to this harbour, what that grants its ships, and the gift that keeps it so */
/** a pledge the purse cannot pay for is only worth a warning when the step is lost or about to be */
const PLEDGE_WARN_DAYS = NEXT.fadeDays;

export function patronHtml(w: World, portId: string): string {
  const port = w.ports[portId];
  const step = patronStep(port, OWN_FACTION);
  const can = canSponsor(w, portId);
  let out = `<div class="patron"><h5>${t('own.patron')}</h5>`;
  out += `<p class="patron-now">${step ? t('own.patron.now', { step: `<b>${esc(stepName(step))}</b>` }) : t('own.patron.none')}</p>`;
  out += patronBar(port);
  // a patron's standing slips in time; a pledged one is kept up by the purse (as long as the purse can pay)
  const keep = patronPledge(port, OWN_FACTION);
  if (keep) {
    out += `<p class="patron-fade kept">${esc(keep > step ? t('own.patron.kept.back', { step: stepName(keep) }) : fadeLine(port, 'own.patron.kept'))}</p>`;
    // (said only when it matters: the step is already lost, or will be within days)
    if (can.why === 'own.noGold' && (keep > step || daysToFade(port, OWN_FACTION) <= PLEDGE_WARN_DAYS)) out += `<p class="note own-red">${t('own.patron.kept.short')}</p>`;
  } else if (step) out += `<p class="patron-fade">${esc(fadeLine(port, 'own.patron.fade'))}</p>`;
  // a town winning back what a great fire took: what a gift does there now, and what the gifts given have done
  if (mending(port) && CALAMITY.relief > 0) {
    const n = reliefGifts(port);
    const faster = Math.round((relief(port) - 1) * 100);
    const key = reliefOpen(port) ? (n ? 'own.patron.relief.more' : 'own.patron.relief') : peopleBack(port) ? (n ? 'own.patron.relief.done' : '') : 'own.patron.relief.full';
    if (key) out += `<p class="note patron-relief">${t(key, { n, most: CALAMITY.reliefMost, left: CALAMITY.reliefMost - n, pct: faster, each: Math.round(CALAMITY.relief * 100), growth: t('port.growth') })}</p>`;
    if (reliefOpen(port) && patronGifts(port, OWN_FACTION) > PATRON.cap - 1) out += `<p class="note patron-relief">${t('own.patron.relief.cap', { most: CALAMITY.reliefMost - n })}</p>`;
  }
  // the harbour's books: what the gifts have come to, so the player can judge whether this patronage pays
  if (patronGiven(port, OWN_FACTION) > 0) out += `<p class="patron-books"><span>${t('own.patron.given', { gold: gold(patronGiven(port, OWN_FACTION)) })}</span><span>${t('own.patron.gain', { gold: gold(patronGain(port, OWN_FACTION)) })}</span></p>`;
  // at a home of the flag's house the flag already gives part of this: say so, and mark what a gift would really add
  const kin = kinPort(w, portId);
  if (kin) out += `<p class="note patron-kin">${t('own.patron.kin', { house: ent('faction', flagHouse(w)!) })}</p>`;
  // (what the ships pay here now, in whole percent: the same figure as in the harbour's list of dues)
  const dues = Math.round(fleetDues(w, port) * 100) / 100;
  out += `<ul class="checks perks">`;
  for (let k = 1; k <= PATRON_STEPS; k++) {
    // (a first step the flag already covers whole is ticked, in the flag's colour and not the patron's)
    const byFlag = kin && k === 1 && step < 1 && dues <= 0 && FLAG.repair <= PATRON.repair;
    out += `<li class="${step >= k ? 'ok' : byFlag ? 'kin' : 'no'}"><i>${step >= k || byFlag ? '✓' : '·'}</i><span>${esc(perkLine(k, kin && step < k, dues))}</span><b>${esc(stepName(k))}</b></li>`;
  }
  out += `</ul>`;
  out += `<div class="deeds"><button class="deed" data-own="sponsor" data-port="${portId}" ${can.ok ? '' : 'disabled'} title="${esc(t('own.sponsor.tip') + (can.ok ? '' : ' — ' + t(can.why!)))}"><span class="deed-name">${t('own.sponsor')}</span><span class="deed-cost">${ICON.coin}${fmt(sponsorCost(w, portId))}</span></button>`;
  // (only a patron has a step to keep; a pledge that is on can always be taken back)
  if (step || keep) out += `<button class="rule ${keep ? 'on' : ''}" role="switch" aria-checked="${!!keep}" data-own="pledge" data-port="${portId}" data-v="${keep ? 0 : 1}" title="${esc(t('own.pledge.tip'))}"><i></i><span>${t('own.pledge')}</span></button>`;
  return out + `</div><p class="hint">${t('own.patron.hint')}</p></div>`;
}

/** on the fleet page: every harbour that remembers a gift of the fleet's, the best friend first */
function patronsHtml(w: World): string {
  // (a harbour whose standing has run out is still listed while a pledge stands there: the purse will give again)
  const ports = Object.values(w.ports).filter((p) => patronPoints(p, OWN_FACTION) > 0 || patronPledge(p, OWN_FACTION) > 0)
    .sort((a, b) => patronGifts(b, OWN_FACTION) - patronGifts(a, OWN_FACTION) || a.id.localeCompare(b.id));
  let out = `<h5>${t('own.patrons')}</h5>`;
  if (ports.length) {
    out += `<ul class="patrons">`;
    for (const p of ports) {
      const step = patronStep(p, OWN_FACTION);
      const keep = patronPledge(p, OWN_FACTION);
      // (a pledged harbour does not slip: the purse gives again that day, unless it is too thin)
      const short = keep > 0 && canSponsor(w, p.id).why === 'own.noGold' && (keep > step || daysToFade(p, OWN_FACTION) <= PLEDGE_WARN_DAYS);
      const when = short ? t('own.patrons.short') : keep > step ? '' : fadeLine(p, keep ? 'own.patrons.keptIn' : 'own.patrons.fade');
      out += `<li class="${step ? 'ok' : 'no'}">${ent('port', p.id)}<b>${esc(stepName(step))}${keep ? ` <span class="strat-own">${t('own.patrons.kept')}</span>` : ''}</b>${patronBar(p)}<small${short ? ' class="warn"' : ''}>${esc(when)}</small><small class="books">${t('own.patrons.books', { given: gold(patronGiven(p, OWN_FACTION)), gain: gold(patronGain(p, OWN_FACTION)) })}</small></li>`;
    }
    out += `</ul>`;
  } else out += `<p class="muted">${t('own.patrons.none')}</p>`;
  // the sum of the books of every harbour ever given to (also those where the standing has since faded away)
  let given = 0, gain = 0;
  for (const p of Object.values(w.ports)) {
    if (patronGiven(p, OWN_FACTION) <= 0) continue;
    given += patronGiven(p, OWN_FACTION);
    gain += patronGain(p, OWN_FACTION);
  }
  if (given > 0) out += `<p class="patron-books total"><span>${t('own.patrons.given', { gold: gold(given) })}</span><span>${t('own.patrons.gain', { gold: gold(gain) })}</span></p>`;
  return out;
}

/** what the player's fleet can do at this harbour (empty when nothing applies) */
export function portFleetHtml(w: World, portId: string, ui: FleetUi): string {
  const def = PORT[portId];
  const port = w.ports[portId];
  if (!def || !port || def.hidden || port.vacant) return '';
  const mine = ownShips(w);
  let out = '';
  const here = mine.filter((s) => s.state === 'docked' && s.portId === portId);
  const away = mine.filter((s) => !(s.state === 'docked' && s.portId === portId));
  if (here.length) out += `<p class="note">${t('own.port.here', { n: here.length })}: ${here.map((s) => `<a class="ent ent-ship mine" data-sel="ship:${s.id}">${esc(L(s.name))}</a>`).join(', ')}</p>`;
  if (away.length) {
    out += `<h5>${t('own.port.send')}</h5><div class="deeds">${away.map((s) => {
      const going = s.own!.order?.kind === 'sail' && s.own!.order.port === portId;
      return `<button class="deed ${going ? 'on' : ''}" data-own="sail" data-ship="${s.id}" data-port="${portId}" title="${esc(t('own.port.send.tip'))}">${ICON.ship}<span class="deed-name">${esc(L(s.name))}</span></button>`;
    }).join('')}</div>`;
  }
  if (mine.length < OWN_MAX && def.kind !== 'haven') {
    out += `<div class="deeds"><button class="deed ${ui.yard ? 'on' : ''}" data-own="yard" aria-expanded="${ui.yard}" title="${esc(t('own.launch.tip', { max: OWN_MAX }))}">${ICON.ship}<span class="deed-name">${t('own.launch')}</span><span class="caret">${ui.yard ? ICON.up : ICON.down}</span></button></div>`;
    if (ui.yard) out += yardHtml(w, portId);
    else if (!mine.length) out += `<p class="hint">${t('own.launch.hint')}</p>`;
  }
  if (w.player.launched > 0 && def.kind !== 'haven') out += patronHtml(w, portId);
  return out;
}

/** the fleet page shown at the top of the player's own house */
export function keeperHtml(w: World, ui: FlagUi & { journal?: boolean } = { flags: false, founding: false }): string {
  const mine = ownShips(w);
  const cost = launchCost(w);
  const p = purse(w);
  let out = `<div class="stats"><div class="stat"><span>${t('own.purse')}</span><b class="${p < 0 ? 'neg' : ''}">${fmt(Math.round(p))}</b></div><div class="stat"><span>${t('own.ships')}</span><b>${mine.length}<small>/${OWN_MAX}</small></b></div><div class="stat"><span>${t('own.launched')}</span><b>${w.player.launched}</b></div></div>`;
  out += mine.length
    ? `<ul class="here fleet-list">${mine.map((s) => `<li class="k-mine${awaiting(s) ? ' alert' : ''}"><a class="ent ent-ship mine" data-sel="ship:${s.id}">${esc(L(s.name))}</a><small>${esc(t('own.design.' + s.own!.design))} · ${esc(t('own.strat.' + s.own!.strategy))} · ${esc(shipLine(s))} · ${t('own.paid', { gold: fmt(Math.round(s.own!.paid)) })}</small>${shipWeekLine(w, s)}</li>`).join('')}</ul>${fleetShipsHint(w)}`
    : `<p class="muted">${t('own.none')}</p>`;
  // what is worth a look now, before anything else on the page (nextup.ts)
  out += nextUpHtml(w);
  out += `<p class="hint">${t('own.about')}</p>`;
  out += fleetWeekHtml(w);
  // what the player has done, after what the ships have done (journal.ts)
  out += journalHtml(w, !!ui.journal);
  out += flagHtml(w, ui);
  if (mine.length < OWN_MAX) {
    const next = cheapestHull(w);
    if (mine.length) {
      // how far the purse has come towards the next hull (money, not a figure of any ship)
      const got = Math.max(0, Math.min(1, p / next));
      out += `<div class="next-hull"><div class="next-hull-head"><span>${t('own.next.bar')}</span><b>${fmt(Math.max(0, Math.round(p)))} / ${fmt(next)}</b></div><div class="next-bar" role="img" aria-label="${esc(t('own.next.bar'))}: ${Math.floor(got * 100)}%"><i style="width:${(got * 100).toFixed(1)}%"></i></div></div>`;
      out += `<p class="hint">${t(p >= next ? 'own.next.ready' : 'own.next', { n: mine.length + 1, gold: fmt(next), times: HULL_PRICE.step })}</p>`;
    } else out += `<p class="hint">${t('own.next.first', { favor: cost.favor, gold: fmt(next) })}</p>`;
  } else {
    // every berth taken: said where the bar towards the next ship used to be (the buttons that build a ship are gone)
    out += `<p class="note fleet-full">${ICON.ship}<span>${t('own.full.note', { n: mine.length, max: OWN_MAX })}</span></p>`;
  }
  // (only once there has been a ship: a newcomer is not told of gifts before they have a purse)
  if (w.player.launched > 0) out += patronsHtml(w);
  return out;
}
