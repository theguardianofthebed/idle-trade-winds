// ---------------------------------------------------------------------------
// The main loop. One tick = 0.1 game hours.
// ---------------------------------------------------------------------------
import { TICK, dayOf, emit } from './chronicle';
import { FAVOR_DAILY, turnsAside } from './boon';
import { dailyCalamity, dailyMend } from './calamity';
import { dailySuccession } from './succession';
import { sinkShip } from './combat';
import { closeDaybook, note } from './daybook';
import { markVoyage } from './logbook';
import { dailyCrews } from './crew';
import { dailyPatronage } from './fleet';
import { FACTIONS, GOOD_IDS, PORTS, WATERS, openPorts, waterAt } from './data';
import { dailyPort, shortageWatch, tickPort } from './economy';
import { dailyFinds } from './finds';
import { dailyFortune, dailyGrowth } from './growth';
import { dailySettling } from './settle';
import { dailyIncidents, dailyPetitions } from './incidents';
import { dailyOrders } from './orders';
import { stepMerchant } from './merchants';
import { dailyInfamy } from './infamy';
import { dailyMasters } from './master';
import { pirateDaily, stepPirate } from './pirates';
import { driftRelations } from './relations';
import { chance, clamp } from './rng';
import { STORM_HARM, weatherAt } from './sailing';
import { stepWarden } from './wardens';
import { tickWeather } from './weather';
import { emptyDay, netWorth } from './world';
import { batter } from './yard';
import type { World } from './types';

export { TICK };

let baseline: Record<string, Record<string, number>> | null = null;
function relationBaseline(): Record<string, Record<string, number>> {
  if (baseline) return baseline;
  baseline = {};
  for (const f of FACTIONS) {
    baseline[f.id] = {};
    for (const o of FACTIONS) {
      if (o.id === f.id) continue;
      let r = 0;
      if (f.kind === 'merchant' && o.kind === 'merchant') r = 12;
      if (f.kind === 'pirate' && o.kind === 'pirate') r = -15;
      if ((f.kind === 'pirate') !== (o.kind === 'pirate')) r = -45;
      if ((f.kind === 'warden' && o.kind === 'pirate') || (f.kind === 'pirate' && o.kind === 'warden')) r = -85;
      if ((f.kind === 'warden' && o.kind === 'merchant') || (f.kind === 'merchant' && o.kind === 'warden')) r = 30;
      baseline[f.id][o.id] = r;
    }
  }
  return baseline;
}

function stormToll(w: World, dt: number) {
  for (const s of w.ships) {
    if (!s.alive || s.state === 'docked') { if (s.stormHurt) s.stormHurt = 0; continue; }
    const wx = weatherAt(w, s.pos);
    if (wx.storm > STORM_HARM) {
      if (chance(w, dt * 0.5 * wx.storm)) {
        // (a blessed ship is passed by most of the blows: boon.ts)
        if (turnsAside(w, s, 'storm', wx.cell?.name ? { storm: wx.cell.name.en, stormKo: wx.cell.name.ko } : {})) continue;
        const hit = batter(s, (2 + 7 * wx.storm) * (1.25 - s.captain.traits.cunning * 0.5));
        s.stormHurt += hit;
        s.morale = clamp(s.morale - 0.012, 0, 1);
        if (s.merchant) {
          const wid = waterAt(s.pos.x, s.pos.y);
          s.merchant.danger[wid] = clamp((s.merchant.danger[wid] ?? 0.1) + 0.03, 0, 1);
          if (s.merchant.trip && s.stormHurt > 14) { s.merchant.trip.incident = true; markVoyage(s, 'storm'); }
        }
        if (s.hull <= 0) {
          sinkShip(w, s, 'storm');
          continue;
        }
        if (s.stormHurt > 18 && s.stormHurt - hit <= 18) {
          note(w, s, 'storms');
          emit(w, { type: 'ev.stormDamage', tag: 'weather', weight: 2, ships: [s.id], pos: { ...s.pos }, factions: [s.factionId], data: { storm: wx.cell?.name?.en ?? 'a squall', stormKo: wx.cell?.name?.ko ?? '돌풍', hull: Math.round(s.hull) } });
        }
      }
    } else if (s.stormHurt) s.stormHurt = 0;
  }
}

