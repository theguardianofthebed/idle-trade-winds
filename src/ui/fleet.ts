// The player's own ships in the interface: the little dock on the left, the
// orders block in a ship's panel, and the fleet lines in harbour and house panels.
import { FACTIONS, OWN_FACTION, PORT } from '../sim/data';
import { AWAIT_HOURS, DIALS, HULL_PRICE, IDLE_HOURS, OWN_MAX, RULE_IDS, STRATEGY_IDS, canEndow, canLaunch, canOrderSail, cheapestHull, endowCost, inTheRed, launchCost, ownShips, purse, type Pay } from '../sim/fleet';
import { tradeOutlook } from '../sim/merchants';
import { BUILD_STATS, DESIGN_IDS, buildBars, buildVerdict, yardHull } from '../sim/yard';
import type { DesignId, FactionDef, Ship, World } from '../sim/types';
import { ICON, goodIcon } from './icons';
import { L, esc, fmt, portName, t } from './i18n';
import { portraitSvg } from './portrait';

/** what the panel needs to know about the interface's own state */
export interface FleetUi {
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
  /** the ship whose captain's portrait is being chosen, and which page of faces is shown */
  faces: string | null;
  facePage: number;
  /** the shipyard in a harbour's panel is unfolded */
  yard: boolean;
}

/** a fresh state for the fleet's part of the interface */
export const newFleetUi = (): FleetUi => ({ destOpen: false, load: true, picking: null, renaming: null, naming: null, tune: true, faces: null, facePage: 0, yard: false });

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
export function ownCaptainHtml(s: Ship, ui: FleetUi): string {
  if (ui.naming === s.id) {
    return `<div class="own-captain"><p class="note">${t('own.captain.ask')}</p><div class="own-rename"><input type="text" maxlength="24" value="${esc(L(s.captain.name))}" data-own-captain aria-label="${esc(t('own.captain.rename'))}"><button class="btn" data-own="captain-ok" data-ship="${s.id}">${t('own.rename.ok')}</button><button class="btn ghost" data-own="captain-no">${t('own.captain.keep')}</button></div></div>`;
  }
  if (ui.faces === s.id) {
    const now = s.captain.face ?? s.captain.portraitSeed;
    const faces = faceChoices(s, ui.facePage).map((seed) =>
      `<button class="face${seed === now ? ' on' : ''}" data-own="face" data-face="${seed}" data-ship="${s.id}">${portraitSvg({ ...s.captain, face: seed }, s.factionId, s.kind, 56)}</button>`).join('');
    return `<div class="own-captain"><p class="note">${t('own.face.hint')}</p><div class="faces">${faces}</div><div class="own-foot"><button class="link" data-own="faces-more">${t('own.face.more')}</button><span class="muted"></span><button class="link" data-own="faces-close">${t('ui.close')}</button></div></div>`;
  }
  return `<div class="own-captain links"><button class="link" data-own="captain" data-ship="${s.id}">${t('own.captain.rename')}</button><button class="link" data-own="faces" data-ship="${s.id}">${t('own.face')}</button></div>`;
}

/** the player's house is not listed among the others until it has put a ship to sea */
export function shownFactions(w: World): FactionDef[] {
  return FACTIONS.filter((f) => !f.player || w.player.launched > 0);
}

const isMine = (s: Ship) => !!s.own && s.alive;
/** waiting in harbour for the player's word */
export const awaiting = (s: Ship) => isMine(s) && !s.own!.auto && s.state === 'docked' && !s.own!.order;

function shipLine(s: Ship): string {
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
    out += `<button class="fd-head" data-sel="faction:${OWN_FACTION}" title="${esc(t('own.dock.tip'))}">${ICON.ship}<b>${t('own.dock.title')}</b><span>${mine.length}/${OWN_MAX}</span><small>${ICON.coin}${fmt(Math.round(purse(w)))}</small></button>`;
  }
  for (const s of mine) {
    const alert = awaiting(s);
    const hurt = s.hull < 45 || !!s.pursuerId || inTheRed(w, s);
    out += `<button class="fd-ship${alert ? ' alert' : ''}${hurt ? ' hurt' : ''}${selId === s.id ? ' sel' : ''}" data-sel="ship:${s.id}" title="${esc(t('own.strat.' + s.own!.strategy))} · ${esc(t(s.own!.auto ? 'own.mode.auto' : 'own.mode.manual'))}"><i class="fd-dot st-${s.state === 'docked' ? 'docked' : s.state === 'fleeing' ? 'fleeing' : 'sailing'}"></i><span class="fd-name">${esc(L(s.name))}</span><small>${esc(shipLine(s))}</small></button>`;
  }
  if (mine.length < OWN_MAX) {
    // (Favour launches a ship only when none is afloat; after that the purse pays, and each hull is far dearer than the last)
    const can = mine.length ? purse(w) >= cheapestHull(w) : w.player.favor >= cost.favor || purse(w) >= cheapestHull(w);
    out += `<button class="fd-add${can ? '' : ' dim'}" data-own="guide" title="${esc(t('own.launch.tip', { max: OWN_MAX }))}"><b>+</b><span>${t(mine.length ? 'own.dock.more' : 'own.dock.first')}</span><small>${mine.length ? ICON.coin + fmt(cheapestHull(w)) : ICON.spark + cost.favor}</small></button>`;
  }
  return out;
}

