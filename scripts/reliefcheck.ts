// Does a patron help a burnt town back to its feet?
//   npx tsx scripts/reliefcheck.ts [day of the fire] [seed...]       WAIT=400 days to wait for the town at most
// A sea with the player's five ships and no great fire of its own is run to the given day; then every town that
// could burn that morning is burnt in turn (each on its own copy of the sea), and the copy is run on four ways:
//   nothing     the player gives nothing
//   butterfly   the same, with one die thrown more — the size of chance
//   patron      the player gives one gift the day after the fire
//   three       the player gives three gifts the day after the fire (all that count toward the people's return)
//   first       the player keeps the first seat (step 3) from the day after the fire until the town is back
//   ARMS=nothing,three   only these (the first named is what the others are held against)   RELIEF='{"relief":0}' other figures
// For each: days until the last timber is in, days until the town has its rank again (— = not within WAIT), the
// gold given, and how often the player's ships called there meanwhile. The gold of every gift is put into the purse
// first (as sponsorcheck.ts does), so the fleets are alike.
// Run it whenever what a gift does for a burnt town (src/sim/calamity.ts, src/sim/fleet.ts: sponsor) is changed.
import './tune';
import { CALAMITY, burn, tinder } from '../src/sim/calamity';
import { OWN_FACTION, PORT, openPorts } from '../src/sim/data';
import { sponsor } from '../src/sim/fleet';
import { rankOutlook } from '../src/sim/growth';
import { giftSize, patronStep } from '../src/sim/patron';
import { rand } from '../src/sim/rng';
import { advance } from '../src/sim/sim';
import { createWorld } from '../src/sim/world';
import { grantShip } from './grant';
import type { World } from '../src/sim/types';

CALAMITY.daily = 0;
if (process.env.RELIEF) Object.assign(CALAMITY, JSON.parse(process.env.RELIEF));
const fireDay = Number(process.argv[2] ?? 700);
const seeds = process.argv.slice(3).map(Number).filter((n) => Number.isFinite(n));
if (!seeds.length) seeds.push(5, 7, 11);
const WAIT = Number(process.env.WAIT ?? 400);
const HOMES = ['auremar', 'tidewick', 'corran', 'saffron', 'mistral'];
type Arm = 'nothing' | 'butterfly' | 'patron' | 'three' | 'first';
const ARMS: Arm[] = process.env.ARMS ? (process.env.ARMS.split(',') as Arm[]) : ['nothing', 'butterfly', 'patron', 'three', 'first'];

interface Out { wood: number | null; full: number | null; back: number | null; gold: number; calls: number; riots: number }

function run(base: World, portId: string, arm: Arm): Out {
  const w: World = structuredClone(base);
  const port = w.ports[portId];
  burn(w, port);
  if (arm === 'butterfly') rand(w);
  const want = arm === 'patron' ? 1 : arm === 'three' || arm === 'first' ? 3 : 0;
  let gold = 0;
  let calls = 0;
  const docked: Record<string, boolean> = {};
  const t0 = w.t;
  let once = false;
  let full: number | null = null;
  const seen = w.chronicle.length;
  for (let h = 0; h < WAIT * 24; h += 6) {
    if (want && h >= 24 && h % 24 === 0 && !(arm !== 'first' && once)) {
      for (let n = 0; n < (arm === 'first' ? 8 : want) && (arm !== 'first' || patronStep(port, OWN_FACTION) < want); n++) {
        const g = giftSize(port);
        w.factions[OWN_FACTION].treasury += g;
        if (!sponsor(w, portId)) { w.factions[OWN_FACTION].treasury -= g; break; }
        gold += g;
      }
      once = true;
    }
    advance(w, 6);
    for (const s of w.ships) {
      if (!s.own || !s.alive) continue;
      const at = s.state === 'docked' && s.portId === portId;
      if (at && !docked[s.id]) calls++;
      docked[s.id] = at;
    }
    if (full === null && rankOutlook(port).full) full = Math.round((w.t - t0) / 24);
    if (port.fire?.back !== undefined) break;
  }
  const f = port.fire!;
  const d = (t?: number) => (t === undefined ? null : Math.round((t - t0) / 24));
  const riots = w.chronicle.slice(seen).filter((e) => e.portId === portId && /riot|unrest|famine/.test(e.type)).length;
  return { wood: d(f.built), full, back: d(f.back), gold, calls, riots };
}

const all = { nothing: [], butterfly: [], patron: [], three: [], first: [] } as Record<Arm, Out[]>;
const show = (n: number | null) => (n === null ? '  —' : String(n).padStart(3));
for (const seed of seeds) {
  const w = createWorld(seed);
  advance(w, 24 * 5);
  for (const h of HOMES) grantShip(w, h, 'steady', 'trader');
  advance(w, 24 * (fireDay - 5));
  const towns = openPorts(w).map((p) => w.ports[p.id]).filter((p) => tinder(w, p));
  console.log(`seed ${seed}, day ${fireDay}: ${towns.length} towns could burn`);
  for (const town of towns) {
    const outs = ARMS.map((a) => run(w, town.id, a));
    ARMS.forEach((a, i) => all[a].push(outs[i]));
    console.log(`   ${PORT[town.id].id.padEnd(12)} rank ${town.rank}  ` + ARMS.map((a, i) => `${a} timber ${show(outs[i].wood)} full ${show(outs[i].full)} back ${show(outs[i].back)} riots ${outs[i].riots} calls ${String(outs[i].calls).padStart(3)}${outs[i].gold ? ` gold ${outs[i].gold}` : ''}`).join(' | '));
  }
}
const med = (xs: number[]) => { const s = [...xs].sort((a, b) => a - b); return s.length ? s[s.length >> 1] : NaN; };
console.log(`all ${all.nothing.length} fires (a town not back within ${WAIT} days counts as ${WAIT}):`);
const base = all[ARMS[0]];
for (const a of ARMS) {
  const o = all[a];
  const back = o.map((x) => x.back ?? WAIT);
  const sooner = o.filter((x, i) => (x.back ?? WAIT) < (base[i].back ?? WAIT) - 3).length;
  const later = o.filter((x, i) => (x.back ?? WAIT) > (base[i].back ?? WAIT) + 3).length;
  console.log(`   ${a.padEnd(10)} timber in: median ${med(o.map((x) => x.wood ?? WAIT))}   people enough: median ${med(o.map((x) => x.full ?? WAIT))}   troubles ${o.reduce((p, c) => p + c.riots, 0)}   back: median ${med(back)}, mean ${(back.reduce((p, c) => p + c, 0) / back.length).toFixed(0)}, never ${o.filter((x) => x.back === null).length}   sooner than nothing ${sooner}, later ${later}   gold ${(o.reduce((p, c) => p + c.gold, 0) / o.length).toFixed(0)}   calls a day ${(o.reduce((p, c) => p + c.calls / Math.max(1, c.back ?? WAIT), 0) / o.length).toFixed(2)}`);
}
