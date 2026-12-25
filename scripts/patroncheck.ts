// Does the regular's price (src/sim/regular.ts) on top of the patron's price (src/sim/patron.ts) pay too much?
//   npx tsx scripts/patroncheck.ts [days] [seed...]
// For each sea and each setting, the same three ships (launched on day 5, measured from day 5 + LEAD on, as
// charcheck.ts does) in four worlds:
//   a  no gifts, the regular's price off        b  no gifts, the regular's price on
//   c  first patron of three harbours, off       d  first patron of three harbours, on
// The three harbours are the ones the same fleet called at most in the world without gifts (a for c, b for d), as
// sponsorcheck.ts picks them; PICK=lead takes the ones called at most in the run's own lead-in instead. The step is
// kept from the first measured day on. The gold of every gift is put into the purse just before it is given
// (sponsorcheck.ts), so the purse is never short and the gifts are counted apart:
//   purse   what the three ships paid into the purse less what it lent them (shipbook.ts, toPurse), per day of the
//           measured span (a lost ship pays nothing afterwards — this is what the player sees come in)
//   gifts   the gold given per day of the span: all of it, and without the first gifts that reach the step ("upkeep")
//   net     purse − gifts (all of them)          netUp   purse − upkeep (a patron of long standing)
//   held    the same reckoned as sponsorcheck.ts does: what purse and ships hold at the end less at the start
// The ± is the standard error over the seas; differences are paired by sea.
//   SETS=provider,lowgreed,steady,daring   which fleets (lowgreed: every dial 50 but greed 10)
//   ARMS=abcd                              which worlds
//   LEAD=60  PAR=4  KEEP=3 (the step kept)  N=3 (harbours)
import './tune';
import { spawn } from 'node:child_process';
import { MARKET_PORTS, OWN_FACTION, PORT } from '../src/sim/data';
import { DIALS, ownShips, purse, setDial, setStrategy, sponsor } from '../src/sim/fleet';
import { giftSize, patronGain, patronStep } from '../src/sim/patron';
import { REGULAR, regularGain } from '../src/sim/regular';
import { shipTallyBetween, toPurse } from '../src/sim/shipbook';
import { advance } from '../src/sim/sim';
import { createWorld, netWorth } from '../src/sim/world';
import type { OwnPreset, Ship, World } from '../src/sim/types';
import { grantShip } from './grant';

const EDGE = REGULAR.edge;
const HOMES = ['auremar', 'tidewick', 'corran'];
const LEAD = Number(process.env.LEAD ?? 60);
const KEEP = Number(process.env.KEEP ?? 3);
const NPORTS = Number(process.env.N ?? 3);
const PICK = process.env.PICK ?? 'base';
const ARMS = (process.env.ARMS ?? 'abcd').split('');
type Tune = (w: World, s: Ship) => void;
const preset = (p: OwnPreset): Tune => (w, s) => { setStrategy(w, s.id, p); };
const FLEETS: Record<string, Tune> = {
  provider: preset('provider'),
  lowgreed: (w, s) => { setStrategy(w, s.id, 'steady'); for (const d of DIALS) setDial(w, s.id, d, 0.5); setDial(w, s.id, 'greed', 0.1); },
  steady: preset('steady'),
  daring: preset('daring'),
};
const sets = (process.env.SETS ?? 'provider,lowgreed,steady,daring').split(',');
for (const k of sets) if (!FLEETS[k]) throw new Error(`no fleet '${k}' (there are: ${Object.keys(FLEETS).join(', ')})`);

interface Out {
  purse: number; shipDay: number; gifts: number; upkeep: number; held: number; books: number; regular: number;
  lost: number; early: number; raids: number; idle: number; ports: string[]; visits: Record<string, number>;
  merchants: number; pirates: number; trades: number; seaRaids: number; pop: number; minChest: number; minChestAt: string; minPatronChest: number;
  /** a mark of the whole world at the end: two runs that must be the same sea have the same mark */
  mark: string;
}

