// ---------------------------------------------------------------------------
// The master of a house, and the charters the houses buy off one another (2026-12-28 — an old sea's fourth piece).
//
// Measured before this was written (scripts/housecheck.ts, two fresh seas of 3,000 days): from day 750 to the end
// the four houses kept the very same fleets — eight, seven, seven and seven ships, in every window of 250 days —
// and the Lowwater Kin were the poorest house in seventeen windows of eighteen. Every chest sat at the mark above
// which it leaks (26,000), a lost ship was laid down again within the week for 450 gold, and nothing a house did
// or suffered ever changed its place. The houses of an old sea had no history.
//
// So a house has a master — an old captain of its own, come ashore (succession.ts), who keeps the house for some
// years and then makes way for the next — and masters are not alike: one means the house to grow, another is
// content to keep what it has. Once in a while the keenest master buys a charter off the least keen: the right to
// keep one ship more, and the ship that sailed under it. She strikes one house's colours and hoists the other's;
// her captain, crew, hold and book of roads stay aboard. So the fleets of the houses swell and dwindle with the
// people who lead them, and the sea carries exactly as many merchantmen as before.
//
// What it is and does is settled here and nowhere else:
//   - `MASTER.year` = 0 and no master ever changes, no charter is sold: the sea of 2026-12-27. With it on, NOT A
//     DIE IS THROWN, ever (a master who is not an old captain of the house is read off the world's seed), and
//     nothing happens before day `from` but that a house notes the captains who come ashore (`elders` — which
//     nothing reads until a master is wanted): a young sea is otherwise letter for letter what it was;
//   - gold is neither made nor lost: the price goes from the buyer's chest to the seller's;
//   - the number of ships is neither: a charter never moves without its ship, and a ship changes colours only in
//     harbour with her accounts square. No house is ever sold below its founding fleet, none buys beyond `most`;
//   - the player's ships and the player's own fleet are no part of it. A flag flown under a house (flag.ts) keeps
//     its terms — but the house's share was always reckoned on the ships under the flag (so much a ship), and those
//     now grow and dwindle: a house that buys asks a little more of the player's ships under its flag, one that
//     sells a little less. The flag's panel shows the count and the share as they stand;
//   - no other file of the simulation reads `master`, `elders`, `past`, `sold`, `boughtFrom` or `w.charters`
//     (a test looks). What others may ask: `masterOf`, `granted`, `drivesOf`.
// ---------------------------------------------------------------------------
import { emit } from './chronicle';
import { DAYS_PER_SEASON, FACTION, FACTIONS, FAMILY_NAMES, GIVEN_NAMES, PORT } from './data';
import { freeName } from './names';
import { clamp, hash01 } from './rng';
import type { Captain, FactionDef, FactionState, Master, Ship, Traits, World } from './types';

export const MASTER = {
  /** days in a year of a master's keeping (0 = the houses have no history: no master changes, no charter is sold) */
  year: DAYS_PER_SEASON * 4,
  /** nothing happens before this day: no master makes way, no charter is sold (and so no young sea sees any of it) */
  from: DAYS_PER_SEASON * 4 * 5,
  /** a master keeps the house for so many years … */
  term: 4,
  /** … and up to so many more (each his own: read off his face, not the dice) */
  span: 8,
  /** the masters a sea begins with make way, one after another, within so many years of day `from` */
  first: 8,
  /** an old captain of the house older than this is passed over when a master is wanted */
  fit: 75,
  /** how many captains come ashore a house keeps in mind, and how many former masters it remembers */
  elders: 3,
  past: 4,
  /** a charter may change hands once in so many days, in all the sea */
  every: DAYS_PER_SEASON * 2,
  /** masters whose drive differs by less than this do not deal with one another */
  edge: 0.15,
  /** a house buys no charter once it holds this many */
  most: 5,
  /** what a charter costs the buyer, and how much dearer for each he already holds */
  price: 6000,
  dearer: 2000,
  /** what the buyer keeps in the chest after paying */
  keep: 4000,
  /** a sale that waits for a ship to lie in harbour is let go after so many days */
  wait: 10,
  /** how strongly a captain's temper at sea shows in the master he becomes */
  temper: 1.2,
};

/** the day it is, counted in whole days (the world's clock is a sum of tenths) */
const dayNow = (w: World) => Math.floor(w.t / 24 + 1e-6);

