// The great fire (2026-12-26, src/sim/calamity.ts): what moves an old sea's map. Rarely, a crowded town burns — it
// loses people, half of what lay in its warehouses and two levels of its harbour works, and with them its rank and
// its seat among the great harbours; then it builds again by the ordinary rules of growth. Measured before it was
// written: in 6,000 days of two seas not one harbour had ever sunk a rank, and nothing had risen after day 1,900.
// (What it comes to over 3,000 days is measured by scripts/firecheck.ts: too long a run for a test.)
import { readFileSync, readdirSync } from 'node:fs';
import { join } from 'node:path';
import { afterEach, describe, expect, it } from 'vitest';
import { CALAMITY, burn, dailyCalamity, fireOf, mending, oldName, rebuilding, risen, tinder } from '../src/sim/calamity';
import { GOOD_IDS, OWN_FACTION, PORT, PORTS, openPorts } from '../src/sim/data';
import { RANK_CAP, priceFor } from '../src/sim/economy';
import { feastCried, foretell } from '../src/sim/feast';
import { dailyIncidents } from '../src/sim/incidents';
import { SEATS, TRADE_NEEDED, dailyGrowth, rankOutlook, seatFor, worksNeeded } from '../src/sim/growth';
import { deserialize, serialize } from '../src/sim/save';
import { sponsor } from '../src/sim/fleet';
import { advance } from '../src/sim/sim';
import { SAVE_VERSION, createWorld } from '../src/sim/world';
import { smoulder } from '../src/render/fx';
import { almanacHtml } from '../src/ui/almanac';
import { seaEvents } from '../src/ui/daybook';
import { bindWorld, eventHtml, setLang } from '../src/ui/i18n';
import { inspectorHtml, portStatusChips } from '../src/ui/inspector';
import { en } from '../src/ui/lang/en';
import { ko } from '../src/ui/lang/ko';
import { NEWS } from '../src/ui/news';
import { grantShip } from '../scripts/grant';
import type { PortState, World } from '../src/sim/types';

const KEPT = { ...CALAMITY };
afterEach(() => { Object.assign(CALAMITY, KEPT); });

const read = (html: string) => html.replace(/<[^>]+>/g, ' ').replace(/\s+/g, ' ');
const told = (w: World, type: string) => w.chronicle.filter((e) => e.type === type);
/** an old sea's hour: late enough that the world's birth no longer stands in a fire's way */
const LATE = 24 * (KEPT.apart + 50);

/** a crowded, quiet town of some standing: one that could burn */
function crowd(w: World, id: string, rank = Math.max(CALAMITY.rank, w.ports[id].rank0)): PortState {
  const p = w.ports[id];
  p.rank = rank;
  p.pop = RANK_CAP[rank] * 0.97;
  p.works = 5;
  p.unrest = 0;
  p.prosperity = 0.9;
  p.festivalUntil = -1;
  delete p.feastAt;
  return p;
}
/** a sea in which nothing can burn but what the test makes ready */
function quietSea(seed = 11): World {
  const w = createWorld(seed);
  w.t = LATE;
  for (const p of openPorts(w)) w.ports[p.id].pop = Math.min(w.ports[p.id].pop, RANK_CAP[w.ports[p.id].rank] * 0.5);
  return w;
}