function orderNow(w: World, s: Ship): string {
  const o = s.own!;
  const ord = o.order;
  if (ord?.kind === 'sail') return t(s.state === 'docked' ? 'own.now.sailSoon' : 'own.now.sail', { port: portName(ord.port ?? '') });
  if (ord?.kind === 'hold') return t('own.now.hold', { hours: Math.max(1, Math.ceil((ord.until ?? 0) - w.t)) });
  if (!o.auto && s.state === 'docked') {
    if (o.waitT > 0) return t('own.now.await', { hours: Math.max(1, Math.ceil(Math.max(8, AWAIT_HOURS / (1 + 2 * o.unbidden)) - (w.t - o.waitT))) });
    return t('own.now.unbidden');
  }
  return t(o.auto ? 'own.now.auto' : 'own.now.manualSea');
}

/**
 * The ship's strategy: four ready-made temperaments, and under them the dials and switches they set.
 * Turning a dial or flipping a switch makes the strategy the player's own ("custom").
 */
function strategyHtml(s: Ship, ui: FleetUi): string {
  const o = s.own!;
  const tr = s.captain.traits;
  let out = `<h5>${t('own.strategy')}${o.strategy === 'custom' ? ` <span class="strat-own">${t('own.strat.custom')}</span>` : ''}</h5>`;
  out += `<div class="strats">${STRATEGY_IDS.map((k) => `<button class="strat ${o.strategy === k ? 'on' : ''}" data-own="strategy" data-strat="${k}" data-ship="${s.id}" title="${esc(t('own.strat.' + k + '.tip'))}">${t('own.strat.' + k)}</button>`).join('')}</div>`;
  out += `<p class="note">${t('own.strat.' + o.strategy + '.tip')}</p>`;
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
  out += `<div class="deeds"><button class="deed ${picking ? 'on' : ''}" data-own="pick" data-ship="${s.id}" title="${esc(t('own.pick.tip'))}">${ICON.target}<span class="deed-name">${t(picking ? 'own.pick.on' : 'own.pick')}</span></button><button class="deed ${ui.destOpen ? 'on' : ''}" data-own="dest" title="${esc(t('own.dest.tip'))}"><span class="deed-name">${t('own.dest')}</span><span class="caret">${ui.destOpen ? ICON.up : ICON.down}</span></button>${docked ? `<button class="deed" data-own="hold" data-ship="${s.id}" title="${esc(t('own.hold.tip'))}"><span class="deed-name">${t('own.hold')}</span></button>` : ''}</div>`;
  if (ui.destOpen) {
    const look = tradeOutlook(w, s).filter((x) => canOrderSail(w, s.id, x.port).ok);
    out += `<div class="seg own-load"><button data-own="load" data-v="1" class="${ui.load ? 'on' : ''}" title="${esc(t('own.load.tip'))}">${t('own.load')}</button><button data-own="load" data-v="0" class="${ui.load ? '' : 'on'}" title="${esc(t('own.noload.tip'))}">${t('own.noload')}</button></div>`;
    out += `<table class="outlook"><thead><tr><th>${t('own.col.port')}</th><th>${t('own.col.days')}</th><th>${t('own.col.profit')}</th><th>${t('own.col.risk')}</th></tr></thead><tbody>`;
    for (const x of look) {
      const risk = Math.round(x.risk * 100);
      const profit = x.profit == null ? `<span class="muted">${t('own.atSea')}</span>` : x.qty > 0 && ui.load ? `${x.top ? goodIcon(x.top) : ''}<b class="${x.profit >= 0 ? 'pos' : 'neg'}">${x.profit >= 0 ? '+' : ''}${fmt(Math.round(x.profit))}</b>` : `<span class="muted">—</span>`;
      out += `<tr data-own="sail" data-ship="${s.id}" data-port="${x.port}" class="${o.order?.kind === 'sail' && o.order.port === x.port ? 'on' : ''}"><td>${esc(portName(x.port))}</td><td>${x.days.toFixed(1)}${t('ui.daysShort')}</td><td>${profit}</td><td class="${risk >= 35 ? 'neg' : risk >= 15 ? 'warn' : ''}">${x.profit == null ? '' : risk + '%'}</td></tr>`;
    }
    out += `</tbody></table><p class="hint">${t(docked ? 'own.dest.hint' : 'own.dest.hintSea')}</p>`;
  }
  // the standing strategy comes after the word of the moment: it is set once and left alone
  out += strategyHtml(s, ui);
  if (ui.renaming === s.id) {
    out += `<div class="own-rename"><input type="text" maxlength="24" value="${esc(L(s.name))}" data-own-name aria-label="${esc(t('own.rename'))}"><button class="btn" data-own="rename-ok" data-ship="${s.id}">${t('own.rename.ok')}</button><button class="btn ghost" data-own="rename-no">${t('ui.cancel')}</button></div>`;
  } else {
    out += `<div class="own-foot"><span class="muted">${t('own.paid', { gold: fmt(Math.round(o.paid)) })}</span><button class="link" data-own="rename" data-ship="${s.id}">${t('own.rename')}</button><button class="link danger" data-own="retire" data-ship="${s.id}" ${docked ? '' : 'disabled'} title="${esc(t('own.retire.tip'))}">${t('own.retire')}</button></div>`;
  }
  return out;
}

