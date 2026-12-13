// Issue 23 (2026-12-13): old copies of the game left on the disk, and telling which game is which.
// The owner started an old program by mistake and met a bug mended weeks before.
import { existsSync, lstatSync, mkdirSync, mkdtempSync, readFileSync, readdirSync, renameSync, rmSync, symlinkSync, writeFileSync } from 'node:fs';
import * as fs from 'node:fs';
import { createRequire } from 'node:module';
import { tmpdir } from 'node:os';
import { basename, join } from 'node:path';
import { afterEach, describe, expect, it } from 'vitest';
import type { SlotMeta } from '../src/saves';
import { setLang } from '../src/ui/i18n';
import { en } from '../src/ui/lang/en';
import { ko } from '../src/ui/lang/ko';
import { heldScreenHtml, versionLine } from '../src/ui/newer';
import { BUILD, readBuild } from '../src/version';

/** the running game: its version, when it was built ('' when run from the source), and whether it is a test build */
interface Me { version: string; when: string; test: boolean }
interface Item { path: string; name: string; kind: string }
interface Found { remove: Item[]; tell: Item[]; newer: Item[] }
interface AskOptions { type: string; message: string; detail: string; buttons: string[]; defaultId: number; cancelId: number }
interface Sweep {
  readName(name: string): { kind: string; formerName: boolean; version: number[] | null; day: string | null; time: string | null } | null;
  ageOf(file: NonNullable<ReturnType<Sweep['readName']>>, me: Me): 'older' | 'newer' | 'same';
  findOldVersions(o: { dirs: string[]; self: string; me: Me; fs: typeof fs }): Found;
  sweepOldVersions(o: {
    dirs: string[]; self: string; me: Me; lang: string; fs: typeof fs; memoryFile: string;
    ask(o: AskOptions): Promise<number>; trash(p: string): Promise<void>; reveal(p: string): void;
  }): Promise<{ asked: string | null; trashed: string[]; failed: string[]; remembered: string[] }>;
  WORDS: Record<string, Record<string, unknown>>;
  AT_ONCE: number;
  WHEN: RegExp;
}
const sweep = createRequire(import.meta.url)('../electron/old-versions.cjs') as Sweep;

const made: string[] = [];
afterEach(() => { for (const d of made.splice(0)) rmSync(d, { recursive: true, force: true }); });

/** a pretend PC: a Downloads folder and a Desktop with the given files, a bin, and a place for the game's own notes */
function pc(downloads: string[], desktop: string[] = []) {
  // (by its true name: on Windows the temporary folder is handed out under a short name, C:\\Users\\RUNNER~1\\…, and the game
  // speaks of files by their true paths)
  const root = fs.realpathSync.native(mkdtempSync(join(tmpdir(), 'ltw-sweep-')));
  made.push(root);
  const dirs = { downloads: join(root, 'Downloads'), desktop: join(root, 'Desktop'), bin: join(root, 'Bin'), data: join(root, 'AppData') };
  for (const d of Object.values(dirs)) mkdirSync(d);
  const put = (dir: string, name: string) => {
    if (name.endsWith('/')) {
      // an unpacked zip: a folder with the game inside
      mkdirSync(join(dir, name));
      writeFileSync(join(dir, name, /little/i.test(name) ? 'Little Trade Winds.exe' : 'Idle Trade Wind.exe'), 'game');
    } else writeFileSync(join(dir, name), 'file ' + name);
  };
  for (const n of downloads) put(dirs.downloads, n);
  for (const n of desktop) put(dirs.desktop, n);
  const asked: AskOptions[] = [];
  const shown: string[] = [];
  const run = (me: Me, self: string, answers: number[], opts: { lang?: string; trash?: (p: string) => Promise<void> } = {}) =>
    sweep.sweepOldVersions({
      dirs: [dirs.downloads, dirs.desktop, dirs.downloads],
      self: join(dirs.downloads, self),
      me,
      lang: opts.lang ?? 'en',
      fs,
      memoryFile: join(dirs.data, 'old-versions.json'),
      ask: async (o) => { asked.push(o); const a = answers.shift(); if (a === undefined) throw new Error('asked more often than expected: ' + o.message); return a; },
      trash: opts.trash ?? (async (p) => renameSync(p, join(dirs.bin, basename(p)))),
      reveal: (p) => void shown.push(p),
    });
  const left = () => ({ downloads: readdirSync(dirs.downloads).sort(), desktop: readdirSync(dirs.desktop).sort(), bin: readdirSync(dirs.bin).sort() });
  return { dirs, run, asked, shown, left };
}

