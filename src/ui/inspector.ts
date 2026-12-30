// The agent inspector: who they are, what they are doing, and why.
import { FACTION, GOOD, GOODS, GOOD_IDS, PORT, WATER, WATERS, waterAt } from '../sim/data';
import { CONS_BASE, consRate, larderRoom, makes, portNeeds, prodRate, tariffFor, thinnestStaple } from '../sim/economy';
import { RANK_MAX, SEATS, rankOutlook, riseDays, seatFor } from '../sim/growth';
import { fireOf, mending, mendDraw, peopleBack, rebuilding, relief, reliefGifts, stillBuilding, timberAsked, timberOwed } from '../sim/calamity';
import { allied } from '../sim/relations';
import { settleOutlook } from '../sim/settle';
import { FEAST, feastIn } from '../sim/feast';
import { leftOf, orderAt, perCrate } from '../sim/orders';
import { portPathWaters } from '../sim/nav';
import { DEEDS, canDeed, type DeedId } from '../sim/player';
import { weatherAt } from '../sim/sailing';
import { cargoUnits, netWorth } from '../sim/world';
import { SUCCESSION, due, yearsAtHelm } from '../sim/succession';
import { raidsOf, wantedOf } from '../sim/infamy';
import { MASTER, boughtOf, dealsOf, fleetOf, ledAfter, masterAge, masterOf, pastMasters, temperOf, yearsKept } from '../sim/master';
import type { ChronicleEvent, Decision, GoodId, PortOrder, PortState, Selection, Ship, Traits, World } from '../sim/types';
import { bars, biMeter, meter, spark } from './charts';
import { ICON, goodIcon, iconFor } from './icons';
import { L, bynameOf, dayLabel, dayOf, ent, esc, eventHtml, factionName, fmt, goodChip, ownFounded, t, tx } from './i18n';
import { crestSvg, portEmblem, portraitSvg } from './portrait';
import { fleetDues, flagHouse, knownAs } from '../sim/flag';
import { flagKicker, ownKicker } from './flag';
import { deedTipParams, keeperHtml, liveDecision, newFleetUi, ownBoonHtml, ownBuildHtml, ownCaptainHtml, ownOrdersHtml, portFleetHtml, shownFactions, type FleetUi } from './fleet';
import { OWN_FACTION } from '../sim/data';
import { ownBookHtml } from './shipbook';
import { logbookHtml } from './logbook';

export function findEvent(w: World, id: number): ChronicleEvent | undefined {
  const a = w.chronicle;
  let lo = 0, hi = a.length - 1;
  while (lo <= hi) {
    const mid = (lo + hi) >> 1;
    if (a[mid].id === id) return a[mid];
    if (a[mid].id < id) lo = mid + 1;
    else hi = mid - 1;
  }
  return undefined;
}

export function logHtml(w: World, ids: number[], max = 8): string {
  const rows: string[] = [];
  for (let i = ids.length - 1; i >= 0 && rows.length < max; i--) {
    const e = findEvent(w, ids[i]);
    if (!e) continue;
    rows.push(`<li class="log-row w${e.weight}" data-ev="${e.id}"><span class="log-ico tag-${e.tag}">${iconFor(e.type, e.tag)}</span><span class="log-day">${dayLabel(e.t)}</span><span class="log-txt">${eventHtml(e)}</span></li>`);
  }
  return rows.length ? `<ul class="log">${rows.join('')}</ul>` : `<p class="muted">${t('ui.none')}</p>`;
}

function blk(title: string, body: string, cls = ''): string {
  return `<section class="blk ${cls}"><h4>${title}</h4>${body}</section>`;
}

function deedBtn(w: World, deed: DeedId, target: string): string {
  const can = canDeed(w, deed, target);
  const tip = t(`deed.${deed}.tip`, deedTipParams(deed)) + (can.ok ? '' : ' — ' + t(can.why!));
  return `<button class="deed" data-deed="${deed}" data-target="${target}" ${can.ok ? '' : 'disabled'} title="${esc(tip)}"><span class="deed-name">${t('deed.' + deed)}</span><span class="deed-cost">${ICON.spark}${DEEDS[deed].cost}</span></button>`;
}

const PART_FMT: Record<string, (v: number) => string> = {
  profit: (v) => (v >= 0 ? '+' : '') + fmt(v),
  risk: (v) => fmt(v),
  habit: (v) => '×' + v.toFixed(2),
  days: (v) => v.toFixed(1) + t('ui.daysShort'),
  danger: (v) => v + '%',
  rich: (v) => fmt(v),
  heat: (v) => v + '%',
  dist: (v) => fmt(v),
  rivals: (v) => String(v),
  value: (v) => fmt(v),
  odds: (v) => v + '%',
  rel: (v) => (v > 0 ? '+' : '') + v,
  alarm: (v) => v + '%',
  others: (v) => String(v),
  ward: (v) => (v ? '✓' : '—'),
  strength: (v) => v + '%',
};

function decisionHtml(d: Decision | null): string {
  if (!d) return `<p class="goal">${t('goal.none')}</p>`;
  let out = `<p class="goal">${tx(d.key, d.params)}</p>`;
  if (d.reasons.length) {
    out += `<h5>${t('insp.why')}</h5><ul class="reasons">`;
    for (const r of d.reasons) {
      const wgt = r.weight ?? 0;
      out += `<li class="${wgt > 0.05 ? 'pro' : wgt < -0.05 ? 'con' : 'neu'}"><i class="pip" style="--w:${Math.min(1, Math.abs(wgt)).toFixed(2)}"></i><span>${tx(r.key, r.params ?? {})}</span></li>`;
    }
    out += `</ul>`;
  }
  if (d.options.length > 1) {
    const max = Math.max(...d.options.map((o) => o.score), 1);
    const min = Math.min(...d.options.map((o) => o.score), 0);
    out += `<h5>${t('insp.considered')}</h5><ol class="options">`;
    for (const o of d.options) {
      const k = (o.score - min) / (max - min || 1);
      const parts = Object.entries(o.parts)
        .filter(([key, v]) => PART_FMT[key] && !(key === 'dist' && v === 0) && !(key === 'value' && v === 0 && o.key === 'opt.keepWaiting') && !(key === 'odds' && o.key === 'opt.keepWaiting') && !(key === 'rel' && o.key === 'opt.keepWaiting'))
        .slice(0, 4)
        .map(([key, v]) => `<span class="part part-${key}"><em>${t('part.' + key)}</em>${PART_FMT[key](v)}</span>`)
        .join('');
      out += `<li class="${o.chosen ? 'chosen' : ''}"><div class="opt-top"><span class="opt-name">${tx(o.key, o.params)}</span>${o.chosen ? `<span class="badge">${t('insp.chosen')}</span>` : ''}<span class="opt-score">${fmt(o.score)}</span></div><div class="opt-bar"><i style="width:${Math.round(8 + k * 92)}%"></i></div><div class="parts">${parts}</div></li>`;
    }
    out += `</ol>`;
  }
  return out;
}

function traitsHtml(tr: Traits): string {
  const keys: (keyof Traits)[] = ['bold', 'greed', 'cunning', 'honor', 'wander'];
  let out = `<div class="traits">`;
  for (const k of keys) out += `<div class="trait"><span>${t('trait.' + k)}</span>${meter(tr[k], 'trait')}<b>${Math.round(tr[k] * 100)}</b></div>`;
  out += `</div>`;
  const strong = keys.map((k) => ({ k, d: tr[k] - 0.5 })).sort((a, b) => Math.abs(b.d) - Math.abs(a.d)).filter((x) => Math.abs(x.d) > 0.14).slice(0, 2);
  const notes = strong.map((x) => t(`trait.${x.k}.${x.d > 0 ? 'hi' : 'lo'}`));
  out += `<p class="note">${notes.length ? notes.map((n) => n.charAt(0).toUpperCase() + n.slice(1)).join(' · ') : t('note.steady')}</p>`;
  return out;
}

