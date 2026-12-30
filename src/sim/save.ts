// Save / load: the world is plain JSON.
import { BOON } from './boon';
import { newDaybook } from './daybook';
import { SAVE_VERSION, makePortState } from './world';
import { soundJournal } from './command';
import { FACTION, FACTIONS, FRONTIER_PORTS, OWN_FACTION, PORT } from './data';
import { STRATEGY_RULES } from './fleet';
import { isDesign } from './yard';
import { RANK_CAP, RANK_OF_KIND } from './growth';
import { standingFeuds } from './relations';
import { openShipBook } from './shipbook';
import { SUCCESSION, ashoreAt, ashoreDays, hadMutiny } from './succession';
import { countAfresh } from './infamy';
import { seatMasters, tieShips } from './master';
import type { World } from './types';

export function serialize(w: World): string {
  return JSON.stringify({ ...w, fx: [] });
}

/** version 3 → 4: harbours gained ranks and workshops, houses gained charters. An old world keeps everything else. */
function upgradeFrom3(w: World) {
  for (const p of Object.values(w.ports)) {
    const def = PORT[p.id];
    if (!def || def.frontier) continue;
    const start = RANK_OF_KIND[def.kind];
    // a town that had already outgrown its founding rank under the old rules starts one rank up
    let rank = start;
    while (rank < RANK_CAP.length - 1 && p.pop > RANK_CAP[rank]) rank++;
    p.rank = rank;
    p.rank0 = start;
    p.rise = 0;
    p.land = 1;
    p.crafts = {};
  }
  for (const f of Object.values(w.factions)) f.charter = 0;
  w.version = 4;
}

/** version 4 → 5: four empty shores appeared on the chart, waiting for settlers. */
function upgradeFrom4(w: World) {
  // the old world's dice must not be disturbed: build the empty shores with a throwaway copy of them
  const rng = w.rng;
  for (const def of FRONTIER_PORTS) if (!w.ports[def.id]) w.ports[def.id] = makePortState(w, def.id);
  w.rng = rng;
  w.version = 5;
}

/** version 5 → 6: the player may keep ships of their own (a fleet with no ships yet, and an empty purse). */
function upgradeFrom5(w: World) {
  const mine = FACTION[OWN_FACTION];
  if (!w.factions[mine.id]) {
    const relations: Record<string, number> = {};
    for (const o of FACTIONS) {
      if (o.id === mine.id) continue;
      const r = o.kind === 'merchant' ? 12 : o.kind === 'pirate' ? -45 : 30;
      relations[o.id] = r;
      if (w.factions[o.id]) w.factions[o.id].relations[mine.id] = r;
    }
    w.factions[mine.id] = { id: mine.id, treasury: 0, relations, relationNotes: [], worth: [], respawnAt: [], charter: 0, log: [] };
  }
  for (const p of Object.values(w.ports)) if (p.standing[mine.id] === undefined) p.standing[mine.id] = 0;
  w.player.launched ??= 0;
  w.version = 6;
}

/** version 6 → 7: the player's ships gained standing rules (switches) beside their temperament.
 *  Each ship gets the switches its temperament now comes with. That is close to how it behaved before, but not
 *  the same: a 'steady' ship now leaves dangerous roads aside, and every ship hires guards after an attack. */
function upgradeFrom6(w: World) {
  for (const s of w.ships) {
    if (!s.own) continue;
    const preset = STRATEGY_RULES[s.own.strategy as keyof typeof STRATEGY_RULES] ?? STRATEGY_RULES.steady;
    s.own.rules ??= { ...preset };
    s.own.idleT ??= 0;
  }
  w.version = 7;
}

/** version 7 → 8: the player's ships are built to a design (yard.ts). Those already afloat are plain traders,
 *  which is what they were: the same hold, speed and timbers as before. */
function upgradeFrom7(w: World) {
  for (const s of w.ships) {
    if (!s.own) continue;
    if (!isDesign(s.own.design)) s.own.design = 'trader';
    s.own.packed ??= 0;
  }
  w.version = 8;
}

/** version 8 → 9: harbours remember their patrons (patron.ts). No harbour of an old world has one yet.
 *  (What the purse spent on harbour works under the old rule stays spent: the works it raised are still there.) */
function upgradeFrom8(w: World) {
  for (const p of Object.values(w.ports)) p.patron ??= {};
  w.version = 9;
}

/** version 9 → 10: ships keep count of the misfortunes a blessing has turned aside (boon.ts). None so far.
 *  (A blessing given under the old rule and still running goes on as a blessing of the new kind: it turns ill
 *  luck aside, and no longer adds speed or weighs in a fight.) */
function upgradeFrom9(w: World) {
  for (const s of w.ships) {
    s.spared ??= 0;
    s.sparedT ??= -999;
  }
  // (a petition still waiting for an answer asks today's price of a blessing, which is what answering it costs)
  for (const p of w.petitions ?? []) for (const c of p.choices) if (c.key === 'bless') c.cost = BOON.blessing.cost;
  w.version = 10;
}

