// A ship of the player's hounded into debt by pirates — and what a word to the player would be worth.
//   npx tsx scripts/houndcheck.ts [days] [seed...]
// Ships lost to neither storm nor fight are lost to debt (crew.ts: the purse cannot cover them, and the crew goes
// ashore), and nearly all of those are new ships: put to sea with an empty purse behind them, robbed again and again
// in their first weeks, never with the coin to hire guards. Three ships on each sea (launched on day 5, purse empty).
// A ship is "hounded" from the hour the line of "worth a look now" would say so (src/ui/nextup.ts: `hounded` — in
// the red, robbed HOUND.raids times or more in the last HOUND.days days, not told to go around dangerous waters).
// For every such ship: was she lost to debt, how often was she robbed in the two weeks after, what did the purse
// have to lend her — once left alone, and once with a player who does what the line says.
//   STRAT=daring (default) | steady | provider | pathfinder
//   HEED=shun    the player flips "go around dangerous waters" on for a ship when the line names her
//   HEED=steady  … or sets her to "safety first" altogether
//   WHEN=thin   the line names a ship only once the purse cannot cover the ships in the red (as the list does: a warning)
//   EVERY=24     … and looks in only every so many hours (default 1: always there)
import './tune';
import { inTheRed, ownShips, purse, setRule, setStrategy } from '../src/sim/fleet';
import { advance } from '../src/sim/sim';
import { createWorld } from '../src/sim/world';
import type { OwnPreset, Ship } from '../src/sim/types';
import { hounded, purseCovers } from '../src/ui/nextup';
import { grantShip } from './grant';

const args = process.argv.slice(2).map(Number);
const days = args[0] || 60;
const seeds = args.length > 1 ? args.slice(1) : [5, 7, 11];
const strat = (process.env.STRAT ?? 'daring') as OwnPreset;
const heed = process.env.HEED ?? '';
const every = Number(process.env.EVERY) || 1;
const thin = process.env.WHEN === 'thin';
const HOMES = ['auremar', 'tidewick', 'corran'];
const AFTER = 14 * 24;

interface Case { seed: number; day: number; age: number; raids0: number; bail0: number; robbed0: number; raids: number; bail: number; robbed: number; earned: number; fate: string }
const cases: Case[] = [];
const fates: Record<string, number> = {};
let ships = 0;
let endPurse = 0;

for (const seed of seeds) {
  const w = createWorld(seed);
  advance(w, 24 * 5);
  for (const h of HOMES) grantShip(w, h, strat);
  const mine = ownShips(w) as Ship[];
  ships += mine.length;
  const open = new Map<string, { c: Case; until: number }>();
  const named = new Set<string>();
  const gone = new Set<string>();
  for (let h = 0; h < 24 * days; h++) {
    advance(w, 1);
    for (const s of mine) {
      if (gone.has(s.id)) continue;
      const o = open.get(s.id);
      const tl = s.own!.tally;
      if (o && (w.t <= o.until || !s.alive)) { o.c.raids = tl.raids - o.c.raids0; o.c.bail = tl.bail - o.c.bail0; o.c.robbed = tl.robbed - o.c.robbed0; o.c.earned = tl.earned; }
      if (!s.alive) {
        gone.add(s.id);
        const fate = w.graveyard.find((g) => g.id === s.id)?.fate ?? '?';
        fates[fate] = (fates[fate] ?? 0) + 1;
        if (o) o.c.fate = fate;
        continue;
      }
      if (!hounded(w, s)) continue;
      if (thin && purseCovers(w, mine.filter((x) => x.alive && inTheRed(w, x)))) continue;
      if (!named.has(s.id)) {
        named.add(s.id);
        const c: Case = { seed, day: Math.round(w.t / 24), age: Math.round((w.t - s.bornT) / 24), raids0: tl.raids, bail0: tl.bail, robbed0: tl.robbed, raids: 0, bail: 0, robbed: 0, earned: 0, fate: '' };
        cases.push(c);
        open.set(s.id, { c, until: w.t + AFTER });
      }
      if (heed && Math.round(w.t) % every === 0) {
        if (heed === 'steady') setStrategy(w, s.id, 'steady');
        else setRule(w, s.id, 'shunDanger', true);
      }
    }
  }
  endPurse += purse(w);
}

const sum = (f: (c: Case) => number) => cases.reduce((a, c) => a + f(c), 0);
const per = (x: number) => (cases.length ? (x / cases.length).toFixed(1) : '–');
console.log(`${thin ? '[named only when the purse cannot cover] ' : ''}${strat}${heed ? `, a player who heeds the line (${heed}, looking in every ${every} h)` : ', left alone'}: ${ships} ships on ${seeds.length} seas, ${days} days. Lost: ${JSON.stringify(fates)}. Purse at the end, a sea: ${Math.round(endPurse / seeds.length)}`);
console.log(`Ships the line named: ${cases.length} (${((100 * cases.length) / Math.max(1, ships)).toFixed(1)}% of ships), at ${per(sum((c) => c.age))} days old on average (oldest ${Math.max(0, ...cases.map((c) => c.age))}); robbed ${per(sum((c) => c.raids0))} times before it`);
console.log(`  of them lost to debt: ${cases.filter((c) => c.fate === 'settled').length}, to a storm or a fight: ${cases.filter((c) => c.fate && c.fate !== 'settled').length}`);
console.log(`  in the 14 days after, a ship: robbed ${per(sum((c) => c.raids))} times of ${per(sum((c) => c.robbed))} gold, lent ${per(sum((c) => c.bail))} gold by the purse`);
if (process.env.LIST) for (const c of cases) console.log(`  seed ${c.seed} day ${c.day} age ${c.age} raids before ${c.raids0} after ${c.raids} robbed after ${Math.round(c.robbed)} bail after ${Math.round(c.bail)} ${c.fate}`);
