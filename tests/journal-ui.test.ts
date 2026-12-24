// "What I have done" (src/ui/journal.ts): the player's journal put into words — a sentence for every kind of
// command in both tongues, runs of the same dial shown as one line, the newest first, names escaped, a ship that is
// gone still named, and the list folded in the fleet's panel.
import { afterEach, describe, expect, it } from 'vitest';
import { COMMAND_KINDS, issue, type Command, type CommandKind } from '../src/sim/command';
import { OWN_FACTION, PORT } from '../src/sim/data';
import { launchCost } from '../src/sim/fleet';
import { patronStep } from '../src/sim/patron';
import { advance } from '../src/sim/sim';
import { createWorld } from '../src/sim/world';
import type { JournalLine, Ship, World } from '../src/sim/types';
import { keeperHtml, newFleetUi } from '../src/ui/fleet';
import { bindWorld, setLang, type Lang } from '../src/ui/i18n';
import { inspectorHtml } from '../src/ui/inspector';
import { JOURNAL_SHOWN, journalHtml, journalRows, journalSentence } from '../src/ui/journal';
import { NEWS } from '../src/ui/news';
import { en } from '../src/ui/lang/en';
import { ko } from '../src/ui/lang/ko';
import { grantShip } from '../scripts/grant';

/** hand-written lines, numbered as the journal numbers them */
const numbered = (ls: Omit<JournalLine, 'i'>[], from = 0): JournalLine[] => ls.map((l, k) => ({ ...l, i: from + k }));

const read = (html: string) => html.replace(/<[^>]*>/g, '');
const LANGS: Lang[] = ['ko', 'en'];

function sea(ships: number, seed = 11): { w: World; mine: Ship[] } {
  const w = createWorld(seed);
  advance(w, 24 * 2);
  const mine: Ship[] = [];
  for (let i = 0; i < ships; i++) mine.push(grantShip(w, 'auremar')!);
  bindWorld(w);
  return { w, mine };
}

/** a world in which the player has done one of everything, through the gate — so the journal holds real lines */
function busy(): { w: World; a: Ship; b: Ship; made: string } {
  const { w, mine: [a, b] } = sea(3);
  const go = (cmd: Command) => { const out = issue(w, cmd); expect(out.ok, `${cmd.do}: ${out.why}`).toBe(true); return out; };
  go({ do: 'strategy', ship: a.id, strategy: 'daring' });
  go({ do: 'dial', ship: a.id, dial: 'greed', value: 0.2 });
  go({ do: 'rule', ship: a.id, rule: 'shunDanger', on: true });
  go({ do: 'like', ship: b.id, from: a.id });
  go({ do: 'auto', ship: a.id, on: false });
  go({ do: 'nameShip', ship: a.id, name: 'Morning Star' });
  go({ do: 'nameCaptain', ship: a.id, name: 'Ilse' });
  go({ do: 'face', ship: a.id, face: 7 });
  go({ do: 'hold', ship: b.id });
  go({ do: 'cancel', ship: b.id });
  go({ do: 'sail', ship: a.id, port: 'corran', load: true });
  w.player.favor = w.player.favorMax;
  go({ do: 'deed', deed: 'bless', target: a.id });
  w.petitions.push({ id: 1, type: 'pet.storm', waterId: Object.keys(w.waters)[0], data: {}, choices: [{ key: 'decline', cost: 0 }], bornT: w.t, expiresT: w.t + 24 });
  go({ do: 'petition', id: 1, choice: 'decline' });
  w.factions[OWN_FACTION].treasury += 500000;
  go({ do: 'sponsor', port: 'auremar' });
  while (patronStep(w.ports.auremar, OWN_FACTION) < 1) go({ do: 'sponsor', port: 'auremar' });
  go({ do: 'pledge', port: 'auremar', on: true });
  go({ do: 'join', house: Object.keys(w.factions).find((f) => issue(structuredClone(w), { do: 'join', house: f }).ok) ?? '' });
  go({ do: 'found', name: 'The Lanterns' });
  go({ do: 'nameFleet', name: 'The Late Lanterns' });
  w.factions[OWN_FACTION].treasury += launchCost(w, 'trader').gold;
  const made = go({ do: 'launch', port: 'auremar', pay: 'gold', design: 'trader', strategy: 'steady' }).ship!;
  go({ do: 'retire', ship: b.id });
  return { w, a, b, made };
}

