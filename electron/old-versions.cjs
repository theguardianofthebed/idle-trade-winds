// Old copies of the game left on the disk (Issue 23, the owner's request of 2026-12-13).
//
// The installer replaces an installed game, but nobody clears away the files that were only downloaded: the
// portable .exe of an old release, yesterday's test build, the Setup file of a version long gone. Started by
// mistake, an old game shows bugs that were mended weeks ago. So when the game starts it looks in the few places
// such files end up (Downloads, the Desktop, and the folder a portable .exe was started from) and ASKS whether to
// clear them away.
//
// What it will and will not do:
//  - Only files whose names are exactly the names this game's own builds have had are ever offered (SHAPES, TEST).
//  - Nothing is removed without the player saying yes, and then it goes to the Recycle Bin, not into thin air.
//  - The running game itself is never offered, nor anything as new as it or newer.
//  - A folder (an unpacked .zip) is only pointed out: clearing a whole folder away is the player's to do.
//  - Saved worlds are not looked at and not touched.
//  - If a NEWER game of the same kind is found beside this one, it says so first ("you have started an old one"),
//    once for each such file. (A test build is never "newer" to an installed release: the two are different games
//    to the player, each with its own saved worlds, and every night's test build is later than the release.)
//
// Everything here is plain functions that take what they need (the file system, the dialog, the bin), so the rules
// can be tested without a window (tests/old-versions.test.ts). electron/main.cjs hands in the real things.
'use strict';
const path = require('node:path');

const FAMILY = '(Little-Trade-Winds|Idle-Trade-Wind)';
const VER = '(\\d+)\\.(\\d+)\\.(\\d+)';
/** "name (1).exe": the browser's name for a second download of the same file */
const COPY = '(?: \\(\\d+\\))?';
const SHAPES = [
  { kind: 'setup', re: new RegExp(`^${FAMILY}-Setup-${VER}${COPY}\\.exe$`, 'i') },
  { kind: 'portable', re: new RegExp(`^${FAMILY}-${VER}-portable${COPY}\\.exe$`, 'i') },
  { kind: 'zip', re: new RegExp(`^${FAMILY}-${VER}-win-x64${COPY}\\.zip$`, 'i') },
  { kind: 'folder', re: new RegExp(`^${FAMILY}-${VER}-win-x64${COPY}$`, 'i') },
];
/** the nightly test build: without a day in its name until 2026-12-13, with the day and the time (Korean) since:
 *  Idle-Trade-Wind-test-build-2026-12-13-1310.exe. (The time tells two builds of one day apart.) */
const TEST = new RegExp(`^Idle-Trade-Wind-test-build(?:-(\\d{4}-\\d{2}-\\d{2})(?:-(\\d{4}))?)?${COPY}\\.exe$`, 'i');
/** "2026-12-13" or "2026-12-13-1310": when a build was made */
const WHEN = /^(\d{4}-\d{2}-\d{2})(?:-(\d{4}))?$/;
/** what an unpacked .zip of the game has inside it */
const GAME_EXES = ['Idle Trade Wind.exe', 'Little Trade Winds.exe'];

/**
 * What a file's name says about the game inside it; null if it is not one of this game's own files.
 * { kind: 'setup' | 'portable' | 'zip' | 'folder' | 'test', formerName, version: [a, b, c] | null,
 *   day: 'YYYY-MM-DD' | null, time: 'HHMM' | null }
 */
function readName(name) {
  const test = TEST.exec(name);
  if (test) return { kind: 'test', formerName: false, version: null, day: test[1] || null, time: test[2] || null };
  for (const shape of SHAPES) {
    const m = shape.re.exec(name);
    if (m) return { kind: shape.kind, formerName: /^little/i.test(m[1]), version: [+m[2], +m[3], +m[4]], day: null, time: null };
  }
  return null;
}

function parseVersion(text) {
  const m = /^(\d+)\.(\d+)\.(\d+)/.exec(String(text || ''));
  return m ? [+m[1], +m[2], +m[3]] : null;
}
function compareVersions(a, b) {
  for (let i = 0; i < 3; i++) if (a[i] !== b[i]) return a[i] < b[i] ? -1 : 1;
  return 0;
}