function cargoHtml(s: Ship): string {
  const units = cargoUnits(s);
  if (s.capacity <= 0) return '';
  let chips = '';
  for (const g of GOOD_IDS) if (s.cargo[g]) chips += `<span class="cargo-chip">${goodIcon(g)}<b>${Math.round(s.cargo[g]!)}</b> ${esc(L(GOOD[g].name))}</span>`;
  let seg = '';
  // (one of the player's own hulls: the bar is drawn to the nearest hundredth and no total is printed, so the page does not give the hold away)
  for (const g of GOOD_IDS) if (s.cargo[g]) seg += `<i style="width:${s.own ? Math.round((s.cargo[g]! / s.capacity) * 100) : (s.cargo[g]! / s.capacity) * 100}%;background:${GOOD[g].color}"></i>`;
  // (the player is not told how much their own hulls hold: the bar shows how full, and no figure beside it)
  return `<div class="hold"><div class="hold-bar">${seg}</div>${s.own ? '' : `<span class="hold-n">${Math.round(units)} / ${s.capacity}</span>`}</div><div class="cargo">${chips || `<span class="muted">${t('insp.empty')}</span>`}</div>`;
}

function shipWhere(w: World, s: Ship): string {
  const params: Record<string, string> = { water: waterAt(s.pos.x, s.pos.y), port: s.portId ?? '' };
  return tx('state.' + s.state, params);
}

/** how long the captain has had this ship, in a few words (nothing where nobody ages: succession.ts) */
export function helmLine(w: World, s: Ship): string {
  if (!SUCCESSION.year || !s.alive) return '';
  const n = yearsAtHelm(w, s);
  return t(n === 0 ? 'insp.helm.new' : n === 1 ? 'insp.helm.one' : 'insp.helm', { n });
}

/** those who commanded her before, the latest first — and what a new captain takes over from the old */
export function formerHtml(s: Ship, w?: World): string {
  if (!s.former?.length) return '';
  const row = (c: NonNullable<Ship['former']>[number]) => {
    // (day numbers as every other line writes them: a number went through `tx` with a comma, through `t` without)
    const p: Record<string, string | number> = { from: String(c.from + 1), to: String(c.to + 1), age: c.age };
    const said = c.how === 'retired' && c.port ? tx('insp.former.retired', { ...p, port: c.port }) : t('insp.former.mutiny', p);
    // (one who came ashore and went on to lead a house — the ship and the day say which of them, not the name: master.ts)
    const led = w && c.how === 'retired' ? ledAfter(w, s.id, c.to) : undefined;
    const mark = led ? ` <em class="led">${t(led.now ? 'insp.former.led.now' : 'insp.former.led', { house: ent('faction', led.house) })}</em>` : '';
    return `<li><span>${esc(L(c.title))} <b>${esc(L(c.name))}</b>${mark}</span><small>${said}</small></li>`;
  };
  // (what a mate takes over is true of a mate: the captain a mutiny put in is a stranger)
  const mate = s.former[s.former.length - 1].how === 'retired';
  return `<ul class="former">${[...s.former].reverse().map(row).join('')}</ul>${mate ? `<p class="note">${t('insp.former.note')}</p>` : ''}`;
}

/** a small mark for a pirate with a price on the captain's head ('' for any other ship) — the panel, the tip, the almanac */
export function wantedChip(s: Ship): string {
  const p = s.alive ? wantedOf(s) : undefined;
  return p ? `<span class="flag gold wanted">${ICON.skull}${t('insp.wanted.flag', { price: fmt(p.price) })}</span>` : '';
}

/** the price on a pirate captain's head: when it was cried and for what, and what it changes (infamy.ts) */
export function wantedHtml(s: Ship): string {
  const p = s.alive ? wantedOf(s) : undefined;
  if (!p) return '';
  // (a captain who had a name of his own is known by it: the line says so, and names no second one)
  const line = p.byname == null
    ? t('insp.wanted.line.own', { day: p.day + 1, price: fmt(p.price), raids: p.raids, name: esc(L(s.captain.name)) })
    : t('insp.wanted.line', { day: p.day + 1, price: fmt(p.price), raids: p.raids, byname: esc(bynameOf(p.byname)) });
  return `<p>${line}</p><p class="note">${t('insp.wanted.how')}</p>`;
}

