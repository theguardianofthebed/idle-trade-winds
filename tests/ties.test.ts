// News of the sea that is close to the player's own ships says so (2026-12-29, src/ui/ties.ts): a fire in a ship's
// home port, the fate of a pirate that set upon them, the business of the house whose flag they fly. And the run a
// ship mostly sailed, on the card for one who was away.
import { describe, expect, it } from 'vitest';
import { emit } from '../src/sim/chronicle';
import { OWN_FACTION, PORT } from '../src/sim/data';
import { houseHomes, joinHouse } from '../src/sim/flag';
import { retireOwn, sponsor } from '../src/sim/fleet';
import { LOGBOOK } from '../src/sim/logbook';
import { patronStep } from '../src/sim/patron';
import { serialize } from '../src/sim/save';
import { advance } from '../src/sim/sim';
import { createWorld } from '../src/sim/world';
import type { ChronicleEvent, Ship, Voyage, World } from '../src/sim/types';
import { gazetteHtml, headlineRow } from '../src/ui/almanac';
import { AWAY_LONG, NEAR, NEAR_TOLD, ROUTE, awayHtml, awaySeaHtml, mainRoute, markNow, nearSea, seaEvents, seaStory } from '../src/ui/daybook';
import { bindWorld, setLang } from '../src/ui/i18n';
import { en } from '../src/ui/lang/en';
import { ko } from '../src/ui/lang/ko';
import { NEWS } from '../src/ui/news';
import { tieCtx, tieHtml, tieOf, tieText, tiesOf, type Tie } from '../src/ui/ties';
import { standNow, welcomeHtml } from '../src/ui/welcome';
import { grantShip } from '../scripts/grant';

const read = (html: string) => html.replace(/<[^>]*>/g, ' ').replace(/\s+/g, ' ');
const say = (w: World, lang: 'ko' | 'en' = 'en') => { setLang(lang); bindWorld(w); };
const raw = /\{\w+\}|\[[^\]]*\/[^\]]*\]|(?:book|away|ev|own|sb|back|tie)\.[a-z]+[.\w]*/i;

/** a young sea with two of the player's ships, built in two harbours */
function sea(seed = 5): { w: World; a: Ship; b: Ship } {
  const w = createWorld(seed);
  advance(w, 24 * 2);
  const a = grantShip(w, 'auremar', 'steady')!;
  const b = grantShip(w, 'wren', 'daring')!;
  return { w, a, b };
}
const pirateOf = (w: World) => w.ships.find((s) => s.alive && s.kind === 'pirate')!;
const wardenOf = (w: World) => w.ships.find((s) => s.alive && s.kind === 'warden')!;
const fire = (w: World, portId: string) => emit(w, { type: 'ev.fire', tag: 'port', weight: 3, portId, pos: PORT[portId].dock, data: { rank: 1, was: 2, left: 50 } });
const raid = (w: World, pirate: Ship, victim: Ship, type = 'ev.raidWon') =>
  emit(w, { type, tag: 'piracy', weight: 2, ships: [pirate.id, victim.id], pos: { ...victim.pos }, factions: [pirate.factionId, victim.factionId], data: { loot: 100, good: 'grain', units: 5, odds: 50, helper: '' } });
const wanted = (w: World, pirate: Ship) =>
  emit(w, { type: 'ev.wanted', tag: 'piracy', weight: 3, ships: [pirate.id], pos: { ...pirate.pos }, factions: [pirate.factionId, 'wardens'], data: { captain: 'X', captainKo: '엑스', byname: 1, price: 800, raids: 20 } });

