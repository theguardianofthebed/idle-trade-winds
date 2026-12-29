// A harbour burns while ships are on their way to it: do those ships do worse — and would turning away be better?
//   npx tsx scripts/burncheck.ts [seed...]     DAYS=300,400,…,900 the mornings a fire is tried   AFTER=20 days each copy is run on
//                                              OWN=0 no ships of the player's
//   OUT=file  also writes every fire and voyage as a line of JSON;   FROM=file,file  runs nothing and tells what
//   such files hold together (two halves of the seeds run side by side, then:  FROM=a.jsonl,b.jsonl npx tsx scripts/burncheck.ts)
// A sea with the player's five ships and no great fire of its own (as scripts/reliefcheck.ts) is run to each of the
// given days. There, for every town that could burn that morning, the ships under way to it are counted; and if there
// are any, the sea is copied and run on five ways:
//   calm   no fire                                                      (what the voyage would have made)
//   dice   no fire, one die thrown more                                 (the size of chance: the same voyages, other luck)
//   fire   the town burns, the ships sail on                            (the game as it is)
//   turn   the town burns, and every ship bound for it with cargo turns for the harbour where its captain BELIEVES
//          the cargo aboard pays best for the days it takes             (a captain who turns away, knowing what he knows)
//   seen   the same, but he is shown every harbour's true shelves of that hour   (the most a turn could be hoped to do)
// The sea itself never burns: every fire is on a fresh copy, so the days and the towns do not spoil one another.
//
// There is no rule in src/sim by which a captain thinks again at sea about where to sell. What turns a ship at sea:
// the player's word (fleet.ts orderSail: helm over, the cargo is sold there), and flight from a pirate
// (merchants.ts merchantThreat / merchantShookOff). `turn` and `seen` use orderSail for the player's ships and do
// by hand what orderSail does (trip.to, destPortId, setPath(seaPath)) for the houses'. WHERE to turn is this
// script's own reckoning (pickOther below) — a rule that does not exist in the game, and a rough one.
//
// For each voyage: what it made (merchants.ts: the market's price after dues + a bounty − what the cargo cost), the
// hours it took from the fire, where it ended; what the ship's NEXT passage made (the one it loads for at the town —
// a burnt town has half its shelves to sell from; a passage in ballast counts as 0); and what its voyages made in
// all in the AFTER days from the fire.
//
// What it came to (2026-12-29: DAYS=300,450,600,750,900, seeds 5 7 11 13 17 19 23 29 — 203 fires, 407 voyages with
// cargo, 54 of them the player's; 11 minutes as two halves side by side): a voyage that ends at the burnt town makes
// 885 where it would have made 390 (+494 ±19, better in 97%; chance +3 ±8) — half the shelves gone, the cargo is
// worth ×1.39 there — and loses money in 3% instead of 13%. Turned away it makes 155 (`turn`) or 381 (`seen`), after
// twice the hours. But the ship then leaves the burnt town with an empty hold four times in five (81% against 24%),
// and over the 20 days it has made what it would have without the fire (+7 ±103; chance −96 ±107). Two ships of all
// the merchants are bound there with cargo at a fire, and one of the player's five at every third or fourth fire.
import './tune';
import { CALAMITY, burn, tinder } from '../src/sim/calamity';
import { GOOD_IDS, PORT, openPorts } from '../src/sim/data';
import { sellValue, targetStock } from '../src/sim/economy';
import { duesOf } from '../src/sim/flag';
import { orderSail } from '../src/sim/fleet';
import { believedPrice } from '../src/sim/merchants';
import { pathLength, seaPath } from '../src/sim/nav';
import { rand } from '../src/sim/rng';
import { setPath } from '../src/sim/sailing';
import { advance } from '../src/sim/sim';
import { cargoUnits, createWorld } from '../src/sim/world';
import { appendFileSync, readFileSync, writeFileSync } from 'node:fs';
import { grantShip } from './grant';
import type { Ship, World } from '../src/sim/types';