const TODAY: Me = { version: '0.6.0', when: '2026-12-13-1310', test: true };
const SELF = 'Idle-Trade-Wind-test-build-2026-12-13-1310.exe';
/** everything the owner could have in a Downloads folder on 2026-12-13 */
const OLD_FILES = [
  'Little-Trade-Winds-0.4.0-portable.exe', 'Little-Trade-Winds-Setup-0.5.0.exe', 'Little-Trade-Winds-0.5.0-win-x64.zip',
  'Idle-Trade-Wind-0.5.1-portable.exe', 'Idle-Trade-Wind-Setup-0.5.1.exe', 'Idle-Trade-Wind-Setup-0.5.1 (1).exe',
  'Idle-Trade-Wind-test-build.exe', 'Idle-Trade-Wind-test-build (1).exe', 'Idle-Trade-Wind-test-build (12).exe',
  'Idle-Trade-Wind-test-build-2026-12-12-0302.exe', 'Idle-Trade-Wind-test-build-2026-12-13-0336.exe',
];
/** what must never be offered. Other people's files and lookalikes, which are not ours by name … */
const NOT_BY_NAME = [
  'Little-Trade-Winds-notes.txt', 'Idle-Trade-Wind-0.5.1-portable.exe.bak', 'My-Idle-Trade-Wind-0.5.1-portable.exe', 'Idle-Trade-Wind-0.5.1-portable.exe.lnk',
  'Idle-Trade-Wind-test-build-final.exe', 'Idle-Trade-Wind-test-build-2026-12-12-mine.exe', 'Idle Trade Wind.exe', 'idle-trade-wind-savegame.json',
  'Idle-Trade-Wind-0.5-portable.exe', 'holiday.exe', 'Idle-Trade-Wind-test-build.exe.bak', 'Idle-Trade-Wind-test-build-2026-12-12-0302.exe.part',
  'Idle-Trade-Wind-test-build-2026-12-13-13100.exe', 'Idle-Trade-Wind-test-build-2026-12-1.exe', 'xIdle-Trade-Wind-test-build.exe', 'Idle-Trade-Wind-Setup-0.5.1.exe.download',
];
/** … and the game's own files that are as new as the running game, or cannot be told from it */
const NOT_OLDER = [
  'Idle-Trade-Wind-Setup-0.6.0.exe', 'Idle-Trade-Wind-0.6.0-portable.exe',
  'Idle-Trade-Wind-test-build-2026-12-13-1310 (1).exe', 'Idle-Trade-Wind-test-build-2026-12-13.exe',
];
const NOT_OURS = [...NOT_BY_NAME, ...NOT_OLDER];

