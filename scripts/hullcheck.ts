// How does a ship come to be lost to a storm — and would a word to the player have been in time?
//   npx tsx scripts/hullcheck.ts [days] [seed...]
// Three of the player's ships on each sea (launched on day 5, no blessings given, left alone). For every ship lost:
// what her hull was when she last left harbour, what it was when the storm that sank her first struck, and for how
// many hours she was in it. And for the ships that lived: how much of their time at sea was spent with the hull
// below each mark, and how many of those hours ended in a loss — which is what a line of "worth a look now" that
// says "this ship is badly hurt at sea" (src/ui/nextup.ts, NEXT.hurtHull) would be telling the player.
// It also keeps the hours of the line there is already ("looks set to meet a storm": stormAhead): how long before
// the first blow it was up for each ship then lost, and how often it comes up at all.
//   STRAT=steady (default) | daring | provider | pathfinder
//   HEED=ahead | hurt     a player who gives the blessing when the line says so: `ahead` whenever a storm is seen
//                         coming, `hurt` only once the ship is in a storm with her hull below NEXT.hurtHull
//   EVERY=24              … and who looks in only every so many hours (default 1: always there)
import './tune';
import { blessed } from '../src/sim/boon';
import { ownShips } from '../src/sim/fleet';
import { canDeed, doDeed } from '../src/sim/player';
import { STORM_HARM, weatherAt } from '../src/sim/sailing';
import { advance } from '../src/sim/sim';
import { createWorld } from '../src/sim/world';
import type { OwnPreset, Ship } from '../src/sim/types';
import { NEXT, stormAhead } from '../src/ui/nextup';
import { grantShip } from './grant';

const args = process.argv.slice(2).map(Number);
const days = args[0] || 310;
const seeds = args.length > 1 ? args.slice(1) : [5, 7, 11];
const strat = (process.env.STRAT ?? 'steady') as OwnPreset;
const HOMES = ['auremar', 'tidewick', 'corran'];
const MARKS = [30, 45, 60];
const STEP = 1;
const heed = process.env.HEED === 'none' ? '' : process.env.HEED ?? '';
const every = Number(process.env.EVERY) || 1;

interface Watch { left: number; struck: number | null; since: number; warned: number | null }
/** `lead`: for how many hours the line had been up when the first blow fell (0: it was not) */
interface Loss { seed: number; day: number; fate: string; left: number; struck: number | null; hours: number; lead: number }

const losses: Loss[] = [];
let seaHours = 0;
let warnings = 0;
let given = 0;
let refused = 0;
let ships = 0;
/** hours at sea below each mark; how many separate spells below it; how many of those spells ended in the ship's loss */
const below = MARKS.map(() => ({ hours: 0, spells: 0, fatal: 0, fatalStorm: 0 }));