CALAMITY.daily = 0;
const seeds = process.argv.slice(2).map(Number).filter((n) => Number.isFinite(n));
if (!seeds.length) seeds.push(5, 7, 11);
const DAYS = (process.env.DAYS ?? '300,400,500,600,700,800,900').split(',').map(Number).sort((a, b) => a - b);
const AFTER = Number(process.env.AFTER ?? 20);
const OWN = process.env.OWN !== '0';
const OUT = process.env.OUT;
const FROM = process.env.FROM;
const HOMES = ['auremar', 'tidewick', 'corran', 'saffron', 'mistral'];
const ARMS = ['calm', 'dice', 'fire', 'turn', 'seen'] as const;
type Arm = (typeof ARMS)[number];

/** what a voyage came to in one copy of the sea */
interface Res {
  /** profit of the voyage that was under way at the fire (null: not ended within AFTER days, or the ship was lost) */
  profit: number | null;
  /** hours from the fire to the end of that voyage */
  hours: number | null;
  /** the harbour where it ended */
  to: string | null;
  /** the ship was sunk, taken or turned pirate before the voyage ended */
  lost: boolean;
  /** profit of the passage after that one (null: not ended in time), and whether it was made with an empty hold */
  next: number | null;
  nextEmpty: boolean;
  /** what all its voyages made in the AFTER days from the fire (the ship's own count: merchants.ts stats.profit) */
  after: number | null;
}
interface Row {
  seed: number; day: number; town: string; rank: number; ship: string; own: boolean;
  /** with cargo for the town (false: on its way there empty, to buy) */
  laden: boolean;
  /** what the captain reckoned the voyage would make as he put to sea, what the cargo cost, crates aboard */
  expected: number; spent: number; units: number;
  /** what the cargo would have fetched at the town the hour before the fire and the hour after (dues taken) */
  before: number; ashes: number;
  /** would a captain shown every shelf have held his course? (the burnt town still the best by pickOther's reckoning) */
  stays: boolean;
  /** where `turn` and `seen` sent it */
  turnTo?: string; seenTo?: string;
  res: Partial<Record<Arm, Res>>;
}
interface Fire { seed: number; day: number; town: string; rank: number; laden: number; ladenOwn: number; empty: number; emptyOwn: number }

/** a ship bound for this town: under way (or running from a pirate) on a voyage that is to end there */
const boundFor = (w: World, town: string) =>
  w.ships.filter((s) => s.alive && s.kind === 'merchant' && s.merchant?.trip?.to === town && s.state !== 'docked');

/** what the cargo aboard would fetch at a harbour, dues taken: by the true shelves (× `shelves` of them), or by what
 *  the captain believes of the price there (as merchants.ts buildBundle's rule of thumb: his own crates press the price) */
function fetchAt(w: World, s: Ship, portId: string, seen: boolean, shelves = 1): number {
  const port = w.ports[portId];
  let v = 0;
  for (const g of GOOD_IDS) {
    const q = s.cargo[g];
    if (!q) continue;
    if (seen) v += sellValue(portId, g, port.stock[g] * shelves, q);
    else v += q * believedPrice(w, s, portId, g).p * (1 - Math.min(0.5, (0.75 * q) / 2 / targetStock(portId, g))) * 0.93;
  }
  return v * (1 - duesOf(w, port, s));
}

/** how a road is weighed: what it makes over what was paid, for the days it takes — as merchantPlan weighs a voyage
 *  (the greedy mind a long road less); a road that loses is weighed by its loss alone */
function weigh(s: Ship, fetch: number, days: number): number {
  const gain = fetch - (s.merchant!.trip?.spent ?? 0);
  return gain > 0 ? gain / Math.pow(days, 1 - 0.6 * (s.captain.traits.greed - 0.5)) : gain;
}
const daysTo = (s: Ship, portId: string) => pathLength(seaPath(s.pos, portId)) / (s.baseSpeed * 24) + 0.45;

/** the harbour other than `not` where the cargo aboard pays best for the days it takes from where the ship is */
function pickOther(w: World, s: Ship, not: string, seen: boolean): { port: string; score: number } {
  let best = { port: '', score: -Infinity };
  for (const d of openPorts(w)) {
    if (d.id === not) continue;
    const score = weigh(s, fetchAt(w, s, d.id, seen), daysTo(s, d.id));
    if (score > best.score) best = { port: d.id, score };
  }
  return best;
}