/** the houses that have masters: the merchant houses of the sea (not the player's own fleet) */
export const LED: FactionDef[] = FACTIONS.filter((f) => f.kind === 'merchant' && !f.player);

/** the master of this house, if it is one that has masters */
export const masterOf = (w: World, houseId: string): Master | undefined => w.factions[houseId]?.master;

/** the masters the house had before this one, oldest first */
export const pastMasters = (w: World, houseId: string) => w.factions[houseId]?.past ?? [];

/** the house this ship was bought from with her charter, and the day (undefined: she was never sold) */
export const boughtOf = (s: Ship) => s.boughtFrom;

/** how old the master is today */
export const masterAge = (w: World, m: Master) => m.age + (MASTER.year ? Math.max(0, Math.floor((dayNow(w) - m.since) / MASTER.year)) : 0);

/** whole years this master has kept the house */
export const yearsKept = (w: World, m: Master) => Math.max(0, Math.floor((dayNow(w) - m.since) / (MASTER.year || DAYS_PER_SEASON * 4)));

/** 0 = content to keep what the house has, 1 = of two minds, 2 = means the house to grow */
export const temperOf = (drive: number): 0 | 1 | 2 => (drive < 0.35 ? 0 : drive > 0.65 ? 2 : 1);

/** the charters this house was ever granted — by the crown for gold, by its harbour's growth — whoever holds them
 *  now: what the old rules of earning a charter count (crew.ts, growth.ts), so that a house that has sold one is
 *  not handed another, and one that has bought is not denied what its harbour earns it */
export const granted = (fs: FactionState) => fs.charter + (fs.sold ?? 0);

/** how many ships the house may keep: its founding fleet and the charters it holds */
export const fleetOf = (w: World, houseId: string) => FACTION[houseId].crews + (w.factions[houseId]?.charter ?? 0);

/** the drive of a captain come ashore: how bold and how hungry he was at sea — by the measure of his own house,
 *  so that a cautious house is not for ever led by cautious masters */
export function driveOf(t: Traits, bias: Partial<Traits>): number {
  const bold = t.bold - 0.5 - (bias.bold ?? 0);
  const greed = t.greed - 0.5 - (bias.greed ?? 0);
  return clamp(0.5 + (bold + greed) * MASTER.temper, 0.05, 0.95);
}

/**
 * The full names the living bear, in both tongues: the captains of the ships afloat, the masters of the houses, the
 * masters before them that the houses remember, and the old captains the houses keep in mind. Whoever names somebody new keeps clear of these (names.ts). Reads only.
 */
export function livingNames(w: World): Set<string> {
  const out = new Set<string>();
  const add = (n?: { en: string; ko: string }) => { if (n) { out.add(n.en); out.add(n.ko); } };
  for (const s of w.ships ?? []) if (s.alive) add(s.captain?.name);
  for (const id in w.factions ?? {}) {
    add(w.factions[id].master?.name);
    for (const e of w.factions[id].elders ?? []) add(e.name);
    // (the masters a house still remembers are named in its panel beside the one it has: their names are not free
    //  either — found in review)
    for (const p of w.factions[id].past ?? []) add(p.name);
  }
  return out;
}

const strHash = (s: string) => { let h = 7; for (let i = 0; i < s.length; i++) h = (h * 31 + s.charCodeAt(i)) | 0; return h; };
/** a number in 0..1 that is this world's, this house's, this master's and this question's — and no die */
const read = (w: World, houseId: string, n: number, k: number) => hash01((w.seed | 0) * 131 + strHash(houseId) * 17 + n * 1013 + k * 7919);

/** the years a master means to keep the house: his own, read off his face */
const termOf = (seed: number) => MASTER.term + Math.floor(hash01(seed) * (MASTER.span + 1));

/** a master who was never one of the house's captains (the first of a sea, or when no old captain is fit):
 *  somebody from the counting-house — name, face, age and temper read off the world's seed */
function stranger(w: World, houseId: string, n: number, day: number): Master {
  const r = (k: number) => read(w, houseId, n, k);
  const given = GIVEN_NAMES[Math.floor(r(1) * GIVEN_NAMES.length)];
  // (nobody living bears the name already: the family name the seed gives moves along the list if it does — names.ts)
  const name = freeName(livingNames(w), Math.floor(r(2) * FAMILY_NAMES.length), FAMILY_NAMES.length, (i) => ({ en: `${given.en} ${FAMILY_NAMES[i].en}`, ko: `${given.ko} ${FAMILY_NAMES[i].ko}` }));
  const seed = Math.floor(r(3) * 1e9);
  return {
    name,
    seed, age: 46 + Math.floor(r(4) * 15), since: day, until: day + termOf(seed) * MASTER.year,
    drive: 0.08 + 0.84 * r(5), n,
  };
}

