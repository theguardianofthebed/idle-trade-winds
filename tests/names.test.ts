// One name for each of the old sea's people (2026-12-30, src/sim/names.ts). Three small things an old sea got wrong:
// a pirate the dice had named "Ossian the Widow" was given a second name with the price on his head; the master of a
// house was tied to the ship he had commanded by her name alone (nothing to press, and nothing on the ship's side);
// and two living captains, or a captain and a master, now and then bore the same full name.
import { afterEach, describe, expect, it } from 'vitest';
import { FAMILY_NAMES, GIVEN_NAMES, PIRATE_EPITHETS } from '../src/sim/data';
import { INFAMY, dailyInfamy, fell, wantedOf } from '../src/sim/infamy';
import { LED, MASTER, dailyMasters, ledAfter, livingNames, masterOf, pastMasters, seatMasters } from '../src/sim/master';
import { NAMES, epithetOf, freeName } from '../src/sim/names';
import { deserialize, serialize } from '../src/sim/save';
import { advance } from '../src/sim/sim';
import { SUCCESSION, dailySuccession } from '../src/sim/succession';
import { SAVE_VERSION, createWorld, makeCaptain } from '../src/sim/world';
import { bindWorld, eventHtml, setLang, wantedName } from '../src/ui/i18n';
import { formerHtml, inspectorHtml, masterHtml, wantedHtml } from '../src/ui/inspector';
import { en } from '../src/ui/lang/en';
import { ko } from '../src/ui/lang/ko';
import { NEWS } from '../src/ui/news';
import type { ChronicleEvent, LText, Ship, World } from '../src/sim/types';

const KEPT = { ...INFAMY };
const KEPT_M = { ...MASTER };
const KEPT_S = { ...SUCCESSION };
afterEach(() => { Object.assign(INFAMY, KEPT); Object.assign(MASTER, KEPT_M); Object.assign(SUCCESSION, KEPT_S); NAMES.apart = true; setLang('en'); });

const read = (html: string) => html.replace(/<[^>]+>/g, ' ').replace(/\s+/g, ' ');
const told = (w: World, type: string) => w.chronicle.filter((e) => e.type === type);
const today = (w: World) => Math.floor(w.t / 24 + 1e-6);
const pirates = (w: World) => w.ships.filter((s) => s.alive && s.kind === 'pirate');
const HOUSES = LED.map((f) => f.id);
const BYNAMES = (dict: Record<string, string>) => Array.from({ length: KEPT.names }, (_, n) => dict['byname.' + n]);
const copy = (w: World) => deserialize(serialize(w))!;
/** everybody living, by full name: the captains afloat, the masters and the old captains the houses keep in mind */
function living(w: World): string[] {
  const out: string[] = [];
  for (const s of w.ships) if (s.alive) out.push(s.captain.name.en);
  for (const id of HOUSES) {
    out.push(masterOf(w, id)!.name.en);
    for (const e of w.factions[id].elders ?? []) out.push(e.name.en);
  }
  return out;
}
const shared = (names: string[]) => names.filter((n, i) => names.indexOf(n) !== i);

/** a sea some weeks old (the clock only), its wardens in funds: a pirate with an epithet and one without, both due */
function sea(seed = 11): { w: World; widow: Ship; plain: Ship } {
  const w = createWorld(seed);
  w.t = 24 * 40;
  w.factions.wardens.treasury = 9000;
  const widow = pirates(w).find((s) => epithetOf(s.captain.name))!;
  const plain = pirates(w).find((s) => !epithetOf(s.captain.name))!;
  for (const s of pirates(w)) s.stats.raidsWon = 0;
  return { w, widow, plain };
}

