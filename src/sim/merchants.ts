// ---------------------------------------------------------------------------
// Merchant crews: imperfect knowledge, scored options, learning from results.
// ---------------------------------------------------------------------------
import { dayOf, emit, fx } from './chronicle';
import { note, noteVoyage } from './daybook';
import { voyageOver } from './shipbook';
import { logVoyage, setOut } from './logbook';
import { FACTION, GOOD, GOOD_IDS, PORT, WATER, openPorts } from './data';
import { settleDebts } from './crew';
import { IDLE_HOURS, ownStandingOrders } from './fleet';
import { buyCost, consRate, priceFor, sellValue, targetStock } from './economy';
import { portPath, portPathWaters, seaPath, pathLength } from './nav';
import { bountyChase, dangerSeen, nerve, nerveTold } from './nerve';
import { FLAG, duesOf, duesSpared, edgeOf, houseShare, kinHarbour, kinPrice, noteEdgeGain, noteFlagGain, ownEdges, ownParts, plainDuesOf, standingOf } from './flag';
import { isRegular, noteCall, noteRegularGain } from './regular';
import { noteLanding, noteLeaving, noteRoamGain, roamEdge } from './roam';
import { daysFromHome, homePull as pullOfHome, pullTold, noteHomeAstray, noteHomeGain, noteHomeLanding, noteHomeLeaving } from './home';
import { feastEats } from './feast';
import { ORDER, bountyOn, claim, tooLate } from './orders';
import { PATRON, notePatronGain, patronStep } from './patron';
import { fedHome, shiftRelation, undercut } from './relations';
import { clamp, dist, gauss, lerp, rand, range } from './rng';
import { followPath, setPath, weatherAt } from './sailing';
import { cargoUnits } from './world';
import { PACKED_ENOUGH, WIDEN, canWiden, notePacked } from './yard';
import type { Decision, DecisionOption, GoodId, MerchantMemory, PortState, Reason, Ship, World } from './types';

const CHUNK = 4;
/** how far into the red a captain may buy on consignment */
export const CREDIT = 500;
/** a road the captain believes this likely to bring trouble counts as dangerous (for ships told to shun danger) */
export const SHUN_RISK = 0.2;

// Standing rules. Every captain follows temperament; on the player's own ships the switches the
// player has set (OwnRules) stand in for it.
/** stays in harbour while a storm sits on it */
export const waitsOutStorms = (s: Ship) => (s.own ? s.own.rules.waitStorm : s.captain.traits.bold < 0.8);
/** gives weight to harbours short of bread and fish */
const feedsHungry = (s: Ship) => (s.own ? s.own.rules.feedHungry : s.captain.traits.honor > 0.55);

/**
 * How a captain reckons what a cargo will fetch (the check scripts may try other figures: scripts/cargocheck.ts).
 *
 * Until 2026-12-07 captains used a hopeful rule of thumb for how fast a price falls as the hold is emptied onto
 * the quay, and big cargoes earned half of what was expected. Following the harbour's real price curve alone
 * errs the other way (the town goes on eating while the ship is at sea, and old news understates a dear market):
 * cargoes then earn a fifth to a third more than expected and the thin far markets are left unserved. Half and half is what
 * the ledgers bear out — cargoes of every size earn about what their captains expect (cargocheck).
 */
export const CARGO = {
  /** 0 = the old hopeful rule of thumb, 1 = the harbour's real price curve */
  exact: 0.5,
  /** where the price sits at its ceiling the shelves may be barer than the price tells: the share of that band taken to be empty.
   *  (Only for news of the day, or a captain shown the true prices: older news is already believed below the ceiling.) */
  bare: 0.5,
  /** how much of a harbour's promise (what could be bought there and sold on) counts when sailing there empty … */
  ballast: 0.3,
  /** … and as a return cargo waiting at the far end of a trade */
  onward: 0.2,
  /** a crate is only loaded if it earns this share of its cost */
  margin: 0.05,
};

/** what this captain believes a good sells for at a port */
export function believedPrice(w: World, s: Ship, portId: string, g: GoodId): { p: number; age: number } {
  if (s.insightUntil > w.t) return { p: w.ports[portId].price[g], age: 0 };
  const note = s.merchant!.prices[portId];
  const base = GOOD[g].basePrice;
  if (!note || note.p[g] == null) return { p: base, age: 99 };
  const age = Math.max(0, dayOf(w.t) - note.day);
  // (a careful captain of the player's takes old talk for little; a bold one trusts it as anyone does: nerve.ts)
  const conf = Math.exp(-age / (9 * nerve(s, 'trust')));
  return { p: lerp(base, note.p[g]!, conf), age };
}

interface Bundle {
  dest: string;
  goods: Partial<Record<GoodId, number>>;
  cost: number;
  revenue: number;
  qty: number;
  top?: GoodId;
  /** of the revenue: what a harbour's order is reckoned to pay on top of the price (orders.ts) */
  bounty: number;
  /** a good the captain left crates of ashore that only the bounty would have paid for (a careful captain of the
   *  player's: nerve.ts) — set only when the cargo is another than he would have loaded counting all of the bounty,
   *  and `forgone` is what that other cargo was reckoned to make more than this one */
  wary?: GoodId;
  forgone?: number;
  /** of the revenue: what the dear goods aboard are reckoned to fetch more because a festival will have eaten into
   *  the shelves before the ship is in (feast.ts) — the captain says so when it is worth a word (FEAST_TOLD) */
  feast: number;
}

/** cargo already on its way to a port, as far as harbour talk reveals it */
function incomingTo(w: World, s: Ship, dest: string): Partial<Record<GoodId, number>> {
  const out: Partial<Record<GoodId, number>> = {};
  const aware = 0.35 + 0.65 * s.captain.traits.cunning;
  for (const o of w.ships) {
    if (o === s || !o.alive || o.kind !== 'merchant' || o.destPortId !== dest) continue;
    for (const g of GOOD_IDS) if (o.cargo[g]) out[g] = (out[g] ?? 0) + o.cargo[g]! * aware;
  }
  return out;
}

/** the stock a harbour must hold for a good to stand at the price the captain believes (the price curve read backwards) */
function shelf(dest: string, g: GoodId, believed: number): number {
  const mult = believed / GOOD[g].basePrice;
  const t = targetStock(dest, g);
  // at the ceiling the price says only "less than this much": the shelves may be barer still
  if (mult >= 2.75) return t * Math.pow(2.8, -1 / 0.7) * (1 - CARGO.bare);
  return t * Math.pow(Math.max(mult, 0.42), -1 / 0.7);
}

/** how long this ship reckons a voyage will take, harbour to harbour (hours) */
/** the reasons a captain gives for a road: six at most, in the order he came to them — but the better price he
 *  reckoned with as a regular, a sail long unseen or his home harbour's own ship, and the pull of home (regular.ts,
 *  roam.ts, home.ts) — and a festival he loaded for (feast.ts) — are never the ones left out: a dial must not act where the captain does not say so. (Until
 *  2026-12-24 the sixth place went to whichever reason came first, and one captain in ten who had reckoned with
 *  such a price did not name it: found in review.) */
const SAID = 6;
const HOME_SAID = new Set(['why.homeShip', 'why.longing', 'why.regular', 'why.longAway', 'why.feast']);
function sayOf(reasons: Reason[]): Reason[] {
  if (reasons.length <= SAID) return reasons;
  const must = reasons.filter((r) => HOME_SAID.has(r.key));
  if (!must.length) return reasons.slice(0, SAID);
  let room = SAID - must.length;
  return reasons.filter((r) => HOME_SAID.has(r.key) || room-- > 0);
}