/**
 * Is that file an older game than the one running, a newer one, or can it not be told ('same')?
 * me = { version: '0.6.0', when: '2026-12-13-1310' | '2026-12-13' | '', test: true | false } — the version, when
 * this game was built (empty when run from the source), and whether it is a test build.
 * When in doubt the answer is 'same', and a file that is 'same' is left alone.
 */
function ageOf(file, me) {
  if (file.kind === 'test') {
    const mine = WHEN.exec(me.when || '');
    // (a game that does not know when it was built cannot judge a test build)
    if (!mine) return 'same';
    // a build that knows when it was made was made after every test build that had no day in its name
    if (!file.day) return 'older';
    // by the day; within one day by the time, where both have one
    const a = file.day + (file.time && mine[2] ? file.time : '');
    const b = mine[1] + (file.time && mine[2] ? mine[2] : '');
    if (a < b) return 'older';
    // only to a test build is a later test build "the newer game" (see the top of this file)
    return a > b && me.test ? 'newer' : 'same';
  }
  // every file under the game's former name is from before this code existed
  if (file.formerName) return 'older';
  const mine = parseVersion(me.version);
  if (!mine || !file.version) return 'same';
  const c = compareVersions(file.version, mine);
  return c < 0 ? 'older' : c > 0 ? 'newer' : 'same';
}

/** one spelling for a place on the disk: a folder reached through a link, a mapped drive or a short name is the
 *  same folder (asked of the disk where it can be; otherwise the path as written) */
function truePath(p, fs) {
  try { return (fs.realpathSync.native || fs.realpathSync)(p); } catch { return path.resolve(p); }
}
const samePath = (a, b) => !!a && !!b && path.resolve(a).toLowerCase() === path.resolve(b).toLowerCase();

/**
 * Look through the given folders (not into their subfolders).
 * Returns { remove, tell, newer }: older files that may be cleared away, older unpacked folders to point out,
 * and newer games than this one. Each entry is { path, name, kind }.
 */
function findOldVersions({ dirs, self, me, fs }) {
  const out = { remove: [], tell: [], newer: [] };
  const seen = new Set();
  self = self ? truePath(self, fs) : '';
  for (const named of dirs) {
    if (!named) continue;
    const dir = truePath(named, fs);
    const key = dir.toLowerCase();
    if (seen.has(key)) continue;
    seen.add(key);
    let entries;
    try { entries = fs.readdirSync(dir, { withFileTypes: true }); } catch { continue; }
    for (const e of entries) {
      const file = readName(e.name);
      if (!file) continue;
      const full = path.join(dir, e.name);
      if (samePath(full, self)) continue;
      if (file.kind === 'folder') {
        if (!e.isDirectory() || !GAME_EXES.some((x) => { try { return fs.existsSync(path.join(full, x)); } catch { return false; } })) continue;
        // (the game may be running from inside that very folder)
        if (self && samePath(path.dirname(self), full)) continue;
      } else if (!e.isFile()) continue;
      const age = ageOf(file, me);
      const item = { path: full, name: e.name, kind: file.kind };
      if (age === 'older') (file.kind === 'folder' ? out.tell : out.remove).push(item);
      else if (age === 'newer' && file.kind !== 'zip' && file.kind !== 'folder') out.newer.push(item);
    }
  }
  for (const list of [out.remove, out.tell, out.newer]) list.sort((a, b) => (a.path < b.path ? -1 : a.path > b.path ? 1 : 0));
  return out;
}

/** of several newer games, the newest: the latest test build if there is one, else the highest number */
function newestOf(items) {
  const rank = (x) => {
    const f = readName(x.name);
    return f.kind === 'test' ? '2' + (f.day || '') + (f.time || '0000') : '1' + f.version.map((n) => String(n).padStart(6, '0')).join('');
  };
  return items.reduce((best, x) => (rank(x) > rank(best) ? x : best));
}

// --- what the player said not to be asked about again ---------------------------------------------------------

