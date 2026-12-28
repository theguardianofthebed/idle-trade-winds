// The Almanac: the whole Reach at a glance — trade, crews, waters, houses,
// harbours and the full chronicle.
import { FACTION, FACTIONS, GOOD, GOODS, ISLANDS, PORT, PORTS, WATERS, WORLD_BOUNDS, openPorts, waterAt, OWN_FACTION } from '../sim/data';
import { portNeeds } from '../sim/economy';
import { portPath } from '../sim/nav';
import { allied, feuding } from '../sim/relations';
import { netWorth } from '../sim/world';
import type { ChronicleEvent, DaySummary, Ship, World } from '../sim/types';
import { bars, biMeter, meter, spark } from './charts';
import { gazetteFleetHtml } from './daybook';
import { ICON, goodIcon, iconFor } from './icons';
import { L, clock, dayLabel, dayOf, ent, esc, eventHtml, factionName, fmt, goodChip, t, tx } from './i18n';
import { dangerLevel, findEvent, masterChip, orderEnds, portStatusChips, rankLabel, standLevel, wantedChip } from './inspector';
import { feastCried } from '../sim/feast';
import { stillBuilding } from '../sim/calamity';
import { raidsOf } from '../sim/infamy';
import { leftOf } from '../sim/orders';
import { liveDecision, shownFactions } from './fleet';
import { ownKicker } from './flag';
import { crestSvg } from './portrait';
import { tieCtx, tieHtml, tieOf, tiesOf, type Tie } from './ties';

export type AlmTab = 'glance' | 'trade' | 'crews' | 'waters' | 'houses' | 'ports' | 'chronicle';
export const ALM_TABS: AlmTab[] = ['glance', 'trade', 'crews', 'waters', 'houses', 'ports', 'chronicle'];
export const TAGS = ['trade', 'piracy', 'weather', 'port', 'crew', 'faction', 'player'] as const;

export interface ChronFilter {
  tags: Set<string>; // empty = all
  notable: boolean;
  /** only what changed the sea (the almanac's chronicle): reaches back as far as the world remembers */
  grand?: boolean;
}

// (a ship of the player's counts its hours as of now, as its own panel does: fleet.ts)
const doing = (w: World, s: Ship) => { const d = s.own ? liveDecision(w, s) : s.decision; return tx(d?.key ?? 'goal.none', d?.params ?? {}); };
const avg = (a: number[]) => (a.length ? a.reduce((x, y) => x + y, 0) / a.length : 0);

// --- the chart ---------------------------------------------------------------

function blob(cx: number, cy: number, r: number, seed: number): string {
  const n = 14;
  let d = '';
  for (let i = 0; i < n; i++) {
    const a = (i / n) * Math.PI * 2;
    const k = 0.84 + 0.2 * Math.sin(seed * 1.7 + i * 2.3) * Math.cos(seed * 0.9 + i * 1.1);
    const x = cx + Math.cos(a) * r * k;
    const y = cy + Math.sin(a) * r * k;
    d += (i ? 'L' : 'M') + x.toFixed(0) + ' ' + y.toFixed(0);
  }
  return d + 'Z';
}

export function chartSvg(w: World, sel: { kind: string; id: string } | null): string {
  const B = WORLD_BOUNDS;
  const vb = `${B.minX} ${B.minY} ${B.maxX - B.minX} ${B.maxY - B.minY}`;
  let s = `<svg class="chart" viewBox="${vb}" preserveAspectRatio="xMidYMid meet">`;
  // peril halos
  for (const wd of WATERS) {
    const d = w.waters[wd.id].danger;
    if (d > 0.06) s += `<circle class="halo" cx="${wd.center.x}" cy="${wd.center.y}" r="${150 + d * 120}" opacity="${Math.min(0.55, 0.12 + d * 0.5).toFixed(2)}"/>`;
    s += `<text class="wname" x="${wd.center.x}" y="${wd.center.y}" data-sel="water:${wd.id}">${esc(L(wd.name))}</text>`;
  }
  // weather
  for (const c of w.cells) s += `<circle class="wx wx-${c.kind}" cx="${c.pos.x.toFixed(0)}" cy="${c.pos.y.toFixed(0)}" r="${c.radius.toFixed(0)}" opacity="${(0.15 + c.intensity * 0.25).toFixed(2)}"/>`;
  // lanes (merge both directions)
  const merged = new Map<string, { a: string; b: string; trips: number; raids: number }>();
  for (const l of Object.values(w.stats.lanes)) {
    if (l.trips < 0.3) continue;
    const k = l.from < l.to ? l.from + '|' + l.to : l.to + '|' + l.from;
    const m = merged.get(k) ?? { a: l.from, b: l.to, trips: 0, raids: 0 };
    m.trips += l.trips;
    m.raids += l.raids;
    merged.set(k, m);
  }
  const maxT = Math.max(2, ...[...merged.values()].map((m) => m.trips));
  for (const m of merged.values()) {
    const pts = portPath(m.a, m.b).pts;
    if (pts.length < 2) continue;
    const d = pts.map((p, i) => (i ? 'L' : 'M') + p.x.toFixed(0) + ' ' + p.y.toFixed(0)).join('');
    const k = m.trips / maxT;
    const hot = m.raids / Math.max(1, m.trips) > 0.12;
    s += `<path class="lane ${hot ? 'hot' : ''}" d="${d}" stroke-width="${(2 + k * 11).toFixed(1)}" opacity="${(0.25 + k * 0.6).toFixed(2)}"/>`;
  }
  // islands
  for (const isl of ISLANDS) s += `<path class="isle b-${isl.biome}" d="${blob(isl.center.x, isl.center.y, isl.radius, isl.seed)}"/>`;
  // ships
  for (const sh of w.ships) {
    if (!sh.alive || sh.state === 'docked') continue;
    const on = sel && sel.kind === 'ship' && sel.id === sh.id;
    const hd = (sh.heading * 180) / Math.PI;
    s += `<g class="cship k-${sh.kind} ${on ? 'on' : ''}" data-sel="ship:${sh.id}" transform="translate(${sh.pos.x.toFixed(0)} ${sh.pos.y.toFixed(0)}) rotate(${hd.toFixed(0)})"><circle r="26" class="hit"/><path d="M16 0L-10 -8L-5 0L-10 8Z" fill="${sh.kind === 'merchant' ? FACTION[sh.factionId].color : ''}"/></g>`;
  }
  // ports
  for (const p of PORTS) {
    const st = w.ports[p.id];
    const on = sel && sel.kind === 'port' && sel.id === p.id;
    if (st.vacant) {
      // an empty shore: a faint ring, so that a curious watcher can ask what it is
      s += `<g class="cport vacant ${on ? 'on' : ''}" data-sel="port:${p.id}" transform="translate(${p.town.x.toFixed(0)} ${p.town.y.toFixed(0)})"><circle r="24" class="hit"/><circle r="8" fill="none" stroke="#f3e3bd" stroke-opacity="${on ? 0.9 : 0.45}" stroke-width="2.5" stroke-dasharray="5 5"/></g>`;
      continue;
    }
    const needs = p.hidden ? { scarce: [] } : portNeeds(st);
    const r = p.kind === 'capital' ? 20 : p.kind === 'major' ? 16 : p.kind === 'minor' ? 13 : 11;
    const col = p.homeFaction ? FACTION[p.homeFaction].color : '#f3e3bd';
    s += `<g class="cport pk-${p.kind} ${on ? 'on' : ''} ${needs.scarce.length ? 'needy' : ''}" data-sel="port:${p.id}" transform="translate(${p.town.x.toFixed(0)} ${p.town.y.toFixed(0)})"><circle r="${r + 16}" class="hit"/><circle r="${r}" fill="${col}"/>${st.festivalUntil > w.t ? `<circle r="${r + 9}" class="fest"/>` : ''}<text y="${-r - 12}">${esc(L(p.name))}</text></g>`;
  }
  return s + '</svg>';
}