/** helm over: the player's ship by the player's word, a house's ship by the same three lines (fleet.ts orderSail) */
function turnShip(w: World, s: Ship, dest: string) {
  if (s.own) { orderSail(w, s.id, dest, false); return; }
  const trip = s.merchant!.trip!;
  delete trip.hoped; delete trip.hopedAt;
  trip.to = dest;
  if (s.state === 'fleeing' && s.pursuerId) return; // (first get clear: merchantShookOff turns it for trip.to)
  s.state = 'sailing';
  s.destPortId = dest;
  setPath(s, seaPath(s.pos, dest));
}

function run(base: World, town: string, arm: Arm, rows: Row[]) {
  const w: World = structuredClone(base);
  if (arm === 'fire' || arm === 'turn' || arm === 'seen') burn(w, w.ports[town]);
  if (arm === 'dice') rand(w);
  const ships = rows.map((r) => w.ships.find((s) => s.id === r.ship)!);
  if (arm === 'turn' || arm === 'seen') {
    // (every one chooses before any has turned: none reckons with the others' change of mind)
    const to = rows.map((r, i) => (r.laden ? pickOther(w, ships[i], town, arm === 'seen').port : ''));
    rows.forEach((r, i) => {
      if (!to[i]) return;
      turnShip(w, ships[i], to[i]);
      if (arm === 'turn') r.turnTo = to[i]; else r.seenTo = to[i];
    });
  }
  const trips0 = ships.map((s) => s.stats.trips);
  const profit0 = ships.map((s) => s.stats.profit);
  const out: Res[] = rows.map(() => ({ profit: null, hours: null, to: null, lost: false, next: null, nextEmpty: false, after: null }));
  let open = rows.length;
  for (let h = 1; h <= AFTER * 24; h++) {
    advance(w, 1);
    if (!open) continue;
    ships.forEach((s, i) => {
      const o = out[i];
      if (o.next !== null || o.lost) return;
      if (!s.alive || s.kind !== 'merchant' || !s.merchant) { o.lost = true; open--; return; }
      const l = s.merchant.ledger[0];
      if (o.hours === null && s.stats.trips > trips0[i]) { o.profit = l.profit; o.hours = h; o.to = l.to; }
      else if (o.hours !== null && s.stats.trips > trips0[i] + 1) { o.next = l.profit; o.nextEmpty = !l.good; open--; }
    });
  }
  ships.forEach((s, i) => {
    if (s.alive && s.kind === 'merchant') out[i].after = s.stats.profit - profit0[i];
    else out[i].lost = true;
    rows[i].res[arm] = out[i];
  });
}

