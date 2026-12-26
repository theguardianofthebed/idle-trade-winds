// Captains grow old, and the mate takes the helm (2026-12-26 third turn, src/sim/succession.ts). Measured before it
// was written: on an old sea a captain changed by mutiny and by nothing else, and a captain "aged 47" on the first
// day was aged 47 thirty years on. Now the captains of the houses' merchantmen and of the wardens grow a year older
// every year at the helm and, in their sixties, hand the ship to the mate in some harbour.
// (What it comes to over 3,000 days is measured by scripts/heircheck.ts: too long a run for a test.)
import { readFileSync, readdirSync } from 'node:fs';
import { join } from 'node:path';
import { afterEach, describe, expect, it } from 'vitest';
import { deserialize, serialize } from '../src/sim/save';
import { advance } from '../src/sim/sim';
import { SUCCESSION, ashoreAt, dailySuccession, due, handOver, helmSince, today, yearsAtHelm } from '../src/sim/succession';
import { SAVE_VERSION, createWorld, makeCaptain } from '../src/sim/world';
import { bindWorld, eventHtml, setLang } from '../src/ui/i18n';
import { formerHtml, helmLine, inspectorHtml } from '../src/ui/inspector';
import { en } from '../src/ui/lang/en';
import { ko } from '../src/ui/lang/ko';
import { NEWS } from '../src/ui/news';
import { grantShip } from '../scripts/grant';
import type { Ship, Traits, World } from '../src/sim/types';

const KEPT = { ...SUCCESSION, mate: [...SUCCESSION.mate] as [number, number] };
afterEach(() => { Object.assign(SUCCESSION, KEPT, { mate: [...KEPT.mate] }); });

const read = (html: string) => html.replace(/<[^>]+>/g, ' ').replace(/\s+/g, ' ');
const told = (w: World, type: string) => w.chronicle.filter((e) => e.type === type);
const YEAR = KEPT.year;

/** a sea some years old (the clock only: nothing has sailed), and a house's merchantman lying in harbour, in funds */
function oldSea(seed = 11, years = 3): { w: World; s: Ship } {
  const w = createWorld(seed);
  w.t = 24 * YEAR * years;
  const s = w.ships.find((x) => x.kind === 'merchant' && !x.own && x.state === 'docked' && !!x.portId)!;
  s.gold = 500;
  s.debt = 0;
  return { w, s };
}
/** nobody on this sea is anywhere near coming ashore */
const allYoung = (w: World) => { for (const x of w.ships) x.captain.age = 30; };
/** this captain's time has come */
const grownOld = (s: Ship) => { s.captain.age = Math.ceil(ashoreAt(s.captain)) + 1; };

describe('a captain grows old', () => {
  it('a year older for each year at the helm, on the day he took it', () => {
    const { w, s } = oldSea(11, 0);
    allYoung(w);
    for (let d = 1; d <= YEAR * 2 + 3; d++) {
      w.t = 24 * d;
      dailySuccession(w);
      expect(s.captain.age).toBe(30 + Math.floor(d / YEAR));
    }
    expect(yearsAtHelm(w, s)).toBe(2);
  });

  it('pirates and wardens age too; the captain of one of the player’s own ships does not', () => {
    const { w } = oldSea(11, 0);
    allYoung(w);
    const mine = grantShip(w, 'tidewick')!;
    mine.captain.age = 30;
    w.t = 24 * YEAR;
    dailySuccession(w);
    expect(w.ships.find((x) => x.kind === 'pirate')!.captain.age).toBe(31);
    expect(w.ships.find((x) => x.kind === 'warden')!.captain.age).toBe(31);
    expect(mine.captain.age).toBe(30);
  });

  it('each captain means to come ashore at an age of his own, in his sixties', () => {
    const w = createWorld(5);
    const at = w.ships.map((x) => ashoreAt(x.captain));
    for (const a of at) { expect(a).toBeGreaterThanOrEqual(KEPT.from); expect(a).toBeLessThan(KEPT.from + KEPT.span); }
    expect(new Set(at.map((a) => a.toFixed(2))).size).toBeGreaterThan(at.length / 2);
  });
});