// --- tabs ----------------------------------------------------------------------

function tile(label: string, a: number, b: number, c: number, tone = ''): string {
  return `<div class="tile ${tone}"><span class="tile-l">${label}</span><b>${fmt(a)}</b><small>${t('alm.yesterday')} ${fmt(b)} · ${t('alm.week')} ${fmt(c)}</small></div>`;
}

export function headlineRow(e: ChronicleEvent, withDay = true, tie: Tie | null = null): string {
  return `<li class="log-row w${e.weight}${tie ? ' near' : ''}" data-ev="${e.id}"><span class="log-ico tag-${e.tag}">${iconFor(e.type, e.tag)}</span>${withDay ? `<span class="log-day">${dayLabel(e.t)}</span>` : `<span class="log-day">${clock(e.t)}</span>`}<span class="log-txt">${eventHtml(e)}${tieHtml(tie)}</span></li>`;
}

export function superlatives(w: World): string {
  const alive = w.ships.filter((s) => s.alive);
  const out: string[] = [];
  const card = (label: string, body: string, tone = '') => `<div class="sup ${tone}"><span class="sup-l">${label}</span><div class="sup-b">${body}</div></div>`;
  const rich = alive.filter((s) => s.kind === 'merchant').sort((a, b) => b.stats.profit - a.stats.profit)[0];
  if (rich) out.push(card(t('alm.richest'), `${ent('ship', rich.id)}<small>${fmt(rich.stats.profit)} ${t('ui.gold')}</small>`));
  const lane = Object.values(w.stats.lanes).sort((a, b) => b.trips - a.trips)[0];
  if (lane && lane.trips > 0.5) out.push(card(t('alm.busiest'), `${ent('port', lane.from)} → ${ent('port', lane.to)}<small>${lane.topGood ? goodIcon(lane.topGood) + esc(L(GOOD[lane.topGood].name)) : ''}</small>`));
  const water = WATERS.map((x) => w.waters[x.id]).sort((a, b) => b.danger - a.danger)[0];
  out.push(card(t('alm.deadliest'), water.danger > 0.2 ? `${ent('water', water.id)}<small>${t('water.danger.' + dangerLevel(water.danger))}</small>` : `<small>${t('alm.calmSea')}</small>`, water.danger > 0.2 ? 'bad' : ''));
  let worst: { id: string; g: string; cover: number } | null = null;
  for (const p of openPorts(w)) {
    const st = w.ports[p.id];
    for (const g of ['grain', 'fish'] as const) if (!worst || st.cover[g] < worst.cover) worst = { id: p.id, g, cover: st.cover[g] };
  }
  out.push(card(t('alm.hungriest'), worst && worst.cover < 4 ? `${ent('port', worst.id)}<small>${goodIcon(worst.g as 'grain')}${worst.cover.toFixed(1)}${t('ui.daysShort')}</small>` : `<small>${t('alm.allFed')}</small>`, worst && worst.cover < 2 ? 'bad' : ''));
  const feared = alive.filter((s) => s.kind === 'pirate').sort((a, b) => b.stats.loot - a.stats.loot)[0];
  if (feared && feared.stats.loot > 0) out.push(card(t('alm.feared'), `${ent('ship', feared.id)}<small>${fmt(feared.stats.loot)} ${t('ui.gold')}</small>`, 'bad'));
  return `<div class="sups">${out.join('')}</div>`;
}