/** however long the feast, a captain does not take the shelves to be barer than this share of what he believed */
const FEAST_MOST = 0.6;
/** a captain names the festival among his reasons when it is reckoned to bring the cargo this much gold more */
const FEAST_TOLD = 20;

const voyageHours = (s: Ship, from: string, to: string) => (portPath(from, to).len / (s.baseSpeed * 24) + 0.45) * 24;

/** greedily fill the hold with whatever earns the best margin at `dest` */
function buildBundle(w: World, s: Ship, here: PortState, dest: string, commit: boolean, chaseAll = false): Bundle {
  const destPort = w.ports[dest];
  const tariff = duesOf(w, destPort, s);
  // (a harbour sells a little cheaper to its patron's ships, and pays them a little more: patron.ts — and so to kin: flag.ts)
  const cheaper = edgeOf(w, here, s);
  const haggle = (1 - 0.04 * (s.captain.traits.cunning - 0.5)) * (1 - cheaper);
  // (…and a regular's, if the ship will still be one when it comes in: regular.ts)
  const dearer = 1 + edgeOf(w, destPort, s, voyageHours(s, here.id, dest));
  const vStock: Partial<Record<GoodId, number>> = {};
  const out: Bundle = { dest, goods: {}, cost: 0, revenue: 0, qty: 0, bounty: 0, feast: 0 };
  // (a harbour that has cried an order pays a bounty on top of the price for the crates it still wants, if the ship
  //  is in before the order lapses: orders.ts)
  const order = bountyOn(w, dest, voyageHours(s, here.id, dest));
  // (the margin a crate must promise: CARGO.margin — less for a bold captain of the player's: nerve.ts)
  const least = CARGO.margin * nerve(s, 'margin');
  // (how much of a bounty counts in asking whether a crate is worth loading at all: all of it — but a careful
  //  captain of the player's loads only what the market alone would pay for: nerve.ts)
  const chase = chaseAll ? 1 : bountyChase(s);
  let room = s.capacity - cargoUnits(s);
  let purse = s.gold + CREDIT; // houses and harbours advance goods to a known captain
  const hours = voyageHours(s, here.id, dest);
  const feastOff: Partial<Record<GoodId, number>> = {};
  const believed: Partial<Record<GoodId, number>> = {};
  const onShelf: Partial<Record<GoodId, number>> = {};
  for (const g of GOOD_IDS) {
    believed[g] = believedPrice(w, s, dest, g).p;
    onShelf[g] = shelf(dest, g, believed[g]!);
    // (a festival that will be on before he is in will have eaten into the dear goods: feast.ts)
    const eaten = feastEats(w, destPort, g, hours);
    if (eaten > 0) { feastOff[g] = Math.min(eaten, onShelf[g]! * FEAST_MOST); onShelf[g]! -= feastOff[g]!; }
  }
  const incoming = incomingTo(w, s, dest);
  let bestGain = 0;
  while (room >= CHUNK && purse > 0) {
    let pick: GoodId | null = null;
    let pickMargin = 0;
    let pickCost = 0;
    let pickRev = 0;
    let pickPrize = 0;
    let pickLift = 0;
    for (const g of GOOD_IDS) {
      const st = vStock[g] ?? here.stock[g];
      if (st < CHUNK + 2) continue;
      const cost = buyCost(here.id, g, st, CHUNK) * haggle;
      if (cost > purse) continue;
      const already = (out.goods[g] ?? 0) + (incoming[g] ?? 0);
      const depress = 1 - Math.min(0.5, (0.75 * (already + CHUNK / 2)) / targetStock(dest, g));
      let fetch = believed[g]! * depress;
      // (…and what of that is the festival's doing: the same crates onto the shelves he would have believed without it)
      let lift = 0;
      if (CARGO.exact > 0) {
        const plain = feastOff[g] ? lerp(fetch, priceFor(dest, g, onShelf[g]! + feastOff[g]! + already + CHUNK / 2), CARGO.exact) : 0;
        fetch = lerp(fetch, priceFor(dest, g, onShelf[g]! + already + CHUNK / 2), CARGO.exact);
        if (feastOff[g]) lift = (fetch - plain) * 0.93 * (1 - tariff) * dearer * CHUNK;
      }
      // (the bounty: for the crates still wanted once those known to be on their way, those already chosen — and
      //  any still aboard from before — are in)
      const prize = order && order.good === g ? order.per * clamp(order.left - already - (s.cargo[g] ?? 0), 0, CHUNK) : 0;
      const rev = fetch * 0.93 * (1 - tariff) * dearer * CHUNK + prize;
      const margin = rev - cost;
      if (chase < 1 && prize > 0 && margin > cost * least && !(margin - prize * (1 - chase) > cost * least)) { out.wary = g; continue; }
      if (margin > pickMargin && margin > cost * least) {
        pick = g;
        pickMargin = margin;
        pickCost = cost;
        pickRev = rev;
        pickPrize = prize;
        pickLift = lift;
      }
    }
    if (!pick) break;
    vStock[pick] = (vStock[pick] ?? here.stock[pick]) - CHUNK;
    out.goods[pick] = (out.goods[pick] ?? 0) + CHUNK;
    out.cost += pickCost;
    out.revenue += pickRev;
    out.bounty += pickPrize;
    out.feast += pickLift;
    out.qty += CHUNK;
    room -= CHUNK;
    purse -= pickCost;
    if (!out.top || (out.goods[pick] ?? 0) * GOOD[pick].basePrice > bestGain) {
      // top good = biggest share of value
      const v = (out.goods[pick] ?? 0) * GOOD[pick].basePrice;
      if (v > bestGain) { bestGain = v; out.top = pick; }
    }
  }
  // (did his care change the cargo at all? Only then is it worth a word — the same reckoning with all of the bounty
  //  counted tells; it reads only, and throws no dice)
  if (out.wary) {
    const full = buildBundle(w, s, here, dest, false, true);
    if (GOOD_IDS.every((g) => (full.goods[g] ?? 0) === (out.goods[g] ?? 0))) delete out.wary;
    else out.forgone = full.revenue - full.cost - (out.revenue - out.cost);
  }
  if (commit) {
    for (const g of GOOD_IDS) {
      const q = out.goods[g];
      if (!q) continue;
      here.stock[g] -= q;
      s.cargo[g] = (s.cargo[g] ?? 0) + q;
    }
    s.gold -= out.cost;
    here.tradeToday += out.cost;
    if (cheaper) noteEdgeGain(w, here, s, (out.cost * cheaper) / (1 - cheaper));
  }
  return out;
}

/** chance of trouble on the way, as this captain sees it
 *  (one of the player's told to go around dangerous waters also asks the harbour master which those are: nerve.ts) */
export function routeRisk(w: World, s: Ship, from: string, to: string): { p: number; worst: string; worstD: number } {
  const shares = portPathWaters(from, to);
  const len = portPath(from, to).len;
  let exposure = 0;
  let worst = '';
  let worstD = 0;
  for (const wid in shares) {
    const d = dangerSeen(w, s, wid, s.merchant!.danger[wid] ?? 0.1);
    exposure += shares[wid] * d;
    if (d * shares[wid] > worstD) { worstD = d * shares[wid]; worst = wid; }
  }
  return { p: 1 - Math.exp(-1.5 * exposure * (len / 600)), worst, worstD: worst ? dangerSeen(w, s, worst, s.merchant!.danger[worst] ?? 0) : 0 };
}

