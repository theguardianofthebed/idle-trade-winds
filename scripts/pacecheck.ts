// How long does it take to come by the second, third, fourth and fifth ship?
//   npx tsx scripts/pacecheck.ts [days] [seed...]
// A player who does nothing but build: the first ship by Favour on day 5, then the next hull the moment the
// purse can pay for it (and a new first ship by Favour if every ship is lost). Nothing is endowed, no ship is
// given an order. Prints the day the fleet first reached each size, what a ship pays into the purse in a day,
// the ships lost on the way, and (BASE=1) how the rest of the sea compares with the same world left alone.
//
//   FIRST=1200 STEP=5 try other prices without editing fleet.ts     DESIGN=runner build that design (default trader)
//   STRATEGY=daring   every ship of that temperament (default steady)
//   SPONSOR=3 KEEP=3  the player is also a patron: keeps that step (default 3, the first seat) at the so-many harbours
//                     its ships have called at most, paying the gifts out of the same purse before any hull
//   FAVOR=tidings     the player also spends Favour as it comes: tells the ship that has gone longest without the prices
//   FAVOR=bless       … or blesses the ship that has gone longest without (boon.ts)
//   FLAG=lowwater     the player begins under that house's flag (flag.ts); FOUND=1 … and founds a fleet of their own as soon as they may
//   FROM=3            … but only once the fleet has so many ships (default 1: a patron from the first ship on, which
//                     starves the yard — one ship does not earn what three harbours' first seats cost)
import './tune';
import { MARKET_PORTS } from '../src/sim/data';
import { HULL_PRICE, OWN_MAX, canLaunch, launchCost, launchOwn, ownShips, purse, sponsor } from '../src/sim/fleet';
import { foundFleet, joinHouse } from '../src/sim/flag';
import { patronGain, patronGiven, patronStep } from '../src/sim/patron';
import { doDeed } from '../src/sim/player';
import { OWN_FACTION, PORT } from '../src/sim/data';
import { REGULAR } from '../src/sim/regular';
import { advance } from '../src/sim/sim';
import { createWorld } from '../src/sim/world';
import type { DesignId, OwnPreset, Ship, World } from '../src/sim/types';
// (REGULAR_OFF=1: the sea without the regular's price — src/sim/regular.ts)
if (process.env.REGULAR_OFF) REGULAR.edge = 0;

if (process.env.FIRST) HULL_PRICE.first = Number(process.env.FIRST);
if (process.env.STEP) HULL_PRICE.step = Number(process.env.STEP);
const design = (process.env.DESIGN ?? 'trader') as DesignId;
const strategy = (process.env.STRATEGY ?? 'steady') as OwnPreset;
const days = Number(process.argv[2] ?? 1500);
const seeds = process.argv.slice(3).map(Number).filter((n) => Number.isFinite(n));
if (!seeds.length) seeds.push(5, 7, 11);
const HOMES = ['auremar', 'tidewick', 'corran', 'saffron', 'mistral'];
const sponsored = Number(process.env.SPONSOR ?? 0);
const keepStep = Number(process.env.KEEP ?? 3);
const patronFrom = Number(process.env.FROM ?? 1);
const favorHabit = process.env.FAVOR ?? '';
const flag = process.env.FLAG ?? '';
const found = !!process.env.FOUND;

function sea(w: World) {
  const last = w.stats.days.slice(-100);
  const avg = (f: (x: (typeof last)[0]) => number) => last.reduce((a, x) => a + f(x), 0) / Math.max(1, last.length);
  return {
    merchants: w.ships.filter((s) => s.alive && s.kind === 'merchant' && !s.own).length,
    pirates: w.ships.filter((s) => s.alive && s.kind === 'pirate').length,
    trades: +avg((x) => x.trades).toFixed(1),
    raids: +avg((x) => x.raids).toFixed(2),
    pop: Math.round(MARKET_PORTS.reduce((a, p) => a + w.ports[p.id].pop, 0)),
  };
}