const fires: Fire[] = [];
const rows: Row[] = [];
if (OUT) writeFileSync(OUT, '');
const t00 = Date.now();
if (FROM) {
  for (const file of FROM.split(',')) for (const l of readFileSync(file, 'utf8').split('\n')) {
    if (!l) continue;
    const o = JSON.parse(l) as { fire?: Fire; row?: Row };
    if (o.fire) fires.push(o.fire);
    if (o.row) rows.push(o.row);
  }
  seeds.length = 0;
  seeds.push(...new Set(fires.map((f) => f.seed)));
  DAYS.length = 0;
  DAYS.push(...[...new Set(fires.map((f) => f.day))].sort((a, b) => a - b));
}
for (const seed of FROM ? [] : seeds) {
  const w = createWorld(seed);
  advance(w, 24 * 5);
  if (OWN) for (const h of HOMES) grantShip(w, h, 'steady', 'trader');
  let at = 5;
  for (const day of DAYS) {
    advance(w, 24 * (day - at));
    at = day;
    const towns = openPorts(w).map((p) => w.ports[p.id]).filter((p) => tinder(w, p));
    console.log(`seed ${seed}, day ${day}: ${towns.length} towns could burn  (${((Date.now() - t00) / 60000).toFixed(1)} min)`);
    for (const town of towns) {
      const bound = boundFor(w, town.id);
      const mine: Row[] = bound.map((s) => {
        const laden = cargoUnits(s) > 0;
        const before = laden ? fetchAt(w, s, town.id, true) : 0;
        const ashes = laden ? fetchAt(w, s, town.id, true, 1 - CALAMITY.stock) : 0;
        const stays = laden ? weigh(s, ashes, daysTo(s, town.id)) >= pickOther(w, s, town.id, true).score : false;
        return { seed, day, town: town.id, rank: town.rank, ship: s.id, own: !!s.own, laden, expected: s.merchant!.trip!.expected, spent: s.merchant!.trip!.spent, units: cargoUnits(s), before, ashes, stays, res: {} };
      });
      const laden = mine.filter((r) => r.laden);
      fires.push({ seed, day, town: town.id, rank: town.rank, laden: laden.length, ladenOwn: laden.filter((r) => r.own).length, empty: mine.length - laden.length, emptyOwn: mine.filter((r) => !r.laden && r.own).length });
      if (OUT) appendFileSync(OUT, JSON.stringify({ fire: fires[fires.length - 1] }) + '\n');
      if (!mine.length) { console.log(`   ${PORT[town.id].id.padEnd(12)} rank ${town.rank}  no ship bound for it`); continue; }
      for (const arm of ARMS) if (laden.length || arm === 'calm' || arm === 'dice' || arm === 'fire') run(w, town.id, arm, mine);
      rows.push(...mine);
      if (OUT) for (const r of mine) appendFileSync(OUT, JSON.stringify({ row: r }) + '\n');
      const say = (r: Row) => `${r.own ? '*' : ''}${r.laden ? ARMS.map((a) => (r.res[a]!.lost ? 'lost' : r.res[a]!.profit ?? '…')).join('/') : 'empty'}`;
      console.log(`   ${PORT[town.id].id.padEnd(12)} rank ${town.rank}  with cargo ${laden.length} (mine ${laden.filter((r) => r.own).length}), empty ${mine.length - laden.length}   calm/dice/fire/turn/seen: ${mine.map(say).join('  ')}`);
    }
  }
}

// ---------------------------------------------------------------------------------------------------------------
const mean = (xs: number[]) => (xs.length ? xs.reduce((a, b) => a + b, 0) / xs.length : NaN);
const med = (xs: number[]) => { const s = [...xs].sort((a, b) => a - b); return s.length ? (s.length % 2 ? s[s.length >> 1] : (s[s.length / 2 - 1] + s[s.length / 2]) / 2) : NaN; };
const se = (xs: number[]) => { const m = mean(xs); return xs.length > 1 ? Math.sqrt(xs.reduce((a, x) => a + (x - m) ** 2, 0) / (xs.length - 1) / xs.length) : NaN; };
const f0 = (x: number) => (Number.isFinite(x) ? x.toFixed(0) : '—');
const f1 = (x: number) => (Number.isFinite(x) ? x.toFixed(1) : '—');
const f2 = (x: number) => (Number.isFinite(x) ? x.toFixed(2) : '—');
const pct = (n: number, of: number) => (of ? `${Math.round((100 * n) / of)}%` : '—');
const pm = (xs: number[]) => `${mean(xs) >= 0 ? '+' : ''}${f0(mean(xs))} ±${f0(se(xs))}`;

console.log(`\n=== ${fires.length} fires tried on ${seeds.length} seas (seeds ${seeds.join(' ')}; days ${DAYS.join(' ')}; each copy run ${AFTER} days) ===`);
// (the sea's own fires fall likelier on the greater town: calamity.ts weighs a town by its rank − ${CALAMITY.rank} + 1)
const wgt = (f: Fire) => f.rank - CALAMITY.rank + 1;
const wmean = (get: (f: Fire) => number) => fires.reduce((a, f) => a + wgt(f) * get(f), 0) / Math.max(1, fires.reduce((a, f) => a + wgt(f), 0));
const afloat = OWN ? HOMES.length : 0;
console.log(`ships bound for the town at the hour it burns, for each fire:`);
console.log(`   with cargo to sell there   all merchants ${f2(mean(fires.map((f) => f.laden)))} (as the sea picks its towns: ${f2(wmean((f) => f.laden))})   fires with none ${pct(fires.filter((f) => !f.laden).length, fires.length)}   most ${Math.max(0, ...fires.map((f) => f.laden))}`);
console.log(`   on their way there empty   all merchants ${f2(mean(fires.map((f) => f.empty)))} (${f2(wmean((f) => f.empty))})`);
if (OWN) {
  const any = fires.filter((f) => f.ladenOwn > 0).length;
  const anyE = fires.filter((f) => f.ladenOwn + f.emptyOwn > 0).length;
  console.log(`   of the player's ${afloat}         with cargo ${f2(mean(fires.map((f) => f.ladenOwn)))} (${f2(wmean((f) => f.ladenOwn))})   fires with at least one: ${any} of ${fires.length} (${pct(any, fires.length)}); with cargo or empty: ${anyE} (${pct(anyE, fires.length)})`);
}