describe('a wanted pirate keeps the name he already has', () => {
  it('the epithet is read off the name itself — the dice’s names, and nobody else’s', () => {
    expect(epithetOf({ en: 'Ossian the Widow', ko: '과부 오시안' })).toEqual({ en: 'the Widow', ko: '과부' });
    expect(epithetOf({ en: 'Ossian Blackwake', ko: '검은 항적 오시안' })!.en).toBe('Blackwake');
    expect(epithetOf({ en: 'Ossian Vane', ko: '오시안 베인' })).toBeUndefined();
    // (a name the player typed is one string in both tongues, and never an epithet)
    expect(epithetOf({ en: 'Anne the Widow', ko: 'Anne the Widow' })).toBeUndefined();
    // every pirate the dice make is told one way or the other, and no family name reads as an epithet
    for (const g of GIVEN_NAMES) for (const f of FAMILY_NAMES) expect(epithetOf({ en: `${g.en} ${f.en}`, ko: `${g.ko} ${f.ko}` })).toBeUndefined();
    for (const g of GIVEN_NAMES) for (const e of PIRATE_EPITHETS) expect(epithetOf({ en: `${g.en} ${e.en}`, ko: `${e.ko} ${g.ko}` })).toBe(e);
    const w = createWorld(11);
    const seen = new Set<boolean>();
    for (let i = 0; i < 60; i++) seen.add(!!epithetOf(makeCaptain(w, 'pirate', {}).name));
    expect(seen.size).toBe(2);
  });

  it('a captain with an epithet is given no second name, and no die is thrown — one without still gets his', () => {
    const { w, widow, plain } = sea();
    widow.stats.raidsWon = KEPT.raids + 3;
    plain.stats.raidsWon = KEPT.raids;
    const rng = w.rng;
    dailyInfamy(w);
    expect(w.rng).toBe(rng);
    const a = wantedOf(widow)!, b = wantedOf(plain)!;
    expect(a.price).toBeGreaterThan(0);
    expect(a.byname).toBeUndefined();
    expect('byname' in a).toBe(false);
    expect(b.byname).toBe(plain.captain.portraitSeed % KEPT.names);
    const [ea, eb] = told(w, 'ev.wanted');
    expect(ea.ships).toEqual([widow.id]);
    expect('byname' in ea.data!).toBe(false);
    expect(ea.data).toMatchObject({ captain: widow.captain.name.en, captainKo: widow.captain.name.ko, raids: KEPT.raids + 3 });
    expect(eb.data).toMatchObject({ byname: b.byname });
    // …and the price is his all the same through a save
    const back = copy(w);
    expect(wantedOf(back.ships.find((s) => s.id === widow.id)!)).toEqual(a);
  });

  it('two captains without an epithet still never bear the same name, and one with an epithet takes none from them', () => {
    INFAMY.atOnce = 3;
    const { w, widow, plain } = sea();
    const other = pirates(w).find((s) => s !== widow && s !== plain)!;
    other.captain.name = { en: 'Bram Dusk', ko: '브람 더스크' };
    other.captain.portraitSeed = plain.captain.portraitSeed + KEPT.names * 2;
    widow.stats.raidsWon = KEPT.raids + 9;
    plain.stats.raidsWon = KEPT.raids + 5;
    other.stats.raidsWon = KEPT.raids;
    dailyInfamy(w);
    expect(wantedOf(widow)!.byname).toBeUndefined();
    expect(wantedOf(plain)!.byname).toBe(plain.captain.portraitSeed % KEPT.names);
    expect(wantedOf(other)!.byname).toBe((plain.captain.portraitSeed + 1) % KEPT.names);
  });

  it('the chronicle tells his price and every ending by the name he has, and says nothing of a name given', () => {
    const { w, widow, plain } = sea();
    widow.stats.raidsWon = KEPT.raids;
    plain.stats.raidsWon = KEPT.raids;
    dailyInfamy(w);
    const m = w.ships.find((s) => s.alive && s.kind === 'merchant' && !s.own)!;
    const cutter = w.ships.find((s) => s.alive && s.kind === 'warden')!;
    bindWorld(w);
    const tales = (p: Ship): ChronicleEvent[] => {
      const cry = told(w, 'ev.wanted').find((e) => e.ships![0] === p.id)!;
      const ends = [0, 1, 2, 3, 4].map((how) => ({ ...cry, type: 'ev.wantedEnd', ships: how < 2 ? [p.id, cutter.id] : [p.id], waterId: 'glasswater', data: { ...cry.data, how, prize: 0, days: 13, raids: 31 } }));
      ends.push({ ...ends[1], ships: [p.id, m.id], data: { ...ends[1].data, prize: 1 } });
      return [cry, ...ends];
    };
    for (const lang of ['ko', 'en'] as const) {
      setLang(lang);
      const dict = lang === 'ko' ? ko : en;
      const own = tales(widow).map((e) => read(eventHtml(e)));
      const given = tales(plain).map((e) => read(eventHtml(e)));
      for (const s of own) {
        expect(s).not.toMatch(/[{}[\]]|undefined/);
        expect(s).toContain(widow.captain.name[lang]);
        // no name out of the sea's sixteen, and no empty quotes where one would have stood
        for (const n of BYNAMES(dict)) expect(s).not.toContain(n);
        expect(s).not.toMatch(/‘\s*’|“\s*”|,\s*,/);
      }
      // (the sentence of the price says the name was his before; the endings are the same sentences without the name)
      expect(own[0]).toContain(lang === 'ko' ? '진작부터' : 'long known');
      expect(own[0]).not.toContain(lang === 'ko' ? '부릅니다' : 'call the captain');
      expect(new Set(own.slice(1)).size).toBe(6);
      for (const s of own.slice(1)) { expect(s).toContain('13'); expect(s).toContain('31'); }
      // …and a captain the sea did name is told as before
      const name = dict['byname.' + wantedOf(plain)!.byname];
      for (const s of given) { expect(s).toContain(name); expect(s).toContain(plain.captain.name[lang]); }
      expect(given[0]).toContain(lang === 'ko' ? '부릅니다' : 'call the captain');
    }
    // every sentence there is with a name has its twin without one, in both tongues
    for (const dict of [ko, en]) {
      for (const k of Object.keys(dict).filter((x) => x === 'ev.wanted' || (x.startsWith('ev.wantedEnd.') && !x.endsWith('.own')))) {
        expect(dict[k]).toContain('{byname}');
        expect(dict[k + '.own'], k).toBeTruthy();
        expect(dict[k + '.own']).not.toContain('byname');
      }
    }
  });

  it('…and so does what the simulation itself tells when the tale ends', () => {
    const { w, widow } = sea();
    widow.stats.raidsWon = KEPT.raids;
    dailyInfamy(w);
    const rng = w.rng;
    fell(w, widow, 'storm');
    expect(w.rng).toBe(rng);
    const [end] = told(w, 'ev.wantedEnd');
    expect('byname' in end.data!).toBe(false);
    bindWorld(w);
    setLang('ko');
    const s = read(eventHtml(end));
    expect(s).toContain(`현상금이 걸린 해적 ${widow.captain.name.ko}`);
    expect(s).not.toMatch(/[{}[\]‘’]|undefined/);
  });

  it('his panel and the red pennant over his ship bear the name he has', () => {
    const { w, widow, plain } = sea();
    widow.stats.raidsWon = KEPT.raids;
    plain.stats.raidsWon = KEPT.raids;
    dailyInfamy(w);
    bindWorld(w);
    for (const lang of ['ko', 'en'] as const) {
      setLang(lang);
      const dict = lang === 'ko' ? ko : en;
      // (the first paragraph: the second says what a price changes, and speaks of red sails)
      const line = read(wantedHtml(widow).split('</p>')[0]);
      expect(line).not.toMatch(/[{}[\]]|undefined/);
      expect(line).toContain(lang === 'ko' ? `‘${widow.captain.name.ko}’` : `“${widow.captain.name.en}”`);
      for (const n of BYNAMES(dict)) expect(line).not.toContain(n);
      expect(read(inspectorHtml(w, { kind: 'ship', id: widow.id }, false))).toContain(line.trim().slice(0, 40));
      expect(read(wantedHtml(plain))).toContain(dict['byname.' + wantedOf(plain)!.byname]);
      // (the pennant: render/index.ts asks this, as main.ts hands it over)
      expect(wantedName(wantedOf(widow)!.byname, widow.captain.name)).toBe(widow.captain.name[lang]);
      expect(wantedName(wantedOf(plain)!.byname, plain.captain.name)).toBe(dict['byname.' + wantedOf(plain)!.byname]);
    }
  });

  it('a price that stood in an older save keeps the name it was given, epithet or not', () => {
    const { w, widow } = sea();
    widow.stats.raidsWon = KEPT.raids;
    dailyInfamy(w);
    const old = JSON.parse(serialize(w));
    old.version = 26;
    old.ships.find((s: Ship) => s.id === widow.id).pirate.wanted.byname = 3;
    const back = deserialize(JSON.stringify(old))!;
    expect(back.version).toBe(SAVE_VERSION);
    const mine = back.ships.find((s) => s.id === widow.id)!;
    expect(wantedOf(mine)).toEqual({ ...wantedOf(widow)!, byname: 3 });
    bindWorld(back);
    setLang('ko');
    expect(read(wantedHtml(mine))).toContain(`‘${ko['byname.3']}’`);
    expect(wantedName(3, mine.captain.name)).toBe(ko['byname.3']);
    fell(back, mine, 'captured', back.ships.find((s) => s.kind === 'warden')!);
    const [end] = told(back, 'ev.wantedEnd');
    expect(end.data).toMatchObject({ byname: 3 });
    expect(read(eventHtml(end))).toContain(`‘${ko['byname.3']}’ ${mine.captain.name.ko}`);
  });
});

