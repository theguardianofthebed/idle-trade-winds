// How many ships of players can one sea carry?
//   npx tsx scripts/crowdcheck.ts [days] [seed...]
// The owner's rule for the game with many players: the world stays steady however many they are, and the players
// add only a little unrest of their own. The game as it stands knows one player with five ships; this puts the ships
// of many on the same sea (scripts/grant.ts, grantBeyond) and holds every sea against the same sea with no ship of a
// player's on it.
//   CROWDS=0,5,25,50,100,200   how many ships of players are LAUNCHED (five to a player). A sea that cannot keep them
//                              loses them again: read every row by "afloat", the mean number of them on the water
//                              over the measured span, not by how many were launched
//   MIX=mixed                  their strategies: mixed (the four ready-made ones and one of the player's own making,
//                              the four hulls) | steady | daring | pathfinder | provider (all alike — the herd: in a
//                              game of many, players copy whatever is said to pay best)
//   SPREAD=30                  days over which they are launched, from day 5 on (0: all on one morning)
//   LEAD=120                   the measured span begins this many days after day 5 (a crowd too large for the sea is
//                              thinned in its second and third month; by day 125 that is over)
//   POOL=1                     every player brings the credit a purse may run to (fleet.ts, OWN_OVERDRAFT): the one purse
//                              begins with that much for each player after the first. POOL=0: one player's credit for all
//   NAME=1                     the crowd sails under one name (there is no second player in the simulation), and a harbour
//                              warms to a name with every call until it asks no dues of it: fifty ships would wear the
//                              dues away ten times as fast as one player's five. So what each call adds to the name's
//                              standing is divided by the number of players. NAME=0: left as the simulation has it
//   ECON=1                     a sea whose harbours make and eat this many times as much (the same harbours, people,
//                              houses, ships and thresholds in gold; only this script knows of it): does a richer sea
//                              carry more ships?
//   PAR=3                      runs at a time
// For each sea and each crowd, over the measured span:
//   the sea      other merchants afloat at the end (at the start of the span; launched, lost — and to what — and turned
//                pirate during it, each a mean per sea), the middle one's worth and what the four houses hold at the end;
//                what an other merchant's voyages bring a day; pirates, raids on other merchants per 100 ship-days;
//                townsfolk of the founding harbours, prosperity; days of unrest (harbour-days) and risings; price cells
//                at the ceiling (×2.7 and over) and in a glut (under ×0.5), of 120; how much a price moves from one day
//                to the next (mean |change|, %). And of ALL ships together, the crowd's too: cargoes sold a day and the
//                gold they fetched a day
//   the crowd    afloat: when the span begins, on average over it, at its end; lost before the span and in it (a mean
//                per sea); what a ship's voyages bring a day, and what it pays into the purse a day (shipbook.ts,
//                toPurse), and all of them together; raids per 100 ship-days; share of its hours at sea with cargo
//                aboard; the longest any of them lay in harbour (since its launch)
//   the cost     milliseconds of reckoning for one day of the world (wall clock, with PAR runs at once: PAR=1 for a
//                figure to quote)
// "A ship's voyages" is the simulation's own count (stats.profit), the same for a player's ship and any other: what the
// cargoes sold for after harbour dues less what they cost, and what was fished out of the sea. Wages and upkeep (some
// 35 to 40 gold a day for a plain trader), repairs, guards, coin taken by pirates are NOT taken off: a ship whose
// voyages bring under 50 a day is living on credit.
// What this cannot tell: the crowd shares ONE purse. A real player's purse bails only that player's ships and is
// spent on hulls; here the pool lends to every ship in debt until it is dry, then every ship in trouble is lost,
// whoever's it would be, and later the pool fills again unspent. So WHICH ships are lost and WHEN is the pool's doing;
// what the sea pays a ship, and what the crowd does to everybody else, is the sea's.
// The ± is the standard error over the seas. A sea is thrown onto another course by a single ship more (the dice
// fall differently from then on), so only differences well beyond the ± say anything.
import './tune';
import { spawn } from 'node:child_process';
import { GOOD, GOOD_IDS, HOUSES, MARKET_PORTS, OWN_FACTION, PORT } from '../src/sim/data';
import { CONS_BASE, PROD_BASE, plainDues } from '../src/sim/economy';
import { DIALS, OWN_MAX, OWN_OVERDRAFT, RULE_IDS, canLaunch, setDial, setRule } from '../src/sim/fleet';
import { toPurse } from '../src/sim/shipbook';
import { advance } from '../src/sim/sim';
import { cargoUnits, createWorld, netWorth } from '../src/sim/world';
import type { DesignId, OwnPreset, Ship, World } from '../src/sim/types';
import { grantBeyond } from './grant';

