// A patron's gift brings a burnt town's people home (2026-12-29, src/sim/calamity.ts: relief). Measured before it was
// written (scripts/reliefcheck.ts): a burnt town was back in 108 days whether the player gave it nothing or kept the
// first seat there — the one misfortune that may strike a ship's home harbour was one the purse could do nothing
// about. Now each gift given while the town is winning its rank back (three at the most) makes its people return
// faster, by the town's own rules of growth. (What it comes to in days is the check tool's to say: too long for a test.)
import { afterEach, describe, expect, it } from 'vitest';
import { CALAMITY, burn, mending, peopleBack, relief, reliefGifts, reliefOpen } from '../src/sim/calamity';
import { OWN_FACTION } from '../src/sim/data';
import { RANK_CAP } from '../src/sim/economy';
import { canSponsor, setPledge, sponsor } from '../src/sim/fleet';
import { PATRON, fadePatronage, patronGifts } from '../src/sim/patron';
import { dailyGrowth, rankOutlook } from '../src/sim/growth';
import { deserialize, serialize } from '../src/sim/save';
import { advance } from '../src/sim/sim';
import { createWorld } from '../src/sim/world';
import { patronHtml } from '../src/ui/fleet';
import { bindWorld, eventHtml, setLang } from '../src/ui/i18n';
import { inspectorHtml } from '../src/ui/inspector';
import { en } from '../src/ui/lang/en';
import { ko } from '../src/ui/lang/ko';
import { NEWS, newsListHtml } from '../src/ui/news';
import { NEXT, nextUp } from '../src/ui/nextup';
import { grantShip } from '../scripts/grant';
import type { PortState, World } from '../src/sim/types';

const KEPT = { ...CALAMITY };
afterEach(() => { Object.assign(CALAMITY, KEPT); });
const read = (html: string) => html.replace(/<[^>]+>/g, ' ').replace(/\s+/g, ' ');
const LATE = 24 * (KEPT.apart + 50);

/** a sea some days old with a crowded town burnt this hour, and a purse that can give */
function burntSea(id = 'tidewick', seed = 7): { w: World; town: PortState } {
  const w = createWorld(seed);
  advance(w, 24 * 3);
  w.t = Math.max(w.t, LATE);
  const town = w.ports[id];
  town.rank = Math.max(CALAMITY.rank, town.rank0);
  town.pop = RANK_CAP[town.rank] * 0.97;
  town.works = 5;
  town.unrest = 0;
  town.prosperity = 0.9;
  burn(w, town);
  w.factions[OWN_FACTION].treasury = 1e6;
  setLang('en');
  bindWorld(w);
  return { w, town };
}