describe('old copies of the game on the disk', () => {
  it('knows its own files by their exact names, and nothing else', () => {
    for (const n of OLD_FILES) expect(sweep.readName(n), n).not.toBeNull();
    for (const n of NOT_BY_NAME) expect(sweep.readName(n), n).toBeNull();
    for (const n of NOT_OLDER) expect(sweep.readName(n), n).not.toBeNull();
    expect(sweep.readName('Idle-Trade-Wind-test-build-2026-12-14.exe')).toMatchObject({ kind: 'test', day: '2026-12-14', time: null });
    expect(sweep.readName('Idle-Trade-Wind-test-build-2026-12-14-0215 (2).exe')).toMatchObject({ kind: 'test', day: '2026-12-14', time: '0215' });
    expect(sweep.readName('Idle-Trade-Wind-test-build (3).exe')).toMatchObject({ kind: 'test', day: null });
    expect(sweep.readName('Little-Trade-Winds-Setup-0.5.0.exe')).toMatchObject({ kind: 'setup', formerName: true, version: [0, 5, 0] });
    expect(sweep.readName('IDLE-TRADE-WIND-0.10.2-PORTABLE.EXE')).toMatchObject({ kind: 'portable', version: [0, 10, 2] });
  });

  it('calls a file older only when it surely is; in doubt it is left alone', () => {
    const age = (name: string, me = TODAY) => sweep.ageOf(sweep.readName(name)!, me);
    for (const n of OLD_FILES) expect(age(n), n).toBe('older');
    for (const n of NOT_OLDER) expect(age(n), n).toBe('same');
    expect(age('Idle-Trade-Wind-Setup-0.6.1.exe')).toBe('newer');
    expect(age('Idle-Trade-Wind-0.10.0-portable.exe')).toBe('newer');
    expect(age('Idle-Trade-Wind-0.10.0-portable.exe', { version: '0.9.3', when: '', test: false })).toBe('newer');
    expect(age('Idle-Trade-Wind-0.9.3-portable.exe', { version: '0.10.0', when: '', test: false })).toBe('older');
    // test builds: by the day, and within one day by the time (two sittings in one day do happen)
    expect(age('Idle-Trade-Wind-test-build-2026-12-13-1309.exe')).toBe('older');
    expect(age('Idle-Trade-Wind-test-build-2026-12-13-1310.exe')).toBe('same');
    expect(age('Idle-Trade-Wind-test-build-2026-12-13-1311.exe')).toBe('newer');
    expect(age('Idle-Trade-Wind-test-build-2026-12-12-2359.exe')).toBe('older');
    expect(age('Idle-Trade-Wind-test-build-2026-12-14-0001.exe')).toBe('newer');
    expect(age('Idle-Trade-Wind-test-build-2027-01-02-0900.exe', { version: '0.6.0', when: '2026-12-31-2300', test: true })).toBe('newer');
    // where one of the two has no time, only the day can be compared
    expect(age('Idle-Trade-Wind-test-build-2026-12-13-0100.exe', { version: '0.6.0', when: '2026-12-13', test: true })).toBe('same');
    expect(age('Idle-Trade-Wind-test-build-2026-12-12.exe')).toBe('older');
    expect(age('Idle-Trade-Wind-test-build-2026-12-14.exe')).toBe('newer');
    // a game that does not know when it was built (run from the source, or a stamp that is no date) cannot judge a test build
    for (const when of ['', 'yesterday', '2026-12-13-13', '20261213']) {
      expect(age('Idle-Trade-Wind-test-build.exe', { version: '0.6.0', when, test: true }), when).toBe('same');
      expect(age('Idle-Trade-Wind-test-build-2026-12-01-0100.exe', { version: '0.6.0', when, test: true }), when).toBe('same');
    }
    // a numbered release is judged by its number even then, and the game's former name is always older
    expect(age('Idle-Trade-Wind-0.5.1-portable.exe', { version: '0.6.0', when: '', test: false })).toBe('older');
    expect(age('Little-Trade-Winds-0.5.0-portable.exe', { version: 'nonsense', when: '', test: false })).toBe('older');
    expect(age('Idle-Trade-Wind-0.5.1-portable.exe', { version: 'nonsense', when: '', test: false })).toBe('same');
    // To an installed release a later test build is NOT "the newer game" (every night's build is later than it, and
    // the two keep their worlds apart); an earlier one is still an old file. A newer numbered release is newer to all.
    const release: Me = { version: '0.6.0', when: '2026-12-20-1000', test: false };
    expect(age('Idle-Trade-Wind-test-build-2026-12-25-0300.exe', release)).toBe('same');
    expect(age('Idle-Trade-Wind-test-build-2026-12-19-0300.exe', release)).toBe('older');
    expect(age('Idle-Trade-Wind-test-build.exe', release)).toBe('older');
    expect(age('Idle-Trade-Wind-Setup-0.7.0.exe', release)).toBe('newer');
    expect(age('Idle-Trade-Wind-Setup-0.7.0.exe', TODAY)).toBe('newer');
  });

  it('finds the old files in Downloads and on the Desktop, never the running game, never anything else', () => {
    const p = pc([...OLD_FILES, ...NOT_OURS, SELF, 'Idle-Trade-Wind-0.5.1-win-x64/', 'Idle-Trade-Wind-0.6.0-win-x64/'], ['Little-Trade-Winds-0.3.0-portable.exe', 'Little-Trade-Winds-0.5.0-win-x64/', 'Idle Trade Wind.lnk']);
    // (a folder with one of our names but no game inside is somebody's own folder)
    mkdirSync(join(p.dirs.desktop, 'Idle-Trade-Wind-0.4.0-win-x64'));
    // (and a folder that merely has a file's name is not a file)
    mkdirSync(join(p.dirs.desktop, 'Idle-Trade-Wind-0.5.0-portable.exe'));
    const found = sweep.findOldVersions({ dirs: [p.dirs.downloads, p.dirs.desktop], self: join(p.dirs.downloads, SELF), me: TODAY, fs });
    expect(found.remove.map((x) => x.name).sort()).toEqual([...OLD_FILES, 'Little-Trade-Winds-0.3.0-portable.exe'].sort());
    expect(found.tell.map((x) => x.name).sort()).toEqual(['Idle-Trade-Wind-0.5.1-win-x64', 'Little-Trade-Winds-0.5.0-win-x64']);
    expect(found.newer).toEqual([]);
    for (const x of found.remove) expect(lstatSync(x.path).isFile()).toBe(true);
    // a folder that cannot be read is passed over
    expect(sweep.findOldVersions({ dirs: [join(p.dirs.downloads, 'nowhere')], self: '', me: TODAY, fs })).toEqual({ remove: [], tell: [], newer: [] });
    // the running game is not offered even when it carries an old name (the file the player started, whatever its case)
    const asOld = sweep.findOldVersions({ dirs: [p.dirs.downloads], self: join(p.dirs.downloads, 'IDLE-TRADE-WIND-TEST-BUILD.EXE'), me: TODAY, fs });
    expect(asOld.remove.map((x) => x.name)).not.toContain('Idle-Trade-Wind-test-build.exe');
    // nor the folder it is running from (an unpacked zip that calls itself newer than its name: the name is old to it)
    const other = sweep.findOldVersions({ dirs: [p.dirs.downloads], self: join(p.dirs.desktop, 'elsewhere.exe'), me: { version: '0.6.0', when: '', test: false }, fs });
    expect(other.tell.map((x) => x.name)).toEqual(['Idle-Trade-Wind-0.5.1-win-x64']);
    const inFolder = sweep.findOldVersions({ dirs: [p.dirs.downloads], self: join(p.dirs.downloads, 'Idle-Trade-Wind-0.5.1-win-x64', 'Idle Trade Wind.exe'), me: { version: '0.6.0', when: '', test: false }, fs });
    expect(inFolder.tell).toEqual([]);
  });

  it('removes nothing until the player says yes, and then only to the bin', async () => {
    const p = pc([...OLD_FILES, ...NOT_OURS, SELF, 'Idle-Trade-Wind-0.5.1-win-x64/']);
    const before = p.left();
    // "Later" (also what closing the box or pressing Esc gives)
    let r = await p.run(TODAY, SELF, [1]);
    expect(r).toEqual({ asked: 'remove', trashed: [], failed: [], remembered: [] });
    expect(p.left()).toEqual(before);
    const box = p.asked[0];
    expect(box.buttons).toHaveLength(3);
    expect(box.defaultId).toBe(1);
    expect(box.cancelId).toBe(1);
    // every file it would move is named in the box; nothing else is, and it says the saves are not touched
    for (const n of OLD_FILES) expect(box.detail).toContain('• ' + join(p.dirs.downloads, n) + '\n');
    for (const n of [...NOT_OURS, SELF]) expect(box.detail).not.toContain('• ' + join(p.dirs.downloads, n) + '\n');
    expect(box.detail).not.toContain('more');
    expect(box.detail).toContain('Recycle Bin');
    expect(box.detail).toContain('saved worlds are not touched');
    expect(box.detail).toContain(join(p.dirs.downloads, 'Idle-Trade-Wind-0.5.1-win-x64'));
    // asked again at the next start
    r = await p.run(TODAY, SELF, [0]);
    expect(r.asked).toBe('remove');
    expect(r.trashed.map((x) => basename(x)).sort()).toEqual([...OLD_FILES].sort());
    expect(r.failed).toEqual([]);
    const after = p.left();
    expect(after.bin).toEqual([...OLD_FILES].sort());
    // what is left: everything that was not ours, the running game, and the unpacked folder (pointed out, not removed)
    expect(after.downloads).toEqual([...NOT_OURS, SELF, 'Idle-Trade-Wind-0.5.1-win-x64'].sort());
    expect(existsSync(join(p.dirs.downloads, 'Idle-Trade-Wind-0.5.1-win-x64', 'Idle Trade Wind.exe'))).toBe(true);
    // and it does not bring the matter up again
    r = await p.run(TODAY, SELF, []);
    expect(r.asked).toBeNull();
    expect(p.asked).toHaveLength(2);
  });

  it('a yes moves only the files written out in the box: a long list is asked about in parts', async () => {
    const many = Array.from({ length: sweep.AT_ONCE + 5 }, (_, i) => `Idle-Trade-Wind-test-build (${i + 1}).exe`);
    const p = pc([...many, SELF]);
    let r = await p.run(TODAY, SELF, [0]);
    expect(r.trashed).toHaveLength(sweep.AT_ONCE);
    for (const f of r.trashed) expect(p.asked[0].detail).toContain('• ' + f + '\n');
    expect(p.asked[0].detail).toContain('5 more old files');
    expect(p.left().downloads).toHaveLength(5 + 1);
    for (const f of p.left().downloads) if (f !== SELF) expect(p.asked[0].detail).not.toContain('• ' + join(p.dirs.downloads, f) + '\n');
    r = await p.run(TODAY, SELF, [0]);
    expect(r.trashed).toHaveLength(5);
    expect(p.left().downloads).toEqual([SELF]);
  });

  it('"do not ask about these again" is kept, but a new old file is asked about', async () => {
    const p = pc(['Idle-Trade-Wind-0.5.1-portable.exe', SELF]);
    let r = await p.run(TODAY, SELF, [2]);
    expect(r.remembered.map((x) => basename(x))).toEqual(['Idle-Trade-Wind-0.5.1-portable.exe']);
    expect(p.left().bin).toEqual([]);
    expect((await p.run(TODAY, SELF, [])).asked).toBeNull();
    writeFileSync(join(p.dirs.downloads, 'Idle-Trade-Wind-test-build.exe'), 'x');
    r = await p.run(TODAY, SELF, [0]);
    expect(p.asked[1].detail).toContain('Idle-Trade-Wind-test-build.exe');
    expect(p.asked[1].detail).not.toContain('0.5.1');
    expect(p.left().bin).toEqual(['Idle-Trade-Wind-test-build.exe']);
    expect(p.left().downloads).toEqual(['Idle-Trade-Wind-0.5.1-portable.exe', SELF].sort());
    // (the note is plain and small, and a broken one only means being asked again)
    expect(JSON.parse(readFileSync(join(p.dirs.data, 'old-versions.json'), 'utf8')).never).toHaveLength(1);
    writeFileSync(join(p.dirs.data, 'old-versions.json'), '{broken');
    expect((await p.run(TODAY, SELF, [1])).asked).toBe('remove');
  });

  it('says which files would not go (one may be running), and leaves them', async () => {
    const p = pc(['Idle-Trade-Wind-0.5.1-portable.exe', 'Little-Trade-Winds-0.5.0-portable.exe', SELF]);
    const r = await p.run(TODAY, SELF, [0, 0], { trash: async (f) => { if (f.includes('Little')) throw new Error('in use'); renameSync(f, join(p.dirs.bin, basename(f))); } });
    expect(r.trashed.map((x) => basename(x))).toEqual(['Idle-Trade-Wind-0.5.1-portable.exe']);
    expect(r.failed.map((x) => basename(x))).toEqual(['Little-Trade-Winds-0.5.0-portable.exe']);
    expect(p.asked[1].detail).toContain('Little-Trade-Winds-0.5.0-portable.exe');
    expect(p.asked[1].detail).not.toContain('0.5.1');
    expect(p.left().downloads).toEqual(['Little-Trade-Winds-0.5.0-portable.exe', SELF].sort());
  });

  it('a file that changed between the asking and the yes is not touched', async () => {
    const p = pc(['Idle-Trade-Wind-0.5.1-portable.exe', 'Little-Trade-Winds-0.5.0-portable.exe', SELF]);
    const victim = join(p.dirs.downloads, 'Idle-Trade-Wind-0.5.1-portable.exe');
    const trashed: string[] = [];
    const r = await sweep.sweepOldVersions({
      dirs: [p.dirs.downloads], self: join(p.dirs.downloads, SELF), me: TODAY, lang: 'en', fs, memoryFile: join(p.dirs.data, 'm.json'),
      // while the box is open, the file is replaced by a folder of the same name
      ask: async (o) => { if (o.buttons.length === 3) { rmSync(victim); mkdirSync(victim); writeFileSync(join(victim, 'precious.txt'), 'keep'); } return 0; },
      trash: async (f) => void trashed.push(basename(f)),
      reveal: () => undefined,
    });
    expect(trashed).toEqual(['Little-Trade-Winds-0.5.0-portable.exe']);
    expect(r.failed).toEqual([victim]);
    expect(existsSync(join(victim, 'precious.txt'))).toBe(true);
  });

  it('only points out an unpacked folder, once', async () => {
    const p = pc([SELF, 'Little-Trade-Winds-0.5.0-win-x64/']);
    const r = await p.run(TODAY, SELF, [1]);
    expect(r.asked).toBe('folders');
    expect(r.trashed).toEqual([]);
    expect(p.asked[0].buttons).toHaveLength(2);
    expect(p.shown).toEqual([join(p.dirs.downloads, 'Little-Trade-Winds-0.5.0-win-x64')]);
    expect(p.left().downloads).toEqual([SELF, 'Little-Trade-Winds-0.5.0-win-x64'].sort());
    expect((await p.run(TODAY, SELF, [])).asked).toBeNull();
  });

  it('an old game that finds a newer one beside it says so first — once — and removes nothing by it', async () => {
    // yesterday's test build is started by mistake; today's two sit beside it, with older ones still
    const yesterday = 'Idle-Trade-Wind-test-build-2026-12-12-0302.exe';
    const p = pc([yesterday, 'Idle-Trade-Wind-test-build-2026-12-13-0336.exe', 'Idle-Trade-Wind-test-build-2026-12-13-1310.exe', 'Idle-Trade-Wind-Setup-0.6.1.exe', 'Idle-Trade-Wind-test-build.exe', 'Idle-Trade-Wind-0.5.1-portable.exe']);
    const before = p.left();
    const me: Me = { version: '0.6.0', when: '2026-12-12-0302', test: true };
    let r = await p.run(me, yesterday, [1], { lang: 'ko' });
    expect(r.asked).toBe('newer');
    expect(r.trashed).toEqual([]);
    expect(p.asked).toHaveLength(1);
    expect(p.asked[0].message).toBe('더 새로운 버전의 게임이 이 PC에 있습니다');
    expect(p.asked[0].detail).toContain('Idle-Trade-Wind-test-build-2026-12-13-1310.exe');
    expect(p.asked[0].detail).toContain('Idle-Trade-Wind-test-build-2026-12-13-0336.exe');
    expect(p.asked[0].detail).not.toContain('0.5.1');
    // "show in folder" points at the newest of them, not the first by name
    expect(p.shown).toEqual([join(p.dirs.downloads, 'Idle-Trade-Wind-test-build-2026-12-13-1310.exe')]);
    expect(p.left()).toEqual(before);
    // it does not say so at every start: the next time, the ordinary question (about what is older than this game)
    r = await p.run(me, yesterday, [0], { lang: 'ko' });
    expect(r.asked).toBe('remove');
    expect(r.trashed.map((x) => basename(x)).sort()).toEqual(['Idle-Trade-Wind-0.5.1-portable.exe', 'Idle-Trade-Wind-test-build.exe']);
    expect((await p.run(me, yesterday, [])).asked).toBeNull();
    // a newer file that arrives later is spoken of again
    writeFileSync(join(p.dirs.downloads, 'Idle-Trade-Wind-test-build-2026-12-14-0300.exe'), 'x');
    r = await p.run(me, yesterday, [0]);
    expect(r.asked).toBe('newer');
    expect(p.asked[2].detail).toContain('2026-12-14-0300');
    expect(p.asked[2].detail).not.toContain('2026-12-13');
    // a numbered release beside an older numbered release, the same; a newer .zip is not something to start
    const q = pc(['Idle-Trade-Wind-0.6.0-portable.exe', 'Idle-Trade-Wind-Setup-0.7.0.exe', 'Idle-Trade-Wind-0.7.0-win-x64.zip']);
    expect((await q.run({ version: '0.6.0', when: '2026-12-20-1000', test: false }, 'Idle-Trade-Wind-0.6.0-portable.exe', [0])).asked).toBe('newer');
    expect(q.asked[0].detail).toContain('Setup-0.7.0');
    expect(q.asked[0].detail).not.toContain('.zip');
    expect(q.shown).toEqual([]);
  });

  it('an installed release is not told, night after night, that each new test build is "newer": it still clears what is old', async () => {
    const p = pc(['Idle-Trade-Wind-test-build-2026-12-25-0300.exe', 'Idle-Trade-Wind-test-build-2026-12-19-0300.exe', 'Idle-Trade-Wind-0.5.1-portable.exe', 'Idle-Trade-Wind-Setup-0.6.0.exe']);
    const release: Me = { version: '0.6.0', when: '2026-12-20-1000', test: false };
    for (let start = 0; start < 3; start++) {
      const r = await p.run(release, 'Idle Trade Wind.exe', [1]);
      expect(r.asked, 'start ' + start).toBe('remove');
      expect(p.asked[start].detail).toContain('0.5.1-portable');
      expect(p.asked[start].detail).toContain('2026-12-19-0300');
      expect(p.asked[start].detail).not.toContain('2026-12-25');
      expect(p.asked[start].detail).not.toContain('Setup-0.6.0');
    }
    const r = await p.run(release, 'Idle Trade Wind.exe', [0]);
    expect(r.trashed.map((x) => basename(x)).sort()).toEqual(['Idle-Trade-Wind-0.5.1-portable.exe', 'Idle-Trade-Wind-test-build-2026-12-19-0300.exe']);
    expect(p.left().downloads).toEqual(['Idle-Trade-Wind-Setup-0.6.0.exe', 'Idle-Trade-Wind-test-build-2026-12-25-0300.exe']);
    expect((await p.run(release, 'Idle Trade Wind.exe', [])).asked).toBeNull();
  });

  it('a file the player cleared away while the box was open is neither moved nor called a failure', async () => {
    const p = pc(['Idle-Trade-Wind-0.5.1-portable.exe', 'Little-Trade-Winds-0.5.0-portable.exe', SELF]);
    const trashed: string[] = [];
    const r = await sweep.sweepOldVersions({
      dirs: [p.dirs.downloads], self: join(p.dirs.downloads, SELF), me: TODAY, lang: 'en', fs, memoryFile: join(p.dirs.data, 'm.json'),
      ask: async (o) => { if (o.buttons.length !== 3) throw new Error('asked again: ' + o.message); rmSync(join(p.dirs.downloads, 'Idle-Trade-Wind-0.5.1-portable.exe')); return 0; },
      trash: async (f) => void trashed.push(basename(f)),
      reveal: () => undefined,
    });
    expect(trashed).toEqual(['Little-Trade-Winds-0.5.0-portable.exe']);
    expect(r.failed).toEqual([]);
  });

  it('what was said "never" stays said however the path is spelled', async () => {
    const p = pc(['Idle-Trade-Wind-0.5.1-portable.exe', SELF]);
    writeFileSync(join(p.dirs.data, 'old-versions.json'), JSON.stringify({ never: [join(p.dirs.downloads, 'Idle-Trade-Wind-0.5.1-portable.exe').toLowerCase()] }));
    expect((await p.run(TODAY, SELF, [])).asked).toBeNull();
  });

  it.skipIf(process.platform === 'win32')('one folder reached by two names is looked through once, and a link is never a file to move', async () => {
    const p = pc(['Idle-Trade-Wind-0.5.1-portable.exe', SELF]);
    // Downloads again, through a link (on Windows: a junction, a mapped drive, a short name)
    const alias = join(p.dirs.data, 'DownloadsLink');
    symlinkSync(p.dirs.downloads, alias);
    // a link that carries an old build's name, pointing at something precious
    writeFileSync(join(p.dirs.desktop, 'precious.txt'), 'keep');
    symlinkSync(join(p.dirs.desktop, 'precious.txt'), join(p.dirs.desktop, 'Idle-Trade-Wind-0.4.0-portable.exe'));
    const found = sweep.findOldVersions({ dirs: [p.dirs.downloads, alias, p.dirs.desktop], self: join(alias, SELF), me: TODAY, fs });
    expect(found.remove.map((x) => x.name)).toEqual(['Idle-Trade-Wind-0.5.1-portable.exe']);
    // the running game is known through the other name too, even when its own name looks old
    const viaLink = sweep.findOldVersions({ dirs: [p.dirs.downloads], self: join(alias, 'Idle-Trade-Wind-0.5.1-portable.exe'), me: TODAY, fs });
    expect(viaLink.remove).toEqual([]);
  });

  it('says nothing at all on a tidy PC', async () => {
    const p = pc([SELF, ...NOT_OURS]);
    expect(await p.run(TODAY, SELF, [])).toEqual({ asked: null, trashed: [], failed: [], remembered: [] });
    expect(existsSync(join(p.dirs.data, 'old-versions.json'))).toBe(false);
  });

  it('has every word in both languages', () => {
    expect(Object.keys(sweep.WORDS.ko).sort()).toEqual(Object.keys(sweep.WORDS.en).sort());
    for (const lang of ['ko', 'en']) for (const [k, v] of Object.entries(sweep.WORDS[lang])) {
      const text = typeof v === 'function' ? (v as (...a: unknown[]) => string)('FILES', 'FOLDERS') : (v as string);
      expect(text, lang + '.' + k).toBeTruthy();
      expect(text, lang + '.' + k).not.toContain('undefined');
    }
  });
});