/** a sentence that is fit to be shown: words, and nothing left over from the making of it */
function fit(text: string, what: string): void {
  expect(text.trim().length, what).toBeGreaterThan(3);
  expect(text, what).not.toMatch(/undefined|null|NaN|\{|\}|\[|\]|\bjr\.|own\.|deed\.|trait\.|pet\.|—$/);
}

afterEach(() => setLang('ko'));

describe('what I have done: the journal in words', () => {
  it('says every kind of command in both tongues, from lines the gate itself wrote', () => {
    const { w, made } = busy();
    const lines = w.player.journal.lines;
    expect([...new Set(lines.map((l) => l.cmd.do))].sort()).toEqual([...COMMAND_KINDS].sort());
    for (const lang of LANGS) {
      setLang(lang);
      const said = new Set<CommandKind>();
      for (const l of lines) {
        const s = read(journalSentence(w, l.cmd, l.ship));
        fit(s, `${lang} ${l.cmd.do}: ${s}`);
        said.add(l.cmd.do);
      }
      expect(said.size).toBe(COMMAND_KINDS.length);
    }
    // real names, and the words the buttons themselves wear
    setLang('ko');
    const by = (k: CommandKind) => read(journalSentence(w, ...((l) => [l.cmd, l.ship] as const)(lines.find((x) => x.cmd.do === k)!)));
    expect(by('dial')).toBe(`Morning Star: ‘${ko['trait.greed']}’ 다이얼을 20으로 맞췄습니다`);
    expect(by('strategy')).toContain(ko['own.strat.daring']);
    expect(by('rule')).toContain(ko['own.rule.shunDanger']);
    expect(by('auto')).toContain(ko['own.mode.manual']);
    expect(by('sail')).toContain(PORT.corran.name.ko);
    expect(by('petition')).toBe(ko['jr.petition.decline']);
    expect(by('pledge')).toContain(ko['own.pledge']);
    expect(by('found')).toContain('The Lanterns');
    expect(by('nameFleet')).toContain('The Late Lanterns');
    const launch = lines.find((x) => x.cmd.do === 'launch')!;
    expect(launch.ship).toBe(made);
    const name = w.ships.find((s) => s.id === made)!.name;
    expect(by('launch')).toContain(name.ko);
    expect(by('launch')).toContain('지갑 돈으로');
    expect(by('launch')).toContain(ko['own.design.trader']);
    setLang('en');
    expect(by('dial')).toBe(`Morning Star: “${en['trait.greed']}” dial to 20`);
    expect(by('launch')).toContain(name.en);
    expect(by('launch')).toContain('paid in gold');
    expect(by('petition')).toBe('Declined a petition');
  });

  it('says the other shapes a command can take, too', () => {
    const { w, mine: [a] } = sea(1);
    const cell = w.cells.find((c) => c.name);
    const odd: [Command, string?][] = [
      [{ do: 'deed', deed: 'relief', target: 'auremar' }], [{ do: 'deed', deed: 'ward', target: Object.keys(w.waters)[0] }],
      [{ do: 'deed', deed: 'calm', target: '999999' }], [{ do: 'deed', deed: 'omen', target: 'nobody' }],
      [{ do: 'petition', id: 3, choice: 'relief' }], [{ do: 'petition', id: 3, choice: 'something-new' }],
      [{ do: 'launch', port: 'auremar', pay: 'favor' }, a.id], [{ do: 'launch', port: 'auremar', pay: 'gold', design: 'runner' }],
      [{ do: 'rule', ship: a.id, rule: 'refit', on: false }], [{ do: 'auto', ship: a.id, on: true }],
      [{ do: 'sail', ship: a.id, port: 'wren' }], [{ do: 'sail', ship: a.id, port: 'wren', load: false }],
      [{ do: 'face', ship: a.id, face: null }], [{ do: 'pledge', port: 'wren', on: false }],
      [{ do: 'found' }], [{ do: 'nameFleet', name: '   ' }], [{ do: 'dial', ship: a.id, dial: 'honor', value: 7 }],
    ];
    if (cell) odd.push([{ do: 'deed', deed: 'calm', target: String(cell.id) }]);
    for (const founded of [false, true]) {
      w.player.flag.founded = founded;
      for (const lang of LANGS) {
        setLang(lang);
        for (const [cmd, made] of odd) {
          const s = read(journalSentence(w, cmd, made));
          fit(s, `${lang} ${JSON.stringify(cmd)}: ${s}`);
        }
      }
    }
    setLang('en');
    expect(read(journalSentence(w, { do: 'launch', port: 'auremar', pay: 'favor' }, a.id))).toContain('paid in Favour');
    expect(read(journalSentence(w, { do: 'petition', id: 3, choice: 'relief' }))).toBe(`Answered a petition: ${en['pet.choice.relief']}`);
    expect(read(journalSentence(w, { do: 'dial', ship: a.id, dial: 'honor', value: 0.8 }))).toContain(`: “${en['trait.honor']}” dial to 80`);
    // (a value out of the dial's reach is shown as the dial took it)
    expect(read(journalSentence(w, { do: 'dial', ship: a.id, dial: 'honor', value: 7 }))).toMatch(/to 100$/);
    // before a fleet is founded nothing here calls the ships one
    w.player.flag.founded = false;
    expect(read(journalSentence(w, { do: 'found', name: 'X' }))).not.toMatch(/fleet/i);
    setLang('ko');
    expect(read(journalSentence(w, { do: 'nameFleet', name: 'X' }))).not.toContain('선단');
    w.player.flag.founded = true;
    expect(read(journalSentence(w, { do: 'found', name: 'X' }))).toBe('내 깃발을 올렸습니다 — 이름은 ‘X’');
  });

  it('shows a dial dragged across its track as one line, and leaves the journal as it was', () => {
    const { w, mine: [a, b] } = sea(2);
    for (let v = 50; v <= 80; v++) expect(issue(w, { do: 'dial', ship: a.id, dial: 'honor', value: v / 100 }).ok).toBe(true);
    issue(w, { do: 'dial', ship: a.id, dial: 'bold', value: 0.3 });
    issue(w, { do: 'dial', ship: b.id, dial: 'bold', value: 0.4 });
    issue(w, { do: 'dial', ship: b.id, dial: 'bold', value: 0.45 });
    issue(w, { do: 'hold', ship: b.id });
    issue(w, { do: 'dial', ship: b.id, dial: 'bold', value: 0.5 });
    for (const name of ['A', 'Ab', 'Abc']) issue(w, { do: 'nameShip', ship: a.id, name });
    for (const name of ['I', 'Il']) issue(w, { do: 'nameCaptain', ship: a.id, name });
    for (const face of [3, 4, 5]) issue(w, { do: 'face', ship: a.id, face });
    const before = JSON.stringify(w.player.journal);
    const n = w.player.journal.lines.length;
    // (the gate itself keeps only the last word of a dial turned again in the same hour: command.ts `note`)
    expect(n).toBe(1 + 4 + 3 + 2 + 3);
    expect(w.player.journal.n).toBe(31 + 5 + 3 + 2 + 3);
    setLang('en');
    const rows = journalRows(w);
    expect(JSON.stringify(w.player.journal)).toBe(before);
    // newest first: the faces, the captain, the ship, then the dials back to the long drag
    expect(rows.map((r) => r.n)).toEqual([3, 2, 3, 1, 1, 1, 1, 1]);
    expect(rows.reduce((sum, r) => sum + r.n, 0)).toBe(n);
    const text = rows.map((r) => read(r.html));
    expect(text[1]).toBe('Abc: captain renamed “Il”');
    expect(text[2]).toBe('Abc: ship renamed “Abc”');
    expect(text[3]).toMatch(/dial to 50$/);
    expect(text[4]).toMatch(/told to stay in harbour$/);
    expect(text[5]).toMatch(/dial to 45$/);
    expect(text[6]).toMatch(/dial to 30$/);
    expect(text[7]).toMatch(/dial to 80$/);
    // (the fleet named over and over is one line as well)
    const names: JournalLine[] = ['a', 'b', 'c'].map((name, i) => ({ t: 50 + i, i, cmd: { do: 'nameFleet', name } }));
    expect(journalRows(w, names)).toHaveLength(1);
    expect(journalRows(w, names)[0]).toMatchObject({ t: 52, n: 3 });
    // but only what was done in one sitting: the same thing set again days later is a row of its own
    const apart: JournalLine[] = [50, 51, 50 + 24 * 4, 51 + 24 * 4].map((t, i) => ({ t, i, cmd: { do: 'nameFleet', name: 'n' + i } }));
    // a dial turned notch by notch while the sea ran (each notch at a later hour) is one row all the same
    const drag: JournalLine[] = [0, 1, 2, 3].map((k) => ({ t: 60 + k / 10, i: k, cmd: { do: 'dial', ship: a.id, dial: 'greed', value: k / 10 } }));
    expect(journalRows(w, drag).map((r) => r.n)).toEqual([4]);
    expect(journalRows(w, apart).map((r) => [r.t, r.n])).toEqual([[51 + 24 * 4, 2], [51, 2]]);
  });

  it('puts the newest first, each under its day and hour', () => {
    const { w, mine: [a] } = sea(1);
    // (the world's clock is a sum of tenths: 14 o'clock on day 212 may stand a hair short of the hour)
    const lines: JournalLine[] = numbered([
      { t: 24 * 3 + 6.5, cmd: { do: 'hold', ship: a.id } },
      { t: 24 * 211 + 13.99999999, cmd: { do: 'dial', ship: a.id, dial: 'honor', value: 0.8 } },
      { t: 24 * 212 - 0.00000001, cmd: { do: 'cancel', ship: a.id } },
    ]);
    w.player.journal = { n: 3, lost: 0, lines };
    expect(journalRows(w).map((r) => r.t)).toEqual([lines[2].t, lines[1].t, lines[0].t]);
    setLang('ko');
    const html = journalHtml(w, true);
    const text = read(html);
    expect(text.indexOf('213일째 00:00')).toBeGreaterThan(-1);
    expect(text.indexOf('212일째 14:00')).toBeGreaterThan(text.indexOf('213일째 00:00'));
    expect(text.indexOf('4일째 06:30')).toBeGreaterThan(text.indexOf('212일째 14:00'));
    expect(text).toContain(`‘${ko['trait.honor']}’ 다이얼을 80으로 맞췄습니다`);
    setLang('en');
    expect(read(journalHtml(w, true))).toContain(en['ui.day'].replace('{n}', '212') + ' 14:00');
  });

  it('escapes every name, whoever wrote it', () => {
    const { w, mine: [a, b] } = sea(2);
    const evil = '<img src=x onerror=1>';
    // through the gate the world keeps a name without its brackets, and the line says the name as it was kept
    expect(issue(w, { do: 'nameShip', ship: a.id, name: evil }).ok).toBe(true);
    expect(a.name.ko).toBe('img src=x onerror=1');
    setLang('en');
    expect(read(journalRows(w)[0].html)).toBe('img src=x onerror=1: ship renamed “img src=x onerror=1”');
    expect(read(journalSentence(w, { do: 'nameCaptain', ship: a.id, name: '  ' + 'x'.repeat(40) + ' ' }))).toContain(`“${'x'.repeat(24)}”`);
    // a save can be written by anybody: names with markup in the world itself, and quotes and ampersands in the lines
    a.name = { en: evil, ko: evil };
    b.name = { en: '<b>"x"</b>', ko: '<b>"x"</b>' };
    w.player.flag.founded = true;
    w.player.flag.name = '<script>alert(1)</script>';
    w.player.journal.lines.push(...numbered([{ t: w.t, cmd: { do: 'hold', ship: a.id } }, { t: w.t, cmd: { do: 'like', ship: a.id, from: b.id } },
      { t: w.t, cmd: { do: 'nameCaptain', ship: b.id, name: 'Tom & "Jerry"' } }, { t: w.t, cmd: { do: 'found', name: 'A&B "C"' } }, { t: w.t, cmd: { do: 'hold', ship: a.id } },
      { t: w.t, cmd: { do: 'nameFleet', name: '"Q"&' } }, { t: w.t, cmd: { do: 'join', house: '<u>h</u>' } }, { t: w.t, cmd: { do: 'sponsor', port: '<u>p</u>' } },
      { t: w.t, cmd: { do: 'deed', deed: 'ward', target: '<u>w</u>' } }, { t: w.t, cmd: { do: 'pledge', port: 'x" onclick="1', on: true } }], 100));
    w.player.journal.lines.push({ t: w.t, i: 200, cmd: { do: 'launch', port: 'auremar', pay: '<img src=x onerror=1>' } as never });
    for (const lang of LANGS) {
      setLang(lang);
      for (const html of [journalHtml(w, true), journalHtml(w, false), keeperHtml(w, { ...newFleetUi(), journal: true })]) {
        expect(html).not.toMatch(/<img|<script|<b>"x"|<u>|"Jerry"|"C"|"Q"|x" onclick/);
      }
      const open = journalHtml(w, true);
      expect(open).toContain('&lt;img src=x onerror=1&gt;');
      expect(open).toContain('&lt;b&gt;&quot;x&quot;&lt;/b&gt;');
      expect(open).toContain('Tom &amp; &quot;Jerry&quot;');
      expect(open).toContain('A&amp;B &quot;C&quot;');
      expect(open).toContain('&quot;Q&quot;&amp;');
      // (a harbour, water or house the sea does not know is a bare word, not a link with the word in it)
      expect(open).toContain('&lt;u&gt;p&lt;/u&gt;');
      expect(open).not.toMatch(/data-sel="[^"]*[<&]/);
    }
  });

  it('still names a ship that is gone, and has plain words for one nobody remembers', () => {
    const { w, b } = busy();
    expect(b.alive).toBe(false);
    setLang('ko');
    const retired = w.player.journal.lines.find((l) => l.cmd.do === 'retire')!;
    const said = read(journalSentence(w, retired.cmd));
    expect(said.startsWith(b.name.ko)).toBe(true);
    expect(said).toMatch(/[을를] 퇴역시켰습니다$/);
    // (out of the list of ships altogether: its name is in the graveyard)
    w.ships = w.ships.filter((s) => s.id !== b.id);
    if (!w.graveyard.some((g) => g.id === b.id)) w.graveyard.unshift({ id: b.id, name: b.name, captain: b.captain.name, factionId: b.factionId, kind: b.kind, day: 3, fate: 'retired' });
    bindWorld(w);
    expect(read(journalSentence(w, retired.cmd))).toContain(b.name.ko);
    expect(journalSentence(w, retired.cmd)).toContain('ent-gone');
    // (in neither: a ship from before the graveyard's memory)
    w.graveyard = w.graveyard.filter((g) => g.id !== b.id);
    for (const lang of LANGS) {
      setLang(lang);
      const dict = lang === 'ko' ? ko : en;
      const s = journalSentence(w, { do: 'hold', ship: b.id });
      expect(read(s)).toContain(dict['jr.ship.gone']);
      expect(s).not.toContain('data-sel');
      expect(read(journalSentence(w, { do: 'launch', port: 'auremar', pay: 'gold' }))).toContain(dict['jr.ship.gone']);
      expect(read(journalSentence(w, { do: 'like', ship: 'x1', from: 'x2' }))).not.toContain('—');
    }
  });
});