/** "How is the sea today?" — a handful of plain sentences written from the state of the world. */
export function seaBrief(w: World): string {
  const lines: { ico: string; tone: string; html: string }[] = [];
  const add = (ico: string, html: string, tone = '') => lines.push({ ico, tone, html });
  const alive = w.ships.filter((s) => s.alive);
  const ports = openPorts(w).map((p) => w.ports[p.id]);

  // --- troubles ashore
  const lean = w.incidents.find((i) => i.kind === 'blight' && i.group !== undefined);
  const troubles: string[] = [];
  for (const p of ports) {
    const here = w.incidents.filter((i) => i.portId === p.id);
    const what: string[] = [];
    if (here.some((i) => i.kind === 'unrest')) what.push(t('port.status.unrest'));
    if (stillBuilding(w, p)) what.push(t('port.status.fire'));
    for (const i of here) {
      if (i.kind === 'shortage') what.push(t('port.status.shortage', { good: L(GOOD[i.good!].name) }));
      else if (i.kind === 'blight' && i.group === undefined) what.push(t('port.status.blight', { good: L(GOOD[i.good!].name) }));
    }
    if (what.length) troubles.push(`${ent('port', p.id)} <small>(${esc(what.join(', '))})</small>`);
  }
  const unrestN = w.incidents.filter((i) => i.kind === 'unrest').length;
  const maxDanger = Math.max(...WATERS.map((x) => w.waters[x.id].danger));
  const score = unrestN * 2 + troubles.length + (lean ? 2 : 0) + Math.max(0, dangerLevel(maxDanger) - 1);
  const mood = score >= 5 ? 'troubled' : score >= 2 ? 'uneasy' : 'calm';
  add(ICON.wind ?? '', t('brief.mood.' + mood), mood === 'troubled' ? 'bad' : mood === 'uneasy' ? 'warn' : 'good');

  // --- trade
  const days = w.stats.days;
  if (days.length >= 2) {
    const recent = avg(days.slice(-3).map((d) => d.trades));
    const base = avg(days.slice(-14).map((d) => d.trades));
    const pace = recent > base * 1.15 ? 'brisk' : recent < base * 0.85 ? 'slack' : 'steady';
    const lane = Object.values(w.stats.lanes).sort((a, b) => b.trips - a.trips)[0];
    let html = t('brief.trade.' + pace, { n: fmt(recent) });
    if (lane && lane.trips > 0.5) html += ' ' + t('brief.lane', { from: ent('port', lane.from), to: ent('port', lane.to), good: lane.topGood ? goodIcon(lane.topGood) + esc(L(GOOD[lane.topGood].name)) : '—' });
    add(ICON.trade ?? '', html);
  }

  // --- the widest gap on the price board: where a cargo is worth carrying
  let gap: { g: (typeof GOODS)[number]; lo: string; hi: string; a: number; b: number } | null = null;
  for (const g of GOODS) {
    let lo = ports[0], hi = ports[0];
    for (const p of ports) {
      if (p.price[g.id] < lo.price[g.id]) lo = p;
      if (p.price[g.id] > hi.price[g.id]) hi = p;
    }
    const spread = (hi.price[g.id] - lo.price[g.id]) / g.basePrice;
    if (!gap || spread > (gap.b - gap.a) / gap.g.basePrice) gap = { g, lo: lo.id, hi: hi.id, a: lo.price[g.id], b: hi.price[g.id] };
  }
  if (gap && gap.b > gap.a * 1.4) add(ICON.coin ?? ICON.trade ?? '', t('brief.gap', { good: goodIcon(gap.g.id) + esc(L(gap.g.name)), lo: fmt(Math.round(gap.a)), cheap: ent('port', gap.lo), hi: fmt(Math.round(gap.b)), dear: ent('port', gap.hi) }));

  // --- hunger and hardship
  if (lean) add(ICON.port ?? '', t('brief.lean', { good: goodIcon(lean.good!) + esc(L(GOOD[lean.good!].name)), days: Math.max(1, Math.ceil((lean.endT - w.t) / 24)) }), 'bad');
  if (troubles.length) add(ICON.port ?? '', t('brief.troubles', { list: troubles.slice(0, 4).join(', ') }) + (troubles.length > 4 ? ' …' : ''), 'warn');
  const feasts = ports.filter((p) => p.festivalUntil > w.t);
  if (feasts.length) add(ICON.port ?? '', t('brief.festival', { list: feasts.map((p) => ent('port', p.id)).join(', ') }), 'good');
  const soon = ports.filter((p) => feastCried(p));
  if (soon.length) add(ICON.lantern ?? '', t('brief.feastSoon', { list: soon.map((p) => ent('port', p.id)).join(', ') }), 'good');

  // --- danger at sea
  const pirates = alive.filter((s) => s.kind === 'pirate').length;
  const wardens = alive.filter((s) => s.kind === 'warden').length;
  const worst = WATERS.map((x) => w.waters[x.id]).sort((a, b) => b.danger - a.danger)[0];
  if (worst.danger > 0.2) add(ICON.piracy ?? '', t('brief.danger', { water: ent('water', worst.id), level: t('water.danger.' + dangerLevel(worst.danger)), pirates, wardens }), worst.danger > 0.5 ? 'bad' : 'warn');
  else add(ICON.piracy ?? '', t('brief.safe', { pirates, wardens }));

  // --- weather
  const storm = w.cells.find((c) => c.kind === 'storm' && c.name);
  if (storm) add(ICON.weather ?? '', t('brief.storm', { storm: esc(L(storm.name)), water: ent('water', waterAt(storm.pos.x, storm.pos.y)) }), 'warn');

  // --- the houses
  const houses = FACTIONS.filter((f) => f.kind === 'merchant' && !f.player).map((f) => ({ f, worth: w.factions[f.id].worth })).filter((x) => x.worth.length > 0);
  if (houses.length) {
    const top = houses.sort((a, b) => b.worth[b.worth.length - 1] - a.worth[a.worth.length - 1])[0];
    const now = top.worth[top.worth.length - 1];
    const before = top.worth[Math.max(0, top.worth.length - 8)];
    const trend = now > before * 1.05 ? 'up' : now < before * 0.95 ? 'down' : 'flat';
    let html = t('brief.house.' + trend, { faction: ent('faction', top.f.id), gold: fmt(now) });
    let feud: { a: string; b: string; r: number } | null = null;
    for (const a of FACTIONS) for (const b of FACTIONS) {
      if (a.id >= b.id || a.kind !== 'merchant' || b.kind !== 'merchant' || a.player || b.player) continue;
      const r = w.factions[a.id].relations[b.id] ?? 0;
      if (r < -35 && (!feud || r < feud.r)) feud = { a: a.id, b: b.id, r };
    }
    if (feud) html += ' ' + t('brief.feud', { a: ent('faction', feud.a), b: ent('faction', feud.b) });
    add(ICON.faction ?? '', html);
  }

  return `<section class="card brief"><h3>${t('brief.title')}</h3><ul>${lines.map((l) => `<li class="${l.tone}"><span class="brief-ico">${l.ico}</span><span>${l.html}</span></li>`).join('')}</ul></section>`;
}