describe('which town can burn', () => {
  it('a crowded town of some standing can; a village, a half-empty town, an empty shore, a pirates’ lair cannot', () => {
    const w = quietSea();
    expect(openPorts(w).filter((p) => tinder(w, w.ports[p.id]))).toEqual([]);
    const town = crowd(w, 'tidewick');
    expect(tinder(w, town)).toBe(true);

    town.pop = RANK_CAP[town.rank] * (CALAMITY.crowd - 0.02);
    expect(tinder(w, town), 'not crowded').toBe(false);
    crowd(w, 'tidewick');

    const village = PORTS.find((p) => !p.hidden && w.ports[p.id].rank0 < CALAMITY.rank && !w.ports[p.id].vacant)!;
    const v = w.ports[village.id];
    v.pop = RANK_CAP[v.rank];
    expect(tinder(w, v), 'a village').toBe(false);

    const shore = PORTS.find((p) => w.ports[p.id].vacant)!;
    w.ports[shore.id].rank = 3;
    w.ports[shore.id].pop = RANK_CAP[3];
    expect(tinder(w, w.ports[shore.id]), 'an empty shore').toBe(false);

    const lair = PORTS.find((p) => p.hidden)!;
    w.ports[lair.id].rank = 3;
    w.ports[lair.id].pop = RANK_CAP[3];
    expect(tinder(w, w.ports[lair.id]), 'a lair').toBe(false);
  });

  it('not a town in uproar, nor one holding a festival or making ready for one', () => {
    const w = quietSea();
    const town = crowd(w, 'tidewick');
    town.unrest = 0.5;
    expect(tinder(w, town)).toBe(false);
    crowd(w, 'tidewick').festivalUntil = w.t + 24;
    expect(tinder(w, town)).toBe(false);
    crowd(w, 'tidewick');
    foretell(w, town);
    expect(tinder(w, town)).toBe(false);
  });

  it('not the same town twice within `spare` days, and never a town that stands below its founding rank', () => {
    const w = quietSea();
    const town = crowd(w, 'tidewick', w.ports.tidewick.rank0 + 1);
    burn(w, town);
    expect(town.rank).toBe(town.rank0);
    crowd(w, 'tidewick', town.rank0);
    expect(tinder(w, town), 'the day after').toBe(false);
    w.t += 24 * (CALAMITY.spare - 1);
    expect(tinder(w, town), 'a day short of the spare').toBe(false);
    w.t += 24 * 2;
    expect(tinder(w, town), 'after the spare').toBe(true);
    // burnt at its founding rank it stands one below — and there no fire finds it, however long it stays
    burn(w, town);
    expect(town.rank).toBe(town.rank0 - 1);
    crowd(w, 'tidewick', town.rank0 - 1);
    w.t += 24 * (CALAMITY.spare * 5);
    expect(tinder(w, town)).toBe(false);
  });
});