function readNever(file, fs) {
  try {
    const v = JSON.parse(fs.readFileSync(file, 'utf8'));
    return new Set(Array.isArray(v && v.never) ? v.never.filter((x) => typeof x === 'string') : []);
  } catch {
    return new Set();
  }
}
function writeNever(file, never, fs) {
  try { fs.writeFileSync(file, JSON.stringify({ never: [...never].slice(-5000) })); } catch { /* it will ask again, no more */ }
}
const neverKey = (p) => path.resolve(p).toLowerCase();

// --- words ----------------------------------------------------------------------------------------------------

const WORDS = {
  ko: {
    title: 'Idle Trade Wind',
    found: '옛 버전의 게임 파일이 남아 있습니다',
    foundDetail: (files, folders) =>
      `아래 파일은 지금 켠 것보다 옛 버전입니다. 남겨 두면 잘못 켜서 이미 고쳐진 문제를 다시 겪을 수 있습니다.\n\n${files}\n\n휴지통으로 보낼까요? 저장된 세계는 건드리지 않습니다. 휴지통에서 되살릴 수 있습니다.${folders ? `\n\n압축을 풀어 둔 옛 버전 폴더도 있습니다. 이것은 지우지 않으니 필요 없으면 직접 지워 주세요.\n${folders}` : ''}`,
    trash: '휴지통으로 보내기',
    later: '나중에',
    never: '이 파일들은 다시 묻지 않기',
    failed: '옮기지 못한 파일이 있습니다',
    failedDetail: (files) => `아래 파일은 휴지통으로 보내지 못했습니다(지금 켜져 있거나 권한이 없을 수 있습니다). 필요 없으면 직접 지워 주세요.\n\n${files}`,
    folders: '압축을 풀어 둔 옛 버전 폴더가 있습니다',
    foldersDetail: (folders) => `아래 폴더에는 지금 켠 것보다 옛 버전의 게임이 들어 있습니다. 게임이 폴더를 지우지는 않습니다. 필요 없으면 직접 지워 주세요. (이 안내는 한 번만 나옵니다.)\n\n${folders}`,
    newer: '더 새로운 버전의 게임이 이 PC에 있습니다',
    newerDetail: (files) => `지금 켠 것은 옛 버전입니다. 아래 파일이 더 새로운 버전이니 그것을 켜 주세요. (이 안내는 파일마다 한 번만 나옵니다.)\n\n${files}`,
    ok: '알겠습니다',
    show: '폴더에서 보기',
    more: (n) => `… 외 ${n}개`,
    rest: (n) => `(옛 파일이 ${n}개 더 있습니다. 그것들은 다음에 켤 때 묻습니다.)`,
  },
  en: {
    title: 'Idle Trade Wind',
    found: 'Old copies of the game are still on this PC',
    foundDetail: (files, folders) =>
      `These files are older than the game you have just started. Left where they are, one may be started by mistake and show problems that were mended long ago.\n\n${files}\n\nMove them to the Recycle Bin? Your saved worlds are not touched, and the files can be restored from the bin.${folders ? `\n\nThere are also unpacked folders of an old version. These are not removed; delete them yourself if you no longer need them.\n${folders}` : ''}`,
    trash: 'Move to the Recycle Bin',
    later: 'Later',
    never: 'Do not ask about these again',
    failed: 'Some files could not be moved',
    failedDetail: (files) => `These could not be moved to the Recycle Bin (one may be running, or the folder may be protected). Delete them yourself if you no longer need them.\n\n${files}`,
    folders: 'There are unpacked folders of an old version',
    foldersDetail: (folders) => `These folders hold an older game than the one you have just started. The game does not remove folders; delete them yourself if you no longer need them. (You will be told only once.)\n\n${folders}`,
    newer: 'A newer copy of the game is on this PC',
    newerDetail: (files) => `The game you have just started is an old one. The file below is newer: start that one instead. (You are told once for each such file.)\n\n${files}`,
    ok: 'OK',
    show: 'Show in folder',
    more: (n) => `… and ${n} more`,
    rest: (n) => `(There are ${n} more old files. You will be asked about those at the next start.)`,
  },
};

/** how many files one question may be about: every file a yes would move is written out in the box, by its full path */
const AT_ONCE = 12;

function listing(items, words, max = 8) {
  const lines = items.slice(0, max).map((x) => '• ' + x.path);
  if (items.length > max) lines.push(words.more(items.length - max));
  return lines.join('\n');
}