function glanceTab(w: World, sel: { kind: string; id: string } | null): string {
  const today = w.stats.today;
  const y = w.stats.days[w.stats.days.length - 1];
  const wk = w.stats.days.slice(-7);
  let out = `<div class="tiles">
    ${tile(t('alm.voyages'), today.trades, y?.trades ?? 0, avg(wk.map((d) => d.trades)))}
    ${tile(t('alm.value'), today.tradeValue, y?.tradeValue ?? 0, avg(wk.map((d) => d.tradeValue)))}
    ${tile(t('alm.raids'), today.raids, y?.raids ?? 0, avg(wk.map((d) => d.raids)), 'bad')}
    ${tile(t('alm.lost'), today.sunk, y?.sunk ?? 0, avg(wk.map((d) => d.sunk)), 'bad')}
  </div>`;
  out += superlatives(w);
  const heads: ChronicleEvent[] = [];
  const near = tieCtx(w);
  for (let i = w.chronicle.length - 1; i >= 0 && heads.length < 12; i--) if (w.chronicle[i].weight >= 2 && w.chronicle[i].type !== 'ev.petition') heads.push(w.chronicle[i]);
  out += `<div class="glance-grid">
    <section class="card"><h3>${t('alm.map')}</h3><div class="chart-wrap">${chartSvg(w, sel)}</div><p class="hint">${t('alm.map.hint')}</p></section>
    <div class="glance-side">${seaBrief(w)}<section class="card"><h3>${t('alm.headlines')}</h3>${heads.length ? `<ul class="log big">${heads.map((e) => headlineRow(e, true, tieOf(w, e, near))).join('')}</ul>` : `<p class="muted">${t('ui.noEvents')}</p>`}</section></div>
  </div>
  <p class="totals">${t('alm.totals', { trades: fmt(w.stats.totals.trades), raids: fmt(w.stats.totals.raids), sunk: fmt(w.stats.totals.sunk), captures: fmt(w.stats.totals.captures) })}</p>`;
  return out;
}

function priceCell(r: number): string {
  // teal = cheap, amber = dear
  const k = Math.max(-1, Math.min(1, Math.log(r) / Math.log(2.4)));
  const a = Math.abs(k);
  const col = k < 0 ? `rgba(110, 220, 200, ${(a * 0.6).toFixed(2)})` : `rgba(255, 170, 80, ${(a * 0.7).toFixed(2)})`;
  return col;
}