describe('what a great fire does', () => {
  it('takes people, stock and works, costs the town its rank, and is written down — without a die', () => {
    const w = quietSea();
    const town = crowd(w, 'tidewick', 4);
    const pop = town.pop;
    const stock = { ...town.stock };
    const price = { ...town.price };
    const chest = town.treasury;
    const rng = w.rng;
    burn(w, town);
    expect(w.rng).toBe(rng);
    expect(town.rank).toBe(3);
    // (people: three in ten at the least, and no more left than eight tenths of what a city holds — it has growing
    //  to do before it is "nearly full" again, which is the first thing a rise asks for)
    const after = Math.min(pop * (1 - CALAMITY.people), RANK_CAP[3] * CALAMITY.room);
    expect(town.pop).toBeCloseTo(after, 6);
    expect(town.pop).toBeLessThan(rankOutlook(town).needPop);
    expect(rankOutlook(town).full).toBe(false);
    for (const g of GOOD_IDS) {
      expect(town.stock[g]).toBeCloseTo(stock[g] * (1 - CALAMITY.stock), 6);
      expect(town.price[g]).toBeCloseTo(priceFor(town.id, g, town.stock[g]), 6);
      expect(town.price[g]).toBeGreaterThanOrEqual(price[g] - 1e-9);
    }
    // there is building to do before it can rise again
    expect(town.works).toBe(3);
    expect(town.works).toBeLessThan(worksNeeded(town.rank));
    // the chest is what it builds with: the fire leaves it
    expect(town.treasury).toBe(chest);
    expect(fireOf(town)).toMatchObject({ t: w.t, rank: 4 });
    expect(rebuilding(w, town)).toBe(true);
    const ev = told(w, 'ev.fire');
    expect(ev.length).toBe(1);
    expect(ev[0]).toMatchObject({ portId: 'tidewick', weight: 3, data: { rank: 3, was: 4, left: Math.round((pop - after) * 100) } });
    expect(told(w, 'ev.rankDown').length).toBe(0); // one line tells it, not two
    expect(w.fx.some((f) => f.kind === 'fire' && f.portId === 'tidewick')).toBe(true);
    w.t += 24 * CALAMITY.days;
    expect(rebuilding(w, town)).toBe(false);
  });

  it('a town that was not full to the brim still loses three in ten', () => {
    const w = quietSea();
    const town = crowd(w, 'tidewick', 4);
    town.pop = RANK_CAP[3] * 0.9; // (a great city in name, with a city's people)
    const pop = town.pop;
    burn(w, town);
    expect(town.pop).toBeCloseTo(pop * (1 - CALAMITY.people), 6);
  });

  it('never takes a town’s people below what its daily reckoning would give straight back', () => {
    const w = quietSea();
    const town = crowd(w, 'tidewick');
    const floor = Math.min(PORT.tidewick.pop * 0.6, RANK_CAP[town.rank - 1]);
    town.pop = floor * 1.05;
    burn(w, town);
    expect(town.pop).toBeCloseTo(floor, 6);
  });

  it('neither takes a ship from the home house nor, when the town is back, gives it one', () => {
    // (found in review: the fall took a charter only if there was one and the return always granted one — a fire
    //  and its mending left the house a ship the richer, every time)
    for (const had of [0, 2]) {
      const w = quietSea();
      const town = crowd(w, 'tidewick', 3);
      const house = PORT.tidewick.homeFaction!;
      w.factions[house].charter = had;
      burn(w, town);
      expect(w.factions[house].charter, `had ${had}, burnt`).toBe(had);
      w.t += 24 * 120;
      fireOf(town)!.wood = 0; // (the timber is in: tests/rebuild.test.ts)
      town.pop = RANK_CAP[town.rank];
      town.prosperity = 0.9;
      town.works = 5;
      town.festivalUntil = w.t + 24 * 400;
      town.history.trade = Array(60).fill(TRADE_NEEDED[town.rank] * 2);
      town.rise = 1;
      dailyGrowth(w, town);
      expect(town.rank).toBe(3);
      expect(w.factions[house].charter, `had ${had}, back`).toBe(had);
      expect(told(w, 'ev.charter')).toEqual([]);
    }
  });

  it('touches no ship: not a hull, not a hold, not a purse — the player’s least of all', () => {
    const w = createWorld(7);
    advance(w, 24 * 3);
    const mine = grantShip(w, 'tidewick', 'steady')!;
    w.t = Math.max(w.t, LATE);
    const town = crowd(w, 'tidewick');
    w.factions[OWN_FACTION].treasury += 50_000;
    expect(sponsor(w, 'tidewick')).toBe(true);
    expect(w.ports.tidewick.patron[OWN_FACTION].pts).toBeGreaterThan(0);
    const ships = JSON.stringify(w.ships);
    const purse = w.factions[OWN_FACTION].treasury;
    const patron = JSON.stringify(w.ports.tidewick.patron);
    const houses = JSON.stringify(Object.values(w.factions).map((f) => f.treasury));
    const standing = JSON.stringify(w.ports.tidewick.standing);
    const player = JSON.stringify(w.player);
    const chest = w.ports.tidewick.treasury;
    expect(mine.portId).toBe('tidewick');
    burn(w, town);
    expect(JSON.stringify(w.ships)).toBe(ships);
    expect(w.factions[OWN_FACTION].treasury).toBe(purse);
    expect(JSON.stringify(w.ports.tidewick.patron)).toBe(patron);
    expect(JSON.stringify(Object.values(w.factions).map((f) => f.treasury))).toBe(houses);
    // (the houses' welcome there, the player's flag and favour, the chest the gift went into)
    expect(JSON.stringify(w.ports.tidewick.standing)).toBe(standing);
    expect(JSON.stringify(w.player)).toBe(player);
    expect(w.ports.tidewick.treasury).toBe(chest);
  });
});