describe('what of the sea’s news is close to the player’s ships', () => {
  it('a harbour’s own news in the port a ship was built in is that ship’s — and not a sale that merely took place there', () => {
    const { w, a, b } = sea();
    expect(a.homePortId).toBe('auremar');
    expect(tieOf(w, fire(w, 'auremar'))).toEqual({ kind: 'home', n: 1, ship: a.id });
    expect(tieOf(w, fire(w, 'wren'))).toEqual({ kind: 'home', n: 1, ship: b.id });
    expect(tieOf(w, fire(w, 'saffron'))).toBeNull();
    // (a third ship of the same harbour: the tie counts them)
    const c = grantShip(w, 'auremar', 'steady')!;
    expect(tieOf(w, fire(w, 'auremar'))).toEqual({ kind: 'home', n: 2, ship: a.id });
    expect(c.homePortId).toBe('auremar');
    // another house's ship selling there is nobody's news but its own; a routine entry is no news at all
    const other = w.ships.find((s) => s.alive && s.kind === 'merchant' && !s.own)!;
    expect(tieOf(w, emit(w, { type: 'ev.trade', tag: 'trade', weight: 2, ships: [other.id], portId: 'auremar', factions: [other.factionId], data: { profit: 900 } }))).toBeNull();
    expect(tieOf(w, emit(w, { type: 'ev.shortageEnd', tag: 'port', weight: 1, portId: 'auremar', data: {} }))).toBeNull();
    // and what is the player's own is told as theirs already
    expect(tieOf(w, emit(w, { type: 'ev.trade', tag: 'trade', weight: 3, ships: [a.id], portId: 'auremar', factions: [OWN_FACTION], data: { profit: 900 } }))).toBeNull();
  });

  it('a harbour that counts the player a patron, and the house whose flag they fly with its home harbours', () => {
    const { w } = sea(7);
    expect(tieOf(w, fire(w, 'saffron'))).toBeNull();
    w.factions[OWN_FACTION].treasury += 50000;
    expect(sponsor(w, 'saffron')).toBe(true);
    expect(patronStep(w.ports['saffron'], OWN_FACTION)).toBeGreaterThan(0);
    expect(tieOf(w, fire(w, 'saffron'))).toEqual({ kind: 'patron' });

    const master = (house: string) => emit(w, { type: 'ev.master', tag: 'faction', weight: 3, portId: 'tidewick', pos: PORT['tidewick'].dock, factions: [house], data: { old: 'A', oldKo: '가', heir: 'B', heirKo: '나', age: 50, years: 4, temper: 1, captain: 0, helm: '', helmKo: '' } });
    expect(tieOf(w, master('lowwater'))).toBeNull();
    expect(joinHouse(w, 'lowwater')).toBe(true);
    expect(tieOf(w, master('lowwater'))).toEqual({ kind: 'flag', house: 'lowwater' });
    expect(tieOf(w, master('compact'))).toBeNull();
    // a charter sold names both houses: it is the flag's business whichever side the house was on
    const sold = emit(w, { type: 'ev.charterSold', tag: 'faction', weight: 2, ships: [], portId: 'tidewick', factions: ['compact', 'lowwater'], data: { gold: 6000, n: 9, m: 5 } });
    expect(tieOf(w, sold)).toEqual({ kind: 'flag', house: 'lowwater' });
    // …and the words name the house: the sentence itself names two
    say(w, 'en');
    expect(tieText(tieOf(w, sold)!)).toContain('Lowwater');
    say(w, 'ko');
    expect(tieText(tieOf(w, sold)!)).toContain('낮은물');
    const home = houseHomes('lowwater').find((id) => id !== 'saffron' && !tieCtx(w).homes.has(id))!;
    expect(tieOf(w, fire(w, home))).toEqual({ kind: 'kin', house: 'lowwater' });
    // the weaker the tie, the weightier the news must be: a festival in a harbour of the house, a quarrel over a price that names it
    expect(tieOf(w, emit(w, { type: 'ev.festival', tag: 'port', weight: 2, portId: home, pos: PORT[home].dock, data: {} }))).toBeNull();
    expect(tieOf(w, emit(w, { type: 'ev.dispute', tag: 'faction', weight: 2, factions: ['lowwater', 'compact'], data: {} }))).toBeNull();
    // (nearest first: a ship's own home port before the flag's)
    const mine = grantShip(w, home, 'steady')!;
    expect(tieOf(w, fire(w, home))).toEqual({ kind: 'home', n: 1, ship: mine.id });
  });

  it('the fate of a pirate that set upon the player’s ships — won or lost — and of no other pirate', () => {
    const { w, a, b } = sea(11);
    const p = pirateOf(w);
    const q = w.ships.find((s) => s.alive && s.kind === 'pirate' && s.id !== p.id)!;
    expect(tieOf(w, wanted(w, p))).toBeNull();
    raid(w, p, a, 'ev.raidRepelled');
    expect(tieOf(w, wanted(w, p))).toEqual({ kind: 'raider', ship: a.id });
    raid(w, p, a);
    expect(tieOf(w, wanted(w, p))).toEqual({ kind: 'raider', ship: a.id });
    raid(w, p, b, 'ev.plunder');
    expect(tieOf(w, wanted(w, p))).toEqual({ kind: 'raider' });
    expect(tieOf(w, wanted(w, q))).toBeNull();
    // taken by a cutter: the pirate is the second ship of that event
    const cutter = wardenOf(w);
    const taken = emit(w, { type: 'ev.captured', tag: 'piracy', weight: 3, ships: [cutter.id, p.id], pos: { ...p.pos }, factions: [cutter.factionId, p.factionId], data: { seized: 300 } });
    expect(tieOf(w, taken)).toEqual({ kind: 'raider' });
    // a merchant that this pirate sank is not "the pirate that set upon your ships": the first ship of a sinking is the one that went down
    const other = w.ships.find((s) => s.alive && s.kind === 'merchant' && !s.own)!;
    const sunk = emit(w, { type: 'ev.sunk.raid', tag: 'piracy', weight: 3, ships: [other.id, p.id], pos: { ...other.pos }, data: {} });
    expect(tieOf(w, sunk)).toBeNull();
    // its raids on other ships are everyday news
    expect(tieOf(w, raid(w, p, other))).toBeNull();
    // a pirate still afloat keeps its own list: enough when the chronicle has let the raids go
    w.chronicle = w.chronicle.filter((e) => !e.type.startsWith('ev.raid') && e.type !== 'ev.plunder');
    expect(tieOf(w, wanted(w, p))).toBeNull();
    p.pirate!.raids.unshift({ day: 3, water: 'x', victim: b.id, loot: 0, outcome: 'lost' });
    expect(tieOf(w, wanted(w, p))).toEqual({ kind: 'raider', ship: b.id });
    // (and it is added to what the chronicle tells, not hidden by it: the tie does not shrink as the chronicle forgets)
    raid(w, p, a);
    expect(tieOf(w, wanted(w, p))).toEqual({ kind: 'raider' });
  });

  it('only reads the world', () => {
    const { w, a } = sea(13);
    raid(w, pirateOf(w), a);
    wanted(w, pirateOf(w));
    fire(w, 'auremar');
    advance(w, 24 * 3);
    const before = serialize(w);
    const ctx = tieCtx(w);
    for (const e of w.chronicle) tieOf(w, e, ctx);
    nearSea(w, 0);
    say(w);
    welcomeHtml(w, {});
    gazetteHtml(w);
    awayHtml(w, markNow(w), markNow(w));
    expect(serialize(w)).toBe(before);
  });

  it('is said in a few words, in both languages, without a raw key, a “he” or a raid that was “robbed”', () => {
    const { w, a } = sea(5);
    const all: Tie[] = [{ kind: 'raider', ship: a.id }, { kind: 'raider' }, { kind: 'home', n: 1, ship: a.id }, { kind: 'home', n: 3, ship: a.id }, { kind: 'home', n: 1, ship: a.id, port: 'auremar' }, { kind: 'patron' }, { kind: 'patron', port: 'saffron' }, { kind: 'flag', house: 'freesails' }, { kind: 'kin', house: 'lowwater' }];
    for (const lang of ['ko', 'en'] as const) {
      say(w, lang);
      for (const tie of all) {
        const s = tieText(tie);
        expect(s.length).toBeGreaterThan(3);
        expect(s.length).toBeLessThan(72);
        expect(s).not.toMatch(raw);
        expect(s).not.toMatch(/\b(he|him|his|fleet)\b/i);
        expect(s).not.toMatch(/선단|털/);
        expect(tieHtml(tie)).toContain('tie-near');
      }
      expect(tieText(all[0])).toContain(lang === 'ko' ? a.name.ko : a.name.en);
      // a ship the sea has forgotten is not named (a card may be read long after it was written)
      expect(tieText({ kind: 'raider', ship: 'nobody' })).toBe(tieText({ kind: 'raider' }));
      expect(tieText({ kind: 'home', n: 1, ship: 'nobody' })).not.toContain('—');
      // a sentence that names two harbours is told which of them is meant
      expect(tieText(all[4]).startsWith(lang === 'ko' ? '아우레마르 — ' : 'Auremar — ')).toBe(true);
      expect(tieHtml(null)).toBe('');
    }
    // (a lost raid leaves a tie too: the words must not say the ship was robbed)
    expect(ko['tie.raider']).toContain('덮친');
    expect(en['tie.raider']).toContain('set upon');
    // the entry of "what is new" that tells of it, with the names it borrows
    const item = NEWS.find((x) => x.id === 'near')!;
    expect(item.id).toBe('near');
    expect(item.n).toBe(NEWS[NEWS.indexOf(item) - 1].n + 1);
    for (const key of Object.values(item.say ?? {})) { expect(ko[key]).toBeTruthy(); expect(en[key]).toBeTruthy(); }
  });
});