function tradeTab(w: World): string {
  let head = `<th></th>`;
  for (const p of openPorts(w)) head += `<th data-sel="port:${p.id}" class="vhead"><span>${esc(L(p.name))}</span></th>`;
  let rows = '';
  for (const g of GOODS) {
    rows += `<tr><td class="g">${goodIcon(g.id)}<span>${esc(L(g.name))}</span></td>`;
    for (const p of openPorts(w)) {
      const st = w.ports[p.id];
      const r = st.price[g.id] / g.basePrice;
      const makes = (p.produces[g.id] ?? 0) > 0;
      rows += `<td class="pc ${makes ? 'makes' : ''}" style="background:${priceCell(r)}" data-sel="port:${p.id}" title="${esc(L(p.name))} · ${esc(L(g.name))}: ${Math.round(st.price[g.id])} (${r >= 1 ? '+' : ''}${Math.round((r - 1) * 100)}%)">${Math.round(st.price[g.id])}</td>`;
    }
    rows += `</tr>`;
  }
  let out = `<section class="card"><h3>${t('alm.priceMatrix')}</h3><p class="hint">${t('alm.priceMatrix.hint')}</p><div class="scroll-x"><table class="matrix"><thead><tr>${head}</tr></thead><tbody>${rows}</tbody></table></div></section>`;

  // --- the orders that stand: who wants what, what is left of the bounty, until when, and which ships are bound there
  const orders = w.orders.slice().sort((a, b) => a.endT - b.endT);
  out += `<section class="card"><h3>${t('alm.orders')} <em>${orders.length}</em></h3>` + (orders.length
    ? `<table class="tbl"><thead><tr><th>${t('alm.orders.port')}</th><th>${t('alm.orders.good')}</th><th class="num">${t('alm.orders.left')}</th><th class="num">${t('alm.orders.gold')}</th><th>${t('alm.orders.ends')}</th><th>${t('alm.orders.bound')}</th></tr></thead><tbody>${orders.map((o) => {
      const bound = w.ships.filter((s) => s.alive && s.kind === 'merchant' && s.state !== 'docked' && s.destPortId === o.portId && (s.cargo[o.good] ?? 0) >= 1);
      return `<tr data-sel="port:${o.portId}"><td>${ent('port', o.portId)}</td><td>${goodChip(o.good)}${o.why === 'feast' ? ` <span class="feast-mark" title="${esc(t('alm.orders.feast'))}">${ICON.lantern}${esc(t('alm.orders.feast'))}</span>` : o.why === 'fire' ? ` <span class="feast-mark">${esc(t('alm.orders.fire'))}</span>` : ''}</td><td class="num">${fmt(Math.round(leftOf(o)))} / ${fmt(o.qty)}</td><td class="num pos">${fmt(Math.round(o.purse))}</td><td>${orderEnds(w, o)}</td><td>${bound.length ? bound.map((s) => ent('ship', s.id)).join(', ') : '<span class="muted">—</span>'}</td></tr>`;
    }).join('')}</tbody></table><p class="hint">${t('alm.orders.hint')}</p>`
    : `<p class="muted">${t('alm.orders.none')}</p>`) + `</section>`;

  const lanes = Object.values(w.stats.lanes).filter((l) => l.trips > 0.4).sort((a, b) => b.trips - a.trips).slice(0, 14);
  const maxT = Math.max(1, ...lanes.map((l) => l.trips));
  out += `<div class="two"><section class="card"><h3>${t('alm.lanes')}</h3>` + (lanes.length ? `<table class="tbl"><thead><tr><th>${t('alm.lane')}</th><th>${t('alm.lane.cargo')}</th><th>${t('alm.lane.trips')}</th><th class="num">${t('alm.lane.profit')}</th><th class="num">${t('alm.lane.raids')}</th></tr></thead><tbody>${lanes.map((l) => `<tr><td>${ent('port', l.from)} → ${ent('port', l.to)}</td><td>${l.topGood ? goodIcon(l.topGood) + `<span class="gname">${esc(L(GOOD[l.topGood].name))}</span>` : ''}</td><td class="wide">${meter(l.trips / maxT, 'gold')}</td><td class="num ${l.profit >= 0 ? 'pos' : 'neg'}">${fmt(l.profit / Math.max(0.5, l.trips))}</td><td class="num ${l.raids > 0.5 ? 'neg' : ''}">${l.raids > 0.05 ? l.raids.toFixed(1) : '—'}</td></tr>`).join('')}</tbody></table>` : `<p class="muted">${t('ui.none')}</p>`) + `</section>`;

  out += `<section class="card"><h3>${t('alm.trends')}</h3><ul class="trends">${GOODS.map((g) => {
    const h = w.stats.priceHistory[g.id];
    const last = h[h.length - 1] ?? g.basePrice;
    const first = h[Math.max(0, h.length - 8)] ?? last;
    const ch = (last - first) / Math.max(1, first);
    return `<li>${goodIcon(g.id)}<span class="gname">${esc(L(g.name))}</span>${spark(h.length > 1 ? h : [last, last], 150, 26, g.color)}<b>${fmt(last)}</b><small class="${ch > 0.03 ? 'neg' : ch < -0.03 ? 'pos' : ''}">${ch > 0.03 ? '▲' : ch < -0.03 ? '▼' : '·'} ${Math.abs(Math.round(ch * 100))}%</small></li>`;
  }).join('')}</ul></section></div>`;
  return out;
}

function crewsTab(w: World): string {
  const alive = w.ships.filter((s) => s.alive);
  const nameCell = (s: Ship) => `<td>${ent('ship', s.id)}<small class="cap">${esc(L(s.captain.name))}</small></td><td>${ent('faction', s.factionId)}</td>`;
  const mer = alive.filter((s) => s.kind === 'merchant').sort((a, b) => netWorth(w, b) - netWorth(w, a));
  let out = `<section class="card"><h3>${t('alm.merchants')} <em>${mer.length}</em></h3><table class="tbl"><thead><tr><th>#</th><th>${t('alm.col.ship')}</th><th>${t('alm.col.house')}</th><th class="num">${t('alm.col.worth')}</th><th>${t('alm.col.trend')}</th><th class="num">${t('alm.col.profit')}</th><th class="num">${t('alm.col.trips')}</th><th>${t('alm.col.doing')}</th></tr></thead><tbody>${mer.map((s, i) => `<tr><td class="rank">${i + 1}</td>${nameCell(s)}<td class="num"><b>${fmt(netWorth(w, s))}</b></td><td>${spark(s.stats.worth.length > 1 ? s.stats.worth : [0, 0], 70, 18, FACTION[s.factionId].color, false)}</td><td class="num ${s.stats.profit >= 0 ? 'pos' : 'neg'}">${fmt(s.stats.profit)}</td><td class="num">${s.stats.trips}</td><td class="doing">${doing(w, s)}</td></tr>`).join('')}</tbody></table></section>`;
  const pir = alive.filter((s) => s.kind === 'pirate').sort((a, b) => b.stats.loot - a.stats.loot);
  out += `<div class="two"><section class="card"><h3>${t('alm.pirates')} <em>${pir.length}</em></h3><table class="tbl"><thead><tr><th>${t('alm.col.ship')}</th><th>${t('alm.col.house')}</th><th class="num">${t('alm.col.loot')}</th><th class="num">${t('alm.col.raids')}</th><th>${t('alm.col.doing')}</th></tr></thead><tbody>${pir.map((s) => `<tr>${nameCell(s).replace('</small></td>', `</small>${wantedChip(s)}</td>`)}<td class="num neg">${fmt(s.stats.loot)}</td><td class="num"${raidsOf(s) !== s.stats.raidsWon ? ` title="${esc(t('alm.raids.helm.tip'))}"` : ''}>${s.stats.raidsWon}${raidsOf(s) !== s.stats.raidsWon ? `<small class="helm">${t('alm.raids.helm', { n: raidsOf(s) })}</small>` : ''}</td><td class="doing">${doing(w, s)}</td></tr>`).join('')}</tbody></table></section>`;
  const war = alive.filter((s) => s.kind === 'warden').sort((a, b) => b.stats.captures - a.stats.captures);
  out += `<section class="card"><h3>${t('alm.wardens')} <em>${war.length}</em></h3><table class="tbl"><thead><tr><th>${t('alm.col.ship')}</th><th class="num">${t('alm.col.captures')}</th><th>${t('alm.col.doing')}</th></tr></thead><tbody>${war.map((s) => `<tr><td>${ent('ship', s.id)}<small class="cap">${esc(L(s.captain.name))}</small></td><td class="num">${s.stats.captures}</td><td class="doing">${doing(w, s)}</td></tr>`).join('')}</tbody></table>`;
  const gone = w.graveyard.slice(0, 10); // newest first
  out += `<h3 class="sub">${t('alm.graveyard')}</h3>` + (gone.length ? `<ul class="grave">${gone.map((g) => `<li><span class="k-${g.kind}">${esc(L(g.name))}</span><small>${esc(L(g.captain))} · ${t('alm.fate.' + g.fate)} · ${t('ui.day', { n: g.day + 1 })}</small></li>`).join('')}</ul>` : `<p class="muted">${t('ui.none')}</p>`);
  out += `</section></div>`;
  return out;
}