describe('when the sea’s own fires come', () => {
  it('with `daily` at 0 there is none and no die is thrown; nor in a young sea; nor while no town could burn', () => {
    const w = quietSea();
    crowd(w, 'tidewick');
    const rng = w.rng;
    CALAMITY.daily = 0;
    dailyCalamity(w);
    expect(w.rng).toBe(rng);
    CALAMITY.daily = 1;
    w.t = 24 * (CALAMITY.apart - 1);
    dailyCalamity(w);
    expect(w.rng, 'a young sea').toBe(rng);
    w.t = LATE;
    w.ports.tidewick.pop = RANK_CAP[w.ports.tidewick.rank] * 0.5;
    dailyCalamity(w);
    expect(w.rng, 'no tinder').toBe(rng);
    expect(told(w, 'ev.fire')).toEqual([]);
  });

  it('a new world’s first months are die for die what they were before there were fires', () => {
    const a = createWorld(5);
    const b = createWorld(5);
    CALAMITY.daily = 0;
    advance(a, 24 * 40);
    Object.assign(CALAMITY, KEPT);
    advance(b, 24 * 40);
    expect(serialize(b)).toBe(serialize(a));
  });

  it('one town burns, and then the sea is spared for `apart` days', () => {
    const w = quietSea();
    crowd(w, 'tidewick');
    crowd(w, 'saffron');
    CALAMITY.daily = 1;
    dailyCalamity(w);
    expect(told(w, 'ev.fire').length).toBe(1);
    for (let d = 1; d < CALAMITY.apart; d++) {
      w.t += 24;
      dailyCalamity(w);
    }
    expect(told(w, 'ev.fire').length).toBe(1);
    w.t += 24;
    dailyCalamity(w);
    expect(told(w, 'ev.fire').length).toBe(2);
    expect(new Set(told(w, 'ev.fire').map((e) => e.portId)).size).toBe(2);
  });

  it('the greater town is the likelier to burn', () => {
    let great = 0;
    const n = 300;
    for (let seed = 1; seed <= n; seed++) {
      const w = quietSea(seed);
      crowd(w, 'tidewick', 3);
      crowd(w, 'auremar', 5);
      CALAMITY.daily = 1;
      dailyCalamity(w);
      if (told(w, 'ev.fire')[0].portId === 'auremar') great++;
    }
    // weights 2 and 4: two in three
    expect(great / n).toBeGreaterThan(0.57);
    expect(great / n).toBeLessThan(0.77);
  });

  it('a sea hard pressed by fires keeps living, and no harbour is driven more than one rank below its founding', () => {
    const w = createWorld(9);
    Object.assign(CALAMITY, { daily: 1, apart: 12, spare: 40, crowd: 0.5 });
    let low = 0;
    for (let d = 0; d < 260; d++) {
      advance(w, 24);
      for (const p of openPorts(w)) low = Math.max(low, w.ports[p.id].rank0 - w.ports[p.id].rank);
    }
    expect(told(w, 'ev.fire').length).toBeGreaterThanOrEqual(8);
    expect(low).toBeLessThanOrEqual(1);
    const last = w.stats.days.slice(-30);
    expect(last.reduce((a, x) => a + x.trades, 0) / last.length).toBeGreaterThan(4);
    for (const p of openPorts(w)) {
      const st = w.ports[p.id];
      expect(Number.isFinite(st.pop) && st.pop > 0, p.id).toBe(true);
      expect(st.works).toBeGreaterThanOrEqual(0);
      for (const g of GOOD_IDS) expect(st.stock[g]).toBeGreaterThanOrEqual(0);
    }
  }, 120_000);
});