/**
 * How promising is it to arrive empty at `port`? What could be bought there and sold on, at the best harbour for it.
 * (Until 2026-12-07 this was "a full hold at the best price heard of", which sent empty ships in flocks after a
 * few crates' worth of dear ore while laden trades were left on the quay.)
 */
function prospect(w: World, s: Ship, portId: string): number {
  let best = 0;
  // (A rough reckoning on purpose, made for every harbour at every call: no tariff, no cargo already on its way, the
  // plain price curve, and a hold too small for all of it takes a like share of every good rather than the best first.)
  // A market only takes so much before its price has fallen to what the goods cost,
  // and a warehouse only gives so much before its price has risen. Per harbour to sell at: every good worth
  // carrying, as much of it as that market takes, the margin thinning to nothing along the way; a hold's worth at most.
  const purse = s.gold + CREDIT;
  const buy: number[] = [];
  const room: number[] = [];
  GOOD_IDS.forEach((g, i) => {
    buy[i] = believedPrice(w, s, portId, g).p * 1.05;
    // what the warehouse here gives before the good is no longer cheap (half of what the price says is on the shelf)
    room[i] = 0.5 * shelf(portId, g, buy[i] / 1.05);
  });
  for (const o of openPorts(w)) {
    if (o.id === portId) continue;
    let gain = 0;
    let load = 0;
    let spend = 0;
    GOOD_IDS.forEach((g, i) => {
      const there = believedPrice(w, s, o.id, g).p;
      const margin = there * 0.9 - buy[i];
      if (margin <= buy[i] * 0.1) return;
      // the shelf there fills from where it stands to where the price only just pays for the goods
      const takes = shelf(o.id, g, buy[i] / 0.9) - shelf(o.id, g, there);
      const q = Math.min(takes, room[i]);
      if (q < CHUNK) return;
      gain += q * margin * 0.5;
      load += q;
      spend += q * buy[i];
    });
    const fit = Math.min(1, s.capacity / Math.max(1, load), purse / Math.max(1, spend));
    if (gain * fit > best) best = gain * fit;
  }
  return best;
}