function watersTab(w: World): string {
  const rows = WATERS.map((wd) => ({ wd, st: w.waters[wd.id] })).sort((a, b) => b.st.danger - a.st.danger);
  const count: Record<string, { m: number; p: number; g: number }> = {};
  for (const s of w.ships) {
    if (!s.alive || s.state === 'docked') continue;
    const id = waterAt(s.pos.x, s.pos.y);
    const c = (count[id] ??= { m: 0, p: 0, g: 0 });
    if (s.kind === 'merchant') c.m++;
    else if (s.kind === 'pirate') c.p++;
    else c.g++;
  }
  let out = `<section class="card"><h3>${t('alm.watersRank')}</h3><ul class="waters">${rows.map(({ wd, st }) => {
    const lvl = dangerLevel(st.danger);
    const c = count[wd.id] ?? { m: 0, p: 0, g: 0 };
    const flags = (st.wardUntil > w.t ? `<span class="flag good">${ICON.shield}</span>` : '') + (st.fairWindUntil > w.t ? `<span class="flag good">${ICON.wind}</span>` : '') + (st.illWindUntil > w.t ? `<span class="flag bad">${ICON.wind}</span>` : '');
    return `<li class="lvl${lvl}"><div class="w-name">${ent('water', wd.id)}<small>${t('water.danger.' + lvl)}</small>${flags}</div><div class="w-bar">${meter(st.danger, lvl >= 2 ? 'bad' : lvl === 1 ? 'warn' : 'good')}</div><div class="w-hist">${bars(st.history.length ? st.history.slice(-20) : [0], 110, 22)}</div><div class="w-ships"><span class="k-merchant" title="${t('kind.merchant')}">● ${c.m}</span><span class="k-pirate" title="${t('kind.pirate')}">● ${c.p}</span><span class="k-warden" title="${t('kind.warden')}">● ${c.g}</span></div></li>`;
  }).join('')}</ul></section>`;
  const cells = w.cells.filter((c) => c.intensity > 0.15);
  const dirs = ['E', 'SE', 'S', 'SW', 'W', 'NW', 'N', 'NE'];
  const windDir = t('dir.' + dirs[((Math.round(w.wind.dir / (Math.PI / 4)) % 8) + 8) % 8]);
  out += `<section class="card"><h3>${t('alm.weatherNow')}</h3><p class="note">${ICON.wind} ${t('alm.wind')}: ${windDir} · ${(w.wind.speed * 10).toFixed(0)}</p>` + (cells.length ? `<ul class="wxlist">${cells.map((c) => `<li class="wx-${c.kind}">${c.kind === 'storm' ? ICON.storm : c.kind === 'fog' ? ICON.fog : ICON.rain}<b>${c.name ? esc(L(c.name)) : t('alm.weather.' + c.kind)}</b><span>${tx('alm.weather.near', { water: waterAt(c.pos.x, c.pos.y) })}</span>${meter(c.intensity, c.kind === 'storm' ? 'bad' : 'info')}</li>`).join('')}</ul>` : `<p class="muted">${t('alm.weather.none')}</p>`) + `</section>`;
  return `<div class="two wide-left">${out}</div>`;
}