describe('what a gift does for a burnt town', () => {
  it('a town that has not burnt, and one that stands at its old rank again, are given gifts like any other', () => {
    const w = createWorld(7);
    advance(w, 24 * 3);
    w.factions[OWN_FACTION].treasury = 1e6;
    const port = w.ports.tidewick;
    expect(reliefOpen(port)).toBe(false);
    expect(sponsor(w, 'tidewick')).toBe(true);
    expect(relief(port)).toBe(1);
    expect(port.fire).toBeUndefined();
    expect(w.chronicle.at(-1)!.data?.relief).toBeUndefined();
    // …and one whose fire is made good
    const { w: w2, town } = burntSea();
    expect(sponsor(w2, town.id)).toBe(true);
    expect(relief(town)).toBeGreaterThan(1);
    town.rank = town.fire!.rank;
    expect(mending(town)).toBe(false);
    expect(relief(town)).toBe(1);
    expect(reliefOpen(town)).toBe(false);
  });

  it('each gift since the fire counts, three at the most; the fourth is a gift like any other and says nothing of people', () => {
    const { w, town } = burntSea();
    expect(reliefOpen(town)).toBe(true);
    expect(relief(town)).toBe(1);
    for (let n = 1; n <= CALAMITY.reliefMost; n++) {
      expect(sponsor(w, town.id)).toBe(true);
      expect(reliefGifts(town)).toBe(n);
      expect(relief(town)).toBeCloseTo(1 + CALAMITY.relief * n, 9);
      const e = w.chronicle.at(-1)!;
      expect(e.data?.relief).toBe(n);
      expect(read(eventHtml(e))).toMatch(/come home the sooner/);
    }
    expect(reliefOpen(town)).toBe(false);
    expect(sponsor(w, town.id)).toBe(true);
    expect(reliefGifts(town)).toBe(CALAMITY.reliefMost);
    const e = w.chronicle.at(-1)!;
    expect(e.data?.relief).toBeUndefined();
    expect(read(eventHtml(e))).not.toMatch(/sooner/);
  });

  it('a standing the fleet held before the fire is not a gift since: the town is still open to three', () => {
    const w = createWorld(7);
    advance(w, 24 * 3);
    w.t = Math.max(w.t, LATE);
    w.factions[OWN_FACTION].treasury = 1e6;
    const town = w.ports.tidewick;
    town.rank = Math.max(CALAMITY.rank, town.rank0);
    town.pop = RANK_CAP[town.rank] * 0.97;
    sponsor(w, 'tidewick');
    sponsor(w, 'tidewick');
    burn(w, town);
    expect(relief(town)).toBe(1);
    expect(reliefGifts(town)).toBe(0);
    expect(reliefOpen(town)).toBe(true);
  });

  it('the people of a town that was given to come home faster than the same town’s in the same sea without, and never past what its rank holds', () => {
    const { w, town } = burntSea();
    const twin = JSON.parse(JSON.stringify(w)) as World;
    for (let n = 0; n < CALAMITY.reliefMost; n++) expect(sponsor(w, town.id)).toBe(true);
    // (the twin's purse gives the same gold away elsewhere: nothing; the gold in the chest is not what is measured)
    twin.ports[town.id].treasury = town.treasury;
    const pop0 = town.pop;
    advance(w, 24 * 12);
    advance(twin, 24 * 12);
    const grew = town.pop - pop0;
    const grewTwin = twin.ports[town.id].pop - pop0;
    expect(grewTwin).toBeGreaterThan(0);
    expect(grew).toBeGreaterThan(grewTwin * 1.3);
    // (growth is still the town's own: never past what its rank holds)
    expect(town.pop).toBeLessThanOrEqual(RANK_CAP[town.rank]);
  });

  it('with `relief` at 0 a gift does nothing for a burnt town and counts nothing', () => {
    CALAMITY.relief = 0;
    const { w, town } = burntSea();
    expect(reliefOpen(town)).toBe(false);
    expect(sponsor(w, town.id)).toBe(true);
    expect(town.fire!.gifts).toBeUndefined();
    expect(relief(town)).toBe(1);
    expect(read(patronHtml(w, town.id))).not.toMatch(/faster/);
  });

  it('the gifts are kept in a stored world, and a world stored before them reads as a town given nothing', () => {
    const { w, town } = burntSea();
    sponsor(w, town.id);
    const back = deserialize(serialize(w))!;
    expect(reliefGifts(back.ports[town.id])).toBe(1);
    delete back.ports[town.id].fire!.gifts;
    const old = deserialize(serialize(back))!;
    expect(relief(old.ports[town.id])).toBe(1);
    expect(reliefOpen(old.ports[town.id])).toBe(true);
  });

  it('the rise still waits for the last crate of timber, however many gifts', () => {
    const { w, town } = burntSea();
    for (let n = 0; n < 3; n++) sponsor(w, town.id);
    town.pop = RANK_CAP[town.rank];
    expect(rankOutlook(town).full).toBe(true);
    expect(rankOutlook(town).rebuilt).toBe(false);
  });

  it('once the people are back a gift hastens nothing: it is not counted, and is told as a gift like any other', () => {
    const { w, town } = burntSea();
    expect(sponsor(w, town.id)).toBe(true);
    // (the line growth draws and the one drawn here are the same line)
    town.pop = rankOutlook(town).needPop - 0.001;
    expect(peopleBack(town)).toBe(false);
    town.pop = rankOutlook(town).needPop;
    expect(rankOutlook(town).full).toBe(true);
    expect(peopleBack(town)).toBe(true);
    expect(mending(town)).toBe(true);
    expect(reliefOpen(town)).toBe(false);
    expect(sponsor(w, town.id)).toBe(true);
    expect(reliefGifts(town)).toBe(1);
    expect(w.chronicle.at(-1)!.data?.relief).toBeUndefined();
    const box = read(patronHtml(w, town.id));
    expect(box).toContain('the town is full again');
    expect(box).not.toMatch(/are coming home/);
    expect(read(inspectorHtml(w, { kind: 'port', id: town.id }, false))).not.toMatch(/bringing its people home/);
  });

  it('a burnt town takes its three gifts even from a patron whose standing is full — and after them turns the patron away as before', () => {
    const w = createWorld(7);
    advance(w, 24 * 3);
    w.t = Math.max(w.t, LATE);
    w.factions[OWN_FACTION].treasury = 1e6;
    setLang('en');
    bindWorld(w);
    const town = w.ports.tidewick;
    town.rank = Math.max(CALAMITY.rank, town.rank0);
    town.pop = RANK_CAP[town.rank] * 0.97;
    for (let n = 0; n < PATRON.cap; n++) sponsor(w, 'tidewick');
    expect(canSponsor(w, 'tidewick')).toMatchObject({ ok: false, why: 'own.patronFull' });
    burn(w, town);
    expect(canSponsor(w, 'tidewick').ok).toBe(true);
    expect(read(patronHtml(w, 'tidewick'))).toContain('even from a patron whose standing is full');
    for (let n = 1; n <= CALAMITY.reliefMost; n++) {
      expect(sponsor(w, 'tidewick')).toBe(true);
      expect(reliefGifts(town)).toBe(n);
      expect(patronGifts(town, OWN_FACTION)).toBeLessThanOrEqual(PATRON.cap);
    }
    expect(canSponsor(w, 'tidewick')).toMatchObject({ ok: false, why: 'own.patronFull' });
  });

  it('a gift the purse gives by a pledge counts too, and says so', () => {
    const { w, town } = burntSea();
    grantShip(w, 'auremar', 'steady');
    w.factions[OWN_FACTION].treasury = 1e6;
    expect(sponsor(w, town.id)).toBe(true);
    expect(setPledge(w, town.id, true)).toBe(true);
    while (patronGifts(town, OWN_FACTION) >= PATRON.steps[0]) fadePatronage(town);
    advance(w, 24 * 2);
    const kept = w.chronicle.filter((e) => e.type === 'ev.own.pledge' && e.portId === town.id);
    expect(kept.length).toBeGreaterThan(0);
    expect(kept[0].data?.relief).toBe(2);
    expect(reliefGifts(town)).toBeGreaterThanOrEqual(2);
    expect(read(eventHtml(kept[0]))).toMatch(/come home the sooner/);
  });

  it('a second fire begins the count anew', () => {
    const { w, town } = burntSea();
    sponsor(w, town.id);
    town.rank = town.fire!.rank;
    town.pop = RANK_CAP[town.rank] * 0.97;
    burn(w, town);
    expect(reliefGifts(town)).toBe(0);
    expect(reliefOpen(town)).toBe(true);
  });

  it('before a fleet of the player’s own is founded the sentences speak of a purse, after it of a fleet — in both tongues', () => {
    const { w, town } = burntSea();
    grantShip(w, 'auremar', 'steady');
    w.factions[OWN_FACTION].treasury = 1e6;
    sponsor(w, town.id);
    const e = w.chronicle.at(-1)!;
    expect(read(eventHtml(e))).not.toMatch(/fleet/i);
    setLang('ko');
    expect(read(eventHtml(e))).not.toMatch(/선단/);
    expect(read(eventHtml(e))).toMatch(/떠났던 주민이 더 빨리/);
    setLang('en');
    for (const k of ['ev.own.sponsor.relief', 'ev.own.patron.relief', 'ev.own.pledge.relief']) {
      for (const d of [ko, en]) {
        expect(d[k + '.loose'], k).toBeTruthy();
        // (the same blanks in both forms and both tongues)
        const blanks = (x: string) => (x.match(/\{[a-z]+\}/g) ?? []).sort().join();
        expect(blanks(d[k + '.loose'])).toBe(blanks(en[k]));
        expect(blanks(d[k])).toBe(blanks(en[k]));
      }
    }
  });
});