const LEAD = Number(process.env.LEAD ?? 120);
const SPREAD = Number(process.env.SPREAD ?? 30);
const MIX = process.env.MIX ?? 'mixed';
const POOL = process.env.POOL !== '0';
const NAME = process.env.NAME !== '0';
const ECON = Number(process.env.ECON ?? 1);
if (!(ECON > 0)) throw new Error('ECON must be a number above 0');
if (ECON !== 1) for (const table of [PROD_BASE, CONS_BASE]) for (const port of Object.values(table)) for (const g of Object.keys(port) as (keyof typeof port)[]) port[g] *= ECON;
const CROWDS = (process.env.CROWDS ?? '0,5,25,50,100,200').split(',').map(Number);
const PRESETS: OwnPreset[] = ['steady', 'daring', 'pathfinder', 'provider'];
const HULLS: DesignId[] = ['trader', 'hauler', 'trader', 'runner', 'stout'];
if (MIX !== 'mixed' && !PRESETS.includes(MIX as OwnPreset)) throw new Error(`no mix '${MIX}' (there are: mixed, ${PRESETS.join(', ')})`);
if (!Number.isInteger(LEAD) || LEAD < 0) throw new Error('LEAD must be a whole number of days');
if (SPREAD > LEAD) throw new Error('SPREAD must not be longer than LEAD: every ship is to be afloat before the measured span begins');

/** a number in 0..1 that depends on nothing but `i` and `salt` (the crowd is the same crowd on every sea; the world's own dice are not asked) */
const hash = (i: number, salt: number) => { const x = Math.sin(i * 12.9898 + salt * 78.233) * 43758.5453; return x - Math.floor(x); };

/** the i-th ship of the crowd: where it is built, and how its player has set it */
function launch(w: World, i: number): Ship | null {
  const yards = MARKET_PORTS.filter((p) => canLaunchAt(w, p.id));
  const port = yards[(i * 7 + Math.floor(i / yards.length)) % yards.length].id;
  if (MIX !== 'mixed') return grantBeyond(w, port, MIX as OwnPreset, 'trader');
  const kind = i % 5;
  const s = grantBeyond(w, port, PRESETS[kind % 4], HULLS[(i + Math.floor(i / 5)) % HULLS.length]);
  if (s && kind === 4) {
    // one ship in five is set by hand: every dial and every switch somewhere of its own
    DIALS.forEach((d, k) => setDial(w, s.id, d, Math.round(hash(i, k) * 100) / 100));
    RULE_IDS.forEach((r, k) => setRule(w, s.id, r, hash(i, 10 + k) < 0.5));
  }
  return s;
}
/** may a ship be built here at all (the count of ships afloat is not asked: grantBeyond sees to that) */
const canLaunchAt = (w: World, portId: string) => { const why = canLaunch(w, portId, 'gold').why; return !why || why === 'own.full' || why === 'own.noGold'; };

type Fates = Record<string, number>;
interface Out {
  // the sea
  others: number; othersAtStart: number; othersLost: Fates; othersBorn: number; medianWorth: number; houses: number;
  otherProfit: number; otherTrips: number; otherRaids: number; trades: number; tradeValue: number; pirates: number; wardens: number; pop: number; pros: number;
  unrestDays: number; risings: number; pinned: number; glut: number; swing: number; poorestPort: number;
  // the crowd
  launched: number; afloatAtStart: number; afloatMean: number; afloat: number; lostBefore: Fates; lost: Fates;
  ownProfit: number; ownPurse: number; ownPurseAll: number; ownRaids: number; laden: number; otherLaden: number; idle: number; dues: number;
  // the cost
  msPerDay: number;
}