function shipInspector(w: World, s: Ship, following: boolean, ui: FleetUi): string {
  const f = FACTION[s.factionId];
  // (a ship of the player's under a house's flag wears the house's colours: sim/flag.ts)
  const look = s.alive ? knownAs(w, s) : s.factionId;
  const day = Math.floor(w.t / 24);
  let out = `<header class="insp-head" style="--fc:${f.color}">
    <div class="insp-portrait">${s.own && s.alive ? `<button class="portrait-btn" data-own="faces" data-ship="${s.id}" title="${esc(t('own.face'))}">${portraitSvg(s.captain, look, s.kind, 92)}</button>` : portraitSvg(s.captain, s.factionId, s.kind, 92)}</div>
    <div class="insp-id">
      <div class="kicker">${s.own && s.alive ? (ownFounded(w) ? `${t('own.kicker.ship')} · ${ent('faction', s.factionId)}` : ent('faction', OWN_FACTION, t('own.kicker.ship'))) : `${t('kind.' + s.kind)} · ${ent('faction', s.factionId)}`}${s.own && s.alive ? flagKicker(w) : ''}</div>
      <h2>${esc(L(s.name))}</h2>
      <div class="sub">${esc(L(s.captain.title))} <b>${esc(L(s.captain.name))}</b>${s.own && SUCCESSION.year ? '' : ` · ${t('insp.age', { n: s.captain.age })}`}${helmLine(w, s) ? ` · ${helmLine(w, s)}` : ''}</div>
      <div class="where">${shipWhere(w, s)}</div>
    </div>
  </header>`;
  if (s.own && s.alive) out += ownCaptainHtml(s, ui, look);
  const flags: string[] = [];
  if (s.blessedUntil > w.t) flags.push(`<span class="flag good">${ICON.spark}${t('insp.blessed')}</span>`);
  if (wantedChip(s)) flags.push(wantedChip(s));
  if (s.omenUntil > w.t) flags.push(`<span class="flag bad">${t('insp.omen')}</span>`);
  if (s.insightUntil > w.t) flags.push(`<span class="flag good">${t('insp.insight')}</span>`);
  if (s.pursuerId) flags.push(`<span class="flag bad"><span>${tx('insp.pursuedBy', { ship: s.pursuerId })}</span></span>`);
  if (s.targetShipId) flags.push(`<span class="flag warn"><span>${tx('insp.targeting', { ship: s.targetShipId })}</span></span>`);
  out += `<div class="insp-actions"><button class="chip-btn ${following ? 'on' : ''}" data-act="follow">${ICON.eye}${t(following ? 'ui.following' : 'ui.follow')}</button><button class="chip-btn" data-act="locate">${ICON.target}${t('ui.locate')}</button>${flags.join('')}</div>`;

  // one of the player's ships: what Favour is for comes first (the two blessings), then the orders
  if (s.own && s.alive) out += blk(t('own.boon'), ownBoonHtml(w, s), 'blk-boon');
  if (s.own) out += blk(t('own.orders'), ownOrdersHtml(w, s, ui), 'blk-orders');
  // (one of the player's ships counts its hours of waiting from the clock, as the order line above does)
  out += blk(t('insp.now'), decisionHtml(s.own ? liveDecision(w, s) : s.decision), 'blk-now');
  // (one of the player's ships: its own book — what it has earned and met with, and how its strategy has served: shipbook.ts)
  if (s.own && s.alive) out += blk(t('sb.title'), ownBookHtml(w, s, !!ui.edges), 'blk-book');
  // (…and its logbook: the voyages one by one — logbook.ts)
  if (s.own && s.alive) out += blk(t('lb.title'), logbookHtml(s, ui.log), 'blk-log');
  // (other ships: the old deeds, the two blessings among them, until the owner says whether they stay)
  if (!s.own) {
    const deeds: DeedId[] = s.kind === 'merchant' ? ['bless', 'whisper'] : s.kind === 'pirate' ? ['omen'] : ['bless'];
    out += blk(t('insp.deeds'), `<div class="deeds">${deeds.map((d) => deedBtn(w, d, s.id)).join('')}</div>`, 'blk-deeds');
  }

  // (a pirate with a price on the captain's head: infamy.ts)
  if (wantedHtml(s)) out += blk(t('insp.wanted'), wantedHtml(s), 'blk-wanted');

  // --- status
  let status = `<div class="stats">
    <div class="stat"><span>${t('insp.gold')}</span><b class="${s.gold < 0 ? 'neg' : ''}">${s.gold <= -0.5 ? '−' : ''}${fmt(Math.abs(Math.round(s.gold)))}</b></div>
    <div class="stat"><span>${t('insp.crew')}</span><b>${s.crew}<small>/${s.maxCrew}</small></b></div>
    ${s.own ? '' : `<div class="stat" title="${esc(t('insp.speed.tip', { base: s.baseSpeed.toFixed(1) }))}"><span>${t('insp.speed')}</span><b>${s.speed.toFixed(1)}</b></div>`}
    <div class="stat"><span>${t('insp.arms')}</span><b>${(s.arms * 10).toFixed(0)}</b></div>
  </div>
  <div class="bar-row"><span>${t('insp.hull')}</span>${meter(s.hull / 100, s.hull < 40 ? 'bad' : s.hull < 70 ? 'warn' : 'good')}<b>${Math.round(s.hull)}%</b></div>
  <div class="bar-row"><span>${t('insp.morale')}</span>${meter(s.morale, s.morale < 0.3 ? 'bad' : s.morale < 0.5 ? 'warn' : 'good')}<b>${Math.round(s.morale * 100)}%</b></div>`;
  if (s.debt > 0) status += `<div class="bar-row"><span>${t(s.own ? 'insp.debt.own' : 'insp.debt')}</span><b class="neg">${fmt(s.debt)}</b></div>`;
  if (s.own) status += ownBuildHtml(s);
  if (s.kind !== 'warden') status += `<h5>${t('insp.cargo')}</h5>${cargoHtml(s)}`;
  if (s.stats.worth.length > 2) status += `<h5>${t('insp.worth')}</h5><div class="spark-row">${spark(s.stats.worth, 250, 36, f.color)}<b>${fmt(netWorth(w, s))}</b></div>`;
  out += blk(t('insp.status'), status);

  // (a merchantman sold with her charter to another house says whose she was: sim/master.ts)
  const bought = s.alive && !s.own && s.kind === 'merchant' ? boughtOf(s) : undefined;
  const boughtNote = bought ? `<p class="note bought">${t('insp.bought', { day: bought.day + 1, house: ent('faction', s.factionId), from: ent('faction', bought.house) })}</p>` : '';
  out += blk(t('insp.traits'), traitsHtml(s.captain.traits) + (due(w, s) ? `<p class="note">${t('insp.ashoreSoon')}</p>` : '') + boughtNote);
  if (s.former?.length) out += blk(t('insp.former'), formerHtml(s, w), 'blk-former');

  // --- learned
  let learned = '';
  if (s.merchant) {
    const m = s.merchant;
    const routes = Object.entries(m.routePref).sort((a, b) => b[1] - a[1]);
    const liked = routes.filter(([, v]) => v > 1.08).slice(0, 4);
    const shunned = routes.filter(([, v]) => v < 0.88).slice(-3).reverse();
    const routeRow = ([k, v]: [string, number]) => {
      const [a, b] = k.split('>');
      return `<li><span>${ent('port', a)} → ${ent('port', b)}</span>${biMeter((v - 1) / 1)}<b class="${v >= 1 ? 'pos' : 'neg'}">×${v.toFixed(2)}</b></li>`;
    };
    learned += `<h5>${t('insp.routes')}</h5>` + (liked.length ? `<ul class="kv">${liked.map(routeRow).join('')}</ul>` : `<p class="muted">${t('insp.routesNone')}</p>`);
    if (shunned.length) learned += `<h5>${t('insp.shunned')}</h5><ul class="kv">${shunned.map(routeRow).join('')}</ul>`;
    const fears = Object.entries(m.danger).filter(([, v]) => v > 0.22).sort((a, b) => b[1] - a[1]).slice(0, 4);
    learned += `<h5>${t('insp.fears')}</h5>` + (fears.length ? `<ul class="kv">${fears.map(([k, v]) => `<li><span>${ent('water', k)}</span>${meter(v, 'bad')}<b>${Math.round(v * 100)}%</b></li>`).join('')}</ul>` : `<p class="muted">${t('insp.fearsNone')}</p>`);
    const notes = Object.values(m.prices);
    const avgAge = notes.length ? notes.reduce((a, n) => a + Math.max(0, day - n.day), 0) / notes.length : 0;
    learned += `<p class="note">${t('insp.news.line', { n: notes.length, age: avgAge.toFixed(1) })}</p>`;
  } else if (s.pirate) {
    const rows = WATERS.map((wd) => ({ id: wd.id, rich: s.pirate!.rich[wd.id] ?? 0, heat: s.pirate!.heat[wd.id] ?? 0 })).sort((a, b) => b.rich - a.rich).slice(0, 6);
    const maxR = Math.max(60, ...rows.map((r) => r.rich));
    learned += `<h5>${t('insp.richness')}</h5><ul class="kv kv2">${rows.map((r) => `<li><span>${ent('water', r.id)}</span><div class="duo">${meter(r.rich / maxR, 'gold', t('insp.rich'))}${meter(r.heat, 'bad', t('insp.heat'))}</div><b>${fmt(r.rich)}</b></li>`).join('')}</ul><p class="legend"><i class="dot gold"></i>${t('insp.rich')} <i class="dot bad"></i>${t('insp.heat')}</p>`;
  } else if (s.warden) {
    const rows = Object.entries(s.warden.alarm).sort((a, b) => b[1] - a[1]).slice(0, 5);
    learned += `<h5>${t('insp.alarm')}</h5><ul class="kv">${rows.map(([k, v]) => `<li><span>${ent('water', k)}</span>${meter(v, 'warn')}<b>${Math.round(v * 100)}%</b></li>`).join('')}</ul>`;
  }
  out += blk(t('insp.learned'), learned);

  // --- record / ledger
  let rec = '';
  if (s.kind === 'merchant') rec += `<p class="note">${t('insp.record.merchant', { trips: fmt(s.stats.trips), profit: fmt(s.stats.profit), attacked: s.stats.attacked, escaped: s.stats.escaped })}</p>`;
  else if (s.kind === 'pirate') rec += `<p class="note">${t('insp.record.pirate', { won: s.stats.raidsWon, lost: s.stats.raidsLost, loot: fmt(s.stats.loot) })}${raidsOf(s) !== s.stats.raidsWon ? ` <span title="${esc(t('alm.raids.helm.tip'))}">(${t('alm.raids.helm', { n: raidsOf(s) })})</span>` : ''}</p>`;
  else rec += `<p class="note">${t('insp.record.warden', { captures: s.stats.captures })}</p>`;
  // (a ship of the player's with a logbook tells its voyages there, and more fully)
  if (s.merchant && !(s.own && s.alive && s.own.logbook?.length)) {
    rec += `<h5>${t('insp.ledger')}</h5>`;
    rec += s.merchant.ledger.length
      ? `<ul class="ledger">${s.merchant.ledger.slice(0, 6).map((l) => `<li><span class="lg-route">${ent('port', l.from)} → ${ent('port', l.to)}</span>${l.good ? goodIcon(l.good) : ''}<b class="${l.profit >= 0 ? 'pos' : 'neg'}">${l.profit >= 0 ? '+' : ''}${fmt(l.profit)}</b><small>${l.expected ? t('insp.expected', { n: fmt(l.expected) }) : ''}</small></li>`).join('')}</ul>`
      : `<p class="muted">${t('insp.ledger.none')}</p>`;
  }
  if (s.pirate && s.pirate.raids.length) {
    rec += `<h5>${t('insp.raids')}</h5><ul class="ledger">${s.pirate.raids.slice(0, 6).map((r) => `<li><span class="lg-route">${ent('ship', r.victim)} · ${ent('water', r.water)}</span><b class="${r.loot > 0 ? 'pos' : 'neg'}">${r.loot > 0 ? '+' + fmt(r.loot) : '✕'}</b></li>`).join('')}</ul>`;
  }
  // (a tie to a ship that is gone has no name to give: it used to read "bears a grudge against —")
  const ties = s.ties.filter((x) => w.ships.some((y) => y.id === x.ship) || w.graveyard.some((y) => y.id === x.ship));
  if (ties.length) {
    rec += `<h5>${t('insp.ties')}</h5><ul class="ties">${ties.map((x) => `<li class="tie-${x.kind}">${tx('insp.tie.' + x.kind, { ship: x.ship })} <small>${t('ui.day', { n: x.day + 1 })}</small></li>`).join('')}</ul>`;
  }
  out += blk(t('insp.record'), rec);

  out += blk(t('insp.history'), logHtml(w, s.log, 8));

  return out;
}