/**
 * A sea old enough for masters to make way (the clock only), and a merchantman of the Free Sails whose old captain
 * comes ashore today, the way he does in the sea: by succession.ts.
 */
function ashore(seed = 11): { w: World; s: Ship; old: Ship['captain']; day: number } {
  const w = createWorld(seed);
  w.t = 24 * (KEPT_M.from + 3);
  for (const id of HOUSES) w.factions[id].master!.until = today(w) + 4000;
  const s = w.ships.find((x) => x.alive && x.kind === 'merchant' && !x.own && x.factionId === 'freesails' && x.state === 'docked')!;
  const old = s.captain;
  old.age = 71;
  old.since = 0;
  dailySuccession(w);
  expect(s.captain).not.toBe(old);
  return { w, s, old, day: today(w) };
}
/** …and the house's master makes way for him */
function seated(seed = 11) {
  const o = ashore(seed);
  o.w.t += 24 * 30;
  o.w.factions.freesails.master!.until = today(o.w);
  dailyMasters(o.w);
  return o;
}

describe('the master of a house and the ship he commanded', () => {
  it('the house notes the ship herself, and the master it makes of her old captain is tied to her and to the day he came ashore', () => {
    const { w, s, old, day } = ashore();
    expect(w.factions.freesails.elders).toEqual([expect.objectContaining({ name: old.name, ship: s.name, shipId: s.id, day })]);
    expect(ledAfter(w, s.id, day)).toBeUndefined();
    w.t += 24 * 30;
    w.factions.freesails.master!.until = today(w);
    const rng = w.rng;
    dailyMasters(w);
    expect(w.rng).toBe(rng);
    const m = masterOf(w, 'freesails')!;
    expect(m).toMatchObject({ name: old.name, ship: s.name, shipId: s.id, ashore: day });
    expect(ledAfter(w, s.id, day)).toEqual({ house: 'freesails', now: true });
    // (the ship and the day, never the name)
    expect(ledAfter(w, s.id, day + 1)).toBeUndefined();
    expect(ledAfter(w, 'no-such-ship', day)).toBeUndefined();
    // a master from the counting-house has no ship
    for (const id of HOUSES) if (id !== 'freesails') { expect(masterOf(w, id)!.shipId).toBeUndefined(); expect(masterOf(w, id)!.ashore).toBeUndefined(); }
    // …and when he in turn makes way the house remembers whence he came
    w.t += 24 * 400;
    m.until = today(w);
    dailyMasters(w);
    expect(masterOf(w, 'freesails')).not.toBe(m);
    expect(pastMasters(w, 'freesails').at(-1)).toMatchObject({ name: old.name, shipId: s.id, ashore: day });
    expect(ledAfter(w, s.id, day)).toEqual({ house: 'freesails', now: false });
  });

  it('the house’s panel: her name can be pressed while she is afloat, says whose she is now if she was sold, and is plain words once she is gone', () => {
    const { w, s } = seated();
    bindWorld(w);
    const link = `data-sel="ship:${s.id}"`;
    const whence = (html: string) => /<div class="master-id">(.*?)<\/div>/.exec(html)![1];
    for (const lang of ['ko', 'en'] as const) {
      setLang(lang);
      const mine = whence(masterHtml(w, 'freesails'));
      expect(mine).toContain(link);
      expect(read(mine)).toContain(s.name[lang]);
      expect(read(mine)).toContain(lang === 'ko' ? '몰다 뭍에 오른 선장' : 'once captain of');
      expect(read(mine)).not.toMatch(/[{}[\]]|undefined/);
      expect(read(mine)).not.toContain(lang === 'ko' ? '지금' : 'now a ship');
      // (nobody else's master is tied to a ship)
      for (const id of HOUSES) if (id !== 'freesails') expect(whence(masterHtml(w, id))).not.toContain('data-sel="ship:');
    }
    // sold with her charter: she flies another house's colours
    s.factionId = 'saffron';
    s.boughtFrom = { house: 'freesails', day: today(w) };
    setLang('ko');
    let mine = whence(masterHtml(w, 'freesails'));
    expect(mine).toContain(link);
    expect(mine).toContain('data-sel="faction:saffron"');
    expect(read(mine)).toMatch(/몰다 뭍에 오른 선장 \(그 배는 지금 .+의 배\)/);
    expect(read(mine)).not.toMatch(/[{}[\]]/);
    setLang('en');
    expect(read(whence(masterHtml(w, 'freesails')))).toMatch(/once captain of .+ \(now a ship of .+\)/);
    // sunk: her name, and nothing to press
    s.alive = false;
    for (const lang of ['ko', 'en'] as const) {
      setLang(lang);
      mine = whence(masterHtml(w, 'freesails'));
      expect(mine).not.toContain('data-sel="ship:');
      expect(read(mine)).toContain(s.name[lang]);
      expect(read(mine)).not.toContain(lang === 'ko' ? '지금' : 'now a ship');
    }
  });

  it('the ship’s list of captains marks the one who went on to lead a house — him, and not a namesake', () => {
    const { w, s, old, day } = seated();
    // (a captain of the same name who came ashore from her years before: the mark is not his)
    s.former!.unshift({ name: old.name, title: old.title, from: 2, to: 90, age: 66, how: 'retired', port: 'tidewick' });
    // (…nor that of one a mutiny put ashore on the very day)
    s.former!.push({ name: { en: 'Short Stay', ko: '잠깐 선장' }, title: old.title, from: day, to: day, age: 30, how: 'mutiny' });
    bindWorld(w);
    const rows = (html: string) => [...html.matchAll(/<li>(.*?)<\/li>/g)].map((x) => x[1]);
    setLang('ko');
    let list = rows(formerHtml(s, w));
    expect(list).toHaveLength(3);
    const marked = list.filter((r) => r.includes('class="led"'));
    expect(marked).toHaveLength(1);
    expect(marked[0]).toContain(`${today(w) - 30 + 1}일째`);
    expect(read(marked[0])).toMatch(/\(지금 .+의 상단주\)/);
    expect(marked[0]).toContain('data-sel="faction:freesails"');
    expect(read(formerHtml(s, w))).not.toMatch(/[{}[\]]|undefined/);
    expect(inspectorHtml(w, { kind: 'ship', id: s.id }, false)).toContain('class="led"');
    setLang('en');
    expect(read(formerHtml(s, w))).toMatch(/\(now master of .+\)/);
    // once he has made way in turn he is "later master", for as long as the house remembers him
    w.t += 24 * 400;
    masterOf(w, 'freesails')!.until = today(w);
    dailyMasters(w);
    list = rows(formerHtml(s, w)).filter((r) => r.includes('class="led"'));
    expect(list).toHaveLength(1);
    expect(read(list[0])).toMatch(/\(later master of .+\)/);
    setLang('ko');
    expect(read(formerHtml(s, w))).toMatch(/\(뒤에 .+의 상단주\)/);
    // a ship none of whose captains led a house says nothing of the kind (and the list without a world is as it was)
    const other = w.ships.find((x) => x.alive && x !== s && x.kind === 'merchant')!;
    other.former = [{ name: old.name, title: old.title, from: 2, to: day, age: 66, how: 'retired', port: 'tidewick' }];
    expect(formerHtml(other, w)).not.toContain('class="led"');
    expect(formerHtml(s)).not.toContain('class="led"');
    // the screen only reads
    const before = serialize(w);
    formerHtml(s, w); masterHtml(w, 'freesails'); inspectorHtml(w, { kind: 'ship', id: s.id }, false);
    expect(serialize(w)).toBe(before);
  });
});