describe('the mate takes the helm', () => {
  it('an old captain whose ship lies in harbour comes ashore: a younger captain, half the old one’s temper, the ship untouched', () => {
    const { w, s } = oldSea();
    allYoung(w);
    grownOld(s);
    const old = JSON.parse(JSON.stringify(s.captain));
    // (it is the very day he took her, three years on: he is a year older this morning)
    const before = JSON.stringify({ ...s, captain: 0, former: 0, log: 0 });
    expect(due(w, s)).toBe(true);
    dailySuccession(w);
    expect(s.captain.name).not.toEqual(old.name);
    expect(s.captain.age).toBeGreaterThanOrEqual(KEPT.mate[0]);
    expect(s.captain.age).toBeLessThanOrEqual(KEPT.mate[1]);
    expect(s.captain.since).toBe(today(w));
    expect(s.captain.title).toEqual(old.title);
    // (half of each trait is the old captain's: what is left over is half of some trait between 0 and 1)
    for (const k of Object.keys(s.captain.traits) as (keyof Traits)[]) {
      const rest = s.captain.traits[k] - old.traits[k] * KEPT.keep;
      expect(rest).toBeGreaterThanOrEqual(0);
      expect(rest).toBeLessThanOrEqual(1 - KEPT.keep);
    }
    // not her hull, hold, purse, crew or spirits, nor what she has learned
    expect(JSON.stringify({ ...s, captain: 0, former: 0, log: 0 })).toBe(before);
    // the ship remembers him, and the chronicle tells it once
    expect(s.former).toEqual([{ name: old.name, title: old.title, from: 0, to: today(w), age: old.age + 1, how: 'retired', port: s.portId }]);
    const evs = told(w, 'ev.retire');
    expect(evs).toHaveLength(1);
    expect(evs[0].ships).toEqual([s.id]);
    expect(evs[0].portId).toBe(s.portId);
    expect(evs[0].data).toMatchObject({ old: old.name.en, oldKo: old.name.ko, heir: s.captain.name.en, heirKo: s.captain.name.ko, age: old.age + 1, years: 3 });
    expect(due(w, s)).toBe(false);
    dailySuccession(w);
    expect(told(w, 'ev.retire')).toHaveLength(1);
  });

  it('he waits for harbour, and squares his accounts first', () => {
    for (const hinder of [(s: Ship) => { s.state = 'sailing'; }, (s: Ship) => { s.gold = -5; }, (s: Ship) => { s.debt = 40; }]) {
      const { w, s } = oldSea();
      allYoung(w);
      grownOld(s);
      const name = s.captain.name;
      hinder(s);
      const rng = w.rng;
      dailySuccession(w);
      expect(s.captain.name).toBe(name);
      expect(w.rng).toBe(rng);
      // …and goes the day nothing stands in the way
      s.state = 'docked'; s.gold = 500; s.debt = 0;
      dailySuccession(w);
      expect(s.captain.name).not.toBe(name);
    }
  });

  it('not before he has had the ship a while; never a pirate; never a ship of the player’s', () => {
    const { w, s } = oldSea();
    allYoung(w);
    grownOld(s);
    s.captain.since = today(w) - (KEPT.serve - 1);
    expect(due(w, s)).toBe(false);
    s.captain.since = today(w) - KEPT.serve;
    expect(due(w, s)).toBe(true);

    const pirate = w.ships.find((x) => x.kind === 'pirate')!;
    grownOld(pirate);
    pirate.state = 'docked';
    expect(due(w, pirate)).toBe(false);

    const mine = grantShip(w, 'tidewick')!;
    mine.captain.since = 0;
    grownOld(mine);
    mine.gold = 500;
    expect(due(w, mine)).toBe(false);
    const name = mine.captain.name;
    s.state = 'sailing';
    dailySuccession(w);
    expect(mine.captain.name).toBe(name);
    expect(mine.former).toBeUndefined();
  });

  it('a warden-captain retires as well', () => {
    const { w } = oldSea();
    allYoung(w);
    const warden = w.ships.find((x) => x.kind === 'warden')!;
    grownOld(warden);
    warden.state = 'docked';
    warden.portId ??= warden.homePortId;
    const name = warden.captain.name;
    dailySuccession(w);
    expect(warden.captain.name).not.toBe(name);
    expect(warden.former).toHaveLength(1);
  });

  it('now and then the mate is the captain’s own kin, and bears the family name', () => {
    SUCCESSION.kin = 1;
    let kin = 0;
    for (const seed of [3, 5, 7, 11]) {
      const { w, s } = oldSea(seed);
      allYoung(w);
      grownOld(s);
      const old = s.captain.name;
      dailySuccession(w);
      const ev = told(w, 'ev.retire')[0];
      if (!ev.data.kin) continue; // (a mate of the same given name is not called kin: he would bear the very same name)
      kin++;
      expect(s.captain.name.en.split(' ').slice(1).join(' ')).toBe(old.en.split(' ').slice(1).join(' '));
      expect(s.captain.name.ko.split(' ').slice(1).join(' ')).toBe(old.ko.split(' ').slice(1).join(' '));
      expect(s.captain.name.en).not.toBe(old.en);
    }
    expect(kin).toBeGreaterThan(0);
    SUCCESSION.kin = 0;
    const { w, s } = oldSea(13);
    allYoung(w);
    grownOld(s);
    dailySuccession(w);
    expect(told(w, 'ev.retire')[0].data.kin).toBe(0);
  });

  it('a ship remembers only her last few captains', () => {
    const { w, s } = oldSea();
    for (let i = 0; i < KEPT.kept + 3; i++) {
      w.t += 24;
      handOver(w, s, makeCaptain(w, 'merchant', {}), i % 2 ? 'mutiny' : 'retired', i % 2 ? undefined : 'tidewick');
    }
    expect(s.former).toHaveLength(KEPT.kept);
    expect(s.former![s.former!.length - 1].to).toBe(today(w));
  });
});