function priceTone(r: number): string {
  if (r > 1.6) return 'dear2';
  if (r > 1.2) return 'dear1';
  if (r < 0.65) return 'cheap2';
  if (r < 0.85) return 'cheap1';
  return 'fair';
}

export function portStatusChips(w: World, portId: string): string {
  const port = w.ports[portId];
  const chips: string[] = [];
  if (port.festivalUntil > w.t) chips.push(`<span class="flag good">${ICON.lantern}${t('port.status.festival')}</span>`);
  const feast = feastIn(w, port);
  if (feast !== null) chips.push(`<span class="flag good">${ICON.lantern}${feastWhen(feast)}</span>`);
  if (stillBuilding(w, port)) chips.push(`<span class="flag bad">${t('port.status.fire')}</span>`);
  for (const inc of w.incidents) {
    if (inc.portId !== portId) continue;
    if (inc.kind === 'blight') chips.push(`<span class="flag bad">${t('port.status.blight', { good: L(GOOD[inc.good!].name) })}</span>`);
    else if (inc.kind === 'bounty') chips.push(`<span class="flag good">${t('port.status.bounty', { good: L(GOOD[inc.good!].name) })}</span>`);
    else if (inc.kind === 'shortage') chips.push(`<span class="flag bad">${t('port.status.shortage', { good: L(GOOD[inc.good!].name) })}</span>`);
    else if (inc.kind === 'unrest') chips.push(`<span class="flag bad">${t('port.status.unrest')}</span>`);
    else if (inc.kind === 'dispute') chips.push(`<span class="flag warn">${t('port.status.dispute', { faction: L(FACTION[inc.factionA!].name) })}</span>`);
  }
  const order = orderAt(w, portId);
  if (order) chips.push(`<span class="flag gold">${t(order.why === 'feast' ? 'port.status.feastOrder' : 'port.status.order', { good: L(GOOD[order.good].name) })}</span>`);
  return chips.length ? chips.join('') : `<span class="flag calm">${t('port.status.calm')}</span>`;
}

/** "Town", or "Great city · capital" for the harbours with a special standing */
export function rankLabel(rank: number, kind: string): string {
  return t('rank.' + rank) + (kind === 'capital' || kind === 'haven' ? ' · ' + t('portkind.' + kind) : '');
}

/**
 * Where a harbour stands and what it still lacks to rise: the rule laid open, so the
 * watcher can see which deed would tip it (raise works, send food, calm the sea lanes).
 */
function growthHtml(w: World, port: PortState): string {
  const o = rankOutlook(port);
  const top = o.rank >= RANK_MAX;
  const row = (ok: boolean, label: string, val: string) => `<li class="${ok ? 'ok' : 'no'}"><i>${ok ? '✓' : '·'}</i><span>${label}</span><b>${val}</b></li>`;
  // a town a great fire has cost its rank says so (before the conditions it must meet again, and not between the
  // sentence that introduces them and the list); one that has won the rank back keeps a line of it for as long as
  // it holds that rank (calamity.ts)
  const fire = fireOf(port);
  let note = '';
  if (fire && mending(port)) {
    note = `<p class="note growth-fire">${t(SEATS[fire.rank] < 99 ? 'port.growth.fire.seat' : 'port.growth.fire', { day: dayOf(fire.t) + 1, was: t('rank.' + fire.rank) })}</p>`;
  } else if (fire && fire.back !== undefined && port.rank >= fire.rank) {
    note = `<p class="muted growth-fire">${t('port.growth.fireBack', { day: dayOf(fire.t) + 1, n: Math.max(1, Math.round((fire.back - fire.t) / 24)) })}</p>`;
  }
  // (the timber a burnt town builds again with: a fifth condition, for as long as it is winning its rank back)
  const asked = timberAsked(port);
  const wood = fire && mending(port) && asked !== null ? { of: asked, left: timberOwed(port)?.left ?? 0 } : null;
  if (fire && mending(port) && reliefGifts(port) > 0 && !peopleBack(port)) note += `<p class="note growth-relief">${t('port.growth.relief', { n: reliefGifts(port), pct: Math.round((relief(port) - 1) * 100) })}</p>`;
  let out = note + `<p class="growth-now">${t('port.growth.now', { rank: t('rank.' + o.rank) })}${top ? '' : ' ' + t('port.growth.next', { rank: t('rank.' + (o.rank + 1)) })}</p>`;
  if (!top) {
    out += `<ul class="checks">
      ${row(o.full, t('port.growth.pop'), `${fmt(Math.round(port.pop * 100))} / ${fmt(Math.round(o.needPop * 100))}`)}
      ${row(o.well, t('port.growth.well'), `${Math.round(port.prosperity * 100)} · ${Math.round(port.unrest * 100)}`)}
      ${row(o.built, t('port.growth.works'), `${port.works.toFixed(1)} / ${o.needWorks.toFixed(1)}`)}
      ${row(o.busy, t('port.growth.trade'), `${fmt(Math.round(o.trade))} / ${fmt(Math.round(o.needTrade))}`)}
      ${wood ? row(o.rebuilt, t('port.growth.timber'), `${fmt(Math.floor(wood.of - wood.left))} / ${fmt(Math.round(wood.of))}`) : ''}
    </ul>`;
    // (what the timber is for and where it comes from: only while there is some still to go in — calamity.ts)
    if (wood && !o.rebuilt) out += `<p class="hint growth-timber">${tx('port.growth.timber.note', { good: 'timber', of: Math.round(wood.of) })}</p>`;
    const ready = o.full && o.well && o.built && o.busy && o.rebuilt;
    if (ready) {
      const seat = seatFor(w, port);
      if (port.rise >= 1 && !seat.free) out += `<p class="note">${seat.rival ? tx('port.growth.rival', { rival: seat.rival.id, rank: t('rank.' + (o.rank + 1)) }) : t('port.growth.noSeat', { rank: t('rank.' + (o.rank + 1)) })}</p>`;
      else out += `<div class="bar-row"><span>${t('port.growth.rising')}</span>${meter(Math.max(0, port.rise), 'gold')}<b>${t('port.growth.days', { n: Math.max(1, Math.ceil((1 - Math.max(0, port.rise)) * riseDays(o.rank))) })}</b></div>`;
    }
  }
  if (o.sinking) out += `<div class="bar-row"><span>${t('port.growth.sinking')}</span>${meter(Math.max(0, -port.rise), 'bad')}<b></b></div>`;
  const crafts = Object.keys(port.crafts) as GoodId[];
  if (crafts.length) out += `<p class="growth-line"><span>${t('port.growth.crafts')}</span> ${crafts.map((g) => goodChip(g)).join(' ')}</p>`;
  // the larder: a town takes newcomers in only as its thinnest staple allows (economy.ts, GROWTH)
  const thin = thinnestStaple(w, port);
  const room = larderRoom(thin.days);
  const state = room >= 1 ? 'full' : room > 0 ? 'thin' : 'bare';
  out += `<p class="growth-line"><span>${t('port.growth.larder')}</span> <b class="larder-${state}">${t('port.growth.larder.' + state, { good: goodChip(thin.good), n: thin.days >= 30 ? '30+' : daysOf(thin.days) })}</b></p>`;
  const land = port.land > 1.12 ? 'rich' : port.land < 0.9 ? 'lean' : 'fair';
  out += `<p class="growth-line"><span>${t('port.growth.land')}</span> <b class="land-${land}">${t('port.growth.land.' + land)}</b></p>`;
  return out;
}