/**
 * Every house that should have a master and has none is given one (a new world; a world from before houses had
 * masters — `old`). They have kept their houses some years already, and will not all make way in the same season.
 * Throws no die.
 */
export function seatMasters(w: World, old = false) {
  const day = dayNow(w);
  // (a world from before houses had masters: the first charter may change hands a season from the day it is opened)
  if (old && !w.charters && day >= MASTER.from) w.charters = { next: day + MASTER.every };
  const year = MASTER.year || DAYS_PER_SEASON * 4;
  LED.forEach((f, i) => {
    const fs = w.factions[f.id];
    if (!fs || fs.master) return;
    const m = stranger(w, f.id, 0, day);
    // (in office two to ten years already; the four make way in turn — a quarter of `first` years apart, each
    //  somewhere within its own quarter — and none before day `from`)
    const had = 2 + Math.floor(read(w, f.id, 0, 6) * 9);
    m.since = day - had * year;
    const order = (i + Math.floor(read(w, 'order', 0, 7) * LED.length)) % LED.length;
    m.until = Math.max(day, MASTER.from) + Math.floor(((order + read(w, f.id, 0, 8)) / LED.length) * MASTER.first * year);
    fs.master = m;
  });
}

/** a captain of one of the houses has come ashore (succession.ts): the house keeps him in mind */
export function cameAshore(w: World, s: Ship, old: Captain) {
  const f = FACTION[s.factionId];
  const fs = w.factions[s.factionId];
  if (!MASTER.year || !fs || s.own || s.kind !== 'merchant' || !LED.includes(f)) return;
  // (a captain who came with a bought ship learned the trade under her old house: he is measured by that house's
  //  usual captain, not by his new one's — found in review: a Saffron captain is a firebrand by the Kin's measure,
  //  and a house that bought ships was given keen masters by it, and bought more)
  const was = s.boughtFrom;
  const bred = was && (old.since ?? 0) < was.day && FACTION[was.house] ? FACTION[was.house] : f;
  const list = (fs.elders ??= []);
  list.push({ name: old.name, seed: old.portraitSeed, age: old.age, day: dayNow(w), drive: driveOf(old.traits, bred.bias), ship: s.name, shipId: s.id });
  if (list.length > MASTER.elders) list.splice(0, list.length - MASTER.elders);
}

/**
 * Did the captain who came ashore from this ship on that day go on to lead a house? — the house, and whether he
 * leads it still (as far as the houses remember their masters: the last `past`). The ship and the day together,
 * never the name: two captains may have borne one name, years apart. Reads only.
 */
export function ledAfter(w: World, shipId: string, day: number): { house: string; now: boolean } | undefined {
  for (const f of LED) {
    const fs = w.factions[f.id];
    if (!fs) continue;
    if (fs.master?.shipId === shipId && fs.master.ashore === day) return { house: f.id, now: true };
    if (fs.past?.some((p) => p.shipId === shipId && p.ashore === day)) return { house: f.id, now: false };
  }
  return undefined;
}

/**
 * A world from before masters and old captains kept their ship's id (save.ts): each is tied to his ship only where
 * it is certain — one ship afloat of that name, whose list of former captains has him coming ashore on the day the
 * house noted (a master: exactly once, and before he took the house). The rest stay as they were, a ship's name in
 * plain words. `ashoreDays` is succession.ts's (the days a captain of that name came ashore from that ship): the
 * ship's list is read there and nowhere else. Throws no die.
 */
export function tieShips(w: World, ashoreDays: (s: Ship, name: { en: string; ko: string }) => number[]) {
  const named = (ship: { en: string }) => w.ships.filter((s) => s.alive && s.name.en === ship.en);
  for (const f of LED) {
    const fs = w.factions[f.id];
    if (!fs) continue;
    for (const e of fs.elders ?? []) {
      if (e.shipId || !e.ship) continue;
      const at = named(e.ship).filter((s) => ashoreDays(s, e.name).includes(e.day));
      if (at.length === 1) e.shipId = at[0].id;
    }
    const m = fs.master;
    if (m?.ship && !m.shipId) {
      const at = named(m.ship).map((s) => ({ s, days: ashoreDays(s, m.name).filter((d) => d <= m.since) })).filter((o) => o.days.length);
      if (at.length === 1 && at[0].days.length === 1) { m.shipId = at[0].s.id; m.ashore = at[0].days[0]; }
    }
  }
}

