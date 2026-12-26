// A price on a pirate's head (src/sim/infamy.ts).   npx tsx scripts/wantedcheck.ts [days] [seed...]
// Runs each seed's sea twice — with no price ever cried (INFAMY.raids = 0: the sea of 2026-12-26) and with the rule
// as it stands — and prints side by side, window by window (WIN days, 500 unless given):
//   prices cried · tales ended (taken / sunk / storm / band broke up / mutiny) · raids a day · pirates taken ·
//   pirates afloat · merchants afloat · bankruptcies · trades a day · risings · people · the wardens' chest and cutters.
// Then, for every pirate captain who came to `raids` raids won: how many more days he lasted, counted the same way
// in both seas — from the day's end on which he had won them to the day's end on which he was gone (so in the sea
// with the rule it includes a day or more of waiting for the price, and a captain never named because two prices
// stood). Those still afloat at the end are counted beside it, not in the median. The two seas are different seas
// after the first price: this compares two handfuls of captains, not the same captains twice. Then how each tale
// ended, how long the price itself stood (from the midnight it was cried), and whether a merchantman ever took one.
// The wardens' chest is printed with the gold standing in prices added back (it is theirs still).
// A seed takes about five minutes for 3,000 days. Give other figures with INFAMY='{"pull":2,"spot":0.6}' in front.
import './tune';
import { INFAMY, raidsOf, wantedOf } from '../src/sim/infamy';
import { advance } from '../src/sim/sim';
import { createWorld } from '../src/sim/world';
import { openPorts } from '../src/sim/data';

const args = process.argv.slice(2).map(Number).filter((n) => Number.isFinite(n));
const days = args[0] ?? 3000;
const seeds = args.length > 1 ? args.slice(1) : [91];
const WIN = Number(process.env.WIN ?? 500);
const RULE = { ...INFAMY };
const HOW = ['taken', 'sunk', 'storm', 'band broke up', 'mutiny'];
const med = (a: number[]) => (a.length ? a.slice().sort((x, y) => x - y)[Math.floor(a.length / 2)] : 0);
const span = (a: number[]) => (a.length ? `${Math.min(...a)}–${Math.max(...a)}, median ${med(a)}` : '—');

interface Win { cried: number; ended: number[]; prize: number; raids: number; taken: number; pirates: number; merchants: number; bankrupt: number; trades: number; risings: number; people: number; chest: number; cutters: number; n: number }
interface Run { wins: Win[]; after: number[]; open: number; tales: { how: number; days: number; raids: number; price: number; prize: number }[]; oldest: number }

function run(seed: number, on: boolean): Run {
  Object.assign(INFAMY, RULE, on ? {} : { raids: 0 });
  const w = createWorld(seed);
  const wins: Win[] = [];
  const reached = new Map<string, number>(); // pirate → the day he came to RULE.raids raids won
  const after: number[] = [];
  const tales: Run['tales'] = [];
  let lastId = 0;
  let oldest = 0;
  for (let d0 = 0; d0 < days; d0 += WIN) {
    const x: Win = { cried: 0, ended: [0, 0, 0, 0, 0], prize: 0, raids: 0, taken: 0, pirates: 0, merchants: 0, bankrupt: 0, trades: 0, risings: 0, people: 0, chest: 0, cutters: 0, n: 0 };
    const t0 = { raids: w.stats.totals.raids, taken: w.stats.totals.captures, trades: w.stats.totals.trades };
    for (let k = 0; k < WIN && d0 + k < days; k++) {
      advance(w, 24);
      const day = d0 + k + 1;
      for (const e of w.chronicle) {
        if (e.id <= lastId) continue;
        if (e.type === 'ev.wanted') x.cried++;
        else if (e.type === 'ev.wantedEnd') {
          x.ended[e.data.how as number]++;
          if (e.data.prize) x.prize++;
          tales.push({ how: e.data.how as number, days: (e.data.days as number) - 1, raids: e.data.raids as number, price: e.data.price as number, prize: e.data.prize as number });
        } else if (e.type === 'ev.bankrupt') x.bankrupt++;
        else if (e.type === 'ev.unrest') x.risings++;
      }
      if (w.chronicle.length) lastId = w.chronicle[w.chronicle.length - 1].id;
      const afloat = new Set<string>();
      for (const s of w.ships) {
        if (!s.alive) continue;
        if (s.kind === 'pirate') {
          x.pirates++;
          afloat.add(s.id);
          if (RULE.raids && raidsOf(s) >= RULE.raids && !reached.has(s.id)) reached.set(s.id, day);
          else if (reached.has(s.id) && raidsOf(s) < RULE.raids) { after.push(day - reached.get(s.id)!); reached.delete(s.id); } // (a mutiny: that captain is gone)
          oldest = Math.max(oldest, Math.round(day - s.bornT / 24));
        } else if (s.kind === 'merchant') x.merchants++;
        else x.cutters++;
      }
      for (const [id, since] of reached) if (!afloat.has(id)) { after.push(day - since); reached.delete(id); }
      x.people += openPorts(w).reduce((a, p) => a + w.ports[p.id].pop, 0);
      x.chest += w.factions.wardens.treasury + w.ships.reduce((g, s) => g + (s.alive ? wantedOf(s)?.price ?? 0 : 0), 0);
      x.n++;
    }
    x.raids = w.stats.totals.raids - t0.raids;
    x.taken = w.stats.totals.captures - t0.taken;
    x.trades = w.stats.totals.trades - t0.trades;
    wins.push(x);
  }
  // (the books must close: every price cried is either standing or told)
  const standing = w.ships.filter((s) => s.alive && wantedOf(s)).length;
  const cried = wins.reduce((a, x) => a + x.cried, 0);
  if (cried !== tales.length + standing) console.log(`  !! ${cried} prices cried, ${tales.length} tales told, ${standing} standing`);
  return { wins, after, open: reached.size, tales, oldest };
}