export function merchantPlan(w: World, s: Ship) {
  // a captain with no credit left cannot buy a single crate: settle it now, in harbour,
  // instead of sailing empty for weeks hoping the books fix themselves
  if (s.gold + CREDIT <= 0 && cargoUnits(s) === 0 && !settleDebts(w, s)) return;
  const here = w.ports[s.portId!];
  const m = s.merchant!;
  const tr = s.captain.traits;
  const day = dayOf(w.t);
  m.prices[here.id] = { day, p: { ...here.price } };

  // one of the player's own ships first sees whether the Keeper has left word
  let unbidden = false;
  if (s.own) {
    const word = ownStandingOrders(w, s);
    if (word === 'done') return;
    unbidden = word === 'unbidden';
  }

  // a storm sitting on the harbour keeps sensible captains in port (also those who only put in for shelter)
  const wx = weatherAt(w, PORT[here.id].dock);
  if (wx.storm > 0.35 && waitsOutStorms(s)) {
    s.busyUntil = w.t + range(w, 3, 6);
    s.decision = {
      t: w.t, key: 'goal.waitStorm', params: { port: here.id },
      reasons: [{ key: 'why.stormHere', weight: -1 }], options: [],
    };
    return;
  }

  // sheltering with a cargo still aboard: put back to sea for the original market
  if (m.trip && cargoUnits(s) > 0 && m.trip.to !== here.id) {
    s.decision = { t: w.t, key: 'goal.resume', params: { port: m.trip.to }, reasons: [{ key: 'why.cargoAboard', params: { port: m.trip.to }, weight: 0.5 }], options: [] };
    depart(w, s, m.trip.to);
    return;
  }

  const options: (DecisionOption & { bundle?: Bundle; dest?: string; reasons: Reason[]; shun?: boolean; stake?: 'low' | 'high' | null; chased?: number })[] = [];
  const shuns = !!s.own?.rules.shunDanger;
  const awayDays = m.ledger.length ? 0 : 0;
  const homesick = s.morale < 0.45 || (tr.honor > 0.6 && here.id !== s.homePortId && rand(w) < 0.15);
  const noiseScale = 0.06 + 0.22 * tr.wander + 0.1 * (1 - tr.cunning);
  const told = nerveTold(s);

  for (const d of openPorts(w)) {
    if (d.id === here.id) continue;
    const path = portPath(here.id, d.id);
    const days = path.len / (s.baseSpeed * 24) + 0.45;
    const risk = routeRisk(w, s, here.id, d.id);
    const habit = m.routePref[here.id + '>' + d.id] ?? 1;
    const standing = standingOf(w, w.ports[d.id], s);
    const bundle = buildBundle(w, s, here, d.id, false);
    const visited = !!m.prices[d.id];
    const reasons: Reason[] = [];

    let profit = bundle.revenue - bundle.cost;
    let key = 'opt.trade';
    if (bundle.qty < CHUNK * 2 || profit < 12) {
      // nothing worth carrying: consider going there in ballast for what we could buy
      key = 'opt.ballast';
      profit = prospect(w, s, d.id) * CARGO.ballast;
    }
    const fear = (1.45 - tr.bold) * (1 - 0.35 * tr.greed);
    const riskCost = risk.p * (bundle.cost * 0.55 + 70) * fear;
    const novelty = visited ? 0 : tr.wander * 26;
    const homePull = homesick && d.id === s.homePortId ? 30 + 40 * tr.honor : 0;
    const grudge = standing < -25 ? -40 : 0;
    // the honourable feel a duty toward hungry harbours
    let duty = 0;
    if (feedsHungry(s) && key === 'opt.trade') {
      for (const g of ['grain', 'fish'] as GoodId[]) {
        if ((bundle.goods[g] ?? 0) >= 12 && believedPrice(w, s, d.id, g).p > GOOD[g].basePrice * 1.7) duty = 20 + 100 * tr.honor;
      }
    }
    // the loyal count a cargo for their home harbour as worth more than its coin (nothing at 0, two fifths more at 1)
    const homeTie = d.id === s.homePortId && key === 'opt.trade' ? 1 + 0.4 * tr.honor : 1;
    // the greedy will cross the whole Reach for a fat margin; the easily content like a quick turn close by
    const haste = Math.pow(days, 1 - 0.6 * (tr.greed - 0.5));
    // a harbour where a return cargo waits is worth more than one where it does not
    const onward = key === 'opt.trade' ? prospect(w, s, d.id) * CARGO.onward : 0;
    // (a captain of the player's set to hold to home feels its pull the more the longer he has been away: home.ts)
    const longing = pullOfHome(w, s, d.id);
    const raw = (profit * habit * homeTie + onward - riskCost) / haste + novelty + homePull + grudge + duty + longing;
    const score = raw + gauss(w) * noiseScale * (Math.abs(raw) + 12);

    if (key === 'opt.trade' && bundle.top) {
      const g = bundle.top;
      const bp = believedPrice(w, s, d.id, g);
      reasons.push({ key: 'why.cheapHere', params: { good: g, port: here.id, pct: Math.round((here.price[g] / GOOD[g].basePrice - 1) * 100) }, weight: 0.6 });
      reasons.push({ key: bp.age > 20 ? 'why.guessThere' : 'why.dearThere', params: { good: g, port: d.id, price: Math.round(bp.p), age: Math.min(bp.age, 99) }, weight: 0.7 });
      // (a captain who has loaded dear goods for a festival's table says so)
      if (bundle.feast >= FEAST_TOLD) reasons.push({ key: 'why.feast', params: { port: d.id, gold: Math.round(bundle.feast) }, weight: 0.3 });
    } else if (key === 'opt.ballast') {
      reasons.push({ key: 'why.nothingHere', params: { port: here.id }, weight: -0.3 });
      reasons.push({ key: 'why.prospect', params: { port: d.id }, weight: 0.4 });
    }
    if (habit > 1.15) reasons.push({ key: 'why.habitGood', params: { port: d.id, pct: Math.round((habit - 1) * 100) }, weight: 0.5 });
    if (habit < 0.85) reasons.push({ key: 'why.habitBad', params: { port: d.id, pct: Math.round((1 - habit) * 100) }, weight: -0.5 });
    if (risk.p > 0.25) reasons.push({ key: 'why.risky', params: { water: risk.worst, pct: Math.round(risk.p * 100) }, weight: -0.6 });
    else if (risk.p < 0.08) reasons.push({ key: 'why.safe', params: { pct: Math.round(risk.p * 100) }, weight: 0.2 });
    if (novelty > 8) reasons.push({ key: 'why.novelty', params: { port: d.id }, weight: 0.3 });
    if (homePull) reasons.push({ key: 'why.homesick', params: { port: d.id }, weight: 0.5 });
    if (grudge) reasons.push({ key: 'why.grudge', params: { port: d.id }, weight: -0.5 });
    if (duty) reasons.push({ key: 'why.duty', params: { port: d.id }, weight: 0.5 });
    if (homeTie > 1.2) reasons.push({ key: 'why.homeTie', params: { port: d.id }, weight: 0.4 });
    if (key === 'opt.trade' && patronStep(w.ports[d.id], s.factionId) >= 1) reasons.push({ key: 'why.patron', params: { port: d.id }, weight: 0.3 });
    else if (key === 'opt.trade' && kinHarbour(w, s, d.id)) reasons.push({ key: 'why.kin', params: { port: d.id }, weight: 0.25 });
    // (his home harbour makes much of its own ship, if he is one to hold to it — and then that is the one better
    //  price of his own doing he is given there: home.ts, flag.ts ownEdges)
    const atHome = s.own && d.id === s.homePortId ? ownEdges(w, w.ports[d.id], s, voyageHours(s, here.id, d.id)).home > 0 : false;
    if (key === 'opt.trade' && atHome) reasons.push({ key: 'why.homeShip', params: { port: d.id }, weight: 0.25 });
    if (pullTold(w, s, d.id)) reasons.push({ key: 'why.longing', params: { port: d.id, days: Math.round(daysFromHome(w, s)) }, weight: 0.3 });
    if (key === 'opt.trade' && !atHome && isRegular(w, s, d.id, days * 24)) reasons.push({ key: 'why.regular', params: { port: d.id }, weight: 0.25 });
    // (…and where he has long been away from, if he is one to roam: the same hours his cargo was reckoned with — roam.ts)
    if (key === 'opt.trade' && !atHome && roamEdge(w, s, d.id, voyageHours(s, here.id, d.id)) > 0) reasons.push({ key: 'why.longAway', params: { port: d.id }, weight: 0.25 });
    // (a captain who has reckoned a bounty into his cargo says so — first of all, and with most weight, when it is
    //  a fair part of what the voyage should make)
    if (key === 'opt.trade' && bundle.bounty >= ORDER.told) {
      const o = bountyOn(w, d.id, voyageHours(s, here.id, d.id));
      if (o) reasons.unshift({ key: 'why.order', params: { port: d.id, good: o.good, gold: Math.round(bundle.bounty) }, weight: bundle.bounty >= profit * 0.25 ? 0.8 : 0.35 });
    }
    // (…and a careful captain of the player's whose care changed the cargo for this harbour says that, right after:
    //  the dial acts nowhere that he does not say so — nerve.ts)
    if (bundle.wary) reasons.splice(reasons[0]?.key === 'why.order' ? 1 : 0, 0, { key: 'why.orderWary', params: { port: d.id, good: bundle.wary }, weight: 0.3 });
    if (key === 'opt.trade' && tr.greed > 0.7 && days > 2.4) reasons.push({ key: 'why.longHaul', params: { days: Math.round(days * 10) / 10 }, weight: 0.3 });
    else if (key === 'opt.trade' && tr.greed < 0.3 && days < 1.4) reasons.push({ key: 'why.quickTurn', params: { days: Math.round(days * 10) / 10 }, weight: 0.3 });
    if (s.insightUntil > w.t) reasons.push({ key: 'why.insight', weight: 0.6 });

    options.push({
      key, params: { port: d.id, good: bundle.top ?? '', qty: bundle.qty }, score, chosen: false,
      parts: { profit: Math.round(profit), risk: -Math.round(riskCost), habit: Math.round(habit * 100) / 100, days: Math.round(days * 10) / 10, danger: Math.round(risk.p * 100) },
      bundle, dest: d.id, reasons, shun: shuns && risk.p > SHUN_RISK,
      // (what this road would have scored had he loaded for the bounty as everyone does — nearly: the same dice)
      chased: bundle.wary ? score + ((bundle.forgone ?? 0) * habit) / haste : undefined,
      // (how this captain of the player's stakes had a hand in the cargo. A careful one told the prices doubts no
      //  talk — there is none to doubt — and says nothing; a bold one loads the thin crates all the same: nerve.ts)
      stake: key === 'opt.trade' && (told === 'high' || s.insightUntil <= w.t) ? told : null,
    });
  }
  // a ship told to shun danger leaves the dangerous roads aside, as long as some safer road is open
  let shunned = 0;
  if (shuns && options.some((o) => !o.shun)) {
    for (const o of options) if (o.shun) { o.score -= 100000; shunned++; }
  }
  const noSafeRoad = shuns && !shunned && options.length > 0;
  // staying put is always possible
  const waitScore = 3 + (s.morale < 0.4 ? 12 : 0) + (s.hull < 50 ? 10 : 0);
  options.push({ key: 'opt.wait', params: { port: here.id }, score: waitScore, chosen: false, parts: { profit: 0, risk: 0, habit: 1, days: 0.3, danger: 0 }, reasons: [{ key: 'why.nothingWorth', weight: -0.4 }] });

  options.sort((a, b) => b.score - a.score);
  let best = options[0];
  // One of the player's ships is never left idle for good, however its dials are set: after a few
  // days of finding nothing worth the voyage it takes the best road there is.
  let restless = false;
  if (s.own && best.key === 'opt.wait') {
    if (!s.own.idleT) s.own.idleT = w.t;
    const road = options.find((o) => o.dest);
    if (road && w.t - s.own.idleT >= IDLE_HOURS) { best = road; restless = true; }
  }
  best.chosen = true;
  // (a careful captain who would have taken another road for a bounty, had he loaded for it, says that too)
  const passed = options.find((o) => o !== best && o.bundle?.wary && o.dest && (o.chased ?? -Infinity) > best.score);
  if (passed) best.reasons.unshift({ key: 'why.orderWary', params: { port: passed.dest!, good: passed.bundle!.wary! }, weight: 0.3 });
  // the roads left aside are not offered among the choices weighed
  const shown: DecisionOption[] = options.filter((o) => o.score > -50000 || o === best).slice(0, 5).map(({ key, params, score, parts, chosen }) => ({ key, params, score: Math.round(score * 10) / 10, parts, chosen }));

  // a ship told to await orders that has waited long enough says so
  if (unbidden) best.reasons.unshift({ key: 'why.noOrders', weight: 0.3 });
  if (restless) best.reasons.unshift({ key: 'why.idleLong', params: { days: Math.round(IDLE_HOURS / 24) }, weight: 0.3 });
  if (shunned && best.dest) best.reasons.push({ key: 'why.shunned', params: { n: shunned }, weight: 0.3 });
  if (noSafeRoad && best.dest && best.shun) best.reasons.push({ key: 'why.noSafeRoad', weight: -0.3 });

  if (best.key === 'opt.wait') {
    s.busyUntil = w.t + range(w, 5, 10);
    s.decision = { t: w.t, key: 'goal.wait', params: { port: here.id }, reasons: best.reasons, options: shown };
    return;
  }

  const dest = best.dest!;
  let expected = 0;
  let spent = 0;
  let goods: Partial<Record<GoodId, number>> = {};
  let top: GoodId | undefined;
  let hoped = 0;
  if (best.key === 'opt.trade') {
    const b = buildBundle(w, s, here, dest, true);
    expected = b.revenue - b.cost;
    spent = b.cost;
    goods = b.goods;
    top = b.top;
    hoped = b.bounty;
    if (b.qty > 0) fx(w, { kind: 'trade', pos: PORT[here.id].dock, portId: here.id, shipId: s.id });
  }
  m.trip = { from: here.id, to: dest, startT: w.t, expected, spent, goods, incident: false };
  if (hoped > 0) { m.trip.hoped = hoped; m.trip.hopedAt = w.t; }
  s.decision = {
    t: w.t,
    key: best.key === 'opt.trade' ? 'goal.trade' : 'goal.ballast',
    params: { port: dest, from: here.id, good: top ?? '', qty: cargoUnits(s), expected: Math.round(expected) },
    // (the captain's habit of staking little or much is said last, and gives way to the reasons of this one choice)
    reasons: sayOf([...best.reasons, ...(best.stake ? [{ key: best.stake === 'high' ? 'why.stakeHigh' : 'why.stakeLow', weight: best.stake === 'high' ? 0.25 : 0.2 }] : [])]),
    options: shown,
  };
  // (one of the player's ships keeps what its captain said of the road for its logbook: logbook.ts)
  setOut(s, s.decision.reasons);
  depart(w, s, dest);
}

