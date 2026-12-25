// What do the two blessings bring the player's fleet, and do they tip the sea?
//   npx tsx scripts/booncheck.ts [days] [seed...]      N=4 ships in the fleet (default 4)   STRATEGY=daring (default steady)
// Runs the same world several times with the same fleet. The hulls are given (grant.ts); Favour is the player's
// real Favour (40 to begin with, FAVOR_DAILY more each dawn, 100 at most) and is spent as it comes, by one of these habits:
//   nothing          the player gives nothing
//   tidings, one     the first ship is told the prices whenever its tidings have run out
//   tidings, round   whichever ship has gone longest without is told the prices
//   blessing, round  whichever ship has gone longest without is blessed
//   blessing, dear   only the last ship (the dearest hull) is kept blessed; the rest of the Favour is left unspent
//   both             the last ship is kept blessed, and what is left tells the first ship the prices
//   butterfly        gives nothing either, but the world's dice are thrown once on the first morning: the same fleet
//                    in another run of luck. How far it lands from "nothing" is how much of a gain is chance.
// What a fleet earned is what its purse and its ships hold at the end.
//   gain      what the fleet earned beyond the fleet that was given nothing, per day
//   Favour    spent per day; told/blessed: the share of the fleet's ship-days spent under each
//   blows     storm batterings told in the chronicle (a hull badly knocked about), ships sunk by storm, hands deserting,
//             mutinies — and "spared", the misfortunes the blessings turned aside
// Run it whenever BOON (src/sim/boon.ts) is changed. One world is noisy (a ship lost is a fortune lost): read the mean.
//   TCOST=30 TDAYS=3 BCOST=15 BDAYS=6 SPARE=0.7   try other figures without editing boon.ts
//   HABITS=blessing    only the habits whose name holds one of these words (the fleet given nothing is always run)
import './tune';
import { BOON, FAVOR_DAILY, blessed, informed } from '../src/sim/boon';
import { MARKET_PORTS } from '../src/sim/data';
import { ownShips, purse } from '../src/sim/fleet';
import { doDeed } from '../src/sim/player';
import { rand } from '../src/sim/rng';
import { advance } from '../src/sim/sim';
import { createWorld, netWorth } from '../src/sim/world';
import { grantShip } from './grant';
import type { OwnPreset, Ship, World } from '../src/sim/types';

if (process.env.TCOST) BOON.tidings.cost = Number(process.env.TCOST);
if (process.env.TDAYS) BOON.tidings.days = Number(process.env.TDAYS);
if (process.env.BCOST) BOON.blessing.cost = Number(process.env.BCOST);
if (process.env.BDAYS) BOON.blessing.days = Number(process.env.BDAYS);
if (process.env.SPARE) BOON.blessing.spare = Number(process.env.SPARE);
const days = Number(process.argv[2] ?? 300);
const seeds = process.argv.slice(3).map(Number).filter((n) => Number.isFinite(n));
if (!seeds.length) seeds.push(5, 7, 11);
const nShips = Number(process.env.N ?? 4);
const strategy = (process.env.STRATEGY ?? 'steady') as OwnPreset;
const HOMES = ['auremar', 'tidewick', 'corran', 'saffron', 'mistral'].slice(0, nShips);

function sea(w: World) {
  const ms = w.ships.filter((s) => s.alive && s.kind === 'merchant' && !s.own);
  const worth = ms.map((s) => netWorth(w, s)).sort((a, b) => a - b);
  const last = w.stats.days.slice(-100);
  const avg = (f: (x: (typeof last)[0]) => number) => last.reduce((a, x) => a + f(x), 0) / Math.max(1, last.length);
  return {
    merchants: ms.length,
    medianWorth: Math.round(worth[worth.length >> 1] ?? 0),
    trades: +avg((x) => x.trades).toFixed(1),
    raids: +avg((x) => x.raids).toFixed(2),
    pop: Math.round(MARKET_PORTS.reduce((a, p) => a + w.ports[p.id].pop, 0)),
  };
}

/** what the player does with their Favour at dawn (the deeds themselves check the cost and whether one is already running) */
type Habit = (w: World, mine: Ship[]) => void;
const longestWithout = (mine: Ship[], until: (s: Ship) => number) => mine.filter((s) => s.alive).sort((a, b) => until(a) - until(b))[0];
const only = (process.env.HABITS ?? '').split(',').filter(Boolean);
const HABITS: { name: string; act: Habit }[] = ([
  { name: 'nothing', act: () => {} },
  // (one throw of the world's dice on the first morning and nothing else: the same fleet in another run of luck)
  { name: 'butterfly', act: (w) => { if (Math.floor(w.t / 24) === 5) rand(w); } },
  { name: 'tidings, one', act: (w, mine) => { const s = mine.find((x) => x.alive); if (s) doDeed(w, 'whisper', s.id); } },
  { name: 'tidings, round', act: (w, mine) => { const s = longestWithout(mine, (x) => x.insightUntil); if (s) doDeed(w, 'whisper', s.id); } },
  { name: 'blessing, round', act: (w, mine) => { const s = longestWithout(mine, (x) => x.blessedUntil); if (s) doDeed(w, 'bless', s.id); } },
  { name: 'blessing, dear', act: (w, mine) => { const s = [...mine].reverse().find((x) => x.alive); if (s) doDeed(w, 'bless', s.id); } },
  {
    name: 'both', act: (w, mine) => {
      const dear = [...mine].reverse().find((x) => x.alive);
      if (dear && !blessed(w, dear)) { doDeed(w, 'bless', dear.id); return; } // (the blessing first: what is left over tells the prices)
      const first = mine.find((x) => x.alive);
      // (keep enough by to renew the blessing the day it runs out)
      if (first && dear && w.player.favor - BOON.tidings.cost >= BOON.blessing.cost - FAVOR_DAILY * Math.max(0, (dear.blessedUntil - w.t) / 24)) doDeed(w, 'whisper', first.id);
    },
  },
] as { name: string; act: Habit }[]).filter((h) => h.name === 'nothing' || !only.length || only.some((o) => h.name.includes(o)));