/** version 10 → 11: the player's ships sail under a flag (flag.ts). A player who already has a fleet keeps it as it
 *  was — a fleet of their own, under the name it has always had; one who has launched nothing yet has no flag and
 *  chooses one with their first ship. */
function upgradeFrom10(w: World) {
  w.player.flag ??= { house: null, founded: (w.player.launched ?? 0) > 0, since: 0, dues: 0, gain: 0 };
  w.version = 11;
}

/** version 11 → 12: the player's ships keep a daybook (daybook.ts). An old world's book begins on the day it is opened:
 *  what its ships did before was never counted, and is not made up. */
function upgradeFrom11(w: World) {
  w.player.book ??= newDaybook();
  w.version = 12;
}

/** version 12 → 13: each ship of the player's keeps a book of its own, and remembers how it stood each time its
 *  strategy was changed (shipbook.ts). A ship of an old world begins its book on the day that world is opened:
 *  what it did before was only ever counted for all the ships together. */
function upgradeFrom12(w: World) {
  for (const s of w.ships) if (s.own) openShipBook(s, w.t);
  w.version = 13;
}

/** version 13 → 14: each stretch of a ship's book remembers the most and the least one voyage made (shipbook.ts).
 *  A stretch that already holds voyages never kept them and is marked so: a stretch that is over shows none, and
 *  the one still running tells of the voyages from here on — and the report says that it does. (The same day the 'bold' dial of the player's ships came to mean how much a
 *  captain stakes — nerve.ts; nothing of that is kept in a save.) */
function upgradeFrom13(w: World) {
  for (const s of w.ships) {
    const o = s.own;
    if (!o?.stretches) continue;
    o.stretches.forEach((st, i) => {
      const end = o.stretches[i + 1]?.at ?? o.tally;
      if (end && end.voyages > st.at.voyages) st.blind = true;
    });
  }
  w.version = 14;
}

/** version 14 → 15: each ship of the player's remembers the harbours it has come into of late (regular.ts). A ship of
 *  an old world has no calls remembered yet: it is a regular nowhere until it has made them. */
function upgradeFrom14(w: World) {
  for (const s of w.ships) {
    if (!s.own) continue;
    s.own.calls = [];
    s.own.regularGain = 0;
  }
  w.version = 15;
}

/** version 15 → 16: each ship of the player's keeps a logbook of its voyages (logbook.ts). A ship of an old world
 *  begins with an empty one: the voyages it made before were never written down, and are not made up. */
function upgradeFrom15(w: World) {
  for (const s of w.ships) if (s.own) s.own.logbook = [];
  w.version = 16;
}

/** version 16 → 17: harbours cry orders — a bounty for a good their shelves have long been bare of (orders.ts). An
 *  old world has none standing: the first is cried when a harbour next finds itself so. */
function upgradeFrom16(w: World) {
  w.orders = [];
  w.version = 17;
}

/** version 17 → 18: a town's own festival is cried some days ahead, with an order for its table (feast.ts). An old
 *  world has no festival cried and no such order standing: the next one a town decides on is the first. */
function upgradeFrom17(w: World) {
  w.version = 18;
}

/** version 18 → 19: each ship of the player's remembers when it last came into each harbour (roam.ts). A ship of an
 *  old world remembers only the calls of its last days (regular.ts kept those): everywhere else it is taken for a
 *  sail long unseen the next time it comes in — once. */
function upgradeFrom18(w: World) {
  for (const s of w.ships) {
    if (!s.own) continue;
    s.own.seen = {};
    for (const c of s.own.calls ?? []) s.own.seen[c.p] = Math.max(s.own.seen[c.p] ?? 0, c.t);
    if (s.portId) s.own.seen[s.portId] = Math.max(s.own.seen[s.portId] ?? 0, w.t);
    s.own.roamCalls = 0;
    s.own.roamGain = 0;
  }
  w.version = 19;
}

/** version 19 → 20: each ship of the player's counts its homecomings as its home harbour's own ship (home.ts). A
 *  ship of an old world begins that count now; one lying in its home harbour is a caller there like any other until
 *  it has been away and come home again. */
function upgradeFrom19(w: World) {
  for (const s of w.ships) {
    if (!s.own) continue;
    s.own.homeCalls = 0;
    s.own.homeGain = 0;
    s.own.homeT = w.t;
  }
  w.version = 20;
}

/** version 20 → 21: the player's commands are written down as the world takes them (command.ts `journal`). What was
 *  done to an old world before now was never written: its journal begins empty, on the day it is opened. */
function upgradeFrom20(w: World) {
  w.player.journal = { n: 0, lost: 0, lines: [] };
  w.version = 21;
}

/** version 21 → 22: a crowded town may burn, and remembers that it did (calamity.ts). No town of an old
 *  world has: there is nothing to put right, and the first great fire is a hundred and fifty days off at the least
 *  only in a new world — an old one may see its first on any day. */