function run(seed: number, days: number, tune: Tune, regular: boolean, patron: boolean, where?: string[]): Out {
  REGULAR.edge = regular ? EDGE : 0;
  const w = createWorld(seed);
  advance(w, 24 * 5);
  const mine = HOMES.map((home) => { const s = grantShip(w, home, 'steady')!; tune(w, s); return s; });
  const visits: Record<string, number> = {};
  const lay: Record<string, string | null> = {};
  const moved: Record<string, number> = {};
  let idle = 0;
  const step = (hours: number) => {
    advance(w, hours);
    for (const s of mine) {
      if (!s.alive) continue;
      if (s.state !== 'docked') moved[s.id] = w.t;
      const at = s.state === 'docked' ? s.portId : null;
      if (at && lay[s.id] !== at) visits[at] = (visits[at] ?? 0) + 1;
      lay[s.id] = at;
      idle = Math.max(idle, (w.t - (moved[s.id] ?? s.bornT)) / 24);
    }
  };
  for (let h = 5 * 24; h < (5 + LEAD) * 24; h += 6) step(6);
  const busiest = (v: Record<string, number>) => Object.entries(v).filter(([id]) => PORT[id].kind !== 'haven' && !PORT[id].hidden).sort((a, b) => b[1] - a[1] || (a[0] < b[0] ? -1 : 1)).slice(0, NPORTS).map(([id]) => id);
  const ports = patron ? (PICK === 'lead' || !where ? busiest(visits) : where) : [];
  const from = mine.map((s) => ({ tally: { ...s.own!.tally }, alive: s.alive, raids: s.own!.tally.raids }));
  const held0 = purse(w) + ownShips(w).reduce((a, s) => a + netWorth(w, s), 0);
  const t0 = w.t;
  const endT = mine.map(() => w.t);
  let gifts = 0;
  let first = 0;
  let minPatronChest = Infinity;
  for (let h = (5 + LEAD) * 24; h < days * 24; h += 6) {
    if (h % 24 === 0) {
      for (const id of ports) {
        const port = w.ports[id];
        if (!port || port.vacant) continue;
        for (let n = 0; n < 8 && patronStep(port, OWN_FACTION) < KEEP; n++) {
          const gold = giftSize(port);
          w.factions[OWN_FACTION].treasury += gold;
          if (!sponsor(w, id)) { w.factions[OWN_FACTION].treasury -= gold; break; }
          gifts += gold;
          if (h === (5 + LEAD) * 24) first += gold;
        }
        minPatronChest = Math.min(minPatronChest, port.treasury);
      }
    }
    step(6);
    mine.forEach((s, i) => { if (s.alive) endT[i] = w.t; });
  }
  const span = Math.max(1, (w.t - t0) / 24);
  // (the purse was given every gift beforehand, so it holds what it would have held had nothing been given)
  const held = purse(w) + ownShips(w).reduce((a, s) => a + netWorth(w, s), 0) - held0;
  let toP = 0;
  let shipDays = 0;
  let raids = 0;
  mine.forEach((s, i) => {
    if (!from[i].alive) return;
    const t = shipTallyBetween(from[i].tally, s.own!.tally);
    toP += toPurse(t);
    raids += t.raids;
    shipDays += Math.max(1, (endT[i] - t0) / 24);
  });
  const last = w.stats.days.slice(-100);
  const avg = (f: (x: (typeof last)[0]) => number) => last.reduce((a, x) => a + f(x), 0) / Math.max(1, last.length);
  const chests = MARKET_PORTS.filter((p) => !w.ports[p.id].vacant).map((p) => [p.id, w.ports[p.id].treasury] as const).sort((a, b) => a[1] - b[1]);
  const others = w.ships.filter((s) => s.alive && !s.own);
  return {
    purse: toP / span, shipDay: toP / Math.max(1, shipDays), gifts: gifts / span, upkeep: (gifts - first) / span, held: held / span,
    books: Object.values(w.ports).reduce((a, p) => a + patronGain(p, OWN_FACTION), 0) / span,
    regular: mine.reduce((a, s) => a + regularGain(s), 0) / (days - 5),
    lost: mine.filter((s, i) => from[i].alive && !s.alive).length, early: from.filter((f) => !f.alive).length,
    raids: (100 * raids) / Math.max(1, shipDays), idle, ports, visits,
    merchants: others.filter((s) => s.kind === 'merchant').length, pirates: others.filter((s) => s.kind === 'pirate').length,
    trades: avg((x) => x.trades), seaRaids: avg((x) => x.raids), pop: MARKET_PORTS.reduce((a, p) => a + w.ports[p.id].pop, 0),
    minChest: chests[0]?.[1] ?? 0, minChestAt: chests[0]?.[0] ?? '', minPatronChest: Number.isFinite(minPatronChest) ? minPatronChest : -1,
    mark: `${w.rng?.toString?.() ?? ''}|${others.length}|${others.reduce((a, s) => a + s.gold, 0).toFixed(3)}|${mine.reduce((a, s) => a + s.gold + s.own!.tally.earned, 0).toFixed(3)}`,
  };
}

const mean = (xs: number[]) => (xs.length ? xs.reduce((a, b) => a + b, 0) / xs.length : 0);
const se = (xs: number[]) => { const m = mean(xs); return xs.length > 1 ? Math.sqrt(xs.reduce((a, x) => a + (x - m) ** 2, 0) / (xs.length - 1) / xs.length) : 0; };
const pm = (xs: number[], w = 6, d = 0) => `${mean(xs).toFixed(d).padStart(w)} ±${se(xs).toFixed(d).padStart(d ? 3 + d : 3)}`;