describe('what the screen says of it', () => {
  it('the harbour’s patron box says what a gift would do before it is given, what the gifts are doing after, and when no more would add to it', () => {
    const { w, town } = burntSea();
    let box = read(patronHtml(w, town.id));
    expect(box).toContain(`Until it is full again, each gift brings them home ${Math.round(CALAMITY.relief * 100)}% faster (up to ${CALAMITY.reliefMost} gifts)`);
    sponsor(w, town.id);
    box = read(patronHtml(w, town.id));
    expect(box).toContain(`Gifts since the fire: 1. Its people are coming home ${Math.round(CALAMITY.relief * 100)}% faster for them, and ${CALAMITY.reliefMost - 1} more`);
    sponsor(w, town.id);
    sponsor(w, town.id);
    box = read(patronHtml(w, town.id));
    expect(box).toContain(`${Math.round(CALAMITY.relief * CALAMITY.reliefMost * 100)}% faster for them; a further gift is a gift like any other`);
    // …and the harbour's own growth box says the same figure
    expect(read(inspectorHtml(w, { kind: 'port', id: town.id }, false))).toContain(`are bringing its people home ${Math.round(CALAMITY.relief * CALAMITY.reliefMost * 100)}% faster`);
    // a town that never burnt says none of it
    expect(read(patronHtml(w, 'auremar'))).not.toMatch(/fire/);
  });

  it('“worth a look” says so when a ship’s home harbour has burnt — until the first gift, while the purse can pay, and only in the weeks of rebuilding', () => {
    const w = createWorld(7);
    advance(w, 24 * 3);
    const mine = grantShip(w, 'tidewick', 'steady')!;
    w.t = Math.max(w.t, LATE);
    setLang('en');
    bindWorld(w);
    const town = w.ports.tidewick;
    town.rank = Math.max(CALAMITY.rank, town.rank0);
    town.pop = RANK_CAP[town.rank] * 0.97;
    const line = () => nextUp(w).find((n) => n.kind === 'relief');
    w.factions[OWN_FACTION].treasury = 1e6;
    expect(line()).toBeUndefined();
    burn(w, town);
    const n = line()!;
    expect(n).toMatchObject({ key: 'next.relief.home', port: 'tidewick' });
    expect(n.params.ship).toBe(mine.name.en);
    // another town's fire is the sea's news, not the player's errand
    const other = w.ports.corran;
    other.rank = Math.max(CALAMITY.rank, other.rank0);
    other.pop = RANK_CAP[other.rank] * 0.97;
    burn(w, other);
    expect(nextUp(w).filter((x) => x.kind === 'relief').length).toBe(1);
    expect(line()!.port).toBe('tidewick');
    // a purse that cannot pay: nothing to be done, nothing said
    w.factions[OWN_FACTION].treasury = 0;
    expect(line()).toBeUndefined();
    w.factions[OWN_FACTION].treasury = 1e6;
    // weeks later it is no longer pressed on the player
    const t = w.t;
    w.t += 24 * (CALAMITY.days + 1);
    expect(line()).toBeUndefined();
    w.t = t;
    // given once: said no more (the harbour's panel goes on saying what a further gift would do)
    expect(sponsor(w, 'tidewick')).toBe(true);
    expect(line()).toBeUndefined();
    expect(NEXT.onCard).toBeGreaterThan(0);
  });

  it('a harbour the fleet is patron of is told as that, and every sentence is there in both tongues', () => {
    const w = createWorld(7);
    advance(w, 24 * 3);
    w.t = Math.max(w.t, LATE);
    setLang('en');
    bindWorld(w);
    grantShip(w, 'tidewick', 'steady');
    w.factions[OWN_FACTION].treasury = 1e6;
    const town = w.ports.corran;
    town.rank = Math.max(CALAMITY.rank, town.rank0);
    town.pop = RANK_CAP[town.rank] * 0.97;
    sponsor(w, 'corran');
    burn(w, town);
    expect(nextUp(w).find((n) => n.kind === 'relief')).toMatchObject({ key: 'next.relief.patron', port: 'corran' });
    for (const k of ['next.relief.home', 'next.relief.patron', 'next.relief.kin', 'own.patron.relief', 'own.patron.relief.more', 'own.patron.relief.full', 'own.relief.toast', 'port.growth.relief', 'ev.own.sponsor.relief', 'ev.own.patron.relief', 'ev.own.pledge.relief', 'ev.rankUp.again.relief', 'news.relief', 'news.relief.how']) {
      expect(ko[k], k).toBeTruthy();
      expect(en[k], k).toBeTruthy();
    }
    // the entry of “what is new” that tells of it names the button as the button is named
    const at = NEWS.findIndex((x) => x.id === 'relief');
    const item = NEWS[at];
    expect(item.id).toBe('relief');
    expect(item.n).toBe(NEWS[at - 1].n + 1);
    expect(read(newsListHtml([item], 0))).toContain(en['own.sponsor']);
    expect(en['news.relief.how']).toContain(`${Math.round(CALAMITY.relief * 100)}% faster`);
    expect(ko['news.relief.how']).toContain(`${Math.round(CALAMITY.relief * 100)}% 더 빨리`);
  });

  it('a town that wins its rank back with gifts says so; one that had none says what it always said', () => {
    for (const gifts of [1, 0]) {
      const { w, town } = burntSea();
      const was = town.fire!.rank;
      if (gifts) sponsor(w, town.id);
      // everything its rise asks is there, and the last day of rising is today
      town.pop = RANK_CAP[town.rank];
      town.works = 5;
      town.prosperity = 0.9;
      town.unrest = 0;
      town.fire!.wood = 0;
      town.history.trade = Array(60).fill(1e6);
      town.rise = 1;
      dailyGrowth(w, town);
      expect(town.rank).toBe(was);
      const e = w.chronicle.filter((x) => x.type === 'ev.rankUp' && x.portId === town.id).at(-1)!;
      expect(e.data?.again).toBeGreaterThan(0);
      if (gifts) {
        expect(e.data?.relief).toBe(1);
        expect(read(eventHtml(e))).toMatch(/your gifts brought its people home/);
      } else {
        expect(e.data?.relief).toBeUndefined();
        expect(read(eventHtml(e))).not.toMatch(/gifts/);
      }
    }
  });
});