function upgradeFrom21(w: World) {
  w.version = 22;
}

/** version 22 → 23: a burnt town builds again with timber, and cries an order for it (calamity.ts `dailyMend`).
 *  A town that burnt under the rules before has no timber to put back — its fire asked for none — and goes on
 *  winning its rank back as it was doing: there is nothing to put right. */
function upgradeFrom22(w: World) {
  w.version = 23;
}

/** version 23 → 24: captains grow old and hand their ships on (succession.ts). A captain of an old world is taken to
 *  have had his ship since she was launched, and to have grown older with her. */
function upgradeFrom23(w: World) {
  const day = Math.floor(w.t / 24 + 1e-6);
  for (const s of w.ships) {
    const c = s.captain;
    if (!c || c.since !== undefined) continue;
    c.since = Math.floor((s.bornT ?? 0) / 24 + 1e-6);
    // (he has grown older with his ship — "aged 24, thirty years at this helm" would be a strange thing to read —
    //  but an old world's captains are not all brought to the edge on one morning: each is left one to four years)
    if (!s.own && SUCCESSION.year) {
      const years = Math.max(0, Math.floor((day - c.since) / SUCCESSION.year));
      c.age = Math.max(c.age, Math.min(c.age + years, Math.floor(ashoreAt(c)) - 1 - (c.portraitSeed % 4)));
    }
  }
  w.version = 24;
}

/** version 24 → 25: a price may stand on a pirate captain's head (infamy.ts). No old world has one. */
function upgradeFrom24(w: World) {
  // (…but a pirate ship that has had a mutiny begins her present captain's count of raids today)
  for (const s of w.ships) if (hadMutiny(s)) countAfresh(s);
  w.version = 25;
}

/** version 25 → 26: the houses have masters, and buy charters off one another (master.ts). An old world's houses are
 *  given masters who have kept them some years; the first charter may change hands a season from today. */
function upgradeFrom25(w: World) {
  seatMasters(w, true);
  w.version = 26;
}

/** version 26 → 27: the master of a house and the old captains it keeps in mind are tied to the ship they commanded
 *  by her id, not by her name alone (master.ts) — and a price on a pirate's head need not come with a second name
 *  (infamy.ts: one that stands in an old world keeps the name it was given). An old world's masters are tied only
 *  where the ship and her list of captains say for certain who they were; the rest read as they did. */
function upgradeFrom26(w: World) {
  tieShips(w, ashoreDays);
  w.version = 27;
}

export function deserialize(json: string): World | null {
  try {
    const w = JSON.parse(json) as World;
    if (!w || !Array.isArray(w.ships)) return null;
    if (w.version === 3) upgradeFrom3(w);
    if (w.version === 4) upgradeFrom4(w);
    if (w.version === 5) upgradeFrom5(w);
    if (w.version === 6) upgradeFrom6(w);
    if (w.version === 7) upgradeFrom7(w);
    if (w.version === 8) upgradeFrom8(w);
    if (w.version === 9) upgradeFrom9(w);
    if (w.version === 10) upgradeFrom10(w);
    if (w.version === 11) upgradeFrom11(w);
    if (w.version === 12) upgradeFrom12(w);
    if (w.version === 13) upgradeFrom13(w);
    if (w.version === 14) upgradeFrom14(w);
    if (w.version === 15) upgradeFrom15(w);
    if (w.version === 16) upgradeFrom16(w);
    if (w.version === 17) upgradeFrom17(w);
    if (w.version === 18) upgradeFrom18(w);
    if (w.version === 19) upgradeFrom19(w);
    if (w.version === 20) upgradeFrom20(w);
    if (w.version === 21) upgradeFrom21(w);
    if (w.version === 22) upgradeFrom22(w);
    if (w.version === 23) upgradeFrom23(w);
    if (w.version === 24) upgradeFrom24(w);
    if (w.version === 25) upgradeFrom25(w);
    if (w.version === 26) upgradeFrom26(w);
    if (w.version !== SAVE_VERSION) return null;
    // (a save can be written by anybody: a journal that is not one is put right before anything reads it)
    w.player.journal = soundJournal(w.player.journal);
    w.fx = [];
    // (houses left at one another's throats by the rules before 2026-12-13 are counted as at feud: relations.ts)
    standingFeuds(w);
    return w;
  } catch {
    return null;
  }
}

/**
 * Was this written by a newer game than this one? Such a world cannot be read here (`deserialize` gives null), but
 * it is somebody's sea all the same: whoever holds it must leave it as it is and say so, not begin a new world on
 * top of it. (Games up to 0.5.1 threw such a save away — Issue 23.)
 */
export function fromNewerGame(json: string): boolean {
  try {
    // (only the number is asked for: what else a later world is made of cannot be known here)
    const w = JSON.parse(json) as Partial<World> | null;
    return !!w && typeof w === 'object' && !Array.isArray(w) && typeof w.version === 'number' && w.version > SAVE_VERSION;
  } catch {
    return false;
  }
}