describe('a world from before masters kept their ship’s id (26 → 27)', () => {
  /** the world as version 26 wrote it: a ship's name and nothing else */
  const older = (w: World, mend?: (o: World) => void) => {
    const o = JSON.parse(serialize(w)) as World;
    o.version = 26;
    for (const id of Object.keys(o.factions)) {
      const fs = o.factions[id];
      if (fs.master) { delete fs.master.shipId; delete fs.master.ashore; }
      for (const e of fs.elders ?? []) delete e.shipId;
      for (const p of fs.past ?? []) { delete p.shipId; delete p.ashore; }
    }
    mend?.(o);
    return JSON.stringify(o);
  };

  it('opens, and ties a master and an old captain to the ship where her list says for certain who they were', () => {
    const { w, s, old, day } = seated();
    // (another captain of hers comes ashore, and waits in the house's mind)
    const next = s.captain;
    next.age = 71;
    next.since = day;
    w.t += 24 * SUCCESSION.serve;
    dailySuccession(w);
    expect(w.factions.freesails.elders!.at(-1)).toMatchObject({ name: next.name, shipId: s.id });
    const rng = w.rng;
    const back = deserialize(older(w))!;
    expect(back.version).toBe(SAVE_VERSION);
    expect(back.rng).toBe(rng);
    expect(masterOf(back, 'freesails')).toMatchObject({ name: old.name, shipId: s.id, ashore: day });
    expect(back.factions.freesails.elders!.at(-1)).toMatchObject({ name: next.name, shipId: s.id });
    expect(ledAfter(back, s.id, day)).toEqual({ house: 'freesails', now: true });
    // …and everything else is as it was written
    expect(JSON.parse(serialize(back))).toEqual(JSON.parse(serialize(w)));
    bindWorld(back);
    setLang('ko');
    expect(masterHtml(back, 'freesails')).toContain(`data-sel="ship:${s.id}"`);
  });

  it('…and leaves the ship’s name in plain words wherever it is not certain', () => {
    const { w, s, old, day } = seated();
    const untied = (mend: (o: World) => void) => {
      const back = deserialize(older(w, mend))!;
      const m = masterOf(back, 'freesails')!;
      expect(m.ship).toEqual(s.name);
      expect(m.shipId).toBeUndefined();
      expect(m.ashore).toBeUndefined();
      expect(ledAfter(back, s.id, day)).toBeUndefined();
      bindWorld(back);
      setLang('ko');
      const html = masterHtml(back, 'freesails');
      expect(/<div class="master-id">(.*?)<\/div>/.exec(html)![1]).not.toContain('data-sel="ship:');
      expect(read(html)).toContain(s.name.ko);
      return back;
    };
    const ship = (o: World) => o.ships.find((x) => x.id === s.id)!;
    // she is gone
    untied((o) => { ship(o).alive = false; });
    // two captains of that name came ashore from her
    untied((o) => { ship(o).former!.unshift({ name: old.name, title: old.title, from: 1, to: 50, age: 64, how: 'retired', port: 'tidewick' }); });
    // her list has forgotten him
    untied((o) => { ship(o).former = []; });
    // he was put ashore by a mutiny on a ship of that name, which is not how a master comes ashore
    untied((o) => { ship(o).former![0].how = 'mutiny'; });
    // two ships afloat bear the name, and both lists know such a captain
    untied((o) => { const twin = o.ships.find((x) => x.alive && x.id !== s.id && x.kind === 'merchant')!; twin.name = s.name; twin.former = [...ship(o).former!]; });
    // an old captain in the house's mind whose day is not the day her list has
    const { w: v, s: t } = ashore();
    const back = deserialize(older(v, (o) => { o.factions.freesails.elders![0].day -= 1; }))!;
    expect(back.factions.freesails.elders![0].shipId).toBeUndefined();
    expect(deserialize(older(v))!.factions.freesails.elders![0].shipId).toBe(t.id);
  });
});