describe('a burnt town rises again', () => {
  /** everything the town needs to rise, for as long as it takes */
  function thrive(w: World, p: PortState) {
    p.pop = RANK_CAP[p.rank];
    p.prosperity = 0.9;
    p.unrest = 0;
    p.works = 5;
    p.treasury = 50_000;
    p.festivalUntil = w.t + 24 * 400; // (no festival of its own is cried meanwhile)
    p.history.trade = Array(60).fill(TRADE_NEEDED[p.rank] * 2);
    p.rise = 1;
    // (and the timber a fire asked for is in: what waiting for it does is told in tests/rebuild.test.ts)
    if (fireOf(p)) fireOf(p)!.wood = 0;
  }

  it('by the ordinary rules of growth; the chronicle says it is back and how long it was, and the fire is mended', () => {
    const w = quietSea();
    const town = crowd(w, 'tidewick', 3);
    burn(w, town);
    expect(town.rank).toBe(2);
    w.t += 24 * 120;
    thrive(w, town);
    expect(openPorts(w).filter((p) => w.ports[p.id].rank >= 3).length).toBeLessThan(SEATS[3]);
    dailyGrowth(w, town);
    expect(town.rank).toBe(3);
    const up = told(w, 'ev.rankUp');
    expect(up.length).toBe(1);
    expect(up[0].data).toEqual({ rank: 3, again: 120 });
    expect(fireOf(town)!.back).toBe(w.t);
    // a rise after that is an ordinary rise
    expect(risen(w, town)).toBe(0);
  });

  it('an old name still draws trade: winning its rank back asks a little less trade of it than of a newcomer — and only that', () => {
    const w = quietSea();
    const burnt = crowd(w, 'tidewick', 3);
    const fresh = crowd(w, 'saffron', 2);
    expect(oldName(burnt)).toBe(1);
    burn(w, burnt);
    expect(oldName(burnt)).toBe(CALAMITY.name);
    expect(oldName(fresh)).toBe(1);
    expect(CALAMITY.name).toBeLessThan(1);
    expect(CALAMITY.name).toBeGreaterThan(0.7);
    expect(rankOutlook(burnt).needTrade).toBeCloseTo(TRADE_NEEDED[2] * CALAMITY.name, 6);
    expect(rankOutlook(fresh).needTrade).toBe(TRADE_NEEDED[2]);
    // with trade between the two marks the burnt town rises and the other does not
    w.t += 24 * 90;
    for (const p of [burnt, fresh]) {
      thrive(w, p);
      p.history.trade = Array(60).fill(TRADE_NEEDED[2] * (CALAMITY.name + 1) / 2);
      dailyGrowth(w, p);
    }
    expect(burnt.rank).toBe(3);
    expect(fresh.rank).toBe(2);
    // and once it is back it is a harbour like any other
    expect(oldName(burnt)).toBe(1);
    expect(rankOutlook(burnt).needTrade).toBe(TRADE_NEEDED[3]);
    // the people it needs, the works, the calm are asked in full all the while
    const again = crowd(w, 'corran', 3);
    burn(w, again);
    const o = rankOutlook(again);
    expect(o.needPop).toBeCloseTo(RANK_CAP[2] * 0.92, 6);
    expect(o.needWorks).toBe(worksNeeded(2));
  });

  it('while it mends: its chest goes to its quays and not to feasts, and no festival is cried over ruins still smoking', () => {
    const w = quietSea();
    const town = crowd(w, 'saffron', 3);
    burn(w, town);
    expect(mending(town)).toBe(true);
    town.treasury = 80_000; // (far more than a town of its people needs before it cries a festival of its own)
    town.prosperity = 0.9;
    const works = town.works;
    expect(rankOutlook(town).full).toBe(false);
    for (let d = 0; d < 200; d++) { w.t += 24; dailyGrowth(w, town); }
    expect(feastCried(town)).toBe(false);
    expect(told(w, 'ev.feastSoon').concat(told(w, 'ev.feastOrder')).filter((e) => e.portId === 'saffron')).toEqual([]);
    // …it has built what its rank asks for, though it is not yet crowded
    expect(town.works).toBeGreaterThan(works);
    expect(town.works).toBeGreaterThanOrEqual(worksNeeded(town.rank));
    expect(told(w, 'ev.portWorks').some((e) => e.portId === 'saffron')).toBe(true);
    // a town that never burnt, with the same chest, feasts
    const other = crowd(w, 'tidewick', 3);
    other.treasury = 80_000;
    for (let d = 0; d < 200 && !feastCried(other); d++) { w.t += 24; dailyGrowth(w, other); }
    expect(feastCried(other)).toBe(true);

    // the festivals that come of themselves pass a town by in the weeks it is spoken of as rebuilding
    const v = quietSea(3);
    for (const p of openPorts(v)) v.ports[p.id].prosperity = 0; // (nobody else is in the mood)
    const burnt = crowd(v, 'saffron', 3);
    burn(v, burnt);
    burnt.prosperity = 0.9;
    for (let d = 0; d < CALAMITY.days - 1; d++) { v.t += 24; dailyIncidents(v); burnt.prosperity = 0.9; burnt.unrest = 0; }
    expect(feastCried(burnt)).toBe(false);
    for (let d = 0; d < 400 && !feastCried(burnt); d++) { v.t += 24; dailyIncidents(v); burnt.prosperity = 0.9; burnt.unrest = 0; }
    expect(feastCried(burnt)).toBe(true);
  });

  it('while it mends, nobody takes the seat it stands on', () => {
    const w = quietSea();
    // every city's seat taken, and the weakest of the cities is one that burnt down from a great city
    const cities = ['auremar', 'tidewick', 'saffron', 'corran', 'mistral', 'pellam'].slice(0, SEATS[3]);
    for (const id of cities) { crowd(w, id, 3); w.ports[id].history.trade = Array(60).fill(4000); }
    const burnt = crowd(w, 'tidewick', 4);
    burn(w, burnt);
    burnt.history.trade = Array(60).fill(500);
    const comer = crowd(w, 'brinemoor', 2);
    comer.history.trade = Array(60).fill(3000);
    const seat = seatFor(w, comer);
    expect(seat.free).toBe(false);
    expect(seat.rival?.id).not.toBe('tidewick');
    // once it is back and falls behind like anybody else, it is a rival like anybody else
    burnt.rank = 4;
    risen(w, burnt);
    burnt.rank = 3;
    expect(mending(burnt)).toBe(false);
    expect(seatFor(w, comer).rival?.id).toBe('tidewick');
  });

  it('a town burnt again before it was back reckons from the later fire', () => {
    const w = quietSea();
    const town = crowd(w, 'tidewick', 5); // 5 → 4, and (the spare past) 4 → 3
    burn(w, town);
    const first = fireOf(town)!.t;
    w.t += 24 * (CALAMITY.spare + 10);
    crowd(w, 'tidewick', 4);
    expect(tinder(w, town)).toBe(true);
    burn(w, town);
    expect(fireOf(town)).toMatchObject({ t: w.t, rank: 4 });
    expect(fireOf(town)!.t).toBeGreaterThan(first);
    w.t += 24 * 77;
    town.rank = 4;
    expect(risen(w, town)).toBe(77);
  });

  it('a rise that does not yet give the old rank back is an ordinary rise, and so is any rise of a town that never burnt', () => {
    const w = quietSea();
    const town = crowd(w, 'tidewick', 4);
    burn(w, town); // 4 → 3
    town.rank = 2; // (and sunk further since, by the ordinary rules)
    thrive(w, town);
    dailyGrowth(w, town);
    expect(town.rank).toBe(3);
    expect(told(w, 'ev.rankUp')[0].data).toEqual({ rank: 3 });
    expect(fireOf(town)!.back).toBeUndefined();

    const other = crowd(w, 'saffron', 2);
    thrive(w, other);
    dailyGrowth(w, other);
    expect(told(w, 'ev.rankUp')[1].data).toEqual({ rank: 3 });
  });
});