interface Run { w: World; held: number; favor: number; told: number; blest: number; shipDays: number; blows: number; sunkStorm: number; sunkOther: number; desert: number; mutiny: number; spared: number }

function run(seed: number, act: Habit): Run {
  const w = createWorld(seed);
  advance(w, 24 * 5);
  const mine: Ship[] = HOMES.map((h) => grantShip(w, h, strategy, 'trader')!);
  const ids = new Set(mine.map((s) => s.id));
  const r: Run = { w, held: 0, favor: 0, told: 0, blest: 0, shipDays: 0, blows: 0, sunkStorm: 0, sunkOther: 0, desert: 0, mutiny: 0, spared: 0 };
  let seen = w.nextId;
  for (let d = 5; d < days; d++) {
    const before = w.player.spent;
    act(w, mine);
    r.favor += w.player.spent - before;
    // (four looks a day at who is under what)
    for (let q = 0; q < 4; q++) {
      for (const s of mine) {
        if (!s.alive) continue;
        r.shipDays += 0.25;
        if (informed(w, s)) r.told += 0.25;
        if (blessed(w, s)) r.blest += 0.25;
      }
      advance(w, 6);
    }
    for (const e of w.chronicle) {
      if (e.id < seen || !e.ships || !ids.has(e.ships[0])) continue;
      if (e.type === 'ev.stormDamage') r.blows++;
      else if (e.type === 'ev.sunk.storm') r.sunkStorm++;
      else if (e.type.startsWith('ev.sunk.')) r.sunkOther++;
      else if (e.type === 'ev.desertion') r.desert++;
      else if (e.type === 'ev.mutiny') r.mutiny++;
    }
    seen = w.nextId;
  }
  r.held = purse(w) + ownShips(w).reduce((a, s) => a + netWorth(w, s), 0);
  r.spared = mine.reduce((a, s) => a + s.spared, 0);
  return r;
}

console.log(`${days} days, ${nShips} ships (${strategy} traders); tidings ${BOON.tidings.cost} Favour for ${BOON.tidings.days} days, blessing ${BOON.blessing.cost} Favour for ${BOON.blessing.days} days (turns aside ${Math.round(BOON.blessing.spare * 100)}%)`);
const span = days - 5;
const KEYS = ['gain', 'heldDay', 'favor', 'told', 'blest', 'blows', 'sunkStorm', 'sunkOther', 'desert', 'mutiny', 'spared'] as const;
const mean: Record<string, Record<(typeof KEYS)[number], number>> = {};
for (const seed of seeds) {
  let base = 0;
  for (const h of HABITS) {
    const r = run(seed, h.act);
    if (h.name === 'nothing') base = r.held;
    const row = {
      gain: (r.held - base) / span, heldDay: r.held / span, favor: r.favor / span, told: r.told / r.shipDays, blest: r.blest / r.shipDays,
      blows: r.blows, sunkStorm: r.sunkStorm, sunkOther: r.sunkOther, desert: r.desert, mutiny: r.mutiny, spared: r.spared,
    };
    const m = (mean[h.name] ||= { gain: 0, heldDay: 0, favor: 0, told: 0, blest: 0, blows: 0, sunkStorm: 0, sunkOther: 0, desert: 0, mutiny: 0, spared: 0 });
    for (const k of KEYS) m[k] += row[k] / seeds.length;
    console.log(`seed ${String(seed).padEnd(3)} ${h.name.padEnd(16)} earns ${row.heldDay.toFixed(0).padStart(4)}/day (gain ${row.gain.toFixed(0).padStart(4)})  Favour ${row.favor.toFixed(1)}/day  told ${(row.told * 100).toFixed(0).padStart(3)}%  blessed ${(row.blest * 100).toFixed(0).padStart(3)}%  blows ${r.blows} sunk by storm ${r.sunkStorm} (otherwise ${r.sunkOther}) deserted ${r.desert} mutinies ${r.mutiny} spared ${r.spared}  sea ${JSON.stringify(sea(r.w))}`);
  }
}
console.log(`mean over ${seeds.length} seeds:`);
for (const h of HABITS) {
  const m = mean[h.name];
  console.log(`   ${h.name.padEnd(16)} earns ${m.heldDay.toFixed(0).padStart(4)}/day (gain ${m.gain.toFixed(0).padStart(4)}, ${((m.gain / Math.max(1, mean.nothing.heldDay)) * 100).toFixed(0).padStart(3)}%)  Favour ${m.favor.toFixed(1)}/day  told ${(m.told * 100).toFixed(0).padStart(3)}%  blessed ${(m.blest * 100).toFixed(0).padStart(3)}%  blows ${m.blows.toFixed(1)} sunk by storm ${m.sunkStorm.toFixed(2)} (otherwise ${m.sunkOther.toFixed(2)}) deserted ${m.desert.toFixed(1)} mutinies ${m.mutiny.toFixed(2)} spared ${m.spared.toFixed(1)}`);
}