describe('the cards tell what is close to the player’s ships first, and why', () => {
  it('“meanwhile on the sea” tells it before weightier news, and outright even after a short absence', () => {
    const { w, a } = sea(17);
    advance(w, 24 * 2);
    const from = markNow(w);
    advance(w, 24 * 3);
    // a great fire, a new master and a charter sold elsewhere — and a festival in a ship's home port, lighter than any of them
    const blaze = fire(w, 'saffron');
    emit(w, { type: 'ev.master', tag: 'faction', weight: 3, portId: 'tidewick', pos: PORT['tidewick'].dock, factions: ['freesails'], data: { old: 'A', oldKo: '가', heir: 'B', heirKo: '나', age: 50, years: 4, temper: 1, captain: 0, helm: '', helmKo: '' } });
    emit(w, { type: 'ev.charterSold', tag: 'faction', weight: 2, ships: [], portId: 'tidewick', factions: ['compact', 'freesails'], data: { gold: 6000, n: 9, m: 5 } });
    const feast = emit(w, { type: 'ev.festival', tag: 'port', weight: 2, portId: a.homePortId, pos: PORT[a.homePortId].dock, data: {} });
    // (new works on a quay stay small news even there: they are not lifted)
    const works = emit(w, { type: 'ev.portWorks', tag: 'port', weight: 2, portId: a.homePortId, pos: PORT[a.homePortId].dock, data: { level: 2 } });
    const back = markNow(w);
    const story = seaStory(w, from.t, back.t);
    expect(story.length).toBeGreaterThanOrEqual(4);
    const ties = tiesOf(w, story);
    expect(ties[feast.id]).toEqual({ kind: 'home', n: 1, ship: a.id });
    // without the ties the festival is not among the three told outright; with them it is
    expect(seaEvents(w, from.t, back.t).open.map((e) => e.id)).not.toContain(feast.id);
    expect(seaEvents(w, from.t, back.t, ties).open.map((e) => e.id)).toContain(feast.id);
    // (lifted, not put first: the great fire is still told, and the works on the quay are not)
    expect(seaEvents(w, from.t, back.t, ties).open.map((e) => e.id)).toContain(blaze.id);
    expect(ties[works.id]).toEqual({ kind: 'home', n: 1, ship: a.id });
    expect(seaEvents(w, from.t, back.t, ties).open.map((e) => e.id)).not.toContain(works.id);
    expect(NEAR.lift).toBeGreaterThan(0);
    for (const lang of ['ko', 'en'] as const) {
      say(w, lang);
      // (a short absence: the sea's story is folded away — but for what is the player's to know)
      const html = awaySeaHtml(w, from, back);
      const outright = html.slice(0, html.indexOf('<details'));
      expect(outright).toContain(`data-ev="${feast.id}"`);
      expect(read(outright)).toContain(tieText(ties[feast.id]));
      expect(html.slice(html.indexOf('<details'))).not.toContain(`data-ev="${feast.id}"`);
      expect(read(html)).toContain((lang === 'ko' ? ko : en)['away.sea.fold.more'].replace(/\{n\}.*/, '').trim().slice(0, 6));
      expect(read(html)).not.toMatch(raw);
    }
    expect(Math.floor(back.t / 24) - Math.floor(from.t / 24)).toBeLessThan(AWAY_LONG.days);
  });

  it('the card stays as it was written: the ties it found are kept, whatever becomes of the ships', () => {
    const { w, a } = sea(19);
    const from = markNow(w);
    advance(w, 24 * 9);
    fire(w, a.homePortId);
    const back = markNow(w);
    say(w, 'en');
    const card = awayHtml(w, from, back);
    expect(read(card)).toContain(`home harbour of ${a.name.en}`);
    expect(back.ties).toBeDefined();
    const then = awaySeaHtml(w, from, back);
    expect(card).toContain(then);
    // the sea moves on and the ship is paid off: the harbour is no ship's home any more, and the card is the same card
    advance(w, 24 * 2);
    a.portId = a.homePortId;
    a.state = 'docked';
    expect(retireOwn(w, a.id)).toBe(true);
    expect(tieOf(w, w.chronicle.find((e) => e.type === 'ev.fire')!)).toBeNull();
    expect(awaySeaHtml(w, from, back)).toBe(then);
    // (asked afresh, without what the card kept, it would be told as news of somewhere else)
    expect(awaySeaHtml(w, from, { ...back, ties: undefined })).not.toContain('tie-near');
  });

  it('“welcome back” lists what happened on the sea in those days that is close to the ships — and nothing when nothing is', () => {
    const { w, a, b } = sea(23);
    advance(w, 24 * 3);
    say(w, 'ko');
    expect(read(welcomeHtml(w, {}))).not.toContain(ko['back.sea']);
    const p = pirateOf(w);
    raid(w, p, a);
    raid(w, p, b);
    const cry = wanted(w, p);
    const burnt = fire(w, b.homePortId);
    fire(w, 'saffron');
    for (const lang of ['ko', 'en'] as const) {
      say(w, lang);
      const stood = standNow(w);
      expect(stood.sea!.map((e) => e.id).sort()).toEqual([cry.id, burnt.id].sort());
      const html = welcomeHtml(w, { stood });
      const txt = read(html);
      expect(txt).toContain((lang === 'ko' ? ko : en)['back.sea']);
      expect(txt).toContain(tieText({ kind: 'raider' }));
      expect(txt).toContain(tieText({ kind: 'home', n: 1, ship: b.id }));
      expect(txt).not.toMatch(raw);
      // written once: the sea moving on does not change what the card says of those days
      const later = createLater(w);
      expect(welcomeHtml(later, { stood }).includes(`data-ev="${burnt.id}"`)).toBe(true);
    }
    // no more than a few, however much there was
    for (let i = 0; i < 6; i++) fire(w, a.homePortId);
    expect(standNow(w).sea!.length).toBe(NEAR_TOLD);
  });

  it('the Dawn Ledger puts a headline that is close to the ships before others of its weight, with the reason', () => {
    const { w, a } = sea(29);
    advance(w, 24 * 2);
    // a day with five heavy headlines; the last of them is in a ship's home port
    for (const port of ['saffron', 'tidewick', 'corran', 'pellam', 'lanthe']) emit(w, { type: 'ev.unrest', tag: 'port', weight: 3, portId: port, pos: PORT[port].dock, data: {} });
    const mine = fire(w, a.homePortId);
    while (!w.stats.days.some((d) => d.headlines.includes(mine.id))) advance(w, 1);
    say(w, 'en');
    const html = gazetteHtml(w);
    expect(html).toContain(`data-ev="${mine.id}"`);
    const rows = html.match(/<li class="log-row[^>]*>/g)!;
    expect(rows[0]).toContain('near');
    expect(rows[0]).toContain(`data-ev="${mine.id}"`);
    expect(read(html)).toContain(`home harbour of ${a.name.en}`);
    // a row with a tie is marked, one without is as it was
    const e = w.chronicle.find((x) => x.id === mine.id) as ChronicleEvent;
    expect(headlineRow(e, true, { kind: 'patron' })).toContain('log-row w3 near');
    expect(headlineRow(e)).not.toContain('near');
  });
});

describe('found in review', () => {
  it('what is near obeys the limit of a kind, and one place outright is kept for the sea’s own greatest story', () => {
    const { w, a, b } = sea(41);
    const from = markNow(w);
    advance(w, 24 * 10);
    // twenty days of a busy home: three festivals and three fires in the ships' home ports — and a lean year over the whole sea
    const lean = emit(w, { type: 'ev.lean', tag: 'port', weight: 3, data: { good: 'grain' } });
    for (let i = 0; i < 3; i++) { emit(w, { type: 'ev.festival', tag: 'port', weight: 2, portId: a.homePortId, pos: PORT[a.homePortId].dock, data: {} }); fire(w, b.homePortId); }
    const back = markNow(w);
    const ties = tiesOf(w, seaStory(w, from.t, back.t));
    const { open, rest } = seaEvents(w, from.t, back.t, ties);
    const kinds = open.map((e) => e.type);
    expect(new Set(kinds).size).toBe(kinds.length);
    expect(open.map((e) => e.id)).toContain(lean.id);
    expect(open.filter((e) => ties[e.id]).length).toBe(2);
    for (const k of ['ev.festival', 'ev.fire']) expect([...open, ...rest].filter((e) => e.type === k).length).toBeLessThanOrEqual(2);
    // with nothing else to tell, all the places are theirs
    w.chronicle = w.chronicle.filter((e) => !!ties[e.id] && (e.type === 'ev.fire' || e.type === 'ev.festival') || e.t <= from.t);
    expect(seaEvents(w, from.t, back.t, ties).open.length).toBe(2);
  });

  it('in the Dawn Ledger the player’s own headline stands before one that is merely near', () => {
    const { w, a } = sea(43);
    advance(w, 24 * 2);
    for (let i = 0; i < 4; i++) fire(w, a.homePortId);
    const own = emit(w, { type: 'ev.own.lost', tag: 'player', weight: 3, ships: [a.id], factions: [OWN_FACTION], pos: { ...a.pos }, data: {} });
    while (!w.stats.days.some((d) => d.headlines.includes(own.id))) advance(w, 1);
    say(w, 'en');
    const rows = gazetteHtml(w).match(/<li class="log-row[^>]*>/g)!;
    expect(rows[0]).toContain(`data-ev="${own.id}"`);
    expect(rows[1]).toContain('near');
  });

  it('the shapes it leans on are the shapes the sea writes: who is the pirate in a raid, a capture, a price cried', () => {
    const w = createWorld(5);
    advance(w, 24 * 120);
    const kindOf = (id: string) => w.ships.find((s) => s.id === id)?.kind ?? w.graveyard.find((g) => g.id === id)?.kind;
    const raids = w.chronicle.filter((e) => ['ev.plunder', 'ev.tribute', 'ev.raidWon', 'ev.raidRepelled', 'ev.raidRescued'].includes(e.type));
    expect(raids.length).toBeGreaterThan(5);
    for (const e of raids) {
      const [pirate, victim] = [kindOf(e.ships![0]), kindOf(e.ships![1])];
      if (pirate) expect(pirate).toBe('pirate');
      if (victim) expect(victim).not.toBe('pirate');
      expect(e.factions!.length).toBe(2);
    }
    const taken = w.chronicle.filter((e) => e.type === 'ev.captured');
    expect(taken.length).toBeGreaterThan(0);
    for (const e of taken) { const k = kindOf(e.ships![1]); if (k) expect(k).toBe('pirate'); expect(kindOf(e.ships![0]) ?? 'warden').toBe('warden'); }
    for (const e of w.chronicle.filter((x) => x.type.startsWith('ev.sunk.') || x.type === 'ev.mutiny' || x.type === 'ev.disband' || x.type === 'ev.wanted' || x.type === 'ev.wantedEnd')) expect(e.ships?.length).toBeGreaterThan(0);
    // and a real raid on one of the player's ships makes the tie
    const mine = grantShip(w, 'auremar', 'daring')!;
    const before = w.chronicle.length;
    for (let d = 0; d < 200 && !w.chronicle.slice(before).some((e) => raidsOn(e, mine.id)); d++) advance(w, 24);
    const hit = w.chronicle.slice(before).find((e) => raidsOn(e, mine.id));
    if (hit) expect(tieCtx(w).raiders.get(hit.ships![0])?.has(mine.id)).toBe(true);
  }, 120000);
});
const raidsOn = (e: ChronicleEvent, id: string) => e.tag === 'piracy' && e.ships?.[1] === id && e.factions?.[1] === OWN_FACTION;

/** the same world a few days on (a copy: the test's own world stays where it is) */
function createLater(w: World): World {
  const copy = JSON.parse(JSON.stringify(w)) as World;
  advance(copy, 24 * 2);
  return copy;
}

describe('the run a ship mostly sailed', () => {
  const line = (from: string, to: string, day: number): Voyage => ({ from, to, t: day * 24 + 6, days: 1, goods: {}, sold: 10, spent: 100, got: 150, profit: 50, expected: 40 });
  it('is the pair of harbours more than half of its voyages ran between, either way — or nothing', () => {
    const { w, a } = sea(31);
    const log = a.own!.logbook!;
    log.length = 0;
    // (newest first, as the logbook keeps them)
    log.unshift(line('wren', 'auremar', 13), line('auremar', 'saffron', 12), line('wren', 'auremar', 11), line('auremar', 'wren', 10));
    const H = 24;
    expect(mainRoute(w, a.id, 10 * H, 14 * H)).toEqual({ a: 'auremar', b: 'wren', n: 3, of: 4 });
    // by the hour, as the ship's count of voyages is: a voyage that ended before the mark's hour is not of the span
    expect(mainRoute(w, a.id, 10 * H + 6, 14 * H)).toEqual({ a: 'auremar', b: 'wren', n: 2, of: 3 });
    // too few voyages to speak of a habit
    expect(mainRoute(w, a.id, 12 * H, 14 * H)).toBeNull();
    expect(ROUTE.voyages).toBeGreaterThanOrEqual(3);
    // exactly half is not "mostly" (two of four against two of four)
    log.unshift(line('auremar', 'saffron', 14), line('saffron', 'auremar', 15));
    expect(mainRoute(w, a.id, 10 * H + 6, 14 * H + 12)).toBeNull();
    expect(mainRoute(w, a.id, 10 * H + 6, 16 * H)).toEqual({ a: 'auremar', b: 'saffron', n: 3, of: 5 });
    // no run that was more than half of them
    log.unshift(line('saffron', 'tidewick', 16), line('tidewick', 'corran', 17), line('corran', 'pellam', 18));
    expect(mainRoute(w, a.id, 10 * H, 19 * H)).toBeNull();
    // a logbook that has let go of voyages of those days cannot say
    log.length = 0;
    for (let i = 0; i < LOGBOOK.kept; i++) log.unshift(line('auremar', 'wren', 20 + i));
    expect(mainRoute(w, a.id, 20 * H, 99 * H)).toBeNull();
    // (from its oldest line on, it holds every voyage there was)
    expect(mainRoute(w, a.id, 20 * H + 6, 99 * H)).toEqual({ a: 'auremar', b: 'wren', n: LOGBOOK.kept - 1, of: LOGBOOK.kept - 1 });
    expect(mainRoute(w, 'nobody', 0, 99)).toBeNull();
  });

  it('stands on the ship’s line of the card for one who was away, as it was found when the card was written', () => {
    const { w, a, b } = sea(37);
    const from = markNow(w);
    advance(w, 24 * 12);
    const back = markNow(w);
    for (const lang of ['ko', 'en'] as const) {
      say(w, lang);
      const html = awayHtml(w, from, back);
      for (const s of [a, b]) {
        const run = mainRoute(w, s.id, from.t, back.t);
        expect(back.routes![s.id]).toEqual(run);
        const row = new RegExp(`<li[^>]*>(?:(?!</li>).)*data-sel="ship:${s.id}"(?:(?!</li>).)*</li>`).exec(html)![0];
        expect(row.includes('aw-route')).toBe(!!run);
      }
      expect(read(html)).not.toMatch(raw);
    }
  });
});