describe('the save', () => {
  it('keeps a town’s fire, and a world from before there were fires opens as it was', () => {
    const w = quietSea();
    burn(w, crowd(w, 'tidewick', 4));
    const back = deserialize(serialize(w))!;
    expect(fireOf(back.ports.tidewick)).toEqual(fireOf(w.ports.tidewick));
    expect(rebuilding(back, back.ports.tidewick)).toBe(true);

    const old = JSON.parse(serialize(createWorld(3)));
    old.version = 21;
    const up = deserialize(JSON.stringify(old))!;
    expect(up.version).toBe(SAVE_VERSION);
    expect(SAVE_VERSION).toBeGreaterThanOrEqual(22);
    expect(openPorts(up).every((p) => fireOf(up.ports[p.id]) === undefined)).toBe(true);
    advance(up, 24 * 3);
  });
});

describe('what a great fire is, is settled in one place', () => {
  it('no other rule reads a town’s fire, and the dice are thrown in calamity.ts alone', () => {
    const dir = join(__dirname, '..', 'src', 'sim');
    const readers = readdirSync(dir).filter((f) => f.endsWith('.ts') && /\.fire\b|\bfire\?:/.test(readFileSync(join(dir, f), 'utf8')));
    expect(readers.sort()).toEqual(['calamity.ts', 'types.ts']);
    const users = readdirSync(dir).filter((f) => f.endsWith('.ts') && /from '\.\/calamity'/.test(readFileSync(join(dir, f), 'utf8')));
    expect(users.sort()).toEqual(['economy.ts', 'fleet.ts', 'growth.ts', 'incidents.ts', 'sim.ts']);
    // (the screen asks `fireOf` / `rebuilding`, like everybody else)
    for (const d of ['ui', 'render']) {
      const at = join(__dirname, '..', 'src', d);
      // (text keys such as 'port.status.fire' are names, not readings: quoted words are left out)
      const direct = readdirSync(at).filter((f) => f.endsWith('.ts') && /\.fire\b/.test(readFileSync(join(at, f), 'utf8').replace(/'[^'\n]*'/g, "''")));
      expect(direct, d).toEqual([]);
    }
  });
});

describe('what the player is shown of it', () => {
  it('the chronicle tells the fire with both ranks by name, and the rising again as a rising again', () => {
    for (const [lang, dict] of [['ko', ko], ['en', en]] as const) {
      setLang(lang);
      const w = quietSea();
      bindWorld(w);
      const town = crowd(w, 'tidewick', 4);
      burn(w, town);
      const line = read(eventHtml(told(w, 'ev.fire')[0]));
      expect(line, lang).toContain(dict['rank.4']);
      expect(line, lang).toContain(dict['rank.3']);
      expect(line, lang).not.toMatch(/[{}[\]]/);
      const again = read(eventHtml({ id: 1, t: w.t, type: 'ev.rankUp', tag: 'port', weight: 3, portId: 'tidewick', data: { rank: 4, again: 212 } }));
      expect(again, lang).toContain('212');
      expect(again, lang).toContain(dict['rank.4']);
      expect(again, lang).not.toMatch(/[{}[\]]/);
      const plain = read(eventHtml({ id: 2, t: w.t, type: 'ev.rankUp', tag: 'port', weight: 3, portId: 'tidewick', data: { rank: 4 } }));
      expect(plain, lang).not.toBe(again);
    }
    setLang('ko');
  });

  it('the harbour’s panel marks a town lately burnt, says what the fire cost it, and keeps a line of it once it is back', () => {
    for (const [lang, dict] of [['ko', ko], ['en', en]] as const) {
      setLang(lang);
      const w = quietSea();
      bindWorld(w);
      const town = crowd(w, 'tidewick', 4);
      const before = read(inspectorHtml(w, { kind: 'port', id: 'tidewick' }, false));
      expect(before, lang).not.toContain(dict['port.status.fire']);
      burn(w, town);
      w.t += 24 * 6;
      expect(read(portStatusChips(w, 'tidewick')), lang).toContain(dict['port.status.fire']);
      const panel = read(inspectorHtml(w, { kind: 'port', id: 'tidewick' }, false));
      // (a great city's seat is one of three: the line says a rival may have taken it)
      // (the sentence after its first clause, which names the day and the old rank)
      const lead = (k: string) => dict[k as keyof typeof dict].split('. ')[1].split('(')[0].trim();
      const day = String(Math.floor(fireOf(town)!.t / 24) + 1);
      expect(panel, lang).toContain(lead('port.growth.fire.seat'));
      expect(panel, lang).toContain(dict['rank.4']);
      expect(panel, lang).toContain(lang === 'ko' ? '앞질러야' : 'out-trade the weakest');
      expect(panel, lang).toContain(day);
      expect(read(almanacHtml(w, 'glance', null, null as never)), lang).toContain(dict['port.status.fire']);
      // the mark goes when the town is no longer the talk of the sea; the line under "growth" stays until it is back
      w.t += 24 * CALAMITY.days;
      // (… and has put back the last of its timber: 32 days after its fire a town read "all calm" over "96 crates
      //  still to go in" — polishing night, 2026-12-28)
      if (town.fire!.wood) expect(read(portStatusChips(w, 'tidewick')), lang).toContain(dict['port.status.fire']);
      town.fire!.wood = 0;
      expect(read(portStatusChips(w, 'tidewick')), lang).not.toContain(dict['port.status.fire']);
      expect(read(inspectorHtml(w, { kind: 'port', id: 'tidewick' }, false)), lang).toContain(lead('port.growth.fire.seat'));
      town.rank = 4;
      expect(risen(w, town)).toBeGreaterThan(0);
      const after = read(inspectorHtml(w, { kind: 'port', id: 'tidewick' }, false));
      expect(after, lang).not.toContain(lead('port.growth.fire.seat'));
      const backLine = dict['port.growth.fireBack'].split('{n}')[1].trim().slice(0, 12);
      expect(after, lang).toContain(backLine);
      // …for as long as it holds that rank: fallen again, the line would say it is where it is not
      town.rank = 3;
      expect(read(inspectorHtml(w, { kind: 'port', id: 'tidewick' }, false)), lang).not.toContain(backLine);
    }
    setLang('ko');
  });

  it('a town (no seats to lose) gets the plain line', () => {
    setLang('en');
    const w = quietSea();
    bindWorld(w);
    burn(w, crowd(w, 'tidewick', 2));
    const panel = read(inspectorHtml(w, { kind: 'port', id: 'tidewick' }, false));
    expect(panel).toContain('It is working its way back by the conditions below.');
    expect(panel).not.toContain('out-trade');
    setLang('ko');
  });

  it('it is one of the things the sea is said to have seen while the player was away', () => {
    const w = quietSea();
    const t0 = w.t;
    w.t += 24;
    burn(w, crowd(w, 'tidewick', 4));
    expect(seaEvents(w, t0).open.map((e) => e.type)).toContain('ev.fire');
  });

  it('the game says so under "what is new"', () => {
    const item = NEWS.find((x) => x.id === 'fire')!;
    expect(item.n).toBe(31);
    expect(ko['news.fire.how']).toContain('{growth}');
    expect(en['news.fire.how']).toContain('{growth}');
  });

  it('the smoke over a burnt town thins from the day of the fire to nothing when it is no longer spoken of', () => {
    expect(smoulder(100, undefined)).toBe(0);
    expect(smoulder(100, 100)).toBe(1);
    expect(smoulder(99, 100)).toBe(0);
    let last = 1;
    for (let d = 1; d < CALAMITY.days; d++) {
      const s = smoulder(100 + 24 * d, 100);
      expect(s).toBeLessThan(last);
      expect(s).toBeGreaterThan(0);
      last = s;
    }
    expect(smoulder(100 + 24 * CALAMITY.days, 100)).toBe(0);
  });
});