if (process.argv[2] === '--one') {
  const [, , , d, seedText] = process.argv;
  const seed = Number(seedText);
  const res: Record<string, Record<string, Out>> = {};
  for (const k of sets) {
    const r: Record<string, Out> = (res[k] = {});
    if (ARMS.includes('a')) r.a = run(seed, Number(d), FLEETS[k], false, false);
    if (ARMS.includes('b')) r.b = run(seed, Number(d), FLEETS[k], true, false);
    const pick = (base?: Out) => (base ? Object.entries(base.visits).filter(([id]) => PORT[id].kind !== 'haven' && !PORT[id].hidden).sort((x, y) => y[1] - x[1] || (x[0] < y[0] ? -1 : 1)).slice(0, NPORTS).map(([id]) => id) : undefined);
    if (ARMS.includes('c')) r.c = run(seed, Number(d), FLEETS[k], false, true, pick(r.a));
    if (ARMS.includes('d')) r.d = run(seed, Number(d), FLEETS[k], true, true, pick(r.b ?? r.a));
  }
  process.stdout.write(JSON.stringify({ seed, res }) + '\n');
} else {
  const days = Number(process.argv[2] ?? 310);
  const seeds = process.argv.slice(3).map(Number).filter((n) => Number.isFinite(n));
  if (!seeds.length) seeds.push(5, 7, 11, 13, 17, 23);
  const par = Math.max(1, Number(process.env.PAR ?? 4));
  const out: { seed: number; res: Record<string, Record<string, Out>> }[] = [];
  const queue = [...seeds];
  const worker = async () => {
    for (let seed = queue.shift(); seed !== undefined; seed = queue.shift()) {
      const text = await new Promise<string>((resolve, reject) => {
        const child = spawn(process.execPath, [...process.execArgv, process.argv[1], '--one', String(days), String(seed)], { env: process.env, stdio: ['ignore', 'pipe', 'inherit'] });
        let buf = '';
        child.stdout.on('data', (c) => { buf += c; });
        child.on('close', (code) => (code === 0 ? resolve(buf) : reject(new Error(`seed ${seed}: exit ${code}`))));
      });
      out.push(JSON.parse(text));
    }
  };
  await Promise.all(Array.from({ length: par }, worker));
  out.sort((x, y) => x.seed - y.seed);
  if (process.env.JSON_OUT) (await import('node:fs')).writeFileSync(process.env.JSON_OUT, JSON.stringify(out));
  console.log(`${days} days (measured from day ${5 + LEAD}), ${seeds.length} seas (${seeds[0]}…${seeds[seeds.length - 1]}), three ships each; regular's price ${(EDGE * 100).toFixed(1)}%, step kept ${KEEP} at ${NPORTS} harbours (picked: ${PICK}). Gold a day for the fleet of three, mean ± standard error over the seas.`);
  const NAMES: Record<string, string> = { a: 'a no gifts, regular off', b: 'b no gifts, regular on ', c: 'c patron,   regular off', d: 'd patron,   regular on ' };
  for (const k of sets) {
    console.log(`\n== ${k}`);
    const col = (arm: string, f: (o: Out) => number) => out.map((o) => f(o.res[k][arm]));
    for (const arm of ARMS) {
      const sum = (f: (o: Out) => number) => col(arm, f).reduce((x, y) => x + y, 0);
      console.log(
        `${NAMES[arm]}  purse ${pm(col(arm, (o) => o.purse))} (a ship ${mean(col(arm, (o) => o.shipDay)).toFixed(0).padStart(4)})  gifts ${mean(col(arm, (o) => o.gifts)).toFixed(0).padStart(4)} (upkeep ${mean(col(arm, (o) => o.upkeep)).toFixed(0).padStart(3)})` +
        `  net ${pm(col(arm, (o) => o.purse - o.gifts))}  netUp ${pm(col(arm, (o) => o.purse - o.upkeep))}  held−gifts ${pm(col(arm, (o) => o.held - o.gifts))}` +
        `  | books ${mean(col(arm, (o) => o.books)).toFixed(0).padStart(3)}  regular's ${mean(col(arm, (o) => o.regular)).toFixed(1).padStart(5)}  lost ${sum((o) => o.lost)} (+${sum((o) => o.early)} early)  raids/100 ship-days ${mean(col(arm, (o) => o.raids)).toFixed(2)}  longest stay ${Math.max(...col(arm, (o) => o.idle)).toFixed(1)} d` +
        `  | others: merchants ${pm(col(arm, (o) => o.merchants), 5, 1)}  pirates ${pm(col(arm, (o) => o.pirates), 4, 1)}  trades/day ${pm(col(arm, (o) => o.trades), 5, 2)}  raids/day ${mean(col(arm, (o) => o.seaRaids)).toFixed(2)}  pop ${mean(col(arm, (o) => o.pop)).toFixed(0)}  poorest chest ${Math.min(...col(arm, (o) => o.minChest)).toFixed(0)} (mean ${mean(col(arm, (o) => o.minChest)).toFixed(0)})${'cd'.includes(arm) ? `  poorest patron's chest ${Math.min(...col(arm, (o) => o.minPatronChest)).toFixed(0)}` : ''}`,
      );
    }
    const diff = (name: string, x: string, y: string, f: (o: Out) => number) => {
      if (!ARMS.includes(x) || !ARMS.includes(y)) return;
      const d = out.map((o) => f(o.res[k][x]) - f(o.res[k][y]));
      console.log(`   ${name.padEnd(34)} ${pm(d, 6, 1)}   (up in ${d.filter((v) => v > 0).length}, down in ${d.filter((v) => v < 0).length} of ${d.length} seas)`);
    };
    const net = (o: Out) => o.purse - o.gifts;
    const netUp = (o: Out) => o.purse - o.upkeep;
    const heldNet = (o: Out) => o.held - o.gifts;
    console.log('  paired by sea:');
    diff('b − a  (regular, no gifts) purse', 'b', 'a', (o) => o.purse);
    diff('d − c  (regular, patron) purse', 'd', 'c', (o) => o.purse);
    diff('d − c  net of gifts', 'd', 'c', net);
    diff('c − a  (patronage, off) purse', 'c', 'a', (o) => o.purse);
    diff('c − a  net of all gifts', 'c', 'a', net);
    diff('c − a  net of upkeep only', 'c', 'a', netUp);
    diff('c − a  held, net of all gifts', 'c', 'a', heldNet);
    diff('d − b  (patronage, on) purse', 'd', 'b', (o) => o.purse);
    diff('d − b  net of all gifts', 'd', 'b', net);
    diff('d − b  net of upkeep only', 'd', 'b', netUp);
    diff('d − b  held, net of all gifts', 'd', 'b', heldNet);
    diff('d − a  net of all gifts', 'd', 'a', net);
    diff('d − a  net of upkeep only', 'd', 'a', netUp);
    if (ARMS.join('') === 'abcd') {
      const dd = out.map((o) => (o.res[k].d.purse - o.res[k].c.purse) - (o.res[k].b.purse - o.res[k].a.purse));
      console.log(`   ${'(d − c) − (b − a)  purse'.padEnd(34)} ${pm(dd, 6, 1)}   (up in ${dd.filter((v) => v > 0).length}, down in ${dd.filter((v) => v < 0).length} of ${dd.length} seas)`);
      console.log(`   the same sea with the rule off and on? a = b in ${out.filter((o) => o.res[k].a.mark === o.res[k].b.mark).length}, c = d in ${out.filter((o) => o.res[k].c.mark === o.res[k].d.mark).length} of ${out.length} seas`);
    }
  }
  // one setting against another, sea by sea
  const versus = (x: string, ax: string, y: string, ay: string, f: (o: Out) => number, what: string) => {
    if (!sets.includes(x) || !sets.includes(y) || !ARMS.includes(ax) || !ARMS.includes(ay)) return;
    const d = out.map((o) => f(o.res[x][ax]) - f(o.res[y][ay]));
    console.log(`   ${`${x} ${ax} − ${y} ${ay}  ${what}`.padEnd(48)} ${pm(d, 6, 1)}   (up in ${d.filter((v) => v > 0).length}, down in ${d.filter((v) => v < 0).length} of ${d.length} seas)`);
  };
  console.log('\n== one fleet against another, paired by sea');
  for (const low of ['provider', 'lowgreed']) {
    for (const other of ['daring', 'steady']) {
      versus(low, 'b', other, 'b', (o) => o.purse, 'purse, no gifts');
      versus(low, 'd', other, 'b', (o) => o.purse - o.gifts, 'net of all gifts');
      versus(low, 'd', other, 'b', (o) => o.purse - o.upkeep, 'net of upkeep');
      versus(low, 'd', other, 'd', (o) => o.purse - o.gifts, 'both patrons, net of all gifts');
      versus(low, 'd', other, 'd', (o) => o.purse - o.upkeep, 'both patrons, net of upkeep');
    }
  }
  versus('daring', 'b', 'steady', 'b', (o) => o.purse, 'purse, no gifts');
  versus('daring', 'd', 'steady', 'd', (o) => o.purse - o.gifts, 'both patrons, net of all gifts');
}