function table(name: string, all: Row[]) {
  const got = (r: Row, a: Arm) => r.res[a]?.profit ?? null;
  console.log(`\n--- ${name}: ${all.length} voyages with cargo for a town that burns (${new Set(all.map((r) => `${r.seed}/${r.day}/${r.town}`)).size} fires) ---`);
  if (!all.length) return;
  // (held side by side only where the voyage ended in every copy: a ship lost or still out in one is told apart)
  const full = all.filter((r) => ARMS.every((a) => got(r, a) !== null));
  console.log(`   ended in all five copies: ${full.length}.   ` + ARMS.map((a) => `${a}: lost ${all.filter((r) => r.res[a]!.lost && r.res[a]!.profit === null).length}, still out ${all.filter((r) => !r.res[a]!.lost && r.res[a]!.profit === null).length}`).join(' | '));
  console.log(`   reckoned at departure: mean ${f0(mean(full.map((r) => r.expected)))}, median ${f0(med(full.map((r) => r.expected)))};  cargo cost mean ${f0(mean(full.map((r) => r.spent)))}, ${f1(mean(full.map((r) => r.units)))} crates`);
  console.log(`   the cargo's worth at the town (true shelves, dues taken): the hour before ${f0(mean(full.map((r) => r.before)))}, in the ashes ${f0(mean(full.map((r) => r.ashes)))} (×${f2(mean(full.map((r) => r.ashes)) / mean(full.map((r) => r.before)))});  a captain shown every shelf would hold his course in ${pct(full.filter((r) => r.stays).length, full.length)}`);
  console.log(`   arm    profit mean  median   lost money   made÷reckoned   hours to the quay   ended elsewhere   | ${AFTER} days' voyages: mean  median`);
  for (const a of ARMS) {
    const p = full.map((r) => got(r, a)!);
    const hrs = full.map((r) => r.res[a]!.hours!);
    const aft = full.filter((r) => ARMS.every((b) => r.res[b]!.after !== null));
    const want = (r: Row) => (a === 'turn' ? r.turnTo : a === 'seen' ? r.seenTo : r.town);
    console.log(`   ${a.padEnd(5)}  ${f0(mean(p)).padStart(9)}  ${f0(med(p)).padStart(7)}   ${pct(p.filter((x) => x < 0).length, p.length).padStart(8)}   ${f2(p.reduce((x, y) => x + y, 0) / Math.max(1, full.reduce((x, r) => x + r.expected, 0))).padStart(11)}   ${f0(mean(hrs)).padStart(12)}   ${pct(full.filter((r) => r.res[a]!.to !== want(r)).length, full.length).padStart(14)}      | ${f0(mean(aft.map((r) => r.res[a]!.after!))).padStart(18)}  ${f0(med(aft.map((r) => r.res[a]!.after!))).padStart(6)}   (n ${aft.length})`);
  }
  const diff = (a: Arm, b: Arm, rs = full) => rs.map((r) => got(r, a)! - got(r, b)!);
  const line = (label: string, a: Arm, b: Arm) => {
    const d = diff(a, b);
    const aft = full.filter((r) => r.res[a]!.after !== null && r.res[b]!.after !== null).map((r) => r.res[a]!.after! - r.res[b]!.after!);
    // (voyages to the same fire share a market: also fire by fire)
    const byFire = new Map<string, number[]>();
    full.forEach((r, i) => { const k = `${r.seed}/${r.day}/${r.town}`; (byFire.get(k) ?? byFire.set(k, []).get(k)!).push(d[i]); });
    const fm = [...byFire.values()].map(mean);
    console.log(`   ${label.padEnd(26)} voyage ${pm(d).padStart(11)}  median ${f0(med(d)).padStart(5)}  mean |Δ| ${f0(mean(d.map(Math.abs))).padStart(4)}  better ${pct(d.filter((x) => x > 10).length, d.length)} worse ${pct(d.filter((x) => x < -10).length, d.length)}   fire by fire ${pm(fm)} (better in ${fm.filter((x) => x > 0).length} of ${fm.length})   | ${AFTER} days ${pm(aft)}`);
  };
  console.log(`   the same voyage in two copies (mean ± its standard error; "dice − calm" is chance alone):`);
  line('dice − calm (chance)', 'dice', 'calm');
  line('fire − calm', 'fire', 'calm');
  line('turn − fire', 'turn', 'fire');
  line('seen − fire', 'seen', 'fire');
  line('turn − calm', 'turn', 'calm');
  // (the passage after: what the ship could load at the town it came to — in `turn` and `seen` that is another town)
  const nx = full.filter((r) => ARMS.every((a) => r.res[a]!.next !== null));
  const nd = (a: Arm, b: Arm) => nx.map((r) => r.res[a]!.next! - r.res[b]!.next!);
  console.log(`   the passage after (${nx.length} ended in all five): ` + ARMS.map((a) => `${a} ${f0(mean(nx.map((r) => r.res[a]!.next!)))} (empty ${pct(nx.filter((r) => r.res[a]!.nextEmpty).length, nx.length)})`).join('  ') + `   fire − calm ${pm(nd('fire', 'calm'))}   dice − calm ${pm(nd('dice', 'calm'))}   turn − fire ${pm(nd('turn', 'fire'))}`);
  // (a rule that turns only the ships whose cargo is, by the true shelves, worth more elsewhere even so)
  const go = full.filter((r) => !r.stays);
  console.log(`   only the ${go.length} a captain shown every shelf would have turned: seen − fire ${pm(diff('seen', 'fire', go))} (better ${pct(diff('seen', 'fire', go).filter((x) => x > 10).length, go.length)})   fire − calm ${pm(diff('fire', 'calm', go))}   turn − fire ${pm(diff('turn', 'fire', go))}`);
  // (near and far: a ship an hour out sells into the ashes; one days out comes in after others have)
  const cut = med(full.map((r) => r.res.calm!.hours!));
  for (const [label, rs] of [[`within ${f0(cut)} h of the quay`, full.filter((r) => r.res.calm!.hours! <= cut)], [`farther out`, full.filter((r) => r.res.calm!.hours! > cut)]] as [string, Row[]][]) {
    console.log(`   ${label.padEnd(26)} (${rs.length})  fire − calm ${pm(diff('fire', 'calm', rs))}   turn − fire ${pm(diff('turn', 'fire', rs))}   seen − fire ${pm(diff('seen', 'fire', rs))}   dice − calm ${pm(diff('dice', 'calm', rs))}`);
  }
}
const ladenRows = rows.filter((r) => r.laden);
table('all merchants (the houses\' and the player\'s)', ladenRows);
table('the houses\' ships only', ladenRows.filter((r) => !r.own));
if (OWN) table('the player\'s own ships only', ladenRows.filter((r) => r.own));

// the ships on their way there empty: they came to buy, and a burnt town has half its shelves
const empty = rows.filter((r) => !r.laden && (['calm', 'dice', 'fire'] as Arm[]).every((a) => r.res[a]!.after !== null));
console.log(`\n--- on their way there empty: ${rows.filter((r) => !r.laden).length} ships (${empty.length} afloat ${AFTER} days on in calm, dice and fire) ---`);
if (empty.length) {
  const d = (a: Arm, b: Arm) => empty.map((r) => r.res[a]!.after! - r.res[b]!.after!);
  console.log(`   ${AFTER} days' voyages: calm ${f0(mean(empty.map((r) => r.res.calm!.after!)))}, fire ${f0(mean(empty.map((r) => r.res.fire!.after!)))};   fire − calm ${pm(d('fire', 'calm'))}   dice − calm (chance) ${pm(d('dice', 'calm'))}, mean |Δ| ${f0(mean(d('dice', 'calm').map(Math.abs)))}`);
}
console.log(`\n(${((Date.now() - t00) / 60000).toFixed(1)} minutes)`);