/**
 * The Keeper has named a harbour: load for it if asked (cargo already aboard stays aboard and
 * is sold there too) and put to sea. Only called for a docked ship.
 */
export function sailByOrder(w: World, s: Ship, dest: string, load: boolean) {
  const here = w.ports[s.portId!];
  const m = s.merchant!;
  const reasons: Reason[] = [{ key: 'why.keeperWord', params: { port: dest }, weight: 1 }];
  let trip = m.trip && cargoUnits(s) > 0 ? m.trip : undefined;
  // (a bounty reckoned on for the harbour the captain had chosen is not reckoned on for another)
  if (trip) { if (trip.to !== dest) { delete trip.hoped; delete trip.hopedAt; } trip.to = dest; }
  else trip = m.trip = { from: here.id, to: dest, startT: w.t, expected: 0, spent: 0, goods: {}, incident: false };
  trip.bidden = true; // (the player named the harbour: the ship's book counts this voyage apart, shipbook.ts)
  let top: GoodId | undefined;
  if (load) {
    const b = buildBundle(w, s, here, dest, true);
    trip.expected += b.revenue - b.cost;
    trip.spent += b.cost;
    if (b.bounty > 0) { trip.hoped = (trip.hoped ?? 0) + b.bounty; trip.hopedAt = w.t; }
    for (const g of GOOD_IDS) if (b.goods[g]) trip.goods[g] = (trip.goods[g] ?? 0) + b.goods[g]!;
    top = b.top;
    if (b.qty > 0) {
      fx(w, { kind: 'trade', pos: PORT[here.id].dock, portId: here.id, shipId: s.id });
      const bp = believedPrice(w, s, dest, b.top!);
      const o = b.bounty >= ORDER.told ? bountyOn(w, dest, voyageHours(s, here.id, dest)) : null;
      if (o) reasons.push({ key: 'why.order', params: { port: dest, good: o.good, gold: Math.round(b.bounty) }, weight: 0.8 });
      reasons.push({ key: 'why.cheapHere', params: { good: b.top!, port: here.id, pct: Math.round((here.price[b.top!] / GOOD[b.top!].basePrice - 1) * 100) }, weight: 0.5 });
      reasons.push({ key: bp.age > 20 ? 'why.guessThere' : 'why.dearThere', params: { good: b.top!, port: dest, price: Math.round(bp.p), age: Math.min(bp.age, 99) }, weight: 0.5 });
      // (the harbour is the player's choice, the cargo for it the captain's: how he stakes has its hand in that
      //  too, and he says so as he does of a voyage of his own choosing — nerve.ts)
      if (b.feast >= FEAST_TOLD) reasons.push({ key: 'why.feast', params: { port: dest, gold: Math.round(b.feast) }, weight: 0.3 });
      const told = nerveTold(s);
      if (told === 'high' || (told === 'low' && s.insightUntil <= w.t)) reasons.push({ key: told === 'high' ? 'why.stakeHigh' : 'why.stakeLow', weight: told === 'high' ? 0.25 : 0.2 });
    } else reasons.push({ key: 'why.nothingToLoad', params: { port: dest }, weight: -0.3 });
    // (a careful captain who left crates ashore that only the bounty would have paid for says that: nerve.ts)
    if (b.wary) reasons.push({ key: 'why.orderWary', params: { port: dest, good: b.wary }, weight: 0.3 });
  }
  s.decision = {
    t: w.t, key: 'goal.order',
    params: { port: dest, from: here.id, good: top ?? '', qty: cargoUnits(s), expected: Math.round(trip.expected) },
    reasons, options: [],
  };
  depart(w, s, dest);
}

/** What the captain reckons each harbour would pay, as things stand: the table behind a choice of destination. */
export interface Outlook {
  port: string;
  days: number;
  /** expected profit of the best cargo to be had here for that harbour (null at sea: nothing can be loaded) */
  profit: number | null;
  qty: number;
  top?: GoodId;
  /** chance of trouble on the way, as this captain believes (0..1; 0 at sea, where the road is not yet chosen) */
  risk: number;
}
export function tradeOutlook(w: World, s: Ship): Outlook[] {
  if (!s.merchant) return [];
  const here = s.state === 'docked' && s.portId ? w.ports[s.portId] : null;
  const out: Outlook[] = [];
  for (const d of openPorts(w)) {
    if (here && d.id === here.id) continue;
    if (here) {
      const b = buildBundle(w, s, here, d.id, false);
      out.push({ port: d.id, days: portPath(here.id, d.id).len / (s.baseSpeed * 24), profit: b.qty >= CHUNK ? b.revenue - b.cost : 0, qty: b.qty, top: b.top, risk: routeRisk(w, s, here.id, d.id).p });
    } else {
      out.push({ port: d.id, days: (dist(s.pos, d.dock) * 1.15) / (s.baseSpeed * 24), profit: null, qty: 0, risk: 0 });
    }
  }
  return out.sort((a, b) => (here ? (b.profit ?? 0) / (b.days + 0.45) - (a.profit ?? 0) / (a.days + 0.45) : a.days - b.days));
}