function run(seed: number, days: number, crowd: number): Out {
  if (!(days > 5 + LEAD)) throw new Error(`nothing to measure: ${days} days end before the span begins (day ${5 + LEAD})`);
  const w = createWorld(seed);
  advance(w, 24 * 5);
  const mine: Ship[] = [];
  const players = Math.max(1, Math.ceil(crowd / OWN_MAX));
  // (the credit of every player after the first: it is nobody's earnings and no figure reads it — what the ships pay
  //  in is read from their own books. It does decide how long ships in debt are kept afloat: see the header.)
  if (POOL && players > 1) w.factions[OWN_FACTION].treasury += (players - 1) * OWN_OVERDRAFT;
  const startH = 5 * 24;
  const fromH = (5 + LEAD) * 24;
  const endH = days * 24;
  /** the hour the i-th ship is launched */
  const due = (i: number) => startH + (crowd > 1 ? (i * SPREAD * 24) / crowd : 0);
  const isOther = (s: Ship) => s.kind === 'merchant' && !s.own;

  // what each ship's voyages have brought, trips made and raids met, followed from day to day (a ship lost on the way
  // is counted up to the day before)
  const seen = new Map<string, { profit: number; trips: number; attacked: number }>();
  const sum = { own: { profit: 0, trips: 0, attacked: 0, shipDays: 0 }, other: { profit: 0, trips: 0, attacked: 0, shipDays: 0 } };
  const follow = (count: boolean) => {
    for (const s of w.ships) {
      if (!s.alive || s.kind !== 'merchant') continue;
      const was = seen.get(s.id);
      const now = { profit: s.stats.profit, trips: s.stats.trips, attacked: s.stats.attacked };
      if (was && count) {
        const to = s.own ? sum.own : sum.other;
        to.profit += now.profit - was.profit;
        to.trips += now.trips - was.trips;
        to.attacked += now.attacked - was.attacked;
        to.shipDays++;
      }
      seen.set(s.id, now);
    }
  };

  // Every merchant that leaves the sea, and how. (The world's graveyard keeps the latest sixty ships of all kinds,
  // newest first, so it is read after every step and not at the end; a merchant that turns pirate keeps its id and
  // is buried nowhere.)
  const merchants = new Map<string, boolean>(); // id → is it one of the crowd
  const gone = new Set<string>();
  const buried = new Set<string>(w.graveyard.map((g) => g.id));
  const lostBefore: Fates = {}, lost: Fates = {}, othersLost: Fates = {};
  const leave = (id: string, fate: string, inSpan: boolean) => {
    if (gone.has(id) || !merchants.has(id)) return;
    gone.add(id);
    const to = merchants.get(id) ? (inSpan ? lost : lostBefore) : inSpan ? othersLost : null;
    if (to) to[fate] = (to[fate] ?? 0) + 1;
  };
  const watch = (inSpan: boolean) => {
    for (const g of w.graveyard) {
      if (buried.has(g.id)) continue;
      buried.add(g.id);
      leave(g.id, g.fate, inSpan);
    }
    for (const s of w.ships) {
      if (merchants.has(s.id)) {
        if (s.alive && s.kind !== 'merchant') leave(s.id, `turned ${s.kind}`, inSpan);
        else if (!s.alive) leave(s.id, 'unknown', inSpan); // (more than sixty gone in one step: the graveyard has forgotten how)
      } else if (s.alive && s.kind === 'merchant') merchants.set(s.id, !!s.own);
    }
  };

  // the name the crowd shares: what a call adds to its standing at a harbour is one player's share of it (header: NAME)
  const name: Record<string, number> = {};
  const oneName = () => {
    for (const p of MARKET_PORTS) {
      const port = w.ports[p.id];
      const now = port.standing[OWN_FACTION] ?? 0;
      const was = name[p.id] ?? 0;
      name[p.id] = now > was ? was + (now - was) / players : now;
      if (now !== 0 || was !== 0) port.standing[OWN_FACTION] = name[p.id];
    }
  };

  const atSea = { own: 0, other: 0 }, laden = { own: 0, other: 0 };
  let pinned = 0, glut = 0, samples = 0, unrestDays = 0, risings = 0, swing = 0, swingN = 0, idle = 0, dues = 0, duesN = 0;
  const moved: Record<string, number> = {};
  let before = new Set<string>();
  let lastPrice: number[] | null = null;
  let fromTally: Map<string, number> | null = null;
  let fromTotals = { trades: 0, tradeValue: 0 };
  let othersAtStart = 0, afloatAtStart = 0, ms = 0, msDays = 0;
  let launchedN = 0;
  /** the other merchants afloat when the measured span begins, and those first seen after it */
  const startIds = new Set<string>();
  const bornIds = new Set<string>();

  watch(false);
  for (let h = startH; h < endH; h += 6) {
    while (launchedN < crowd && due(launchedN) <= h) {
      const s = launch(w, launchedN++);
      if (s) { mine.push(s); merchants.set(s.id, true); }
    }
    if (h === fromH) {
      for (const s of w.ships) if (s.alive && isOther(s)) startIds.add(s.id);
      othersAtStart = startIds.size;
      afloatAtStart = mine.filter((s) => s.alive).length;
      fromTally = new Map(mine.map((s) => [s.id, toPurse(s.own!.tally)]));
      fromTotals = { trades: w.stats.totals.trades, tradeValue: w.stats.totals.tradeValue };
      follow(false);
      before = new Set(w.incidents.filter((i) => i.kind === 'unrest').map((i) => i.portId!));
    }
    const t0 = performance.now();
    advance(w, 6);
    if (h >= fromH) { ms += performance.now() - t0; msDays += 0.25; }
    if (NAME && players > 1) oneName();
    watch(h >= fromH);
    for (const s of mine) {
      if (!s.alive) continue;
      if (s.state !== 'docked') moved[s.id] = w.t;
      idle = Math.max(idle, (w.t - (moved[s.id] ?? s.bornT)) / 24);
    }
    if (h < fromH) continue;
    for (const s of w.ships) {
      if (!s.alive || s.kind !== 'merchant') continue;
      if (!s.own && !startIds.has(s.id)) bornIds.add(s.id);
      const k = s.own ? 'own' : 'other';
      if (s.state !== 'docked') { atSea[k]++; if (cargoUnits(s) > 0) laden[k]++; }
    }
    if ((h + 6) % 24 !== 0) continue;
    // once a day
    samples++;
    follow(true);
    const now = w.incidents.filter((i) => i.kind === 'unrest').map((i) => i.portId!);
    unrestDays += now.length;
    for (const id of now) if (!before.has(id)) risings++;
    before = new Set(now);
    const price: number[] = [];
    for (const p of MARKET_PORTS) {
      if (crowd && PORT[p.id].kind !== 'haven') { dues += plainDues(w.ports[p.id], OWN_FACTION); duesN++; }
      for (const g of GOOD_IDS) {
        const v = w.ports[p.id].price[g];
        const r = v / GOOD[g].basePrice;
        if (r > 2.7) pinned++;
        if (r < 0.5) glut++;
        price.push(v);
      }
    }
    if (lastPrice) for (let k = 0; k < price.length; k++) { swing += Math.abs(Math.log(price[k] / lastPrice[k])); swingN++; }
    lastPrice = price;
  }

  const others = w.ships.filter((s) => s.alive && isOther(s));
  const worth = others.map((s) => netWorth(w, s)).sort((a, b) => a - b);
  let ownPurse = 0;
  for (const s of mine) if (fromTally?.has(s.id)) ownPurse += toPurse(s.own!.tally) - fromTally.get(s.id)!;
  const per = (x: number, d: number) => (d > 0 ? x / d : 0);
  return {
    others: others.length,
    othersAtStart,
    othersLost,
    othersBorn: bornIds.size,
    medianWorth: worth[worth.length >> 1] ?? 0,
    houses: HOUSES.filter((f) => f.kind === 'merchant').reduce((a, f) => a + (w.factions[f.id]?.treasury ?? 0), 0),
    otherProfit: per(sum.other.profit, sum.other.shipDays),
    otherTrips: per(sum.other.trips, sum.other.shipDays) * 100,
    otherRaids: per(sum.other.attacked, sum.other.shipDays) * 100,
    trades: per(w.stats.totals.trades - fromTotals.trades, samples),
    tradeValue: per(w.stats.totals.tradeValue - fromTotals.tradeValue, samples),
    pirates: w.ships.filter((s) => s.alive && s.kind === 'pirate').length,
    wardens: w.ships.filter((s) => s.alive && s.kind === 'warden').length,
    pop: MARKET_PORTS.reduce((a, p) => a + w.ports[p.id].pop, 0),
    pros: MARKET_PORTS.reduce((a, p) => a + w.ports[p.id].prosperity, 0) / MARKET_PORTS.length,
    unrestDays,
    risings,
    pinned: per(pinned, samples),
    glut: per(glut, samples),
    swing: per(swing, swingN) * 100,
    poorestPort: Math.min(...MARKET_PORTS.filter((p) => PORT[p.id].kind !== 'haven').map((p) => w.ports[p.id].treasury)),
    launched: mine.length,
    afloatAtStart,
    afloatMean: per(sum.own.shipDays, samples),
    afloat: mine.filter((s) => s.alive).length,
    lostBefore,
    lost,
    ownProfit: per(sum.own.profit, sum.own.shipDays),
    ownPurse: per(ownPurse, sum.own.shipDays),
    ownPurseAll: per(ownPurse, samples),
    ownRaids: per(sum.own.attacked, sum.own.shipDays) * 100,
    laden: per(laden.own, atSea.own),
    otherLaden: per(laden.other, atSea.other),
    idle,
    dues: per(dues, duesN) * 100,
    msPerDay: per(ms, msDays),
  };
}