/**
 * What kind of place a harbour is today, in the words its own panel uses: its rank as it stands (a town that has
 * grown into a city is a city), an empty shore, or — for the hidden haven — what it is. The tip over a harbour on
 * the map used to say what the place was when the world began ("great port" over a town its panel called a city).
 */
export function portKind(w: World, portId: string): string {
  const port = w.ports[portId];
  const def = PORT[portId];
  if (!port || !def) return '';
  return port.vacant ? t('port.vacant.kicker') : def.hidden ? t('portkind.' + def.kind) : rankLabel(port.rank, def.kind);
}

/**
 * How many days a harbour's stock of a good lasts at what it eats NOW. (`port.cover` is the same count as it stood
 * at the last dawn: the panel used to print the larder from the one and the market from the other, and a town was
 * said to have 1.6, 2.5 and "3" days of grain within one scroll.)
 */
export function coverNow(w: World, port: PortState, g: GoodId): number {
  // (a town building again after a great fire also saws timber off the shelf every day: by what its people burn alone
  //  the panel said "8.0 days" of a shelf the builders would empty in one)
  const cons = consRate(w, port, g) + (g === 'timber' ? mendDraw(port) : 0);
  return cons > 0.01 ? port.stock[g] / cons : 30;
}
/** a count of days as the panel writes it: tenths while there are fewer than ten, whole days from there */
export const daysOf = (days: number) => (days >= 10 ? String(Math.round(days)) : days.toFixed(1));

/** how long an order still stands, in words */
export const orderEnds = (w: World, o: PortOrder): string => {
  // (the nearest whole day while there are two or more of them, then hours; the last hour and a half is "very soon".
  //  The nearest, not the days gone by in full: a festival cried "in 5 days" read "4 days" six minutes later.)
  const h = Math.max(0, o.endT - w.t);
  return h >= 48 ? t('port.order.days', { n: Math.round(h / 24) }) : h >= 1.5 ? t('port.order.hours', { n: Math.round(h) }) : t('port.order.soon');
};

/** how long until a festival `hours` away, counted the way an order's deadline is (`orderEnds`: the nearest whole
 *  day while two or more are left, then hours) — the two stand on one card, and the order ends when the festival begins */
export const feastWhen = (hours: number) =>
  hours >= 48 ? t('port.status.feastSoon', { n: Math.round(hours / 24) }) : hours >= 1.5 ? t('port.status.feastHours', { n: Math.round(hours) }) : t('port.status.feastVerySoon');

/** the order a harbour has cried, laid open: what for, how much, how much of it is still to be had, until when ('' if none stands) */
export function portOrderHtml(w: World, portId: string): string {
  const o = orderAt(w, portId);
  if (!o) return '';
  const per = perCrate(o);
  const feast = o.why === 'feast';
  const fire = o.why === 'fire';
  let out = `<p class="order-what">${tx(feast ? 'port.order.what.feast' : fire ? 'port.order.what.fire' : 'port.order.what', { good: o.good, qty: o.qty, gold: Math.round(o.bounty) })}</p>`;
  out += `<div class="bar-row"><span>${t('port.order.bar')}</span>${meter(o.qty > 0 ? o.filled / o.qty : 0, 'gold')}<b>${t('port.order.left', { left: fmt(Math.round(leftOf(o))) })}</b></div>`;
  out += `<p class="order-per">${t('port.order.per', { per: fmt(per) })} <b>${orderEnds(w, o)}</b></p>`;
  out += `<p class="hint">${feast ? t('port.order.hint.feast', { days: FEAST.ahead }) : fire ? t('port.order.hint.fire') : t('port.order.hint')}</p>`;
  return out;
}