export function depart(w: World, s: Ship, dest: string) {
  const from = s.portId;
  if (s.own) s.own.waitT = s.own.idleT = 0;
  notePacked(s, cargoUnits(s));
  // (it is no harbour's guest once it has left, and what it may count on where it is bound is kept: roam.ts)
  noteLeaving(w, s, dest, from ? voyageHours(s, from, dest) : 0);
  // (…nor its home harbour's own ship on the quay; bound for home, the dial as it stands is the most that will be worth: home.ts)
  noteHomeLeaving(w, s, dest);
  s.state = 'sailing';
  s.portId = null;
  s.destPortId = dest;
  const pts = from ? portPath(from, dest).pts : seaPath(s.pos, dest);
  // each crew keeps its own line a little off the common track
  const off = (s.captain.portraitSeed % 17) - 8;
  const mid = pts.map((p, i) => (i === 0 || i === pts.length - 1 ? p : { x: p.x + off * 0.9, y: p.y + off * 0.7 }));
  setPath(s, mid);
}

function shareNews(w: World, s: Ship, port: PortState) {
  const m = s.merchant!;
  const day = dayOf(w.t);
  const cunning = s.captain.traits.cunning;
  for (const p of openPorts(w)) {
    if (p.id === port.id) continue;
    const mine = m.prices[p.id];
    const theirs = port.news.prices[p.id];
    if (theirs && (!mine || theirs.day > mine.day)) {
      // a sharp captain listens well; a dull one catches only some of the talk
      if (rand(w) < 0.75 + 0.25 * cunning) m.prices[p.id] = { day: theirs.day, p: { ...theirs.p } };
    } else if (mine && (!theirs || mine.day > theirs.day)) {
      port.news.prices[p.id] = { day: mine.day, p: { ...mine.p } };
    }
  }
  port.news.prices[port.id] = { day, p: { ...port.price } };
  for (const wid in m.danger) {
    const talk = port.news.danger[wid] ?? 0;
    // tell the harbour what we saw, and take the harbour's word into account
    if (m.danger[wid] > talk) port.news.danger[wid] = lerp(talk, m.danger[wid], 0.5);
    m.danger[wid] = lerp(m.danger[wid], Math.max(talk, 0.04), 0.3);
  }
}