const mean = (xs: number[]) => (xs.length ? xs.reduce((a, b) => a + b, 0) / xs.length : 0);
const se = (xs: number[]) => { const m = mean(xs); return xs.length > 1 ? Math.sqrt(xs.reduce((a, x) => a + (x - m) ** 2, 0) / (xs.length - 1) / xs.length) : 0; };
const pm = (xs: number[], w = 6, d = 0) => `${mean(xs).toFixed(d).padStart(w)} ±${se(xs).toFixed(d).padStart(d ? 2 + d : 2)}`;
/** how many left, as a mean per sea, and to what */
const fates = (rs: Fates[]) => {
  const all: Fates = {};
  for (const r of rs) for (const [k, v] of Object.entries(r)) all[k] = (all[k] ?? 0) + v;
  const total = Object.values(all).reduce((a, b) => a + b, 0);
  const n = (v: number) => (v / rs.length).toFixed(1);
  return total ? `${n(total)} (${Object.entries(all).sort((a, b) => b[1] - a[1]).map(([k, v]) => `${k} ${n(v)}`).join(', ')})` : '0';
};

async function main() {
  const args = process.argv.slice(2);
  if (args[0] === '--one') {
    const [days, seed, crowd] = args.slice(1).map(Number);
    process.stdout.write(JSON.stringify({ seed, crowd, out: run(seed, days, crowd) }));
    return;
  }
  const days = Number(args[0] ?? 400);
  const seeds = args.slice(1).map(Number);
  if (!seeds.length) seeds.push(5, 7, 11);
  const par = Number(process.env.PAR ?? 3);
  const res: Record<number, Record<number, Out>> = {};
  // (the largest crowds first: they take the longest)
  const queue = [...CROWDS].sort((a, b) => b - a).flatMap((crowd) => seeds.map((seed) => ({ seed, crowd })));
  const worker = async () => {
    for (let job = queue.shift(); job !== undefined; job = queue.shift()) {
      const { seed, crowd } = job;
      const text = await new Promise<string>((resolve, reject) => {
        const child = spawn(process.execPath, [...process.execArgv, process.argv[1], '--one', String(days), String(seed), String(crowd)], { env: process.env, stdio: ['ignore', 'pipe', 'inherit'] });
        let buf = '';
        child.stdout.on('data', (c) => { buf += c; });
        child.on('close', (code) => (code === 0 ? resolve(buf) : reject(new Error(`seed ${seed}, crowd ${crowd}: exit ${code}`))));
      });
      (res[crowd] ??= {})[seed] = JSON.parse(text).out;
    }
  };
  await Promise.all(Array.from({ length: par }, worker));
  if (process.env.JSON_OUT) (await import('node:fs')).writeFileSync(process.env.JSON_OUT, JSON.stringify(res));
  console.log(`${days} days (measured from day ${5 + LEAD}), ${seeds.length} seas (${seeds.join(' ')}); the crowd: ${MIX}, launched over ${SPREAD} days from day 5${ECON !== 1 ? `; harbours make and eat ×${ECON}` : ''}${NAME ? '' : '; one name for all (NAME=0)'}${POOL ? '' : '; one credit for all (POOL=0)'}. Mean ± standard error over the seas; ships lost are a mean per sea.`);
  const col = (crowd: number, f: (o: Out) => number) => seeds.map((s) => f(res[crowd][s]));
  const row = (c: number) => `launched ${String(c).padStart(3)} (afloat ${mean(col(c, (x) => x.afloatMean)).toFixed(0).padStart(3)})`;
  console.log('\n== the sea (everything but the crowd)');
  for (const c of CROWDS) {
    const o = (f: (o: Out) => number) => col(c, f);
    console.log(
      `${row(c)}  other merchants ${pm(o((x) => x.others), 5, 1)} (at the start ${mean(o((x) => x.othersAtStart)).toFixed(1)}; launched ${mean(o((x) => x.othersBorn)).toFixed(1)}, lost ${fates(seeds.map((s) => res[c][s].othersLost))})` +
      `  middle worth ${pm(o((x) => x.medianWorth), 6)}  houses hold ${pm(o((x) => x.houses), 7)}  a ship's voyages/day ${pm(o((x) => x.otherProfit), 5, 1)}  passages/100d ${pm(o((x) => x.otherTrips), 5, 1)}  laden ${(mean(o((x) => x.otherLaden)) * 100).toFixed(0)}%  raids/100 ship-days ${pm(o((x) => x.otherRaids), 5, 2)}` +
      `\n           pirates ${pm(o((x) => x.pirates), 4, 1)}  wardens ${mean(o((x) => x.wardens)).toFixed(1)}  townsfolk ${pm(o((x) => x.pop), 5)}  prosperity ${pm(o((x) => x.pros), 5, 2)}` +
      `  unrest: harbour-days ${pm(o((x) => x.unrestDays), 4)}, risings ${pm(o((x) => x.risings), 4, 1)}  cells at the ceiling ${pm(o((x) => x.pinned), 5, 1)}  in a glut ${pm(o((x) => x.glut), 5, 1)}  price moves a day ${pm(o((x) => x.swing), 5, 2)}%  poorest harbour's chest ${Math.min(...o((x) => x.poorestPort)).toFixed(0)}` +
      `  | all ships, the crowd's too: cargoes sold/day ${pm(o((x) => x.trades), 5, 1)}, fetching ${pm(o((x) => x.tradeValue), 6)} gold/day`,
    );
  }
  console.log('\n== the crowd');
  for (const c of CROWDS) {
    if (!c) continue;
    const o = (f: (o: Out) => number) => col(c, f);
    console.log(
      `launched ${String(c).padStart(3)}  afloat: at the start of the span ${pm(o((x) => x.afloatAtStart), 5, 1)}, over it ${pm(o((x) => x.afloatMean), 5, 1)}, at the end ${pm(o((x) => x.afloat), 5, 1)}  lost before the span ${fates(seeds.map((s) => res[c][s].lostBefore))}, in it ${fates(seeds.map((s) => res[c][s].lost))}` +
      `\n           a ship's voyages/day ${pm(o((x) => x.ownProfit), 5, 1)}  to the purse/day ${pm(o((x) => x.ownPurse), 5, 1)}  all of them to the purse/day ${pm(o((x) => x.ownPurseAll), 6)}` +
      `  raids/100 ship-days ${pm(o((x) => x.ownRaids), 5, 2)}  laden ${(mean(o((x) => x.laden)) * 100).toFixed(0)}%  longest stay in harbour ${Math.max(...o((x) => x.idle)).toFixed(1)} d  dues asked of the crowd's name ${mean(o((x) => x.dues)).toFixed(2)}%`,
    );
  }
  console.log(`\n== the cost (wall clock, ${par} runs at once)`);
  for (const c of CROWDS) console.log(`${row(c)}  ${pm(col(c, (x) => x.msPerDay), 6, 1)} ms for a day of the world`);
}
void main();