function housesTab(w: World): string {
  const FS = shownFactions(w);
  let head = '<th></th>';
  for (const f of FS) head += `<th data-sel="faction:${f.id}" title="${esc(factionName(f.id))}">${crestSvg(f.id, 30)}</th>`;
  let rows = '';
  for (const a of FS) {
    rows += `<tr><td class="g" data-sel="faction:${a.id}">${crestSvg(a.id, 22)}<span>${esc(factionName(a.id))}</span></td>`;
    for (const b of FS) {
      if (a.id === b.id) { rows += `<td class="self"></td>`; continue; }
      const v = w.factions[a.id].relations[b.id] ?? 0;
      const lvl = standLevel(w, a.id, b.id);
      const note = w.factions[a.id].relationNotes.find((n) => n.other === b.id);
      const tip = `${factionName(a.id)} ↔ ${factionName(b.id)}: ${t('rel.' + lvl)} (${Math.round(v)})` + (note ? ` — ${tx(note.key, note.params ?? {}).replace(/<[^>]+>/g, '')}` : '');
      rows += `<td class="rc rel${lvl}" title="${esc(tip)}">${Math.round(v)}</td>`;
    }
    rows += `</tr>`;
  }
  let out = `<section class="card"><h3>${t('alm.relMatrix')}</h3><p class="hint">${t('alm.relMatrix.hint')}</p><div class="scroll-x"><table class="matrix rel-matrix"><thead><tr>${head}</tr></thead><tbody>${rows}</tbody></table></div><p class="legend rel-legend">${[-3, -2, -1, 0, 1, 2].map((l) => `<span class="rc rel${l}">${t('rel.' + l)}</span>`).join('')}</p></section>`;

  const pacts: string[] = [];
  for (let i = 0; i < FS.length; i++) for (let j = i + 1; j < FS.length; j++) {
    const a = FS[i], b = FS[j];
    const v = w.factions[a.id].relations[b.id] ?? 0;
    const pirateSide = a.kind === 'pirate' || b.kind === 'pirate';
    const bothPir = a.kind === 'pirate' && b.kind === 'pirate';
    const p = { f0: ent('faction', a.id), f1: ent('faction', b.id) };
    const fill = (k: string) => t(k).replace('{f0}', p.f0).replace('{f1}', p.f1);
    // (between two merchant houses a feud and an alliance are declared things, told in the chronicle when they begin
    //  and end: the list shows them for as long as they stand, not by where the number happens to be today)
    const houses = a.kind === 'merchant' && b.kind === 'merchant' && !a.player && !b.player;
    if (houses ? allied(w, a.id, b.id) : v >= 55) pacts.push(`<li class="good">${fill('alm.ally')}</li>`);
    else if (pirateSide && !bothPir && a.kind !== 'warden' && b.kind !== 'warden' && v >= 15) pacts.push(`<li class="warn">${fill('alm.pact')}</li>`);
    else if (houses ? feuding(w, a.id, b.id) : !pirateSide && v <= -60) pacts.push(`<li class="bad">${fill('alm.feud')}</li>`);
    else if (bothPir && v <= -60) pacts.push(`<li class="bad">${fill('alm.feud')}</li>`);
  }
  for (const inc of w.incidents) if (inc.kind === 'dispute' && inc.portId && inc.factionA) pacts.push(`<li class="warn">${t('alm.dispute', { f0: ent('faction', inc.factionA), port: ent('port', inc.portId) })}</li>`);
  out += `<div class="two"><section class="card"><h3>${t('alm.feuds')}</h3>${pacts.length ? `<ul class="pacts">${pacts.join('')}</ul>` : `<p class="muted">${t('alm.feuds.none')}</p>`}</section>`;
  out += `<section class="card"><h3>${t('fac.worth')}</h3><ul class="houses">${FS.map((f) => {
    const fs = w.factions[f.id];
    const n = w.ships.filter((s) => s.alive && s.factionId === f.id).length;
    return `<li data-sel="faction:${f.id}">${crestSvg(f.id, 34)}<div><b>${esc(factionName(f.id))}</b><small>${f.player ? [ownKicker(w, false), `${t('own.ships')} ${n}`].filter(Boolean).join(' · ') : `${t('fkind.' + f.kind)} · ${t('fac.crews')} ${n}`}</small>${masterChip(w, f.id) ? `<small class="master-line">${masterChip(w, f.id)}</small>` : ''}</div>${spark(fs.worth.length > 1 ? fs.worth : [0, 0], 110, 26, f.color)}<b class="num">${fmt(fs.worth[fs.worth.length - 1] ?? fs.treasury)}</b></li>`;
  }).join('')}</ul></section></div>`;
  return out;
}

function portsTab(w: World): string {
  const rows = openPorts(w).map((p) => {
    const st = w.ports[p.id];
    const n = portNeeds(st);
    return `<tr><td>${ent('port', p.id)}<small class="cap">${rankLabel(st.rank, p.kind)}${st.rank > st.rank0 ? ' ▲' : st.rank < st.rank0 ? ' ▼' : ''}</small></td><td class="num">${fmt(Math.round(st.pop * 100))}</td><td class="wide">${meter(st.prosperity, 'gold')}</td><td class="wide">${meter(st.unrest, st.unrest > 0.5 ? 'bad' : 'warn')}</td><td class="goods">${n.scarce.slice(0, 3).map((g) => goodIcon(g)).join('') || '—'}</td><td class="goods">${n.plenty.slice(0, 3).map((g) => goodIcon(g)).join('') || '—'}</td><td class="num">${fmt(avg(st.history.trade.slice(-7)))}</td><td>${spark(st.history.prosperity.length > 1 ? st.history.prosperity : [0, 0], 70, 18, 'var(--gold)', false)}</td><td class="status">${portStatusChips(w, p.id)}</td></tr>`;
  }).join('');
  return `<section class="card"><table class="tbl ports-tbl"><thead><tr><th>${t('alm.col.port')}</th><th class="num">${t('alm.col.pop')}</th><th>${t('alm.col.pros')}</th><th>${t('alm.col.unrest')}</th><th>${t('alm.col.needs')}</th><th>${t('alm.col.offers')}</th><th class="num">${t('alm.col.trade')}</th><th>${t('alm.col.trend')}</th><th>${t('alm.col.status')}</th></tr></thead><tbody>${rows}</tbody></table></section>`;
}