export function merchantArrive(w: World, s: Ship, portId: string) {
  const port = w.ports[portId];
  const def = PORT[portId];
  const m = s.merchant!;
  const tr = s.captain.traits;
  s.state = 'docked';
  s.portId = portId;
  s.destPortId = null;
  s.pursuerId = null;
  s.speed = 0;
  s.path = [];
  port.visitsToday++;
  // the Keeper's order to come here has been carried out
  if (s.own?.order?.kind === 'sail' && s.own.order.port === portId) s.own.order = null;

  // ran for shelter somewhere other than the market we were bound for: keep the cargo, try again
  if (m.trip && portId !== m.trip.to && cargoUnits(s) > 0 && (portId === m.trip.from || rand(w) < 0.6)) {
    s.busyUntil = w.t + range(w, 2, 5);
    s.morale = clamp(s.morale + 0.02, 0, 1);
    shareNews(w, s, port);
    s.decision = { t: w.t, key: 'goal.shelter', params: { port: portId, dest: m.trip.to }, reasons: [{ key: 'why.sheltering', params: { port: m.trip.to }, weight: -0.4 }], options: [] };
    return;
  }

  // (a call: a harbour knows a ship that keeps coming back — regular.ts. A ship chased back empty to the harbour it
  //  left, or into another than it was bound for, has not come to trade.
  //  …and one that has not been in for a long while is made much of for this stay — roam.ts.
  //  …and one that has come home, if its captain holds to home, is its harbour's own ship for this stay — home.ts.)
  if (!m.trip || portId === m.trip.to) { noteCall(w, s, portId); noteLanding(w, s, portId); noteHomeLanding(w, s, portId); }
  // (driven into another harbour, and the voyage ends here: what it was promised at home for that voyage is over)
  else noteHomeAstray(s);

  // --- sell everything
  const tariff = duesOf(w, port, s);
  const patron = patronStep(port, s.factionId);
  const dearer = edgeOf(w, port, s);
  const haggle = (1 + 0.04 * (tr.cunning - 0.5)) * (1 + dearer);
  let revenue = 0;
  let bounty = 0;
  let units = 0;
  let topGood: GoodId | undefined;
  let topVal = 0;
  for (const g of GOOD_IDS) {
    const q = s.cargo[g];
    if (!q) continue;
    const val = sellValue(portId, g, port.stock[g], q) * haggle;
    port.stock[g] += q;
    revenue += val;
    units += q;
    // (a harbour that has cried an order for this pays its bounty on the crates it still wants: orders.ts)
    bounty += claim(w, s, port, g, q);
    if (val > topVal) { topVal = val; topGood = g; }
    // (the player's ships stand outside the houses' quarrels over price: they neither undercut nor are undercut,
    //  and leave no mark for the next seller — else a fleet of five is at feud with every house within a year
    //  through no choice of its owner, and a sea of many players' ships would turn every house against them)
    if (!s.own) {
      const prev = port.lastSale?.[g];
      if (prev && prev.f !== s.factionId && w.t - prev.t < 20 && FACTION[prev.f]?.kind === 'merchant' && rand(w) < 0.5) {
        undercut(w, s.factionId, prev.f, portId, g);
      }
      // bread or fish brought to another house's home when its larder was thin is remembered kindly (relations.ts)
      const host = PORT[portId].homeFaction;
      if (host && host !== s.factionId && GOOD[g].cls === 'staple') {
        const eaten = consRate(w, port, g);
        fedHome(w, s.factionId, host, portId, g, eaten > 0.01 ? (port.stock[g] - q) / eaten : 30);
      }
      (port.lastSale ||= {})[g] = { f: s.factionId, t: w.t };
    }
  }
  s.cargo = {};
  // (what the patronage came to on this call: the patron's price, and the dues that were not asked)
  //  — unless the better price was kin's: that goes into the flag's ledger, with the dues the ship's own name would have been asked
  //  — and the regular's part of the better price goes into the ship's own book (regular.ts)
  const byKin = kinPrice(w, port, s);
  const better = (revenue * dearer) / (1 + dearer);
  const { regular: mine, roam: far, home: homes } = ownParts(w, port, s, better);
  if (patron >= 1) notePatronGain(port, s.factionId, (byKin ? 0 : better - mine - far - homes) + (revenue / (1 + dearer)) * plainDuesOf(w, port, s));
  if (byKin) noteFlagGain(w, s, better - mine - far - homes);
  // (the harbour's dues are taken from the whole price: the ship keeps the rest of it)
  noteRegularGain(s, mine * (1 - tariff));
  noteRoamGain(s, far * (1 - tariff));
  noteHomeGain(s, homes * (1 - tariff));
  noteFlagGain(w, s, duesSpared(w, port, s, revenue));
  const tax = revenue * tariff;
  revenue -= tax;
  port.treasury += tax;
  // (the bounty is the harbour's gift out of its chest, not trade: no dues are taken of it, and the day's trade does not count it)
  s.gold += revenue + bounty;
  port.tradeToday += revenue;

  const trip = m.trip;
  if (trip) {
    const profit = revenue + bounty - trip.spent;
    // (sailed for a bounty and came in to find the order filled by others, or its day past: orders.ts)
    const hoped = portId === trip.to ? trip.hoped ?? 0 : 0;
    const late = tooLate(w, portId, hoped, bounty, trip.hopedAt ?? trip.startT);
    if (late) emit(w, { type: 'ev.orderLate', tag: 'trade', weight: 1, ships: [s.id], portId, pos: def.dock, factions: [s.factionId], data: { gold: Math.round(hoped - bounty) } });
    const daysTaken = Math.max(0.2, (w.t - trip.startT) / 24);
    s.stats.profit += profit;
    s.stats.trips++;
    m.ledger.unshift({ from: trip.from, to: portId, day: dayOf(w.t), profit: Math.round(profit), expected: Math.round(trip.expected), good: topGood });
    if (m.ledger.length > 12) m.ledger.pop();

    // --- learning: the route's habit weight follows how the trip actually went
    const key = trip.from + '>' + trip.to;
    if (portId === trip.to) {
      const old = m.routePref[key] ?? 1;
      let outcome: number;
      // (what the road is worth is what its market paid against what was reckoned of the market: a bounty won or
      //  missed says nothing of the road for next time — orders.ts)
      if (trip.spent > 0) outcome = clamp((profit - bounty) / Math.max(40, Math.abs(trip.expected - (trip.hoped ?? 0))), -1, 2);
      else outcome = 0.5;
      if (trip.incident) outcome -= 0.6;
      const target = clamp(0.55 + 0.6 * outcome, 0.4, 2);
      m.routePref[key] = lerp(old, target, 0.3);
    } else {
      // had to run somewhere else: remember the intended run as a bad idea
      m.routePref[key] = lerp(m.routePref[key] ?? 1, 0.45, 0.35);
    }

    // crew share & house tithe
    if (profit > 0) {
      const tithe = profit * 0.12;
      s.gold -= tithe;
      // (a ship of the player's under a house's flag: the house takes its share first, out of what the purse would have had)
      // (never more than the tithe: FLAG.share.max is below it)
      const share = houseShare(w, s, profit);
      w.factions[s.factionId].treasury += tithe - share;
      if (s.own) {
        s.own.paid += tithe - share;
        note(w, s, 'earned', tithe - share);
        note(w, s, 'share', share);
      }
      s.morale = clamp(s.morale + clamp(profit / 900, 0, 0.14), 0, 1);
    } else {
      s.morale = clamp(s.morale + clamp(profit / 700, -0.16, 0), 0, 1);
    }

    // --- records (a passage that carried nothing and bought nothing is no voyage to tell of)
    if (units > 0 || trip.spent > 0) {
      noteVoyage(w, s, profit, !!trip.bidden);
      const st = w.stats;
      const lane = (st.lanes[key] ||= { key, from: trip.from, to: trip.to, trips: 0, value: 0, profit: 0, raids: 0, goods: {} });
      lane.trips += 1;
      lane.value += revenue;
      lane.profit += profit;
      for (const g of GOOD_IDS) if (trip.goods[g]) lane.goods[g] = (lane.goods[g] ?? 0) + trip.goods[g]!;
      let lg: GoodId | undefined;
      let lq = 0;
      for (const g of GOOD_IDS) if ((lane.goods[g] ?? 0) > lq) { lq = lane.goods[g]!; lg = g; }
      lane.topGood = lg;
      st.today.trades++;
      st.today.tradeValue += revenue;
      st.totals.trades++;
      st.totals.tradeValue += revenue;
      if (!st.today.bestTrip || profit > st.today.bestTrip.profit) st.today.bestTrip = { ship: s.id, profit: Math.round(profit), from: trip.from, to: portId, good: topGood };

      const big = profit > 600 + s.capacity * 6;
      const bad = profit < -120;
      emit(w, {
        type: bad ? 'ev.tradeLoss' : big ? 'ev.tradeBig' : 'ev.trade',
        tag: 'trade', weight: big || bad ? 2 : 1, ships: [s.id], portId, pos: def.dock, factions: [s.factionId],
        data: { from: trip.from, good: topGood ?? '', qty: units, kinds: GOOD_IDS.reduce((a, g) => a + ((trip.goods[g] ?? 0) > 0 ? 1 : 0), 0), load: GOOD_IDS.reduce((a, g) => a + (trip.goods[g] ?? 0), 0), profit: Math.round(profit), expected: Math.round(trip.expected), days: Math.round(daysTaken * 10) / 10 },
      });
      if (revenue > 0) fx(w, { kind: 'coins', pos: def.dock, portId, shipId: s.id, power: clamp(profit / 400, 0.2, 1.5) });
      if (trip.expected > 90 && profit < trip.expected * 0.25 && portId === trip.to && !trip.incident && !late) {
        // the news was stale (or false)
        const liar = port.planted?.[topGood ?? 'grain'];
        if (liar && liar !== s.factionId) {
          shiftRelation(w, s.factionId, liar, -9, 'rel.falseRumor', { port: portId });
          delete port.planted![topGood ?? 'grain'];
        }
      }
    }
    // (one of the player's ships writes the voyage into its logbook: logbook.ts)
    logVoyage(w, s, trip, portId, units, revenue, profit, units > 0 || trip.spent > 0, bounty, late, far * (1 - tariff), homes * (1 - tariff));
    m.trip = undefined;
    // (a change of strategy made while this voyage was under way counts from here: shipbook.ts)
    voyageOver(w, s);
  }

  shareNews(w, s, port);
  m.prices[portId] = { day: dayOf(w.t), p: { ...port.price } };
  port.standing[s.factionId] = clamp((port.standing[s.factionId] ?? 0) + 0.6, -100, 100);

  // --- repairs, hands, guards
  let rest = range(w, 3, 6.5);
  if (s.hull < 82 && s.gold > 60) {
    // (a patron's ships are mended at half the price and in half the time; so are the player's under a house's flag, at the house's home harbours)
    const kin = patron < 1 && kinHarbour(w, s, portId);
    const easy = patron >= 1 ? PATRON.repair : kin ? FLAG.repair : 1;
    const pts = Math.min(100 - s.hull, Math.floor((s.gold - 40) / (2.2 * easy)));
    if (pts > 0) {
      s.hull += pts;
      s.gold -= pts * 2.2 * easy;
      rest += pts * 0.22 * easy;
      if (kin) noteFlagGain(w, s, pts * 2.2 * (1 - easy));
      else if (easy < 1) notePatronGain(port, s.factionId, pts * 2.2 * (1 - easy));
    }
  }
  while (s.crew < s.maxCrew && s.gold > 120) { s.crew++; s.gold -= 18; }
  if (s.stats.attacked > 0 && m.ledger[0] && s.gold > 320 && s.arms < 1.1) {
    // adaptation: a crew that was hit recently spends on guards, the cautious ones first
    const hitRecently = s.log.slice(-6).some((id) => { const e = w.chronicle.find((x) => x.id === id); return !!e && e.tag === 'piracy' && w.t - e.t < 24 * 6; });
    // (the player's ships do as their standing rule says)
    if (hitRecently && (s.own ? s.own.rules.hireGuards : rand(w) < 0.25 + 0.6 * (1 - tr.bold))) {
      s.arms = Math.min(1.15, s.arms + 0.14);
      s.gold -= 95;
      emit(w, { type: 'ev.hireGuards', tag: 'crew', weight: 1, ships: [s.id], portId, pos: def.dock, data: {} });
    }
  }
  if (s.gold > 3200 && portId === s.homePortId && port.works < 5 && !s.own) {
    // a rich captain gives back: endowing the home harbour is how wealth re-enters the towns
    // (not a captain of the player's: their surplus is the purse's, and what a harbour is given is for the player
    //  to choose — patronage, fleet.ts)
    s.gold -= 1600;
    port.works = Math.min(5, port.works + 0.25);
    port.prosperity = clamp(port.prosperity + 0.05, 0, 1);
    port.standing[s.factionId] = clamp((port.standing[s.factionId] ?? 0) + 8, -100, 100);
    emit(w, { type: 'ev.endow', tag: 'port', weight: 2, ships: [s.id], portId, pos: def.dock, factions: [s.factionId], data: { gold: 1600 } });
    fx(w, { kind: 'invest', pos: def.town, portId });
  } else if (s.gold > 3200) {
    const gift = (s.gold - 2400) * 0.5;
    s.gold -= gift;
    w.factions[s.factionId].treasury += gift;
    if (s.own) {
      s.own.paid += gift;
      note(w, s, 'earned', gift);
    }
  }
  // (a ship of the player's told not to enlarge itself keeps the coin, and the surplus goes to the fleet's purse)
  // (and each of the player's hulls can only be widened so far: a runner never becomes a hauler)
  // (and widens it only when the hold has been sailing full: an empty hold only costs upkeep)
  if (s.gold > 1700 && canWiden(s) && (!s.own || (s.own.rules.refit && s.own.packed >= PACKED_ENOUGH)) && rand(w) < 0.35) {
    s.capacity += WIDEN;
    s.maxCrew += 1;
    s.gold -= 700;
    // (the player is not told the figures of their own hulls: see yard.ts)
    emit(w, { type: s.own ? 'ev.own.refit' : 'ev.refit', tag: 'crew', weight: 1, ships: [s.id], portId, pos: def.dock, data: { cap: s.capacity } });
  }
  // (in a harbour that counts them its patron's, the crew rests as it does at home)
  const homeRest = portId === s.homePortId || patron >= 1 || kinHarbour(w, s, portId) ? 0.1 : 0.04;
  const feast = port.festivalUntil > w.t ? 0.12 : 0;
  s.morale = clamp(s.morale + homeRest + feast, 0, 1);
  s.busyUntil = w.t + rest;
  s.decision = { t: w.t, key: 'goal.resting', params: { port: portId }, reasons: [{ key: 'why.unloading', weight: 0.2 }], options: [] };
}