describe('what I have done: the section in the fleet’s panel', () => {
  it('has an empty state for a world whose journal starts today, and nothing for a newcomer', () => {
    const w = createWorld(4);
    advance(w, 24);
    bindWorld(w);
    expect(journalHtml(w, false)).toBe('');
    expect(journalHtml(w, true)).toBe('');
    grantShip(w, 'auremar');
    expect(w.player.journal.lines).toHaveLength(0);
    for (const lang of LANGS) {
      setLang(lang);
      const dict = lang === 'ko' ? ko : en;
      for (const open of [false, true]) {
        const html = journalHtml(w, open);
        expect(read(html)).toBe(dict['jr.title'] + dict['jr.none']);
        expect(html).not.toContain('data-own="journal"');
      }
    }
    // (a deed is a command too: somebody who has only spent Favour has a line to read)
    const bare = createWorld(4);
    bindWorld(bare);
    bare.player.journal = { n: 1, lost: 0, lines: [{ t: 5, i: 0, cmd: { do: 'deed', deed: 'festival', target: 'auremar' } }] };
    setLang('ko');
    expect(read(journalHtml(bare, false))).toContain(ko['deed.festival']);
    expect(journalHtml(bare, false)).not.toContain('data-own="journal"');
  });

  it('is folded to its newest line, and unfolds to a dozen with a count of the rest', () => {
    const { w, mine: [a, b] } = sea(2);
    const lines: JournalLine[] = [];
    for (let i = 0; i < 30; i++) lines.push({ t: 48 + i, i: 50 + i, cmd: i % 2 ? { do: 'hold', ship: a.id } : { do: 'sail', ship: b.id, port: 'wren' } });
    lines.push({ t: 100, i: 80, cmd: { do: 'strategy', ship: a.id, strategy: 'provider' } });
    // (and the journal has let 50 older lines go)
    w.player.journal = { n: lines.length + 50, lost: 50, lines };
    for (const lang of LANGS) {
      setLang(lang);
      const dict = lang === 'ko' ? ko : en;
      const shut = journalHtml(w, false);
      expect((shut.match(/<li>/g) ?? []).length).toBe(1);
      expect(read(shut)).toContain(dict['own.strat.provider']);
      expect(shut).toContain('data-own="journal" aria-expanded="false"');
      expect(read(shut)).toContain(dict['jr.more']);
      expect(shut).not.toContain('jr-earlier');
      const open = journalHtml(w, true);
      expect((open.match(/<li>/g) ?? []).length).toBe(JOURNAL_SHOWN);
      expect(open).toContain('data-own="journal" aria-expanded="true"');
      expect(read(open)).toContain(dict['jr.less']);
      expect(read(open)).toContain(dict['jr.earlier'].replace('{n}', String(31 - JOURNAL_SHOWN + 50)));
      expect(read(open)).not.toMatch(/\{|undefined/);
    }
    // few enough to show them all: no count
    w.player.journal = { n: 3, lost: 0, lines: lines.slice(-3) };
    expect(journalHtml(w, true)).not.toContain('jr-earlier');
    // one line only: nothing to unfold
    w.player.journal = { n: 1, lost: 0, lines: lines.slice(-1) };
    expect(journalHtml(w, false)).not.toContain('data-own="journal"');
  });

  it('stands in the fleet’s panel after the last days and before the flag, and keeps its fold through a redraw', () => {
    const { w } = busy();
    setLang('ko');
    const ui = newFleetUi();
    expect(ui.journal).toBe(false);
    const shut = inspectorHtml(w, { kind: 'faction', id: OWN_FACTION }, false, ui);
    const at = (html: string, key: keyof typeof ko) => html.indexOf(`<h5>${ko[key]}</h5>`);
    expect(at(shut, 'book.week.title')).toBeGreaterThan(-1);
    expect(at(shut, 'jr.title')).toBeGreaterThan(at(shut, 'book.week.title'));
    expect(at(shut, 'flag.title')).toBeGreaterThan(at(shut, 'jr.title'));
    expect((shut.match(/<ol class="jr[^"]*">.*?<\/ol>/s)![0].match(/<li>/g) ?? []).length).toBe(1);
    // the fold is the interface's own state: the panel drawn again with it shows it as it was left
    ui.journal = true;
    advance(w, 1);
    const open = inspectorHtml(w, { kind: 'faction', id: OWN_FACTION }, false, ui);
    expect((open.match(/<ol class="jr[^"]*">.*?<\/ol>/s)![0].match(/<li>/g) ?? []).length).toBe(JOURNAL_SHOWN);
    expect(inspectorHtml(w, { kind: 'faction', id: OWN_FACTION }, false, ui)).toBe(open);
    // (a page drawn without the interface's state — the default — is folded)
    expect(keeperHtml(w)).toContain('data-own="journal" aria-expanded="false"');
  });

  it('is worded in both tongues with the same blanks, and the game says it is new', () => {
    const keys = Object.keys(ko).filter((k) => k.startsWith('jr.') || k.startsWith('news.journal'));
    expect(keys.length).toBeGreaterThan(35);
    const blanks = (s: string) => (s.match(/\{\w+\}/g) ?? []).sort().join();
    for (const k of keys) {
      expect(en[k as keyof typeof en], k).toBeTruthy();
      expect(blanks(en[k as keyof typeof en] as string), k).toBe(blanks(ko[k as keyof typeof ko] as string));
    }
    const last = NEWS[NEWS.length - 1];
    expect(last.n).toBe(NEWS.length);
    expect(NEWS.some((x) => x.id === 'journal' && x.say?.done === 'jr.title')).toBe(true);
    expect(ko['news.journal'] + ko['news.journal.how'] + en['news.journal'] + en['news.journal.how']).not.toMatch(/선단|fleet/i);
  });
});