function portInspector(w: World, id: string, ui: FleetUi): string {
  const def = PORT[id];
  const port = w.ports[id];
  const col = def.homeFaction ? FACTION[def.homeFaction].color : '#e8c27a';
  let out = `<header class="insp-head" style="--fc:${col}">
    <div class="insp-portrait">${portEmblem(def.kind, col, 84)}</div>
    <div class="insp-id">
      <div class="kicker">${portKind(w, id)}${def.homeFaction ? ' · ' + ent('faction', def.homeFaction) : ''}</div>
      <h2>${esc(L(def.name))}</h2>
      <div class="sub"><i>${esc(L(def.epithet))}</i></div>
    </div>
  </header>
  ${port.vacant ? '' : `<p class="blurb">${esc(L(def.blurb))}</p>`}
  <div class="insp-actions"><button class="chip-btn" data-act="locate">${ICON.target}${t('ui.locate')}</button>${def.hidden || port.vacant ? '' : portStatusChips(w, id)}</div>`;

  if (port.vacant) {
    // an empty shore: say plainly what would bring people here, and how near that is
    const so = settleOutlook(w, id);
    out += `<p class="note">${t('port.vacant.note')}</p>`;
    let body = `<ul class="checks">${so.mothers.map((m) => `<li class="${m.ready ? 'ok' : 'no'}"><i>${m.ready ? '✓' : '·'}</i><span>${ent('port', m.id)}</span><b>${t(m.ready ? 'port.vacant.ready' : 'port.vacant.notReady')}</b></li>`).join('')}</ul>`;
    body += `<div class="bar-row"><span>${t('port.vacant.progress')}</span>${meter(so.progress, 'gold')}<b>${so.progress >= 1 ? '✓' : t('port.growth.days', { n: so.daysLeft })}</b></div>`;
    if (so.wait > 0) body += `<p class="note">${t('port.vacant.wait', { n: so.wait })}</p>`;
    body += `<p class="muted">${t('port.vacant.hint')}</p>`;
    out += blk(t('port.vacant.mothers'), body);
    out += blk(t('port.vacant.offers'), `<p class="growth-line">${Object.keys(def.produces).map((g) => goodChip(g)).join(' ')}</p>`);
    return out;
  }

  const here = w.ships.filter((s) => s.alive && s.state === 'docked' && s.portId === id);
  const bound = w.ships.filter((s) => s.alive && s.state !== 'docked' && s.destPortId === id);
  // (the block is headed "in harbour now": the list under it needs no second heading that says the same)
  const shipsBlk = (here.length ? `<div class="ent-list">${here.map((s) => ent('ship', s.id)).join('')}</div>` : `<p class="muted">${t('port.inHarbour.none')}</p>`) + (bound.length ? `<h5>${t('port.bound')}</h5><div class="ent-list">${bound.map((s) => ent('ship', s.id)).join('')}</div>` : '');

  if (def.hidden) {
    out += `<p class="note">${t('port.hidden')}</p>`;
    out += blk(t('port.inHarbour'), shipsBlk);
    out += blk(t('port.events'), logHtml(w, port.log, 8));
    return out;
  }

  out += blk(t('port.state'), `<div class="stats">
      <div class="stat"><span>${t('port.pop')}</span><b>${fmt(Math.round(port.pop * 100))}</b></div>
      <div class="stat"><span>${t('port.works')}</span><b>${port.works.toFixed(1)}</b></div>
      <div class="stat"><span>${t('port.tariff')}</span><b>${Math.round(port.tariff * 100)}%</b></div>
      <div class="stat"><span>${t('alm.col.trade')}</span><b>${fmt(avg(port.history.trade.slice(-7)))}</b></div>
    </div>
    <div class="bar-row"><span>${t('port.prosperity')}</span>${meter(port.prosperity, 'gold')}<b>${Math.round(port.prosperity * 100)}</b></div>
    <div class="bar-row"><span>${t('port.unrest')}</span>${meter(port.unrest, port.unrest > 0.5 ? 'bad' : 'warn')}<b>${Math.round(port.unrest * 100)}</b></div>
    <div class="spark-row">${spark(port.history.prosperity, 250, 30, col)}</div>`);

  const order = portOrderHtml(w, id);
  if (order) out += blk(t('port.order'), order, 'blk-order');
  out += blk(t('insp.deeds'), `<div class="deeds">${(['invest', 'relief', 'festival'] as DeedId[]).map((d) => deedBtn(w, d, id)).join('')}</div>`, 'blk-deeds');
  const fleet = portFleetHtml(w, id, ui);
  if (fleet) out += blk(t('own.port'), fleet, 'blk-orders');
  out += blk(t('port.growth'), growthHtml(w, port) + (port.foundedT !== undefined && port.mother ? `<p class="muted">${tx('port.founded', { mother: port.mother, day: Math.floor(port.foundedT / 24) + 1 })}</p>` : ''));

  // --- why
  const needs = portNeeds(port);
  const why: string[] = [];
  for (const inc of w.incidents) {
    if (inc.portId !== id) continue;
    if (inc.kind === 'blight') why.push(tx('port.why.blight', { good: inc.good! }));
    if (inc.kind === 'bounty') why.push(tx('port.why.bounty', { good: inc.good! }));
    if (inc.kind === 'unrest') why.push(t('port.why.unrest'));
  }
  if (rebuilding(w, port)) why.push(t('port.why.fire', { day: dayOf(fireOf(port)!.t) + 1 }));
  const owed = timberOwed(port);
  if (owed) why.push(tx('port.why.timber', { good: 'timber', left: Math.ceil(owed.left) }));
  if (port.festivalUntil > w.t) why.push(t('port.why.festival'));
  if (feastIn(w, port) !== null) why.push(t('port.why.feastSoon'));
  for (const g of needs.scarce.slice(0, 2)) {
    const prod = prodRate(w, port, g);
    const cons = consRate(w, port, g);
    why.push(prod > 0.5 ? tx('port.why.scarceProd', { good: g, prod: prod.toFixed(1) }) : tx('port.why.scarceNoProd', { good: g, cons: cons.toFixed(1), cover: daysOf(coverNow(w, port, g)) }));
  }
  for (const g of needs.plenty.slice(0, 2)) why.push(tx('port.why.plenty', { good: g, prod: prodRate(w, port, g).toFixed(1), cons: consRate(w, port, g).toFixed(1) }));
  if (!why.length) why.push(t('port.why.balanced'));

  // --- market
  let rows = '';
  for (const g of GOODS) {
    const r = port.price[g.id] / g.basePrice;
    const prod = makes(port, g.id) > 0 ? prodRate(w, port, g.id) : 0;
    const cons = CONS_BASE[id][g.id] > 0 ? consRate(w, port, g.id) : 0;
    if (prod === 0 && cons < 0.05) continue;
    rows += `<tr class="tone-${priceTone(r)}"><td class="g">${goodIcon(g.id)}<span>${esc(L(g.name))}</span></td><td class="p"><b>${fmt(port.price[g.id])}</b><small>${r >= 1 ? '+' : ''}${Math.round((r - 1) * 100)}%</small></td><td class="sp">${spark(port.history.price[g.id].slice(-30), 56, 18, 'currentColor', false)}</td><td class="st">${fmt(Math.round(port.stock[g.id]))}<small>${coverNow(w, port, g.id) >= 29 ? '∞' : daysOf(coverNow(w, port, g.id)) + t('ui.daysShort')}</small></td><td class="fl">${prod ? `<span class="pos">+${prod.toFixed(1)}</span>` : ''}${cons ? `<span class="neg">−${cons.toFixed(1)}</span>` : ''}</td></tr>`;
  }
  out += blk(t('port.market'), `<table class="market"><thead><tr><th>${t('port.good')}</th><th>${t('port.price')}</th><th></th><th>${t('port.stock')}</th><th>${t('port.flow')}</th></tr></thead><tbody>${rows}</tbody></table><h5>${t('port.why')}</h5><ul class="reasons plain">${why.map((x) => `<li><span>${x}</span></li>`).join('')}</ul>`);

  out += blk(t('port.inHarbour'), shipsBlk);

  const standing = shownFactions(w).filter((f) => f.kind === 'merchant').map((f) => `<li><span>${ent('faction', f.id)}</span>${biMeter((port.standing[f.id] ?? 0) / 100)}<b title="${esc(t('port.dues'))}">${Math.round((f.player ? fleetDues(w, port) : tariffFor(port, f.id)) * 100)}%</b></li>`).join('');
  // the figure beside each house is the dues its ships pay here: the column says so, and the line under it how that comes about
  out += blk(t('port.standing'), `<div class="kv-head"><span>${t('port.welcome')}</span><b>${t('port.dues')}</b></div><ul class="kv">${standing}</ul><p class="hint">${t('port.standing.hint', { pct: Math.round(port.tariff * 100) })}</p>`);
  out += blk(t('port.events'), logHtml(w, port.log, 8));
  return out;
}