for (const seed of seeds) {
  const w = createWorld(seed);
  advance(w, 24 * 5);
  for (const h of HOMES) grantShip(w, h, strat);
  const mine = ownShips(w);
  ships += mine.length;
  const watch = new Map<string, Watch>(mine.map((s) => [s.id, { left: s.hull, struck: null, since: 0, warned: null }]));
  const under = new Map<string, boolean[]>(mine.map((s) => [s.id, MARKS.map(() => false)]));
  const wasDocked = new Map<string, boolean>(mine.map((s) => [s.id, true]));
  const gone = new Set<string>();
  for (let h = 0; h < 24 * days; h += STEP) {
    advance(w, STEP);
    for (const s of mine as Ship[]) {
      if (gone.has(s.id)) continue;
      const x = watch.get(s.id)!;
      const u = under.get(s.id)!;
      if (!s.alive) {
        gone.add(s.id);
        const fate = w.graveyard.find((g) => g.id === s.id)?.fate ?? '?';
        losses.push({ seed, day: Math.round(w.t / 24), fate, left: x.left, struck: x.struck, hours: x.struck === null ? 0 : w.t - x.since, lead: x.struck !== null && x.warned !== null ? Math.max(0, x.since - x.warned) : 0 });
        MARKS.forEach((_, i) => { if (u[i]) { below[i].fatal++; if (fate === 'storm') below[i].fatalStorm++; } });
        continue;
      }
      const docked = s.state === 'docked';
      if (docked) { x.struck = null; x.warned = null; MARKS.forEach((_, i) => (u[i] = false)); }
      else {
        if (wasDocked.get(s.id)) x.left = s.hull;
        seaHours += STEP;
        // the line that is there already: up from the hour a storm is seen on her course until she is clear of it
        const ahead = stormAhead(w, s);
        if (ahead && x.warned === null) { x.warned = w.t; warnings++; }
        if (!ahead && !s.stormHurt) x.warned = null;
        // a player who does what the lines say, when they look in
        const inIt = weatherAt(w, s.pos).storm > STORM_HARM;
        const asked = heed === 'ahead' ? ahead : heed === 'hurt' ? inIt && s.hull < NEXT.hurtHull : false;
        if (asked && !blessed(w, s) && Math.round(w.t) % every === 0) {
          if (canDeed(w, 'bless', s.id).ok) { doDeed(w, 'bless', s.id); given++; } else refused++;
        }
        if (s.stormHurt > 0 && x.struck === null) { x.struck = s.hull + s.stormHurt; x.since = w.t; }
        if (!s.stormHurt) x.struck = null;
        MARKS.forEach((m, i) => {
          if (s.hull < m) { below[i].hours += STEP; if (!u[i]) { u[i] = true; below[i].spells++; } }
        });
      }
      wasDocked.set(s.id, docked);
    }
  }
}

const pct = (a: number, b: number) => (b ? ((100 * a) / b).toFixed(1) + '%' : '–');
console.log(`${strat}${heed ? `, a player who blesses when the line says so (${heed}, looking in every ${every} h)` : ''}: ${ships} ships on ${seeds.length} seas, ${days} days${heed ? "" : ", no blessings"}. Lost: ${losses.length} (${['storm', 'raid'].map((f) => `${f} ${losses.filter((l) => l.fate === f).length}`).join(', ')}, other ${losses.filter((l) => l.fate !== 'storm' && l.fate !== 'raid').length})`);
const st = losses.filter((l) => l.fate === 'storm');
console.log('\nShips sunk by a storm — hull on leaving harbour / hull when that storm first struck / hours in it:');
for (const l of st) console.log(`  seed ${String(l.seed).padStart(4)} day ${String(l.day).padStart(4)}   left ${l.left.toFixed(0).padStart(3)}   struck at ${(l.struck ?? NaN).toFixed(0).padStart(3)}   ${l.hours.toFixed(0).padStart(3)} h   line up ${l.lead.toFixed(0).padStart(2)} h before`);
for (const m of MARKS) {
  console.log(`  of them, hull below ${m} when the storm first struck: ${st.filter((l) => (l.struck ?? 100) < m).length} / ${st.length};  below ${m} already on leaving harbour: ${st.filter((l) => l.left < m).length}`);
}
console.log('\nTime at sea with the hull below a mark (all ships), and how the spells below it ended:');
MARKS.forEach((m, i) => {
  const b = below[i];
  console.log(`  below ${m}: ${pct(b.hours, seaHours)} of hours at sea, ${b.spells} spells (${(b.spells / Math.max(1, ships) / (days / 100)).toFixed(2)} a ship per 100 days), ${b.fatal} ended in the ship's loss (${pct(b.fatal, b.spells)}; by storm ${b.fatalStorm})`);
});
console.log(`\n"Looks set to meet a storm" came up ${warnings} times (${(warnings / Math.max(1, ships) / (days / 100)).toFixed(1)} a ship per 100 days); of the ${st.length} sunk by a storm, ${st.filter((l) => l.lead >= 1).length} had it up an hour or more before the first blow.`);
if (heed) console.log(`Blessings given: ${given} (${(given / Math.max(1, ships) / (days / 100)).toFixed(1)} a ship per 100 days); wanted but Favour was short, counted by the hour: ${refused}`);