describe('the living do not share a name', () => {
  it('a name is the next free one along its list, and the one the dice gave when none is free', () => {
    const make = (i: number): LText => ({ en: `A ${i}`, ko: `가 ${i}` });
    expect(freeName(new Set(), 2, 5, make)).toEqual(make(2));
    expect(freeName(new Set(['A 2']), 2, 5, make)).toEqual(make(3));
    // (either tongue)
    expect(freeName(new Set(['A 2', '가 3']), 2, 5, make)).toEqual(make(4));
    expect(freeName(new Set(['A 2', 'A 3', 'A 4']), 2, 5, make)).toEqual(make(0));
    expect(freeName(new Set(['A 0', 'A 1', 'A 2', 'A 3', 'A 4']), 2, 5, make)).toEqual(make(2));
    expect(freeName(new Set(['A 2']), 2, 5, make, (i) => i === 3)).toEqual(make(4));
    NAMES.apart = false;
    expect(freeName(new Set(['A 2']), 2, 5, make)).toEqual(make(2));
  });

  it('a new captain whose name the dice gave to somebody living takes the next family name — and not a die is thrown or skipped for it', () => {
    for (const kind of ['merchant', 'warden', 'pirate'] as const) {
      let tried = 0;
      for (let seed = 1; seed <= 12; seed++) {
        const base = createWorld(seed);
        const a = copy(base);
        const first = makeCaptain(a, kind, {});
        expect(livingNames(base).has(first.name.en)).toBe(false);
        // the same world, but somebody afloat bears that very name already
        const b = copy(base);
        b.ships.find((s) => s.alive && s.kind === 'merchant')!.captain.name = { ...first.name };
        const second = makeCaptain(b, kind, {});
        expect(second.name.en).not.toBe(first.name.en);
        expect(second.name.ko).not.toBe(first.name.ko);
        expect(livingNames(b).has(second.name.en)).toBe(false);
        // the dice, and everything else they made of him, are the same
        expect(b.rng).toBe(a.rng);
        expect({ ...second, name: 0 }).toEqual({ ...first, name: 0 });
        // he keeps his given name; the family name (a pirate's epithet) is the next along
        // he keeps his given name; the family name (a pirate's epithet) is the next along that nobody of that
        // given name bears
        const ep = epithetOf(first.name);
        const given = first.name.en.split(' ')[0];
        const list = ep ? PIRATE_EPITHETS : FAMILY_NAMES;
        const at = ep ? PIRATE_EPITHETS.indexOf(ep) : FAMILY_NAMES.findIndex((f) => `${given} ${f.en}` === first.name.en);
        expect(at).toBeGreaterThanOrEqual(0);
        let next = (at + 1) % list.length;
        while (livingNames(base).has(`${given} ${list[next].en}`)) next = (next + 1) % list.length;
        expect(second.name.en).toBe(`${given} ${list[next].en}`);
        expect(!!epithetOf(second.name)).toBe(!!ep);
        // …and a master or an old captain ashore is somebody living too
        const c = copy(base);
        c.factions.saffron.master!.name = { ...first.name };
        c.factions.compact.elders = [{ name: { ...second.name }, seed: 1, age: 66, day: 0, drive: 0.5, ship: { en: 'The First', ko: '첫째호' } }];
        const third = makeCaptain(c, kind, {});
        expect([first.name.en, second.name.en]).not.toContain(third.name.en);
        expect(c.rng).toBe(a.rng);
        // a ship that is gone leaves her captain's name free
        const d = copy(base);
        const gone = d.ships.find((s) => s.alive && s.kind === 'merchant')!;
        gone.captain.name = { ...first.name };
        gone.alive = false;
        expect(makeCaptain(d, kind, {}).name).toEqual(first.name);
        tried++;
      }
      expect(tried).toBe(12);
    }
  });

  it('a master from the counting-house keeps clear of the living as well, and is otherwise who the seed says', () => {
    const a = createWorld(7);
    for (const id of HOUSES) {
      const was = masterOf(a, id)!;
      const b = createWorld(7);
      for (const h of HOUSES) delete b.factions[h].master;
      b.ships.find((s) => s.alive && s.kind === 'warden')!.captain.name = { ...was.name };
      const rng = b.rng;
      seatMasters(b);
      expect(b.rng).toBe(rng);
      const m = masterOf(b, id)!;
      expect(m.name.en).not.toBe(was.name.en);
      expect(m.name.en.split(' ')[0]).toBe(was.name.en.split(' ')[0]);
      expect({ ...m, name: 0 }).toEqual({ ...was, name: 0 });
      for (const h of HOUSES) if (h !== id) expect(masterOf(b, h)).toEqual(masterOf(a, h));
      expect(shared(living(b))).toEqual([]);
    }
  });

  it('a mate of the old captain’s kin keeps the family’s name: it is his given name that moves', () => {
    SUCCESSION.kin = 1;
    const setup = () => {
      const w = createWorld(11);
      w.t = 24 * 200;
      const s = w.ships.find((x) => x.alive && x.kind === 'merchant' && !x.own && x.state === 'docked')!;
      s.captain.age = 71;
      s.captain.since = 0;
      return { w, s, old: s.captain };
    };
    const a = setup();
    dailySuccession(a.w);
    const heir = a.s.captain.name;
    const fam = (n: LText) => n.en.slice(n.en.indexOf(' ') + 1);
    expect(fam(heir)).toBe(fam(a.old.name));
    expect(heir.en).not.toBe(a.old.name.en);
    // the same sea, but a cousin of that very name already commands another ship
    const b = setup();
    b.w.ships.find((x) => x.alive && x !== b.s && x.kind === 'merchant')!.captain.name = { ...heir };
    dailySuccession(b.w);
    const other = b.s.captain.name;
    expect(other.en).not.toBe(heir.en);
    expect(fam(other)).toBe(fam(heir));
    expect(other.en).not.toBe(b.old.name.en);
    expect(b.w.rng).toBe(a.w.rng);
    expect({ ...b.s.captain, name: 0 }).toEqual({ ...a.s.captain, name: 0 });
    expect(told(b.w, 'ev.retire')[0].data).toMatchObject({ kin: 1, heir: other.en, heirKo: other.ko });
    expect(shared(living(b.w))).toEqual([]);
  });

  it('over a long sea nobody living shares a full name — and the sea is die for die the sea whose people may', () => {
    const DAYS = 700;
    const run = (apart: boolean) => {
      NAMES.apart = apart;
      const w = createWorld(5);
      const twins = new Set<string>();
      let captains = 0;
      const seen = new Set<Ship['captain']>();
      for (let d = 0; d < DAYS; d++) {
        advance(w, 24);
        for (const n of shared(living(w))) twins.add(n);
        for (const s of w.ships) if (!seen.has(s.captain)) { seen.add(s.captain); captains++; }
      }
      return { w, twins, captains };
    };
    const on = run(true);
    const off = run(false);
    expect([...on.twins]).toEqual([]);
    // (the sea this is for: left to the dice, this one has namesakes — or the test would show nothing)
    expect(off.twins.size).toBeGreaterThan(0);
    expect(on.captains).toBe(off.captains);
    expect(on.captains).toBeGreaterThan(150);
    // the dice: as many thrown, and every number in the two worlds the same once the names are taken out
    expect(on.w.rng).toBe(off.w.rng);
    expect(on.w.nextId).toBe(off.w.nextId);
    const NAMED = new Set(['name', 'captain', 'captainKo', 'old', 'oldKo', 'heir', 'heirKo', 'kin']);
    let dropped = 0;
    const bare = (w: World) => JSON.stringify(JSON.parse(serialize(w)), (k, v) => {
      if (k === 'captain' && v && typeof v === 'object' && 'traits' in v) return { ...v, name: 0 };
      if (NAMED.has(k) && (typeof v === 'string' || typeof v === 'number' || (v && typeof v === 'object' && 'ko' in v && Object.keys(v).length === 2))) { dropped++; return 0; }
      return v;
    });
    const a = bare(on.w), b = bare(off.w);
    expect(dropped).toBeGreaterThan(0);
    expect(a).toBe(b);
    expect(serialize(on.w)).not.toBe(serialize(off.w));
  }, 300_000);
});

describe('the news', () => {
  it('tells of it, in both tongues, by the panels’ own names', () => {
    const item = NEWS.find((n) => n.id === 'names')!;
    expect(item.n).toBe(44);
    for (const dict of [ko, en]) {
      expect(dict['news.names']).toBeTruthy();
      for (const k of Object.keys(item.say ?? {})) { expect(dict['news.names.how']).toContain(`{${k}}`); expect(dict[item.say![k]]).toBeTruthy(); }
    }
  });
});