/** the master's time is up: the latest of the house's old captains still fit to lead takes the house — or, when
 *  there is none, somebody from the counting-house */
function makeWay(w: World, f: FactionDef, fs: FactionState, day: number) {
  const old = fs.master!;
  const year = MASTER.year;
  const elders = fs.elders ?? [];
  let at = -1;
  for (let i = elders.length - 1; i >= 0; i--) {
    if (elders[i].age + Math.floor((day - elders[i].day) / year) <= MASTER.fit) { at = i; break; }
  }
  let next: Master;
  if (at >= 0) {
    const e = elders.splice(at, 1)[0];
    next = { name: e.name, seed: e.seed, age: e.age + Math.floor((day - e.day) / year), since: day, until: day + termOf(e.seed) * year, drive: e.drive, ship: e.ship, ...(e.shipId ? { shipId: e.shipId, ashore: e.day } : {}), n: old.n + 1 };
  } else next = stranger(w, f.id, old.n + 1, day);
  const past = (fs.past ??= []);
  past.push({ name: old.name, from: old.since, to: day, drive: old.drive, ...(old.shipId !== undefined && old.ashore !== undefined ? { shipId: old.shipId, ashore: old.ashore } : {}) });
  if (past.length > MASTER.past) past.splice(0, past.length - MASTER.past);
  fs.master = next;
  emit(w, {
    type: 'ev.master', tag: 'faction', weight: 3, portId: f.homePortId, pos: PORT[f.homePortId].dock, factions: [f.id],
    data: {
      old: old.name.en, oldKo: old.name.ko, heir: next.name.en, heirKo: next.name.ko, age: next.age,
      years: Math.max(0, Math.floor((day - old.since) / year)), temper: temperOf(next.drive), captain: next.ship ? 1 : 0,
      helm: next.ship?.en ?? '', helmKo: next.ship?.ko ?? '',
    },
  });
}

/** the ship that goes with a charter: the house's newest hull lying in harbour with her accounts square */
function shipFor(w: World, houseId: string): Ship | undefined {
  let best: Ship | undefined;
  for (const s of w.ships) {
    if (!s.alive || s.own || s.kind !== 'merchant' || s.factionId !== houseId) continue;
    if (s.state !== 'docked' || !s.portId || s.gold < 0 || s.debt > 0) continue;
    if (!best || s.bornT > best.bornT) best = s;
  }
  return best;
}

/** the harbour a bought ship calls home under her new colours */
function homeFor(w: World, houseId: string, s: Ship): string {
  if (houseId !== 'lowwater') return FACTION[houseId].homePortId;
  const homes = ['lanthe', 'brinemoor', 'mistral', 'wren'];
  return homes[Math.floor(hash01(strHash(s.id) + dayNow(w)) * homes.length)];
}

/** the merchantmen this house has afloat today */
const afloatOf = (w: World, houseId: string) => w.ships.filter((s) => s.alive && s.kind === 'merchant' && !s.own && s.factionId === houseId).length;

/** the drives of the masters, keenest first (ties: the order of the houses) */
export const drivesOf = (w: World) => LED.filter((f) => w.factions[f.id]?.master).map((f) => ({ id: f.id, drive: w.factions[f.id].master!.drive })).sort((a, b) => b.drive - a.drive);

/** what a charter would cost this house today: dearer for each it already holds */
export const charterPrice = (w: World, houseId: string) => MASTER.price + MASTER.dearer * (w.factions[houseId]?.charter ?? 0);

/**
 * Whom this house's master could deal with as the four stand today, by `charterDay`'s own conditions (the screen
 * asks: it used to go by the tempers alone, and four windows spoke of sales none of which could be made).
 * `milder` · `keener`: the houses whose masters lie `edge` or more below · above this one. `from`: those of the
 * milder that hold a charter to sell. `to`: those of the keener that may still buy. Reads only.
 */