for (const seed of seeds) {
  console.log(`\n=== seed ${seed}, ${days} days — no price ever cried | a price after ${RULE.raids} raids won ===`);
  const a = run(seed, false);
  const b = run(seed, true);
  const f = (v: number, n: number, dp = 1) => (v / Math.max(1, n)).toFixed(dp);
  for (let i = 0; i < a.wins.length; i++) {
    const p = a.wins[i], q = b.wins[i];
    console.log(`  days ${i * WIN + 1}–${Math.min(days, (i + 1) * WIN)}: cried ${q.cried}, ended ${q.ended.reduce((s, v) => s + v, 0)} (${q.ended.map((v, k) => (v ? `${HOW[k]} ${v}` : '')).filter(Boolean).join(', ') || '—'})${q.prize ? `, ${q.prize} price to a merchantman` : ''}`);
    console.log(`      raids a day ${f(p.raids, p.n, 2)} | ${f(q.raids, q.n, 2)}   pirates taken ${p.taken} | ${q.taken}   pirates afloat ${f(p.pirates, p.n)} | ${f(q.pirates, q.n)}   merchants ${f(p.merchants, p.n)} | ${f(q.merchants, q.n)}   bankrupt ${p.bankrupt} | ${q.bankrupt}`);
    console.log(`      trades a day ${f(p.trades, p.n)} | ${f(q.trades, q.n)}   risings ${p.risings} | ${q.risings}   people ${f(p.people, p.n, 0)} | ${f(q.people, q.n, 0)}   wardens' chest ${f(p.chest, p.n, 0)} | ${f(q.chest, q.n, 0)}   cutters ${f(p.cutters, p.n)} | ${f(q.cutters, q.n)}`);
  }
  const sum = (r: Run, k: 'raids' | 'taken' | 'trades' | 'risings' | 'bankrupt') => r.wins.reduce((s, x) => s + x[k], 0);
  console.log(`  whole run: raids ${sum(a, 'raids')} | ${sum(b, 'raids')}, pirates taken ${sum(a, 'taken')} | ${sum(b, 'taken')}, trades ${sum(a, 'trades')} | ${sum(b, 'trades')}, risings ${sum(a, 'risings')} | ${sum(b, 'risings')}, bankruptcies ${sum(a, 'bankrupt')} | ${sum(b, 'bankrupt')}, the oldest pirate ship ${a.oldest} | ${b.oldest} days`);
  console.log(`  after his ${RULE.raids}th raid won, a pirate lasted (days): without the rule ${span(a.after)} (${a.after.length} of them, ${a.open} still afloat) | with it ${span(b.after)} (${b.after.length}, ${b.open} still afloat)`);
  console.log(`  the tales: ${b.tales.length} told — ${HOW.map((h, k) => `${h} ${b.tales.filter((t) => t.how === k).length}`).join(', ')}; a price stood ${span(b.tales.map((t) => t.days))} days; raids won by the end ${span(b.tales.map((t) => t.raids))}; the price ${span(b.tales.map((t) => t.price))} gold; taken by a merchantman ${b.tales.filter((t) => t.prize).length}`);
}