const avg = (a: number[]) => (a.length ? a.reduce((x, y) => x + y, 0) / a.length : 0);

export function dangerLevel(d: number): number {
  return d < 0.08 ? 0 : d < 0.25 ? 1 : d < 0.5 ? 2 : 3;
}

function waterInspector(w: World, id: string): string {
  const def = WATER[id];
  const wa = w.waters[id];
  const lvl = dangerLevel(wa.danger);
  let out = `<header class="insp-head water-head" style="--fc:#7fe3d0">
    <div class="insp-portrait"><div class="water-emblem lvl${lvl}">${ICON.wind}</div></div>
    <div class="insp-id">
      <div class="kicker">${t('app.reach')}</div>
      <h2>${esc(L(def.name))}</h2>
      <div class="sub"><i>${esc(L(def.blurb))}</i></div>
    </div>
  </header>`;
  const flags: string[] = [];
  const daysLeft = (x: number) => Math.max(1, Math.ceil((x - w.t) / 24));
  if (wa.fairWindUntil > w.t) flags.push(`<span class="flag good">${t('water.fair', { n: daysLeft(wa.fairWindUntil) })}</span>`);
  if (wa.illWindUntil > w.t) flags.push(`<span class="flag bad">${t('water.ill', { n: daysLeft(wa.illWindUntil) })}</span>`);
  if (wa.wardUntil > w.t) flags.push(`<span class="flag good">${ICON.shield}${t('water.ward', { n: daysLeft(wa.wardUntil) })}</span>`);
  const wx = weatherAt(w, def.center);
  if (wx.storm > 0.2) flags.push(`<span class="flag bad">${ICON.storm}${t('alm.weather.storm')}</span>`);
  else if (wx.fog > 0.2) flags.push(`<span class="flag warn">${ICON.fog}${t('alm.weather.fog')}</span>`);
  else if (wx.rain > 0.2) flags.push(`<span class="flag calm">${ICON.rain}${t('alm.weather.rain')}</span>`);
  out += `<div class="insp-actions"><button class="chip-btn" data-act="locate">${ICON.target}${t('ui.locate')}</button>${flags.join('')}</div>`;

  out += blk(t('water.danger'), `<div class="danger-gauge lvl${lvl}"><div class="dg-bar"><i style="width:${Math.round(wa.danger * 100)}%"></i></div><b>${t('water.danger.' + lvl)}</b></div>
    <h5>${t('water.incidents')}</h5><div class="spark-row">${bars(wa.history.length ? wa.history : [0], 250, 34)}</div><p class="note">${t('water.total', { n: wa.incidents })}</p>`);

  out += blk(t('insp.deeds'), `<div class="deeds">${(['fairwind', 'ward', 'illwind'] as DeedId[]).map((d) => deedBtn(w, d, id)).join('')}</div>`, 'blk-deeds');
  const here = w.ships.filter((s) => s.alive && s.state !== 'docked' && waterAt(s.pos.x, s.pos.y) === id);
  out += blk(t('water.here'), here.length ? `<ul class="here">${here.map((s) => `<li class="k-${s.kind}">${ent('ship', s.id)}<small>${tx(s.decision?.key ?? 'goal.none', s.decision?.params ?? {})}</small></li>`).join('')}</ul>` : `<p class="muted">${t('water.here.none')}</p>`);

  const lanes = Object.values(w.stats.lanes).filter((l) => (portPathWaters(l.from, l.to)[id] ?? 0) > 0.12).sort((a, b) => b.trips - a.trips).slice(0, 5);
  const maxT = Math.max(1, ...lanes.map((l) => l.trips));
  out += blk(t('water.lanes'), lanes.length ? `<ul class="kv">${lanes.map((l) => `<li><span>${ent('port', l.from)} → ${ent('port', l.to)} ${l.topGood ? goodIcon(l.topGood) : ''}</span>${meter(l.trips / maxT, l.raids > 0.5 ? 'bad' : 'gold')}<b>${l.trips.toFixed(1)}</b></li>`).join('')}</ul>` : `<p class="muted">${t('water.lanes.none')}</p>`);
  out += blk(t('water.events'), logHtml(w, wa.log, 8));
  return out;
}

/**
 * How two powers stand, as a level for the words and colours (rel.-3 … rel.2). Between two merchant houses "allied"
 * is a declared thing (sworn and lapsing, told in the chronicle: relations.ts), so the word follows the declaration
 * and not the number; between any others it is the number alone.
 */
export function standLevel(w: World, a: string, b: string): number {
  const lvl = relLevel(w.factions[a]?.relations[b] ?? 0);
  const houses = FACTION[a]?.kind === 'merchant' && FACTION[b]?.kind === 'merchant' && !FACTION[a].player && !FACTION[b].player;
  if (!houses) return lvl;
  return allied(w, a, b) ? 2 : Math.min(lvl, 1);
}

export function relLevel(v: number): number {
  return v <= -60 ? -3 : v <= -30 ? -2 : v <= -8 ? -1 : v < 15 ? 0 : v < 55 ? 1 : 2;
}

function factionInspector(w: World, id: string, ui: FleetUi): string {
  const f = FACTION[id];
  const fs = w.factions[id];
  let out = `<header class="insp-head" style="--fc:${f.color}">
    <div class="insp-portrait">${crestSvg(id, 88)}</div>
    <div class="insp-id">
      <div class="kicker">${f.player ? ownKicker(w) : `${t('fkind.' + f.kind)} · ${t('fac.home')}: ${ent('port', f.homePortId)}`}</div>
      <h2>${esc(factionName(id))}</h2>
      <div class="sub"><i>“${esc(L(f.motto))}”</i></div>
    </div>
  </header>
  <p class="blurb">${f.player && flagHouse(w) ? t('flag.blurb', { house: ent('faction', flagHouse(w)!) }) : esc(L(f.blurb))}</p>`;
  if (f.player) {
    // The player's own page is not a merchant house's: the fleet block already gives the purse, the ships and what
    // each is doing, so the house's "treasury · crews" and its list of crews are not said a second time. What the
    // house's blocks have beyond that is kept: how the worth of purse and ships together has gone.
    out += blk(t('own.fleet'), keeperHtml(w, ui), 'blk-orders');
    if (fs.worth.length > 1) out += blk(t('own.worth'), `<div class="spark-row">${spark(fs.worth, 250, 36, f.color)}<b>${fmt(fs.worth[fs.worth.length - 1])}</b></div>`);
  } else {
    out += houseBlocks(w, id);
  }
  out += relationsBlocks(w, id);
  return out;
}

const capFirst = (x: string) => x.charAt(0).toUpperCase() + x.slice(1);

/** the few words for a master in a list: name and temper ('' for a house that has none) */
export function masterChip(w: World, id: string): string {
  const m = masterOf(w, id);
  return m ? `${esc(L(m.name))} · ${t('fac.master.temper.' + temperOf(m.drive))}` : '';
}