/** a pirate has been spotted closing in: run, hold course or stand? */
export function merchantThreat(w: World, s: Ship, pirate: Ship, ownStrength: number, theirStrength: number) {
  if (s.pursuerId === pirate.id) return;
  s.pursuerId = pirate.id;
  if (s.merchant?.trip) s.merchant.trip.incident = true;
  const tr = s.captain.traits;
  // nearest refuge by sea
  let refuge = s.destPortId ?? s.homePortId;
  let refD = Infinity;
  for (const p of openPorts(w)) {
    if (p.kind === 'haven') continue;
    const d = dist(p.dock, s.pos);
    // don't run toward the pirate
    const toward = (p.dock.x - s.pos.x) * (pirate.pos.x - s.pos.x) + (p.dock.y - s.pos.y) * (pirate.pos.y - s.pos.y);
    const eff = d * (toward > 0 ? 1.8 : 1);
    if (eff < refD) { refD = eff; refuge = p.id; }
  }
  const ratio = ownStrength / Math.max(1, theirStrength);
  const sFlee = 40 + (1 - tr.bold) * 40 + (refD < 200 ? 25 : 0) - ratio * 20;
  const sHold = 20 + tr.bold * 35 + ratio * 30 + (refD > 400 ? 15 : 0);
  const opts: DecisionOption[] = [
    { key: 'opt.flee', params: { port: refuge }, score: Math.round(sFlee), parts: { strength: Math.round(ratio * 100), dist: Math.round(refD) }, chosen: false },
    { key: 'opt.hold', params: { port: s.destPortId ?? '' }, score: Math.round(sHold), parts: { strength: Math.round(ratio * 100), dist: 0 }, chosen: false },
  ];
  const flee = sFlee + gauss(w) * 8 > sHold;
  opts[flee ? 0 : 1].chosen = true;
  if (flee) {
    s.state = 'fleeing';
    s.destPortId = refuge;
    setPath(s, seaPath(s.pos, refuge));
    s.decision = {
      t: w.t, key: 'goal.flee', params: { port: refuge, ship: pirate.id },
      reasons: [
        { key: 'why.pursued', params: { ship: pirate.id }, weight: -1 },
        { key: ratio < 0.7 ? 'why.outgunned' : 'why.cautious', params: { pct: Math.round(ratio * 100) }, weight: -0.6 },
      ],
      options: opts,
    };
    fx(w, { kind: 'flee', pos: { ...s.pos }, shipId: s.id });
  } else {
    s.decision = {
      t: w.t, key: 'goal.hold', params: { port: s.destPortId ?? '', ship: pirate.id },
      reasons: [
        { key: 'why.pursued', params: { ship: pirate.id }, weight: -1 },
        { key: 'why.standFirm', params: { pct: Math.round(ratio * 100) }, weight: 0.5 },
      ],
      options: opts,
    };
  }
}

/** the chase is over without a fight */
export function merchantShookOff(w: World, s: Ship, pirate: Ship) {
  s.pursuerId = null;
  const m = s.merchant;
  if (!m) return; // it turned pirate while being chased
  s.stats.escaped++;
  s.morale = clamp(s.morale + 0.04, 0, 1);
  const here = pirate.destWaterId ?? '';
  if (m && here) m.danger[here] = clamp((m.danger[here] ?? 0.1) + 0.2, 0, 1);
  emit(w, { type: 'ev.escaped', tag: 'piracy', weight: 1, ships: [s.id, pirate.id], pos: { ...s.pos }, factions: [s.factionId, pirate.factionId], data: {} });
  if (s.state === 'fleeing' && s.alive) {
    // carry on to where we were going if it is not much farther than the refuge
    const want = m.trip?.to;
    if (want && s.destPortId !== want) {
      const toWant = pathLength(seaPath(s.pos, want));
      const toRef = pathLength(seaPath(s.pos, s.destPortId!));
      if (toWant < toRef * 2.5 || s.captain.traits.bold > 0.6) {
        s.destPortId = want;
        setPath(s, seaPath(s.pos, want));
      }
    }
    s.state = 'sailing';
    s.decision = { t: w.t, key: 'goal.resume', params: { port: s.destPortId ?? '' }, reasons: [{ key: 'why.shookOff', params: { ship: pirate.id }, weight: 0.6 }], options: [] };
  }
}

export function stepMerchant(w: World, s: Ship, dt: number) {
  if (s.state === 'docked') {
    s.speed = 0;
    if (w.t >= s.busyUntil) merchantPlan(w, s);
    return;
  }
  if (s.state === 'sailing' || s.state === 'fleeing') {
    if (!s.destPortId) { s.destPortId = s.homePortId; setPath(s, seaPath(s.pos, s.homePortId)); }
    if (followPath(w, s, dt)) merchantArrive(w, s, s.destPortId!);
  }
}

export type { MerchantMemory };
export const _waterName = (id: string) => WATER[id]?.name.en ?? id;