describe('what it leaves alone', () => {
  it('switched off, nobody ages, nobody retires and no die is thrown', () => {
    SUCCESSION.year = 0;
    const { w, s } = oldSea();
    grownOld(s);
    const was = serialize(w);
    dailySuccession(w);
    expect(serialize(w)).toBe(was);
    expect(due(w, s)).toBe(false);
    expect(helmLine(w, s)).toBe('');
  });

  it('a day on which nobody comes ashore throws no die', () => {
    const { w } = oldSea();
    allYoung(w);
    const rng = w.rng;
    dailySuccession(w);
    expect(w.rng).toBe(rng);
    expect(told(w, 'ev.retire')).toHaveLength(0);
  });

  it('a young sea is die for die the sea without: nothing happens before a captain has had his ship a year', () => {
    const days = KEPT.serve - 1;
    const on = createWorld(7);
    advance(on, 24 * days);
    SUCCESSION.year = 0;
    const off = createWorld(7);
    advance(off, 24 * days);
    expect(serialize(on)).toBe(serialize(off));
  }, 60000);

  it('the day’s end does it: on a sea left to itself captains grow a year older, and an old one comes ashore', () => {
    const w = createWorld(7);
    const old = w.ships.filter((x) => x.kind === 'merchant').slice(0, 3);
    for (const x of old) x.captain.age = 72;
    const young = w.ships.filter((x) => x.kind === 'merchant' && !old.includes(x)).map((x) => ({ id: x.id, age: x.captain.age, name: x.captain.name.en }));
    advance(w, 24 * (KEPT.serve + 40));
    // (a ship may sink or go under in four months: at least one of the three has handed over, and each that has says so)
    const gone = old.filter((x) => x.former?.some((f) => f.how === 'retired'));
    expect(gone.length).toBeGreaterThan(0);
    for (const x of gone) expect(told(w, 'ev.retire').some((e) => e.ships?.[0] === x.id)).toBe(true);
    const same = young.map((y) => ({ y, s: w.ships.find((x) => x.id === y.id)! })).filter(({ y, s }) => !!s && s.alive && s.captain.name.en === y.name);
    expect(same.length).toBeGreaterThan(5);
    for (const { y, s } of same) expect(s.captain.age).toBe(y.age + 1);
  }, 60000);

  it('the player’s captains are as they were after a year and more of sea, old as they may be', () => {
    const w = createWorld(7);
    const mine = grantShip(w, 'tidewick')!;
    mine.captain.age = 75;
    const name = mine.captain.name;
    advance(w, 24 * (YEAR + 10));
    const s = w.ships.find((x) => x.id === mine.id)!;
    // (a mutiny may still put a captain of the player's ashore, as it always could: years do not)
    expect(s.former?.some((f) => f.how === 'retired') ?? false).toBe(false);
    expect(told(w, 'ev.retire').some((e) => e.ships?.includes(s.id))).toBe(false);
    if (!s.former?.length) {
      expect(s.captain.name).toEqual(name);
      expect(s.captain.age).toBe(75);
    }
  }, 60000);

  it('`s.captain` is replaced in one place, and no other file of the simulation reads the list or the day', () => {
    const dir = join(__dirname, '..', 'src', 'sim');
    for (const f of readdirSync(dir)) {
      if (!f.endsWith('.ts') || f === 'succession.ts') continue;
      const code = readFileSync(join(dir, f), 'utf8').split('\n').filter((l) => !/^\s*(\/\/|\*|\/\*)/.test(l)).join('\n');
      expect(/\.captain\s*=[^=]/.test(code), `${f} replaces a captain`).toBe(false);
      expect(/\.former\b/.test(code), `${f} reads the list of former captains`).toBe(false);
      // (save.ts gives the captains of an old world their day; types.ts names the field)
      if (f !== 'save.ts') expect(/captain\.since\b/.test(code), `${f} reads the day a captain took the helm`).toBe(false);
    }
  });
});