export function filterChips(f: ChronFilter, scope: string): string {
  let out = `<div class="chips" data-scope="${scope}"><button class="chip ${f.tags.size === 0 ? 'on' : ''}" data-filter="all">${t('ui.all')}</button>`;
  for (const tag of TAGS) out += `<button class="chip tag-${tag} ${f.tags.has(tag) ? 'on' : ''}" data-filter="${tag}" title="${t('tag.' + tag)}">${iconFor('', tag)}<span>${t('tag.' + tag)}</span></button>`;
  out += `<button class="chip star ${f.notable ? 'on' : ''}" data-filter="notable">★ ${t('ui.notable')}</button>`;
  // (the almanac only: a day has two dozen "notable" lines, and the 260 rows the chronicle shows held eleven days —
  //  the fire of the capital and last year's new master could not be found under any filter)
  if (scope === 'alm') out += `<button class="chip star ${f.grand ? 'on' : ''}" data-filter="grand" title="${esc(t('ui.grand.tip'))}">★★ ${t('ui.grand')}</button>`;
  return out + `</div>`;
  return out;
}

/** what the "great events" filter keeps besides the heaviest lines: told a step quieter, but a turn in a house's or a harbour's story */
const GRAND = new Set(['ev.charterSold', 'ev.rebuilt', 'ev.retire']);
/** … and what it leaves out of the heaviest: the every-week fates of single ships (seen in the window: they filled the list) */
const EVERYDAY = /^ev\.(captured|mutiny|sunk)\b/;
export const isGrand = (e: ChronicleEvent) => (e.weight >= 3 && !EVERYDAY.test(e.type)) || GRAND.has(e.type);
export const passes = (e: ChronicleEvent, f: ChronFilter) => (!f.grand || isGrand(e)) && (!f.notable || e.weight >= 2) && (f.tags.size === 0 || f.tags.has(e.tag));

function daySummaryLine(d: DaySummary | undefined): string {
  if (!d) return '';
  let s = t('alm.dayLine', { trades: d.trades, value: fmt(d.tradeValue), raids: d.raids });
  if (d.bestTrip && d.bestTrip.profit > 0) s += ' · ' + t('alm.best', { ship: '§', profit: fmt(d.bestTrip.profit) }).replace('§', ent('ship', d.bestTrip.ship));
  return s;
}

function chronicleTab(w: World, f: ChronFilter): string {
  let out = filterChips(f, 'alm');
  const near = tieCtx(w);
  const byDay = new Map<number, ChronicleEvent[]>();
  let n = 0;
  for (let i = w.chronicle.length - 1; i >= 0 && n < 260; i--) {
    const e = w.chronicle[i];
    if (!passes(e, f)) continue;
    const d = dayOf(e.t);
    if (!byDay.has(d)) byDay.set(d, []);
    byDay.get(d)!.push(e);
    n++;
  }
  if (!n) return out + `<p class="muted pad">${t('ui.noEvents')}</p>`;
  const today = dayOf(w.t);
  out += `<div class="timeline">`;
  for (const [d, evs] of byDay) {
    const sum = d === today ? w.stats.today : w.stats.days.find((x) => x.day === d);
    out += `<section class="tl-day"><header><h3>${t('ui.day', { n: d + 1 })}</h3><small>${t('season.' + (Math.floor(d / 24) % 4))}${d === today ? ' · ' + t('alm.today') : ''}</small><p>${daySummaryLine(sum)}</p></header><ul class="log big">${evs.map((e) => headlineRow(e, false, tieOf(w, e, near))).join('')}</ul></section>`;
  }
  return out + `</div>`;
}

export function almanacHtml(w: World, tab: AlmTab, sel: { kind: string; id: string } | null, f: ChronFilter): string {
  switch (tab) {
    case 'glance': return glanceTab(w, sel);
    case 'trade': return tradeTab(w);
    case 'crews': return crewsTab(w);
    case 'waters': return watersTab(w);
    case 'houses': return housesTab(w);
    case 'ports': return portsTab(w);
    case 'chronicle': return chronicleTab(w, f);
  }
}

/** yesterday in review, shown at dawn */
export function gazetteHtml(w: World): string {
  const d = w.stats.days[w.stats.days.length - 1];
  if (!d) return '';
  // (of two headlines of the same weight the one that concerns the player's own ships comes first, and says why: ties.ts)
  const all = d.headlines.map((id) => findEvent(w, id)).filter((e): e is ChronicleEvent => !!e && e.type !== 'ev.petition');
  const ties = tiesOf(w, all);
  // (the player's own news before either: a voyage's loss fell off the four lines for a festival at home — found in review)
  const mine = (e: ChronicleEvent) => (e.factions?.includes(OWN_FACTION) ? 2 : ties[e.id] ? 1 : 0);
  const heads = all.sort((a, b) => b.weight - a.weight || mine(b) - mine(a)).slice(0, 4);
  return `<header><span class="gz-ico">${ICON.book}</span><div><h3>${t('gazette.title')}</h3><small>${t('gazette.sub', { n: d.day + 1 })}</small></div><button class="x" data-act="gazette-close" title="${t('ui.close')}">${ICON.close}</button></header>
  ${gazetteFleetHtml(w)}<p class="gz-line">${daySummaryLine(d) || t('alm.quietDay')}</p>
  ${heads.length ? `<ul class="log">${heads.map((e) => headlineRow(e, false, ties[e.id])).join('')}</ul>` : `<p class="muted">${t('alm.quietDay')}</p>`}
  <div class="gz-foot"><button class="link" data-act="almanac">${t('gazette.open')} →</button><button class="link quiet" data-act="gazette-off">${t('gazette.off')}</button></div>`;
}

export { biMeter };
