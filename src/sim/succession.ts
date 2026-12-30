// ---------------------------------------------------------------------------
// Captains grow old, and the mate takes the helm (2026-12-26, third turn — an old sea's second piece).
//
// Measured before this was written (ideas.md, two fresh seas of 3,000 days): a captain changed by mutiny and by
// nothing else — three or four times in 3,000 days among the merchants; of the 28 merchantmen afloat on day 1,000,
// 17 sailed under the same captain on day 3,000. And nobody aged: a captain "aged 47" on the first day was aged 47
// thirty-one years later. The ships of an old sea had no generations.
//
// So a captain grows a year older every year at the helm (a year is four seasons), and somewhere in his sixties
// he comes ashore for good: the next time his ship lies in harbour with her accounts square, his mate takes her.
// The new captain is a younger hand with a temper of his own — but half of it is the old man's (he learned the
// trade on this deck), and the ship's book of roads, prices and dangers stays aboard with him. Now and then the
// mate is the captain's own kin and bears his name. The ship keeps the list of those who commanded her.
//
// What it is and does is settled here and nowhere else:
//   - `SUCCESSION.year` = 0 and nobody ages, nobody retires, not a die is thrown: the sea of the morning of
//     2026-12-26. With it on, ageing throws no die; a retirement throws the dice of a new captain, as the last
//     thing of the day (sim.ts) — so a sea is die for die what it was until its first captain comes ashore
//     (never before `serve` days);
//   - only the captains of the houses' merchantmen and of the wardens' cutters come ashore. A pirate ages and
//     does not retire (few live so long). And NOT the player's
//     own ships: their captains carry a name and a face the player chose, and nothing takes a captain from the
//     player that the player did not choose (AGENTS.md). Until the owner says otherwise they do not age either —
//     a captain who could reach ninety at the helm and never come ashore would be the odd one out;
//   - the ship is not touched: not her hull, hold, purse, crew or spirits, nor what she has learned;
//   - every change of captain goes through `handOver` (a mutiny too: crew.ts), which writes the old one into the
//     ship's list. No other file of the simulation reads `former` or `since`.
// ---------------------------------------------------------------------------
import { emit } from './chronicle';
import { DAYS_PER_SEASON, FACTION, GIVEN_NAMES } from './data';
import { cameAshore, livingNames } from './master';
import { freeName } from './names';
import { chance } from './rng';
import { makeCaptain } from './world';
import type { Captain, LText, Ship, Traits, World } from './types';

export const SUCCESSION = {
  /** days in a captain's year: he grows a year older for each at the helm (0 = nobody ages or retires, no die thrown) */
  year: DAYS_PER_SEASON * 4,
  /** a captain comes ashore somewhere between this age … */
  from: 62,
  /** … and so many years after (each his own, and at his own time of year: read off his face, not the dice) */
  span: 8,
  /** nobody comes ashore before so many days at the helm (and so no young sea sees it) */
  serve: DAYS_PER_SEASON * 4,
  /** how much of the old captain's temper the mate carries on (0 = a stranger, 1 = the same man again) */
  keep: 0.5,
  /** the chance the mate is the captain's own kin and bears the family name */
  kin: 0.3,
  /** the mate's age: from … to */
  mate: [26, 41] as [number, number],
  /** how many former captains a ship remembers */
  kept: 6,
};

/** the day it is, counted in whole days (the world's clock is a sum of tenths: 23.99999 hours is the next day) */
export const today = (w: World) => Math.floor(w.t / 24 + 1e-6);

/** the day the captain took this helm (worlds from before captains kept the day: the day the ship was launched) */
export const helmSince = (s: Ship) => s.captain.since ?? Math.floor(s.bornT / 24 + 1e-6);

/** whole years the captain has had this ship (0 where nobody ages) */
export const yearsAtHelm = (w: World, s: Ship) => (SUCCESSION.year ? Math.max(0, Math.floor((today(w) - helmSince(s)) / SUCCESSION.year)) : 0);

/** does this ship's captain grow old (and, one day, come ashore)? */
export const ages = (s: Ship) => !s.own;

/** the age at which this captain means to come ashore: his own, and with a fraction, so that the captains of one
 *  founding day do not all leave on the same anniversary */
export const ashoreAt = (c: Captain) => SUCCESSION.from + ((c.portraitSeed % 1000) / 1000) * SUCCESSION.span;

/** is it time? — old enough, long enough aboard, and the ship of a kind whose captains retire */
export function due(w: World, s: Ship): boolean {
  if (!SUCCESSION.year || !s.alive || s.own || (s.kind !== 'merchant' && s.kind !== 'warden')) return false;
  const served = today(w) - helmSince(s);
  if (served < SUCCESSION.serve) return false;
  return s.captain.age + (served % SUCCESSION.year) / SUCCESSION.year >= ashoreAt(s.captain);
}