describe('an old world, and the words', () => {
  it('a world saved before captains kept their day opens: each has had his ship since she was launched', () => {
    const w = createWorld(11);
    advance(w, 24 * 3);
    const raw = JSON.parse(serialize(w));
    raw.version = 23;
    for (const s of raw.ships) delete s.captain.since;
    const back = deserialize(JSON.stringify(raw))!;
    expect(back.version).toBe(SAVE_VERSION);
    for (const s of back.ships) expect(s.captain.since).toBe(Math.floor(s.bornT / 24 + 1e-6));
  });

  it('…and has grown older with her, but an old world’s captains are not all brought ashore on one morning', () => {
    const w = createWorld(11);
    const raw = JSON.parse(serialize(w));
    raw.version = 23;
    raw.t = 24 * YEAR * 30;
    const was = new Map<string, number>(raw.ships.map((s: Ship) => [s.id, s.captain.age]));
    for (const s of raw.ships) delete s.captain.since;
    const back = deserialize(JSON.stringify(raw))!;
    let older = 0;
    for (const s of back.ships) {
      expect(s.captain.age).toBeGreaterThanOrEqual(was.get(s.id)!);
      if (s.captain.age > was.get(s.id)!) older++;
      // (nobody who was not already of an age to go is of an age to go this morning)
      if (was.get(s.id)! < KEPT.from) expect(due(back, s), s.id).toBe(false);
    }
    expect(older).toBeGreaterThan(back.ships.length / 2);
    for (const s of back.ships) expect(helmSince(s)).toBe(s.captain.since);
    advance(back, 24);
  });

  it('the chronicle tells it in both tongues, with every blank filled', () => {
    for (const kinFirst of [1, 0]) {
      SUCCESSION.kin = kinFirst;
      const { w, s } = oldSea(kinFirst ? 3 : 11, kinFirst ? 1 : 3);
      allYoung(w);
      grownOld(s);
      dailySuccession(w);
      const ev = told(w, 'ev.retire')[0];
      bindWorld(w);
      for (const lang of ['ko', 'en'] as const) {
        setLang(lang);
        const line = read(eventHtml(ev));
        expect(line).not.toMatch(/[{}[\]]/);
        expect(line).toContain(lang === 'ko' ? String(ev.data.heirKo) : String(ev.data.heir));
        expect(line).toContain(lang === 'ko' ? String(ev.data.oldKo) : String(ev.data.old));
        if (ev.data.years === 1) expect(line).not.toMatch(/\b1 years\b/);
      }
    }
    for (const k of ['ev.retire', 'ev.retire.one', 'ev.retire.kin', 'ev.retire.kin.one', 'insp.helm', 'insp.helm.one', 'insp.helm.new', 'insp.former', 'insp.former.retired', 'insp.former.mutiny', 'insp.former.note', 'insp.ashoreSoon', 'news.heir', 'news.heir.how']) {
      expect(ko[k], k).toBeTruthy();
      expect(en[k], k).toBeTruthy();
    }
    setLang('ko');
  });

  it('the ship’s window says how long the captain has had her, that his time has come, and who came before', () => {
    const { w, s } = oldSea();
    allYoung(w);
    bindWorld(w);
    for (const lang of ['ko', 'en'] as const) {
      setLang(lang);
      expect(read(inspectorHtml(w, { kind: 'ship', id: s.id }, false))).toContain(lang === 'ko' ? '이 배를 몬 지 3년' : '3 years at this helm');
      expect(read(inspectorHtml(w, { kind: 'ship', id: s.id }, false))).not.toContain(read((lang === 'ko' ? ko : en)['insp.former']));
    }
    grownOld(s);
    setLang('ko');
    expect(read(inspectorHtml(w, { kind: 'ship', id: s.id }, false))).toContain('뭍에 오를 때가 됐습니다');
    const old = s.captain;
    dailySuccession(w);
    for (const lang of ['ko', 'en'] as const) {
      setLang(lang);
      const page = read(inspectorHtml(w, { kind: 'ship', id: s.id }, false));
      expect(page).toContain(lang === 'ko' ? '키를 잡은 지 한 해가 안 됨' : 'less than a year at this helm');
      expect(page).toContain(read((lang === 'ko' ? ko : en)['insp.former']));
      expect(page).toContain(lang === 'ko' ? old.name.ko : old.name.en);
      expect(read(formerHtml(s))).not.toMatch(/[{}[\]]/);
      expect(read(formerHtml(s))).toContain(read((lang === 'ko' ? ko : en)['insp.former.note']));
      expect(page).not.toContain('뭍에 오를 때가 됐습니다');
    }
    // (a captain put in by a mutiny is no mate: the line about what a mate takes over is not said of him)
    handOver(w, s, makeCaptain(w, 'merchant', {}), 'mutiny');
    setLang('ko');
    expect(read(formerHtml(s))).not.toContain(read(ko['insp.former.note']));
    expect(read(formerHtml(s))).toContain('반란으로 쫓겨남');
  });

  it('the game says what is new', () => {
    const at = NEWS.findIndex((x) => x.id === 'heir');
    expect(at).toBeGreaterThan(0);
    expect(NEWS[at].n).toBe(NEWS[at - 1].n + 1);
  });
});