/**
 * Look, ask, and do only what was answered.
 *   dirs, self, me, fs      — as for findOldVersions
 *   lang                    — 'ko' | 'en'
 *   memoryFile              — where "do not ask about these again" is kept
 *   ask(options) → index    — show a message box (Electron's showMessageBox options) and resolve to the button pressed
 *   trash(path) → Promise   — move one file to the Recycle Bin
 *   reveal(path)            — show a file in its folder
 * Resolves to what happened: { asked, trashed, failed, remembered }.
 */
async function sweepOldVersions({ dirs, self, me, lang, fs, memoryFile, ask, trash, reveal }) {
  const words = WORDS[lang] || WORDS.en;
  const result = { asked: null, trashed: [], failed: [], remembered: [] };
  const found = findOldVersions({ dirs, self, me, fs });

  const never = readNever(memoryFile, fs);
  const fresh = (x) => !never.has(neverKey(x.path));

  // An old game has been started: say where the newer one is, and nothing else this time. It is said once for each
  // newer file; after that the game goes on to its ordinary question below.
  const newer = found.newer.filter(fresh);
  if (newer.length) {
    result.asked = 'newer';
    const pressed = await ask({ type: 'warning', title: words.title, message: words.newer, detail: words.newerDetail(listing(newer, words)), buttons: [words.ok, words.show], defaultId: 0, cancelId: 0, noLink: true });
    for (const x of newer) never.add(neverKey(x.path));
    writeNever(memoryFile, never, fs);
    result.remembered.push(...newer.map((x) => x.path));
    if (pressed === 1) reveal(newestOf(newer).path);
    return result;
  }
  const all = found.remove.filter(fresh);
  const remove = all.slice(0, AT_ONCE);
  const tell = found.tell.filter(fresh);
  const remember = (items) => {
    for (const x of items) never.add(neverKey(x.path));
    writeNever(memoryFile, never, fs);
    result.remembered.push(...items.map((x) => x.path));
  };

  if (remove.length) {
    result.asked = 'remove';
    const pressed = await ask({
      type: 'question', title: words.title, message: words.found,
      detail: words.foundDetail(listing(remove, words, AT_ONCE) + (all.length > remove.length ? '\n' + words.rest(all.length - remove.length) : ''), tell.length ? listing(tell, words, 4) : ''),
      buttons: [words.trash, words.later, words.never], defaultId: 1, cancelId: 1, noLink: true,
    });
    if (pressed === 0) {
      for (const x of remove) {
        // (once more, just before it goes: still a file, still one of ours by name, still not the running game)
        const again = readName(path.basename(x.path));
        let isFile = false;
        // (cleared away by the player while the box was open: nothing to do, and nothing to report)
        try { isFile = fs.lstatSync(x.path).isFile(); } catch (err) { if (err && err.code === 'ENOENT') continue; }
        if (!again || again.kind === 'folder' || !isFile || samePath(truePath(x.path, fs), self ? truePath(self, fs) : '')) { result.failed.push(x.path); continue; }
        try { await trash(x.path); result.trashed.push(x.path); } catch { result.failed.push(x.path); }
      }
      // (the folders have now been pointed out once)
      if (tell.length) remember(tell);
      if (result.failed.length) {
        const failed = remove.filter((x) => result.failed.includes(x.path));
        await ask({ type: 'info', title: words.title, message: words.failed, detail: words.failedDetail(listing(failed, words)), buttons: [words.ok], defaultId: 0, cancelId: 0, noLink: true });
      }
    } else if (pressed === 2) remember([...remove, ...tell]);
    return result;
  }

  if (tell.length) {
    result.asked = 'folders';
    const pressed = await ask({ type: 'info', title: words.title, message: words.folders, detail: words.foldersDetail(listing(tell, words)), buttons: [words.ok, words.show], defaultId: 0, cancelId: 0, noLink: true });
    remember(tell);
    if (pressed === 1) reveal(tell[0].path);
  }
  return result;
}

module.exports = { readName, ageOf, compareVersions, findOldVersions, sweepOldVersions, WORDS, AT_ONCE, WHEN };