/** …and can he go today? — in harbour, and (a merchant) owing nobody: a captain squares his accounts first */
const canGo = (s: Ship) => s.state === 'docked' && !!s.portId && (s.kind !== 'merchant' || (s.gold >= 0 && s.debt <= 0));

/**
 * One captain leaves a ship and another takes her: the one place where `s.captain` is replaced. The old one goes
 * into the ship's list (the last `kept`). Throws no die and touches nothing else aboard.
 */
export function handOver(w: World, s: Ship, next: Captain, how: 'retired' | 'mutiny', portId?: string) {
  const old = s.captain;
  const list = (s.former ??= []);
  list.push({ name: old.name, title: old.title, from: helmSince(s), to: today(w), age: old.age, how, ...(portId ? { port: portId } : {}) });
  if (list.length > SUCCESSION.kept) list.splice(0, list.length - SUCCESSION.kept);
  next.since = today(w);
  s.captain = next;
}

/** has a crew of this ship ever put a captain ashore? (the ship's list remembers the last `kept` captains) */
export const hadMutiny = (s: Ship) => !!s.former?.some((c) => c.how === 'mutiny');

/** the days on which a captain of this name came ashore from this ship, as far as her list remembers (master.ts
 *  asks, to tie the master of a house in an old save to the ship he commanded) */
export const ashoreDays = (s: Ship, name: LText): number[] => (s.former ?? []).filter((c) => c.how === 'retired' && c.name.en === name.en).map((c) => c.to);

/** the mate who takes the ship: a younger hand, half his own man and half the old captain's */
function mateOf(w: World, s: Ship): { heir: Captain; kin: boolean } {
  const old = s.captain;
  const heir = makeCaptain(w, s.kind, FACTION[s.factionId].bias);
  const [lo, hi] = SUCCESSION.mate;
  // (makeCaptain drew an age of 24–63: the same draw, read as a mate's age)
  heir.age = lo + Math.round(((heir.age - 24) / 39) * (hi - lo));
  for (const k of Object.keys(heir.traits) as (keyof Traits)[]) heir.traits[k] = old.traits[k] * SUCCESSION.keep + heir.traits[k] * (1 - SUCCESSION.keep);
  heir.title = old.title;
  // kin: the mate's own given name before the old captain's family name
  let kin = chance(w, SUCCESSION.kin);
  if (kin) {
    const cut = (x: string) => { const i = x.indexOf(' '); return i > 0 ? [x.slice(0, i), x.slice(i + 1)] : null; };
    const oe = cut(old.name.en), ok = cut(old.name.ko), he = cut(heir.name.en), hk = cut(heir.name.ko);
    if (oe && ok && he && hk && he[0] !== oe[0]) {
      // (nobody living bears the name already — names.ts: a kinsman keeps the family's name, so it is his given
      //  name that moves along the list. The old captain is still aboard, and so his own name is never the mate's)
      const at = GIVEN_NAMES.findIndex((g) => g.en === he[0]);
      const of = (en: string, ko: string): LText => ({ en: `${en} ${oe[1]}`, ko: `${ko} ${ok[1]}` });
      heir.name = at < 0 ? of(he[0], hk[0]) : freeName(livingNames(w), at, GIVEN_NAMES.length, (i) => of(GIVEN_NAMES[i].en, GIVEN_NAMES[i].ko));
    } else kin = false;
  } else {
    // (a mate the dice happened to give the captain's family name is of the family: the chronicle should not call him a stranger)
    const fam = (x: string) => x.slice(x.indexOf(' ') + 1);
    kin = old.name.en.includes(' ') && heir.name.en.includes(' ') && fam(old.name.en) === fam(heir.name.en) && heir.name.en !== old.name.en;
  }
  return { heir, kin };
}

/**
 * The last thing of the day: captains grow a year older on the anniversary of taking the helm, and one whose time
 * has come and whose ship lies in harbour hands her to the mate.
 */
export function dailySuccession(w: World) {
  if (!SUCCESSION.year) return;
  const day = today(w);
  for (const s of w.ships) {
    if (!s.alive || !ages(s)) continue;
    const served = day - helmSince(s);
    if (served > 0 && served % SUCCESSION.year === 0) s.captain.age++;
    if (!due(w, s) || !canGo(s)) continue;
    const old = s.captain;
    const years = Math.floor(served / SUCCESSION.year);
    const { heir, kin } = mateOf(w, s);
    handOver(w, s, heir, 'retired', s.portId!);
    // (the house keeps its old captain in mind: one day it may want a master — master.ts)
    cameAshore(w, s, old);
    emit(w, {
      type: 'ev.retire', tag: 'crew', weight: 2, ships: [s.id], portId: s.portId!, pos: { ...s.pos }, factions: [s.factionId],
      data: { old: old.name.en, oldKo: old.name.ko, heir: heir.name.en, heirKo: heir.name.ko, age: old.age, years, kin: kin ? 1 : 0 },
    });
  }
}