function endOfDay(w: World) {
  const st = w.stats;
  const day = dayOf(w.t) - 1;
  dailyCrews(w);
  dailyFinds(w);
  dailyFortune(w);
  for (const p of PORTS) {
    dailyPort(w, w.ports[p.id]);
    dailyGrowth(w, w.ports[p.id]);
    // (a town burnt by a great fire builds again, a few crates of timber a day: calamity.ts — no die)
    dailyMend(w, w.ports[p.id]);
    dailyPatronage(w, w.ports[p.id]);
    shortageWatch(w, w.ports[p.id]);
  }
  // (after the harbours have closed their day: an order is cried on what the day's prices have been)
  dailyOrders(w);
  dailySettling(w);
  for (const s of w.ships) if (s.alive && s.pirate) pirateDaily(w, s);

  // waters calm down unless trouble keeps coming
  for (const wd of WATERS) {
    const wa = w.waters[wd.id];
    wa.history.push(wa.incidentsToday);
    if (wa.history.length > 30) wa.history.shift();
    wa.incidentsToday = 0;
    wa.danger *= 0.9;
    // warden presence soothes
    const wardens = w.ships.filter((s) => s.alive && s.kind === 'warden' && s.state === 'patrolling' && s.destWaterId === wd.id).length;
    if (wardens) wa.danger *= 0.9;
  }
  // lanes: recent activity matters most
  for (const k in st.lanes) {
    const l = st.lanes[k];
    l.trips *= 0.93;
    l.value *= 0.93;
    l.profit *= 0.93;
    l.raids *= 0.93;
    for (const g of GOOD_IDS) if (l.goods[g]) l.goods[g]! *= 0.93;
    if (l.trips < 0.05) delete st.lanes[k];
  }
  driftRelations(w, relationBaseline());
  dailyIncidents(w);
  dailyPetitions(w);
  // (last of the day's dice, so that a sea in which no town can burn yet is die for die what it was: calamity.ts)
  dailyCalamity(w);
  // (…and after it, a captain grown old comes ashore: no die until one does — succession.ts)
  dailySuccession(w);
  // (…and last of all a pirate who has won many raids has a price put on his head: no die at all — infamy.ts)
  dailyInfamy(w);
  // (…and after everything a master of a house may make way, and a charter change hands: no die either — master.ts)
  dailyMasters(w);

  // --- close the day's page
  const today = st.today;
  const open = openPorts(w);
  today.day = day;
  for (const g of GOOD_IDS) {
    let sum = 0;
    for (const p of open) sum += w.ports[p.id].price[g];
    const avg = sum / open.length;
    today.avgPrice[g] = Math.round(avg * 10) / 10;
    st.priceHistory[g].push(today.avgPrice[g]!);
    if (st.priceHistory[g].length > 60) st.priceHistory[g].shift();
  }
  today.merchantWorth = Math.round(w.ships.filter((s) => s.alive && s.kind === 'merchant').reduce((a, s) => a + netWorth(w, s), 0));
  today.pirateWorth = Math.round(w.ships.filter((s) => s.alive && s.kind === 'pirate').reduce((a, s) => a + netWorth(w, s), 0));
  today.pop = Math.round(open.reduce((a, p) => a + w.ports[p.id].pop, 0));
  st.days.push(today);
  if (st.days.length > 90) st.days.shift();
  st.today = emptyDay(day + 1);
  closeDaybook(w, day);

  w.player.favor = Math.min(w.player.favorMax, w.player.favor + FAVOR_DAILY);
  // clear wrecks
  w.ships = w.ships.filter((s) => s.alive || w.t < s.busyUntil);
}

export function stepWorld(w: World, dt = TICK) {
  const prevHour = Math.floor(w.t);
  const prevDay = dayOf(w.t);
  w.t += dt;
  tickWeather(w, dt);
  for (let i = 0; i < w.ships.length; i++) {
    const s = w.ships[i];
    if (!s.alive) continue;
    if (s.kind === 'merchant') stepMerchant(w, s, dt);
    else if (s.kind === 'pirate') stepPirate(w, s, dt);
    else stepWarden(w, s, dt);
  }
  stormToll(w, dt);
  if (Math.floor(w.t) !== prevHour) {
    for (const p of PORTS) tickPort(w, w.ports[p.id], 1 / 24);
    w.ships = w.ships.filter((s) => s.alive || w.t < s.busyUntil);
  }
  if (dayOf(w.t) !== prevDay) endOfDay(w);
}

/** run the world forward without rendering (tests, balancing, fast-forward) */
export function advance(w: World, hours: number) {
  const n = Math.round(hours / TICK);
  for (let i = 0; i < n; i++) {
    stepWorld(w, TICK);
    w.fx.length = 0;
  }
}