/** who leads a house — name, face, years, temper and what it means — and the ships the house may keep (sim/master.ts) */
export function masterHtml(w: World, id: string): string {
  const m = masterOf(w, id);
  if (!m) return '';
  const f = FACTION[id];
  const age = masterAge(w, m);
  const years = yearsKept(w, m);
  const temper = temperOf(m.drive);
  // (the face is drawn as a captain's is: the brow is the master's drive)
  const face = portraitSvg({ name: m.name, title: m.name, portraitSeed: m.seed, age, traits: { bold: m.drive, greed: 0.5, cunning: 0.5, honor: 0.5, wander: 0.5 } }, id, 'merchant', 60);
  // (the ship he commanded can be opened while she is afloat — and says so if she has since been sold with her
  //  charter and flies another house's colours. A ship that is gone, or one an old save could not tie him to, is
  //  her name in plain words)
  const helm = m.shipId ? w.ships.find((s) => s.alive && s.id === m.shipId) : undefined;
  const whence = !m.ship ? t('fac.master.clerk')
    : !helm ? t('fac.master.captain', { helm: esc(L(m.ship)) })
    // (a ship that turned pirate was not sold to anybody: she is only her name, to be opened)
    : helm.factionId !== id && helm.kind === 'merchant' ? t('fac.master.captain.sold', { helm: ent('ship', helm.id), house: ent('faction', helm.factionId) })
    : t('fac.master.captain', { helm: ent('ship', helm.id) });
  let out = `<div class="master"><div class="master-face">${face}</div><div class="master-id"><b>${esc(L(m.name))}</b><small>${t(years > 1 ? 'fac.master.line' : years ? 'fac.master.line.one' : 'fac.master.line.new', { age, years })}</small><small>${whence}</small><span class="flag ${['', '', 'gold'][temper]}">${capFirst(t('fac.master.temper.' + temper))}</span></div></div>`;
  out += `<p>${t('fac.master.how.' + temper)}</p>`;
  // (whom this master would deal with as the four stand today: the rule turns on how far apart two masters lie,
  //  not on what each is called)
  if (MASTER.year) {
    const names = (ids: string[]) => ids.map((o) => ent('faction', o)).join(' · ');
    // (only what could really be done today: a house that holds every charter it will buy, a house with none left
    //  to sell and a chest too thin to pay are said as such — the windows used to speak of sales nobody could make)
    const d = dealsOf(w, id);
    const held = w.factions[id].charter;
    if (d.milder.length) {
      const key = d.full ? 'fac.master.buys.full' : !d.from.length ? 'fac.master.buys.bare' : d.poor ? 'fac.master.buys.poor' : 'fac.master.buys';
      out += `<p class="note">${t(key, { houses: names(d.full || !d.from.length ? d.milder : d.from), price: fmt(d.price), keep: fmt(MASTER.keep), charter: held })}</p>`;
    }
    if (d.keener.length) {
      const key = d.bare ? 'fac.master.sells.bare' : !d.to.length ? 'fac.master.sells.full' : 'fac.master.sells';
      out += `<p class="note">${t(key, { houses: names(d.bare || !d.to.length ? d.keener : d.to) })}</p>`;
    }
    if (!d.milder.length && !d.keener.length) out += `<p class="note">${t('fac.master.peers')}</p>`;
    // (and what no line above has said: a house with no keener master to sell to, or no milder one to buy from)
    if (held < 1 && !d.keener.length) out += `<p class="note">${t('fac.fleet.none')}</p>`;
    else if (held >= MASTER.most && !d.milder.length) out += `<p class="note">${t('fac.fleet.full', { charter: held })}</p>`;
  }
  out += `<div class="bar-row master-fleet"><span>${t('fac.fleet')}</span><b>${t('fac.fleet.line', { n: fleetOf(w, id), crews: f.crews, charter: w.factions[id].charter })}</b></div>`;
  const past = pastMasters(w, id);
  const year = MASTER.year || 96;
  if (past.length) out += `<h5>${t('fac.past')}</h5><ul class="former">${[...past].reverse().map((p) => `<li><span><b>${esc(L(p.name))}</b> · ${t('fac.master.temper.' + temperOf(p.drive))}</span><small>${p.from < 0 ? t('fac.past.row.first', { to: p.to + 1 }) : t('fac.past.row', { to: p.to + 1, years: Math.max(1, Math.floor((p.to - p.from) / year)) })}</small></li>`).join('')}</ul>`;
  if (MASTER.year) out += `<p class="note">${t('fac.master.rule', { most: MASTER.most, years: Math.floor(MASTER.from / year) + 1, price: fmt(MASTER.price), dearer: fmt(MASTER.dearer) })}</p>`;
  return out;
}

/** a house's wealth and its crews */
function houseBlocks(w: World, id: string): string {
  const f = FACTION[id];
  const fs = w.factions[id];
  const crews = w.ships.filter((s) => s.alive && s.factionId === id);
  let out = '';
  // (who leads the house, and the ships it may keep: sim/master.ts)
  if (masterHtml(w, id)) out += blk(t('fac.master'), masterHtml(w, id), 'blk-master');
  out += blk(t('fac.worth'), `<div class="stats"><div class="stat"><span>${t('fac.treasury')}</span><b>${fmt(fs.treasury)}</b></div><div class="stat"><span>${t('fac.afloat')}</span><b>${crews.length}</b></div></div><div class="spark-row">${spark(fs.worth, 250, 36, f.color)}</div>${fs.respawnAt.length ? `<p class="note">${t('fac.replacing', { n: fs.respawnAt.length })}</p>` : ''}`);
  out += blk(t('fac.crews'), `<ul class="here">${crews.map((s) => `<li class="k-${s.kind}">${ent('ship', s.id)}<small>${esc(L(s.captain.name))}${boughtOf(s) ? ` · <i class="bought">${t('fac.crews.bought')}</i>` : ''} · ${tx(s.decision?.key ?? 'goal.none', s.decision?.params ?? {})}</small></li>`).join('')}</ul>`);
  return out;
}

/** how a house (or the player's ships) stands with the others, and what has lately happened to it */
function relationsBlocks(w: World, id: string): string {
  const fs = w.factions[id];
  let out = '';
  const rel = shownFactions(w).filter((o) => o.id !== id).map((o) => {
    const v = fs.relations[o.id] ?? 0;
    const note = fs.relationNotes.find((n) => n.other === o.id);
    return `<li><span>${ent('faction', o.id)}</span>${biMeter(v / 100)}<b class="rel${standLevel(w, id, o.id)}">${t('rel.' + standLevel(w, id, o.id))}</b>${note ? `<small class="rel-note">${note.delta > 0 ? '▲' : '▼'} ${tx(note.key, note.params ?? {})} · ${t('ui.day', { n: note.day + 1 })}</small>` : ''}</li>`;
  }).join('');
  out += blk(t('fac.relations'), `<ul class="kv rel-list">${rel}</ul>`);
  out += blk(t('fac.events'), logHtml(w, fs.log, 8));
  return out;
}

export function inspectorHtml(w: World, sel: Selection, following: boolean, ui: FleetUi = newFleetUi()): string {
  if (!sel) return '';
  if (sel.kind === 'ship') {
    const s = w.ships.find((x) => x.id === sel.id);
    if (!s) {
      const g = w.graveyard.find((x) => x.id === sel.id);
      if (!g) return '';
      return `<header class="insp-head" style="--fc:${FACTION[g.factionId].color}"><div class="insp-id"><div class="kicker">${t('kind.' + g.kind)} · ${ent('faction', g.factionId)}</div><h2>${esc(L(g.name))}</h2><div class="sub">${esc(L(g.captain))}</div><div class="where">${t('alm.fate.' + g.fate)} · ${t('ui.day', { n: g.day + 1 })}</div></div></header>`;
    }
    return shipInspector(w, s, following, ui);
  }
  if (sel.kind === 'port') return w.ports[sel.id] ? portInspector(w, sel.id, ui) : '';
  if (sel.kind === 'water') return w.waters[sel.id] ? waterInspector(w, sel.id) : '';
  if (sel.kind === 'faction') return w.factions[sel.id] ? factionInspector(w, sel.id, ui) : '';
  return '';
}

export { goodChip };