function launchBtn(w: World, portId: string, pay: Pay, design: DesignId): string {
  const can = canLaunch(w, portId, pay, design);
  const cost = launchCost(w, design);
  const tip = t('own.launch.tip', { max: OWN_MAX }) + (can.ok ? '' : ' — ' + t(can.why!));
  return `<button class="deed" data-own="launch" data-port="${portId}" data-pay="${pay}" data-design="${design}" ${can.ok ? '' : 'disabled'} title="${esc(tip)}"><span class="deed-name">${t(pay === 'favor' ? 'own.launch.favor' : 'own.launch.gold')}</span><span class="deed-cost">${pay === 'favor' ? ICON.spark + cost.favor : ICON.coin + fmt(cost.gold)}</span></button>`;
}

/** the shipyard of a harbour: the four hulls it would build now, each as bars and a line of words */
function yardHtml(w: World, portId: string): string {
  const afloat = ownShips(w).length;
  let out = `<div class="yard">`;
  for (const d of DESIGN_IDS) {
    const hull = yardHull(w, portId, d);
    // the first ship comes of Favour (the purse is still empty), and Favour launches the plain trader only
    const pays = `${launchBtn(w, portId, 'gold', d)}${d === 'trader' && !afloat ? launchBtn(w, portId, 'favor', d) : ''}`;
    out += `<div class="hull-card"><div class="hull-head"><b>${t('own.design.' + d)}</b><small>${t('own.design.' + d + '.tip')}</small></div>${buildHtml(hull)}<div class="deeds">${pays}</div></div>`;
  }
  out += `</div>`;
  if (afloat) out += `<p class="hint">${t('own.yard.dear', { n: afloat + 1, times: HULL_PRICE.step })}</p>`;
  return out + `<p class="hint">${t(w.player.launched > 0 ? 'own.yard.hint' : 'own.yard.first')}</p>`;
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
  if (w.player.launched > 0) {
    const can = canEndow(w, portId);
    out += `<div class="deeds"><button class="deed" data-own="endow" data-port="${portId}" ${can.ok ? '' : 'disabled'} title="${esc(t('own.endow.tip') + (can.ok ? '' : ' — ' + t(can.why!)))}"><span class="deed-name">${t('own.endow')}</span><span class="deed-cost">${ICON.coin}${fmt(endowCost(w, portId))}</span></button></div>`;
  }
  return out;
}

/** the fleet page shown at the top of the player's own house */
export function keeperHtml(w: World): string {
  const mine = ownShips(w);
  const cost = launchCost(w);
  const p = purse(w);
  let out = `<div class="stats"><div class="stat"><span>${t('own.purse')}</span><b class="${p < 0 ? 'neg' : ''}">${fmt(Math.round(p))}</b></div><div class="stat"><span>${t('own.ships')}</span><b>${mine.length}<small>/${OWN_MAX}</small></b></div><div class="stat"><span>${t('own.launched')}</span><b>${w.player.launched}</b></div></div>`;
  out += mine.length
    ? `<ul class="here fleet-list">${mine.map((s) => `<li class="k-mine${awaiting(s) ? ' alert' : ''}"><a class="ent ent-ship mine" data-sel="ship:${s.id}">${esc(L(s.name))}</a><small>${esc(t('own.design.' + s.own!.design))} · ${esc(t('own.strat.' + s.own!.strategy))} · ${esc(shipLine(s))} · ${t('own.paid', { gold: fmt(Math.round(s.own!.paid)) })}</small></li>`).join('')}</ul>`
    : `<p class="muted">${t('own.none')}</p>`;
  out += `<p class="hint">${t('own.about')}</p>`;
  if (mine.length < OWN_MAX) {
    const next = cheapestHull(w);
    if (mine.length) {
      // how far the purse has come towards the next hull (money, not a figure of any ship)
      const got = Math.max(0, Math.min(1, p / next));
      out += `<div class="next-hull"><div class="next-hull-head"><span>${t('own.next.bar')}</span><b>${fmt(Math.max(0, Math.round(p)))} / ${fmt(next)}</b></div><div class="next-bar" role="img" aria-label="${esc(t('own.next.bar'))}: ${Math.floor(got * 100)}%"><i style="width:${(got * 100).toFixed(1)}%"></i></div></div>`;
      out += `<p class="hint">${t(p >= next ? 'own.next.ready' : 'own.next', { n: mine.length + 1, gold: fmt(next), times: HULL_PRICE.step })}</p>`;
    } else out += `<p class="hint">${t('own.next.first', { favor: cost.favor, gold: fmt(next) })}</p>`;
  }
  return out;
}