function run(seed: number) {
  const w = createWorld(seed);
  advance(w, 24 * 5);
  if (flag) joinHouse(w, flag);
  const reached: number[] = []; // reached[n] = the day the fleet first had n ships
  let shipDays = 0;
  let idleMax = 0;
  // (the world forgets its dead after a while, so the ships are remembered here)
  const all = new Map<string, Ship>();
  const fates: Record<string, number> = {};
  const moved: Record<string, number> = {};
  const calls: Record<string, number> = {};
  const lay: Record<string, string | null> = {};
  for (let h = 5 * 24; h < days * 24; h += 6) {
    if (sponsored && h % 24 === 0 && ownShips(w).length >= patronFrom) {
      const busiest = Object.entries(calls).filter(([id]) => PORT[id].kind !== 'haven').sort((a, b) => b[1] - a[1]).slice(0, sponsored);
      for (const [id] of busiest) for (let n = 0; n < 8 && patronStep(w.ports[id], OWN_FACTION) < keepStep; n++) if (!sponsor(w, id)) break;
    }
    if (found && h % 24 === 0) foundFleet(w, 'Check');
    if (favorHabit && h % 24 === 0) {
      // (once a ship is afloat: before that the Favour is kept for the first hull)
      const until = (s: Ship) => (favorHabit === 'bless' ? s.blessedUntil : s.insightUntil);
      const s = ownShips(w).sort((a, b) => until(a) - until(b))[0];
      if (s) doDeed(w, favorHabit === 'bless' ? 'bless' : 'whisper', s.id);
    }
    const n = ownShips(w).length;
    if (n < OWN_MAX) {
      const home = HOMES[w.player.launched % HOMES.length];
      const pay = canLaunch(w, home, 'gold', design).ok ? 'gold' : n === 0 && canLaunch(w, home, 'favor').ok ? 'favor' : null;
      const s = pay ? launchOwn(w, home, pay, strategy, pay === 'gold' ? design : 'trader') : null;
      if (s) all.set(s.id, s);
    }
    const mine = ownShips(w);
    if (reached[mine.length] === undefined) reached[mine.length] = Math.floor(w.t / 24);
    advance(w, 6);
    shipDays += mine.length / 4;
    for (const s of mine) {
      if (!s.alive) {
        const fate = w.graveyard.find((g) => g.id === s.id)?.fate ?? '?';
        fates[fate] = (fates[fate] ?? 0) + 1;
        continue;
      }
      if (s.state !== 'docked') moved[s.id] = w.t;
      const at = s.state === 'docked' ? s.portId : null;
      if (at && lay[s.id] !== at) calls[at] = (calls[at] ?? 0) + 1;
      lay[s.id] = at;
      idleMax = Math.max(idleMax, (w.t - (moved[s.id] ?? s.bornT)) / 24);
    }
  }
  const paid = [...all.values()].reduce((a, s) => a + s.own!.paid, 0);
  return { w, reached, perShipDay: paid / Math.max(1, shipDays), lost: [...all.values()].filter((s) => !s.alive).length, fates, idleMax };
}

console.log(`${days} days; hulls ${Array.from({ length: OWN_MAX }, (_, n) => Math.round(HULL_PRICE.first * HULL_PRICE.step ** n * 1)).join(' · ')} gold (plain trader); building ${design}, ${strategy}${favorHabit ? `; Favour spent on ${favorHabit}` : ''}${flag ? `; under the flag of ${flag}${found ? ' until a fleet of their own can be founded' : ''}` : ''}`);
for (const seed of seeds) {
  const r = run(seed);
  const at = (n: number) => (r.reached[n] === undefined ? '    —' : String(r.reached[n]).padStart(5));
  console.log(
    `seed ${String(seed).padEnd(4)} day of ship 2:${at(2)}  3:${at(3)}  4:${at(4)}  5:${at(5)} | a ship pays ${r.perShipDay.toFixed(0)}/day | afloat ${ownShips(r.w).length}, launched ${r.w.player.launched}, lost ${r.lost} ${JSON.stringify(r.fates)} | purse ${Math.round(purse(r.w))}, next hull ${launchCost(r.w, design).gold} | longest stay in harbour ${r.idleMax.toFixed(1)} d`,
  );
  if (sponsored) {
    const ports = Object.values(r.w.ports).filter((p) => patronGiven(p, OWN_FACTION) > 0);
    console.log(`          patron of ${ports.map((p) => p.id).join(', ')}: gave ${Math.round(ports.reduce((a, p) => a + patronGiven(p, OWN_FACTION), 0))}, the harbours' books say it came to ${Math.round(ports.reduce((a, p) => a + patronGain(p, OWN_FACTION), 0))}`);
  }
  if (process.env.BASE) {
    const base = createWorld(seed);
    advance(base, 24 * days);
    console.log(`          sea with the fleet ${JSON.stringify(sea(r.w))}`);
    console.log(`          sea left alone     ${JSON.stringify(sea(base))}`);
  }
}