export function dealsOf(w: World, houseId: string) {
  const all = drivesOf(w);
  const me = all.find((o) => o.id === houseId);
  const fs = w.factions[houseId];
  const price = charterPrice(w, houseId);
  const milder = me ? all.filter((o) => o.id !== houseId && me.drive - o.drive >= MASTER.edge).map((o) => o.id) : [];
  const keener = me ? all.filter((o) => o.id !== houseId && o.drive - me.drive >= MASTER.edge).map((o) => o.id) : [];
  return {
    milder, keener, price,
    from: milder.filter((o) => w.factions[o].charter >= 1),
    to: keener.filter((o) => w.factions[o].charter < MASTER.most),
    full: fs.charter >= MASTER.most,
    bare: fs.charter < 1,
    poor: fs.treasury < price + MASTER.keep,
  };
}

/** the house that may keep more ships than any other, if there is one */
function greatest(w: World): string | undefined {
  const by = LED.map((f) => ({ id: f.id, n: fleetOf(w, f.id) })).sort((a, b) => b.n - a.n);
  return by.length > 1 && by[0].n > by[1].n ? by[0].id : undefined;
}

/**
 * The day a charter may change hands: the keenest master who may still buy and can pay looks to the least keen
 * house that holds a charter — if their tempers lie far enough apart, the charter and its ship are his for the
 * price. One sale at most; then nothing for `every` days. A sale whose ship is at sea waits for her (a few days).
 */
function charterDay(w: World, day: number) {
  const st = (w.charters ??= { next: MASTER.from });
  if (day < st.next) return;
  const by = drivesOf(w);
  let waiting = false;
  for (const b of by) {
    const fb = w.factions[b.id];
    if (fb.charter >= MASTER.most) continue;
    const price = charterPrice(w, b.id);
    if (fb.treasury < price + MASTER.keep) continue;
    for (let i = by.length - 1; i >= 0; i--) {
      const sl = by[i];
      if (b.drive - sl.drive < MASTER.edge) break;
      const fsl = w.factions[sl.id];
      if (fsl.charter < 1) continue;
      const ship = shipFor(w, sl.id);
      if (!ship) { waiting = true; break; }
      fb.treasury -= price;
      fsl.treasury += price;
      fb.charter++;
      fsl.charter--;
      fb.sold = (fb.sold ?? 0) - 1;
      fsl.sold = (fsl.sold ?? 0) + 1;
      ship.factionId = b.id;
      ship.homePortId = homeFor(w, b.id, ship);
      ship.boughtFrom = { house: sl.id, day };
      st.next = day + MASTER.every;
      emit(w, {
        type: 'ev.charterSold', tag: 'faction', weight: 2, ships: [ship.id], portId: ship.portId!, pos: { ...ship.pos }, factions: [b.id, sl.id],
        // (the ships each has afloat this evening — which is what a reader can count; what each MAY keep is `fleetOf`)
        data: { gold: price, n: afloatOf(w, b.id), m: afloatOf(w, sl.id) },
      });
      return;
    }
    if (waiting) break;
  }
  // (nobody deals this time — or the ship has been at sea too long: the season passes)
  if (!waiting || day >= st.next + MASTER.wait) st.next = day + MASTER.every;
}

/** The very last thing of the day (after infamy.ts): a master whose time is up makes way, and a charter may change hands. No die. */
export function dailyMasters(w: World) {
  if (!MASTER.year) return;
  const day = dayNow(w);
  if (day < MASTER.from) return;
  // (the first such day of a sea: who may keep the most ships is noted, and not cried)
  const st = (w.charters ??= { next: MASTER.from });
  if (st.first === undefined) st.first = greatest(w) ?? '';
  for (const f of LED) {
    const fs = w.factions[f.id];
    if (fs?.master && day >= fs.master.until) makeWay(w, f, fs, day);
  }
  charterDay(w, day);
  // the house that may keep more ships than any other: cried the day it comes to be another (by a sale, or by a
  // charter its harbour earned it). While none stands above the rest the last that did keeps the name.
  const top = greatest(w);
  if (top && top !== st.first) {
    emit(w, { type: 'ev.houseFirst', tag: 'faction', weight: 3, portId: FACTION[top].homePortId, pos: PORT[FACTION[top].homePortId].dock, factions: st.first ? [top, st.first] : [top], data: { n: fleetOf(w, top), had: st.first ? 1 : 0 } });
    st.first = top;
  }
}