describe('which game this is', () => {
  it('reads what the build was told: a release, a test build with its day and time, or the source', () => {
    expect(readBuild('0.6.0', 'test', '2026-12-13-1310_49f131f')).toEqual({ version: '0.6.0', channel: 'test', day: '2026-12-13', time: '13:10', sha: '49f131f' });
    expect(readBuild('0.6.0', 'test', '2026-12-13_49f131f')).toEqual({ version: '0.6.0', channel: 'test', day: '2026-12-13', time: '', sha: '49f131f' });
    expect(readBuild('0.6.0', 'release', '2026-12-20-0900_abc1234')).toMatchObject({ channel: 'release', day: '2026-12-20', time: '09:00' });
    expect(readBuild('0.6.0', '', '')).toEqual({ version: '0.6.0', channel: '', day: '', time: '', sha: '' });
    expect(readBuild(undefined, 'something else', '<script>')).toEqual({ version: '0.0.0', channel: '', day: '', time: '', sha: '' });
    // the same stamp is what the desktop shell reads to know when the game was built
    expect(sweep.WHEN.exec('2026-12-13-1310_49f131f'.split('_')[0])?.[0]).toBe('2026-12-13-1310');
    // the tests themselves run from the source, with the version of package.json
    expect(BUILD.version).toBe((JSON.parse(readFileSync(join(__dirname, '..', 'package.json'), 'utf8')) as { version: string }).version);
    expect(BUILD.channel).toBe('');
  });

  it('says it in a line, in both languages', () => {
    for (const [lang, dict] of [['ko', ko], ['en', en]] as const) {
      setLang(lang);
      expect(versionLine(readBuild('0.6.0', 'release', '2026-12-20-0900_abc1234'))).toBe('v0.6.0');
      const test = versionLine(readBuild('0.6.0', 'test', '2026-12-13-1310_49f131f'));
      expect(test).toBe(dict['ver.test'].replace('{day}', '2026-12-13 13:10').replace('{v}', '0.6.0').replace('{sha}', '49f131f'));
      expect(versionLine(readBuild('0.6.0', '', ''))).toBe(dict['ver.dev'].replace('{v}', '0.6.0'));
      expect(test).not.toMatch(/\{\w+\}/);
    }
  });

  it('the screen for a slot that is held: says what happened, and offers every way on but deleting it', () => {
    const meta = (name: string, day: number): SlotMeta => ({ name, day, seed: 1, savedAt: 1, ships: 20, mine: 2, towns: 13 });
    const build = readBuild('0.6.0', 'test', '2026-12-13-1310_49f131f');
    for (const [lang, dict] of [['ko', ko], ['en', en]] as const) {
      setLang(lang);
      for (const why of ['newer', 'unread'] as const) {
        const html = heldScreenHtml(why, [meta('', 300), meta('Second <sea>', 41), null], 0, build);
        const text = html.replace(/<[^>]*>/g, '');
        expect(text).toContain(dict[why + '.title']);
        expect(text).toContain(dict[why + '.body'].replace('{n}', '1'));
        expect(text).toContain(dict[why + '.what']);
        expect(text).toContain('2026-12-13 13:10');
        expect(text).not.toMatch(/\{\w+\}|(newer|unread|held)\.\w+/);
        // the other slot with a world, the empty slot, and the way out; the held slot itself is not a button
        expect(html.match(/data-held-load="(\d)"/g)).toEqual(['data-held-load="1"']);
        expect(html.match(/data-held-fresh="(\d)"/g)).toEqual(['data-held-fresh="2"']);
        expect(html).toContain('data-held-quit');
        expect(html).not.toMatch(/data-held-(load|fresh)="0"/);
        expect(html).toContain('Second &lt;sea&gt;');
        expect(text).toContain(lang === 'ko' ? '42일째' : 'day 42');
        // held in another slot: that one is left out instead
        expect(heldScreenHtml(why, [meta('a', 1), meta('b', 2), meta('c', 3)], 2, BUILD)).not.toMatch(/data-held-(load|fresh)="2"/);
      }
      // when no slot can be trusted (the saves of an older game could not be brought across), only the way out
      const stuck = heldScreenHtml('unread', [meta('a', 1), null, null], 0, build, true);
      expect(stuck).not.toMatch(/data-held-(load|fresh)/);
      expect(stuck).toContain('data-held-quit');
      expect(stuck.replace(/<[^>]*>/g, '')).toContain(dict['unread.body.all']);
    }
  });
});
